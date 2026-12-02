import assert from "node:assert/strict";
import { admin, check, pass, request, expect, cleanup } from "./helpers/local-auth.mjs";
import { fixture, openPath, lockPath, acquire, open, task, patch, save, submit, snapshot, tasksFor } from "./helpers/week2-division.mjs";
try {
  const f=await fixture(); const {owner,mate,outsider,mid,pid,oid,aid}=f;
  const body={milestoneId:mid,lockToken:crypto.randomUUID()};
  expect(await request(openPath(f),null,body),401,"UNAUTHENTICATED");
  expect(await request(openPath(f),outsider,body),403,"NOT_MEMBER");
  expect(await request(openPath(f),mate,body),409,"EDIT_LOCK_LOST");
  // Legacy endpoint must not create a project-level draft once milestones exist.
  expect(await request(openPath(f),owner),409,"MILESTONE_REQUIRED");
  const token=await acquire(f,mate);
  const drafts=await Promise.all([open(f,mate,token),open(f,mate,token)]);
  let draft=drafts[0]; assert.equal(drafts[1].id,draft.id);
  assert.equal(draft.milestoneId,mid);assert.deepEqual(draft.tasks,[]);
  assert.equal(check(await admin.from("division_drafts").select("id").eq("milestone_id",mid).eq("status","draft")).length,1);
  expect(await request(openPath(f),owner,{milestoneId:mid,lockToken:token}),409,"EDIT_LOCK_LOST");
  pass("Member can open; concurrent open resumes one draft; legacy and foreign token rejected");
  const good=[task("First",oid),task("Second",aid)];
  expect(await patch(draft,outsider,token,good),403,"NOT_MEMBER");
  expect(await patch(draft,owner,token,good),409,"EDIT_LOCK_LOST");
  const incomplete=await patch(draft,mate,token,[task("Unassigned",null,{deadline:"2098-12-31"})]);
  expect(incomplete,200);assert.ok(incomplete.data.warnings.some(w=>w.code==="DEADLINE_BEFORE_MILESTONE"));
  draft=incomplete.data.draft;
  expect(await submit(draft,mate,token),409,"DRAFT_HAS_WARNINGS");
  for(const bad of [[task("foreign",crypto.randomUUID())],[good[0],{...good[1],key:good[0].key}],[{...good[0],taskId:crypto.randomUUID()}]])
    expect(await patch(draft,mate,token,bad),400,"VALIDATION_FAILED");
  const stale=draft;draft=await save(draft,mate,token,good);
  expect(await patch(stale,mate,token,good),409,"DRAFT_CHANGED");
  expect(await submit(stale,mate,token),409,"DRAFT_CHANGED");
  pass("Warnings, integrity, unauthorized edits and stale revisions rejected");
  // Simulate expiry and replacement without waiting two minutes.
  const now=Date.now();
  check(await admin.from("milestone_locks").update({updated_at:new Date(now-180000).toISOString(),expires_at:new Date(now-60000).toISOString()}).eq("milestone_id",mid));
  const token2=await acquire(f,owner);assert.notEqual(token2,token);
  assert.equal((await open(f,owner,token2)).id,draft.id);
  expect(await patch(draft,mate,token,good),409,"EDIT_LOCK_LOST");
  expect(await submit(draft,mate,token),409,"EDIT_LOCK_LOST");
  const result=await submit(draft,owner,token2);expect(result,200);
  assert.deepEqual(result.data,{status:"active",draftId:draft.id,milestoneId:mid,taskCount:2});
  assert.equal((await snapshot(draft.id)).status,"active");
  assert.equal((await tasksFor(mid)).length,2);
  assert.equal(check(await admin.from("division_confirmations").select("draft_id").eq("draft_id",draft.id)).length,0);
  assert.equal(check(await admin.from("milestone_locks").select("milestone_id").eq("milestone_id",mid)).length,0);
  expect(await request(`/api/drafts/${draft.id}/confirm`,mate,{result:"confirmed"}),410,"CONFIRM_REMOVED");
  pass("Expired token rejected; another member takes over; submit activates without confirmation and releases lock");
  const rpc=await mate.client.rpc("open_week2_draft",{p_project_id:pid,p_milestone_id:mid,p_member_id:aid,p_lock_token:token2});
  assert.ok(["42501","PGRST202"].includes(rpc.error?.code),JSON.stringify(rpc.error));
  const release=await request(lockPath(f),owner,{lockToken:token2},"DELETE");expect(release,200);
  console.log("ALL WEEK 2 DRAFT TESTS PASSED");
} finally { await cleanup(); }
