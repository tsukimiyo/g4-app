// Local-only fixtures, using the existing local auth harness.
import assert from "node:assert/strict";
import { admin, projectIds, tag, account, check, request, expect } from "./local-auth.mjs";
export const startDate = "2099-01-01";
export const endDate = "2099-01-31";
export async function fixture() {
  const owner = await account("division-owner");
  const mate = await account("division-mate");
  const outsider = await account("division-outsider");
  // Only two joined users, despite a capacity of three: no all-joined gate in Week 2.
  const { id: pid } = check(await admin.from("projects").insert({ course:"HCI", team_name:"W2 division", title:`W2 ${tag}`, member_count:3, final_deadline:endDate, created_by:owner.user.id }).select("id").single());
  projectIds.push(pid);
  const members = check(await admin.from("members").insert([owner,mate].map((a,i)=>({project_id:pid,user_id:a.user.id,display_name:`Member ${i}`,color:i?"#3b82f6":"#ef4444"}))).select("id,user_id"));
  const oid=members.find(m=>m.user_id===owner.user.id).id;
  const aid=members.find(m=>m.user_id===mate.user.id).id;
  const root=`/api/projects/${pid}/milestones`;
  const create=async(name)=>{const r=await request(root,owner,{name,startDate,endDate});expect(r,201);return r.data.milestone.id;};
  return {owner,mate,outsider,pid,oid,aid,mid:await create("One"),mid2:await create("Two"),root};
}
export const openPath=f=>`/api/projects/${f.pid}/drafts`;
export const lockPath=(f,mid=f.mid)=>`${f.root}/${mid}/lock`;
export async function acquire(f,actor,mid=f.mid){const r=await request(lockPath(f,mid),actor);expect(r,200);return r.data.lockToken;}
export async function open(f,actor,lockToken,milestoneId=f.mid){const r=await request(openPath(f),actor,{milestoneId,lockToken});expect(r,201);return r.data.draft;}
export const task=(key,memberId,extra={})=>({key,taskId:null,title:key,assignees:memberId?[{memberId,part:null}]:[],deadline:endDate,deadlineText:null,evidence:[],confidence:null,reportEveryDays:null,reportTime:"21:00",...extra});
export const patch=(draft,actor,lockToken,tasks)=>request(`/api/drafts/${draft.id}`,actor,{lockToken,expectedUpdatedAt:draft.updatedAt,tasks},"PATCH");
export const submit=(draft,actor,lockToken)=>request(`/api/drafts/${draft.id}/submit`,actor,{lockToken,expectedUpdatedAt:draft.updatedAt});
export async function save(draft,actor,lockToken,tasks){const r=await patch(draft,actor,lockToken,tasks);expect(r,200);assert.ok(r.data.draft.updatedAt);return r.data.draft;}
export const snapshot=async did=>check(await admin.from("division_drafts").select("*").eq("id",did).single());
export const tasksFor=async mid=>check(await admin.from("tasks").select("*").eq("milestone_id",mid));
export async function activeTasks(mid){const {id}=check(await admin.from("division_drafts").select("id").eq("milestone_id",mid).eq("status","active").single());return check(await admin.from("tasks").select("*").eq("draft_id",id));}
