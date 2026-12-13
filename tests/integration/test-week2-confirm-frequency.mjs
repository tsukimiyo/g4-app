import assert from "node:assert/strict";
import { admin, check, pass, request, expect, cleanup } from "./helpers/local-auth.mjs";
import { fixture, acquire, open, task, patch, save, submit, snapshot, tasksFor, activeTasks } from "./helpers/week2-division.mjs";
try {
  const f=await fixture();const {owner,mate,outsider,mid,mid2,oid,aid}=f;
  const token=await acquire(f,owner),tokenB=await acquire(f,mate,mid2);
  let a=await open(f,owner,token), b=await open(f,mate,tokenB,mid2);
  a=await save(a,owner,token,[task("Owner task",oid,{reportEveryDays:2,reportTime:"08:00"}),task("Mate task",aid)]);
  b=await save(b,mate,tokenB,[task("Independent A",oid),task("Independent B",aid)]);
  expect(await submit(a,owner,token),200);expect(await submit(b,mate,tokenB),200);
  assert.equal((await snapshot(a.id)).status,"active");assert.equal((await snapshot(b.id)).status,"active");
  const first=await activeTasks(mid), independent=await activeTasks(mid2);
  const t=first.find(t=>t.title==="Owner task"), omitted=first.find(t=>t.title==="Mate task");
  // 12/13：新任務生效時先套用建議頻率，回報時間一律 23:59
  assert.ok([1,3,7].includes(t.report_every_days),String(t.report_every_days));assert.equal(t.report_time,"23:59:00");
  const freqPath=`/api/tasks/${t.id}/frequency`, freq={reportEveryDays:7,reportTime:"09:05"};
  expect(await request(freqPath,outsider,freq,"PUT"),403,"NOT_MEMBER");
  expect(await request(freqPath,mate,freq,"PUT"),403,"NOT_ASSIGNEE");
  expect(await request(freqPath,owner,freq,"PUT"),200);
  check(await admin.from("tasks").update({progress:50}).eq("id",t.id));
  pass("Two active milestones; new task gets the suggested frequency; assignee-only frequency update");
  const t2=await acquire(f,mate);let next=await open(f,mate,t2);
  assert.equal(next.tasks.length,2);
  const copied=next.tasks.find(j=>j.taskId===t.id);assert.ok(copied);assert.equal(copied.reportEveryDays,7);assert.equal(copied.reportTime,"23:59");
  expect(await patch(next,mate,t2,[{...copied,taskId:independent[0].id},task("New",aid)]),400,"VALIDATION_FAILED");
  const edited=[{...copied,title:"Changed",reportEveryDays:1,reportTime:"01:00"},task("New",aid,{reportEveryDays:3})];
  next=await save(next,mate,t2,edited);
  // Failed direct service call must roll back an earlier task update and leave the lease held.
  const original=await snapshot(next.id);
  const broken=structuredClone(original.tasks);broken[1].evidence=[999];
  check(await admin.from("division_drafts").update({tasks:broken}).eq("id",next.id));
  const ms=check(await admin.from("milestones").select("updated_at").eq("id",mid).single());
  const rpcArgs={p_draft_id:next.id,p_member_id:aid,p_lock_token:t2,p_expected_updated_at:original.updated_at,p_expected_milestone_updated_at:ms.updated_at,p_expected_members:[oid,aid]};
  const failed=await admin.rpc("activate_week2_draft",rpcArgs);
  assert.equal(failed.error?.message,"DRAFT_INVALID");
  assert.equal((await snapshot(a.id)).status,"active");assert.equal((await snapshot(next.id)).status,"draft");
  assert.equal((await tasksFor(mid)).find(x=>x.id===t.id).title,t.title);
  assert.equal(check(await admin.from("milestone_locks").select("milestone_id").eq("milestone_id",mid)).length,1);
  check(await admin.from("division_drafts").update({tasks:original.tasks}).eq("id",next.id));
  // Even if a legitimate owner changes frequency while editing, the current value survives submit.
  expect(await request(freqPath,owner,{reportEveryDays:14,reportTime:"10:30"},"PUT"),200);
  const submissions=await Promise.all([submit(next,mate,t2),submit(next,mate,t2)]);
  assert.deepEqual(submissions.map(x=>x.status).sort(),[200,409]);
  const current=await activeTasks(mid), reused=current.find(x=>x.id===t.id), newTask=current.find(x=>x.title==="New");
  assert.equal(reused.title,"Changed");assert.equal(reused.progress,50);assert.equal(reused.created_at,t.created_at);
  assert.equal(reused.report_every_days,14);assert.equal(reused.report_time,"23:59:00");assert.ok([1,3,7].includes(newTask.report_every_days));
  const final=await snapshot(next.id);assert.equal(final.tasks.find(x=>x.taskId===t.id).reportEveryDays,14);
  assert.equal((await snapshot(a.id)).status,"superseded");assert.equal((await snapshot(b.id)).status,"active");
  assert.deepEqual((await activeTasks(mid2)).map(x=>x.id).sort(),independent.map(x=>x.id).sort());
  expect(await request(`/api/tasks/${omitted.id}/frequency`,mate,freq,"PUT"),409,"TASK_INACTIVE");
  assert.ok((await tasksFor(mid)).some(x=>x.id===omitted.id));
  expect(await request(freqPath,mate,freq,"PUT"),403,"NOT_ASSIGNEE");
  pass("Rollback, double-submit, copy, task identity, progress, current frequency and milestone isolation");
  const direct=await mate.client.rpc("activate_week2_draft",rpcArgs);assert.ok(["42501","PGRST202"].includes(direct.error?.code),JSON.stringify(direct.error));
  console.log("ALL WEEK 2 ACTIVATION/FREQUENCY TESTS PASSED");
} finally {await cleanup();}
