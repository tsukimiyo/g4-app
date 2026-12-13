// owner: C. Local-only, no LLM calls. Uses actual create/join/chat/task APIs.
import assert from "node:assert/strict";
import { admin, account, check, cleanup, expect, pass, projectIds, request, tag } from "./helpers/local-auth.mjs";

const deadline = "2099-01-31";
async function createProject(actor, label) {
  const r = await request("/api/projects", actor, { course:"HCI", teamName:"W2 chat", title:`${tag}-${label}`, memberCount:4, finalDeadline:deadline, taEmails:[], displayName:label });
  expect(r,201);
  const pid=r.data.project.id;
  assert.equal(check(await admin.from("projects").select("created_by").eq("id",pid).single()).created_by,actor.user.id);
  projectIds.push(pid);
  return {pid, mid:r.data.member.id};
}
async function join(pid, owner, actor, name) {
  const r=await request(`/api/projects/${pid}/invites`,owner);expect(r,201);
  const j=await request(`/api/join/${r.data.code}`,actor,{displayName:name});expect(j,200);
  return j.data.member.id;
}
const channelPath=pid=>`/api/projects/${pid}/channels`;
const messagePath=(pid,cid)=>`${channelPath(pid)}/${cid}/messages`;
const read=async(client,table,col,val)=>check(await client.from(table).select("*").eq(col,val));
async function insert(table,row){return check(await admin.from(table).insert(row).select("id").single()).id;}
async function seedTasks(p,creator,assignee,other){
  const ms=await insert("milestones",{project_id:p.pid,name:"Task fixture",start_date:"2099-01-01",end_date:deadline,created_by:creator});
  const active=await insert("division_drafts",{project_id:p.pid,milestone_id:ms,version:1,source:"manual",status:"active",created_by:creator});
  const old=await insert("division_drafts",{project_id:p.pid,milestone_id:ms,version:2,source:"manual",status:"superseded",created_by:creator});
  const make=async(did,member,title)=>{
    const tid=await insert("tasks",{project_id:p.pid,milestone_id:ms,draft_id:did,title,deadline,progress:25,report_every_days:null});
    check(await admin.from("task_assignees").insert({task_id:tid,member_id:member}));return tid;
  };
  return {own:await make(active,assignee,"Current task"),other:await make(active,other,"Other member"),old:await make(old,assignee,"Historical task")};
}
try {
  const owner=await account("chat-owner"), mate=await account("chat-mate"), late=await account("chat-late"), outsider=await account("chat-outsider");
  const p=await createProject(owner,"owner");
  const q=await createProject(outsider,"outsider");
  const def=check(await admin.from("channels").select("*").eq("project_id",p.pid).eq("is_default",true).single());
  assert.equal(def.name,"全組"); assert.equal(def.is_private,false);
  assert.deepEqual((await read(admin,"channel_members","channel_id",def.id)).map(x=>x.member_id),[p.mid]);
  const mateId=await join(p.pid,owner,mate,"mate");
  assert.equal((await read(admin,"channel_members","channel_id",def.id)).length,2);
  pass("Default channel and membership created atomically on project create/join");
  const root=channelPath(p.pid);
  expect(await request(root,null,{name:"No"}),401,"UNAUTHENTICATED");
  expect(await request(root,outsider,{name:"No"}),403,"NOT_MEMBER");
  expect(await request(root,owner,{name:"   "}),400,"VALIDATION_FAILED");
  expect(await request(root,owner,{name:"Bad",isPrivate:true,memberIds:[q.mid]}),400,"VALIDATION_FAILED");
  const privateRes=await request(root,owner,{name:"Private",isPrivate:true,memberIds:[mateId],allowAi:false});expect(privateRes,201);
  const privateId=privateRes.data.channel.id;
  const publicRes=await request(root,mate,{name:"Public"});expect(publicRes,201);
  const publicId=publicRes.data.channel.id;
  const lateId=await join(p.pid,owner,late,"late");
  for(const cid of [def.id,publicId]) assert.equal((await read(admin,"channel_members","channel_id",cid)).length,3);
  assert.deepEqual(new Set((await read(admin,"channel_members","channel_id",privateId)).map(x=>x.member_id)),new Set([p.mid,mateId]));
  assert.equal((await read(late.client,"channels","id",privateId)).length,0);
  assert.equal((await read(late.client,"channel_members","channel_id",privateId)).length,0);
  assert.equal((await read(mate.client,"channels","id",privateId)).length,1);
  assert.equal((await read(outsider.client,"channels","project_id",p.pid)).length,0);
  pass("Public joins synchronize; private rooms and member list are isolated; foreign IDs rejected");
  const path=messagePath(p.pid,privateId);
  expect(await request(path,late,{content:"No"}),404,"CHANNEL_NOT_FOUND");
  expect(await request(path,outsider,{content:"No"}),403,"NOT_MEMBER");
  expect(await request(messagePath(q.pid,privateId),outsider,{content:"No"}),404,"CHANNEL_NOT_FOUND");
  expect(await request(path,mate,{content:" \t "}),400,"VALIDATION_FAILED");
  const sent=await request(path,mate,{content:"Hello private",senderId:p.mid});expect(sent,201);
  assert.equal(sent.data.message.senderId,mateId);
  assert.equal((await read(owner.client,"messages","channel_id",privateId))[0].content,"Hello private");
  for(const actor of [late,outsider]) assert.equal((await read(actor.client,"messages","channel_id",privateId)).length,0);
  expect(await request(messagePath(p.pid,publicId),late,{content:"Hello everyone"}),201);
  assert.equal((await read(owner.client,"messages","channel_id",publicId)).length,1);
  const write=await mate.client.from("messages").insert({channel_id:privateId,project_id:p.pid,sender_id:mateId,content:"direct"});
  assert.ok(write.error,"Direct client writes must fail");
  const rpc=await mate.client.rpc("send_week2_message",{p_project_id:p.pid,p_channel_id:privateId,p_member_id:p.mid,p_content:"impersonate"});
  assert.ok(["42501","PGRST202"].includes(rpc.error?.code),JSON.stringify(rpc.error));
  pass("Message authorization, sender anti-spoofing and read-only clients");
  const ownerQ=await join(q.pid,outsider,owner,"owner second project");
  const a=await seedTasks(p,p.mid,p.mid,lateId);
  const b=await seedTasks(q,q.mid,ownerQ,q.mid);
  const mine="/api/tasks/mine";
  expect(await request(mine,null,undefined,"GET"),401,"UNAUTHENTICATED");
  const r=await request(mine,owner,undefined,"GET");expect(r,200);
  assert.deepEqual(new Set(r.data.tasks.map(x=>x.id)),new Set([a.own,b.own]));
  // 12/13：沒給頻率的任務會先套用建議頻率，回報時間一律 23:59
  assert.ok(r.data.tasks.every(x=>[1,3,7].includes(x.reportEveryDays) && x.reportTime==="23:59" && x.progress===25),JSON.stringify(r.data.tasks));
  const l=await request(mine,late,undefined,"GET");expect(l,200);assert.deepEqual(l.data.tasks.map(x=>x.id),[a.other]);
  const m=await request(mine,mate,undefined,"GET");expect(m,200);assert.deepEqual(m.data.tasks,[]);
  pass("My tasks spans projects, excludes other assignees and historical drafts, applies the suggested frequency");
  check(await admin.from("projects").delete().eq("id",p.pid));
  for(const table of ["channels","channel_members","messages"]) assert.equal((await read(admin,table,"project_id",p.pid)).length,0);
  assert.equal((await read(admin,"channels","project_id",q.pid)).length,1);
  pass("Project cascade removes chat rows without touching another project");
  console.log("ALL WEEK 2 CHAT/TASK TESTS PASSED");
} finally { await cleanup(); }
