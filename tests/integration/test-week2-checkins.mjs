// owner: C | local-only; no paid LLM or SMTP calls. D assignment not yet implemented.
import assert from "node:assert/strict";
import { admin, account, check, cleanup, expect, pass, projectIds, request, tag } from "./helpers/local-auth.mjs";
const deadline="2099-01-31", path="/api/checkins";
const insert=async(table,row)=>check(await admin.from(table).insert(row).select("*").single());
const read=async(client,table,col,val)=>check(await client.from(table).select("*").eq(col,val));
const progress=async(tid)=>check(await admin.from("tasks").select("progress").eq("id",tid).single()).progress;
const submit=(actor,taskId,progress,extra={})=>request(path,actor,{taskId,progress,kind:"free",...extra});
async function project(actor,label){
  const p=await insert("projects",{course:"HCI",team_name:"W2 checkins",title:`${tag}-${label}`,member_count:4,final_deadline:deadline,created_by:actor.user.id});
  projectIds.push(p.id);
  return p.id;
}
async function member(pid,actor,label){return (await insert("members",{project_id:pid,user_id:actor.user.id,display_name:label,color:"#ef4444"})).id;}
async function tasks(pid,creator,assignees){
  const ms=await insert("milestones",{project_id:pid,name:"Reports",start_date:"2099-01-01",end_date:deadline,created_by:creator});
  const active=await insert("division_drafts",{project_id:pid,milestone_id:ms.id,version:1,source:"manual",status:"active",created_by:creator});
  const old=await insert("division_drafts",{project_id:pid,milestone_id:ms.id,version:2,source:"manual",status:"superseded",created_by:creator});
  async function make(draft,title,days){
    const t=await insert("tasks",{project_id:pid,milestone_id:ms.id,draft_id:draft.id,title,deadline,report_every_days:days});
    // 12/13 起新任務一建立就套用建議頻率；要測「沒設頻率」只能事後清掉（舊資料可能還有）
    if(days===null) check(await admin.from("tasks").update({report_every_days:null}).eq("id",t.id));
    check(await admin.from("task_assignees").insert(assignees.map(member_id=>({task_id:t.id,member_id}))));
    return t.id;
  }
  return {current:await make(active,"Active",3),unset:await make(active,"Unset",null),old:await make(old,"Historical",3)};
}
try {
  const owner=await account("checkins-owner"),mate=await account("checkins-mate"),observer=await account("checkins-observer"),outsider=await account("checkins-outsider");
  const pid=await project(owner,"main"),qid=await project(outsider,"other");
  const oid=await member(pid,owner,"Owner"),mid=await member(pid,mate,"Mate"),bid=await member(pid,observer,"Observer"),xid=await member(qid,outsider,"Outsider");
  const a=await tasks(pid,oid,[oid,mid]),b=await tasks(qid,xid,[xid]);
  expect(await submit(null,a.current,25),401,"UNAUTHENTICATED");
  expect(await submit(outsider,a.current,25),403,"NOT_MEMBER");
  expect(await submit(observer,a.current,25),403,"NOT_ASSIGNEE");
  expect(await submit(owner,a.old,25),409,"TASK_INACTIVE");
  expect(await submit(owner,crypto.randomUUID(),25),404,"TASK_NOT_FOUND");
  expect(await submit(owner,a.current,20),400,"VALIDATION_FAILED");
  expect(await submit(owner,a.current,25,{kind:"recheck"}),400,"VALIDATION_FAILED");
  expect(await submit(owner,a.current,25,{memberId:mid}),400,"VALIDATION_FAILED");
  expect(await submit(owner,a.current,25,{note:"a".repeat(501)}),400,"VALIDATION_FAILED");
  expect(await submit(owner,a.unset,25,{kind:"routine"}),409,"FREQUENCY_NOT_SET");
  expect(await submit(owner,a.unset,25),409,"FREQUENCY_NOT_SET"); // 12/8 決議：沒設頻率，自由回報也不行
  assert.equal(await progress(a.current),0);
  assert.equal((await read(admin,"checkins","project_id",pid)).length,0);
  pass("Authentication, membership, assignment, active tasks and valid seven stages");
  const requestId=crypto.randomUUID();
  const first=await submit(owner,a.current,25,{requestId,note:"  completed part  "});expect(first,201);
  const c1=first.data.checkin;
  assert.equal(c1.memberId,oid); assert.equal(c1.note,"completed part"); assert.equal(c1.kind,"routine"); assert.ok(c1.period,"12/9：不分例行／自由，一律算進目前這一期");assert.equal(await progress(a.current),25);
  const second=await submit(mate,a.current,50,{kind:"routine"});expect(second,201);
  const c2=second.data.checkin;
  assert.equal(c2.memberId,mid); assert.equal(c2.kind,"routine"); assert.equal(c2.period,c1.period,"同一期可以回報很多次"); assert.equal(await progress(a.current),50);
  const replay=await submit(owner,a.current,25,{requestId,note:"completed part"});expect(replay,201);
  assert.equal(replay.data.checkin.id,c1.id);assert.equal(await progress(a.current),50);
  expect(await submit(owner,a.current,75,{requestId,note:"completed part"}),409,"CHECKIN_REQUEST_CONFLICT");
  assert.equal((await read(admin,"checkins","task_id",a.current)).length,2);
  for(const id of [c1.id,c2.id]) assert.equal((await read(admin,"checkin_review_jobs","checkin_id",id)).length,1);
  check(await admin.from("tasks").update({report_every_days:7}).eq("id",a.unset)); // 設定頻率後才能回報
  const zero=await submit(owner,a.unset,0,{note:"   "});expect(zero,201);assert.equal(zero.data.checkin.note,null);
  pass("Free/routine recording, shared assignee progress, no-progress reports, idempotency and transactional review jobs");
  const pair=await Promise.all([submit(owner,a.current,75),submit(mate,a.current,90)]);
  for(const r of pair)expect(r,201);
  const latest=check(await admin.from("checkins").select("progress").eq("task_id",a.current).order("created_at",{ascending:false}).limit(1).single());
  assert.equal(await progress(a.current),latest.progress);
  pass("Concurrent reports serialize and latest progress matches persisted history");
  assert.equal((await read(observer.client,"checkins","id",c1.id)).length,1);
  assert.equal((await read(outsider.client,"checkins","id",c1.id)).length,0);
  const direct=await owner.client.from("checkins").insert({project_id:pid,task_id:a.current,member_id:oid,kind:"free",progress:100});assert.ok(direct.error);
  const rpc=await mate.client.rpc("submit_week2_checkin",{p_task_id:a.current,p_member_id:oid,p_progress:100,p_kind:"free"});assert.ok(["42501","PGRST202"].includes(rpc.error?.code),JSON.stringify(rpc.error));
  // 12/9：送出時已自動分配檢查人；這裡要自己建一筆來測限制，先清掉自動分配的
  // 12/14 起分配在回應之後才跑：先等這兩筆分配完
  for(let i=0;i<100&&check(await admin.from("checkin_review_jobs").select("processed_at").in("checkin_id",[c1.id,c2.id])).some(j=>!j.processed_at);i++) await new Promise(r=>setTimeout(r,100));
  check(await admin.from("reviews").delete().eq("checkin_id",c1.id));
  const review=await insert("reviews",{project_id:pid,checkin_id:c1.id,checkin_member_id:oid,reviewer_id:mid,trigger_checkin_id:c2.id});
  for(const actor of [owner,mate,observer,outsider]){
    for(const table of ["reviews","checkin_review_jobs"]){
      const r=await actor.client.from(table).select("*");assert.ok(r.error||r.data?.length===0,`${table} leaked`);
    }
    const r=await actor.client.from("reviews").select("reviewer_id").eq("id",review.id);assert.ok(r.error||r.data?.length===0,"reviewer identity leaked");
  }
  const self=await admin.from("reviews").insert({project_id:pid,checkin_id:c1.id,checkin_member_id:oid,reviewer_id:oid,kind:"manual"});assert.equal(self.error?.code,"23514");
  const cross=await admin.from("reviews").insert({project_id:pid,checkin_id:c1.id,checkin_member_id:oid,reviewer_id:xid,kind:"manual"});assert.equal(cross.error?.code,"23503");
  const duplicate=await admin.from("reviews").insert({project_id:pid,checkin_id:c1.id,checkin_member_id:oid,reviewer_id:mid,trigger_checkin_id:c2.id});assert.equal(duplicate.error?.code,"23505");
  const badResult=await admin.from("reviews").update({question:"pending question"}).eq("id",review.id);assert.equal(badResult.error?.code,"23514");
  check(await admin.from("reviews").update({result:"question",question:"Please clarify",neutral_question:"Could you share more detail?",reviewed_at:new Date().toISOString(),recheck_due_at:new Date(Date.now()+172800000).toISOString()}).eq("id",review.id));
  const wrongParent=await admin.from("checkins").insert({project_id:pid,task_id:a.current,member_id:mid,kind:"recheck",round:2,parent_checkin_id:c1.id,progress:75});assert.equal(wrongParent.error?.code,"23503");
  pass("RLS and private review/job data, server-only writes, reviewer and recheck relationship constraints");
  const other=await submit(outsider,b.current,10);expect(other,201);
  const all=(await read(admin,"checkins","project_id",pid)).map(c=>c.id);
  check(await admin.from("projects").delete().eq("id",pid));
  assert.equal((await read(admin,"checkins","project_id",pid)).length,0);
  assert.equal((await read(admin,"reviews","project_id",pid)).length,0);
  assert.equal(check(await admin.from("checkin_review_jobs").select("checkin_id").in("checkin_id",all)).length,0);
  assert.equal((await read(admin,"checkins","id",other.data.checkin.id)).length,1);
  pass("Project deletion cascades through checkins, reviews and jobs without touching other projects");
  console.log("ALL WEEK 2 CHECKIN TESTS PASSED");
} finally {await cleanup();}
