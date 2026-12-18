// Local-only, never contacts a real email provider.
import assert from "node:assert/strict";
import { admin, check, cleanup, expect, pass, request } from "./helpers/local-auth.mjs";
import { fixture, acquire, open, task, save, submit, activeTasks } from "./helpers/week2-division.mjs";
try {
  const f = await fixture();
  const { owner, mate, outsider, pid, oid, aid, mid } = f;
  let token = await acquire(f, owner), draft = await open(f, owner, token);
  draft = await save(draft, owner, token, [task("Problem", oid), task("Other", aid), task("Help", oid)]);
  expect(await submit(draft, owner, token), 200);
  const tasks = await activeTasks(mid);
  const t = tasks.find(x => x.title === "Problem"), h = tasks.find(x => x.title === "Help");
  const path = `/api/projects/${pid}/contributions`;
  const read = actor => request(path, actor, undefined, "GET");
  const entries = async () => check(await admin.from("contributions").select("*").eq("project_id", pid));
  expect(await read(null), 401, "UNAUTHENTICATED");
  expect(await read(outsider), 403, "NOT_MEMBER");
  assert.equal((await entries()).length, 0);
  // Exercise the existing real help API, not a fake contribution insert.
  const help = await request(`/api/tasks/${h.id}/help-requests`, owner, { content: "Need help" });
  expect(help, 200);
  const invite = check(await admin.from("help_requests").select("id").eq("group_id", help.data.request.id).eq("recipient_id", aid).single());
  expect(await request(`/api/help-requests/${invite.id}/respond`, mate, { action: "accept" }), 200);
  expect(await request(`/api/help-requests/${invite.id}/respond`, mate, { action: "accept" }), 200);
  const helped = (await entries()).filter(x => x.task_id === h.id);
  assert.equal(helped.length, 1); assert.equal(helped[0].kind, "help"); assert.equal(helped[0].member_id, aid);
  // Use service role to insert reports (the normal report transaction also fires this trigger).
  for (const progress of [50, 100, 100]) {
    check(await admin.from("checkins").insert({ project_id: pid, task_id: h.id, member_id: oid, progress, kind: "free", note: "Fixture report" }));
  }
  const owners = (await entries()).filter(x => x.task_id === h.id && x.kind === "owner");
  assert.deepEqual(owners.map(x => x.member_id).sort(), [oid, aid].sort());
  const overview = await read(owner); expect(overview, 200);
  // 12/19：只算排定的例行回報期次（自由回報不算）；期末討論開始前只看得到自己的
  const mine = overview.data.members.find(m => m.memberId === oid);
  assert.equal(mine.reportCount, 0); assert.deepEqual(mine.reports, { done: 0, due: 0 }); assert.deepEqual(mine.reviews, { done: 0, due: 0 });
  assert.equal(overview.data.members.find(m => m.memberId === aid).reports, null);
  assert.equal(overview.data.members.find(m => m.memberId === aid).reviews, null);
  assert.equal(overview.data.members.find(m => m.memberId === aid).contributions.length, 2);
  assert.ok(!JSON.stringify(overview.data).includes("reviewer_id"));
  assert.ok((await outsider.client.rpc("week3_contribution_counts", { p_project_id: pid })).error);
  pass("Authorization, acceptance contribution, completion and deduplication, member counts");

  const createRed = async (hours = 1) => check(await admin.from("events").insert({
    project_id: pid, task_id: t.id, reason: "missed", source_key: crypto.randomUUID(), involved_member_ids: [oid],
    started_at: new Date(Date.now()-(hours+25)*3600000).toISOString(), red_at: new Date(Date.now()-hours*3600000).toISOString(),
  }).select("*").single());
  const red = await createRed();
  check(await admin.rpc("publish_week3_proposals", { p_event_id: red.id, p_expected_version: 0, p_proposals: [{ id:"a" },{ id:"b" },{ id:"c" }] }));
  const vote = actor => request(`/api/projects/${pid}/events/${red.id}`, actor, { action:"vote_proposal", choice:"a", version:1 });
  expect(await vote(owner),200); expect(await vote(mate),200);
  token = await acquire(f,owner); draft = await open(f,owner,token);
  draft = await save(draft,owner,token,[...draft.tasks.map(x => x.taskId === t.id ? {...x,assignees:[{memberId:aid,part:"remaining"}]} : x),task("Split",aid)]);
  check(await admin.rpc("link_week3_event_draft", { p_event_id:red.id,p_expected_version:1,p_proposal_id:"a",p_draft_id:draft.id }));
  assert.equal((await entries()).filter(x=>x.kind==="takeover").length,0);
  expect(await submit(draft,owner,token),200);
  const takeovers=(await entries()).filter(x=>x.kind==="takeover" && x.event_id===red.id);
  assert.equal(takeovers.length,2); assert.ok(takeovers.every(x=>x.member_id===aid));
  assert.ok(takeovers.some(x=>x.task_id===t.id));
  assert.ok(takeovers.some(x=>x.task_id!==t.id));
  pass("Takeover records only after draft activation, including split tasks");

  // 12/13：測試專題也真的寄信（沒有模擬模式），一樣要有助教信箱、寄件人與網址。SQL 只測 lease/retry 流程，不打外部服務。
  const fresh=await createRed(1), expired=await createRed(25);
  const unconfigured = await admin.rpc("claim_week3_ta_email", { p_event_id:expired.id,p_sender:"",p_site_url:"http://localhost:3000" }).then(check);
  const claim = event => admin.rpc("claim_week3_ta_email", { p_event_id:event.id,p_sender:"G4 <noreply@example.com>",p_site_url:"https://g4.example" }).then(check);
  const finish = (event, leaseToken, success) => admin.rpc("finish_week3_ta_email", {p_event_id:event.id,p_lease_token:leaseToken,p_success:success,p_provider_id:success?`simulated:${event.id}`:"",p_error:success?"":"TEST_FAILURE"}).then(check);
  assert.equal(unconfigured.outcome,"not_configured");
  check(await admin.from("projects").update({ is_test:true, ta_emails:[] }).eq("id",pid));
  assert.equal((await claim(expired)).outcome,"not_configured","測試專題沒有助教信箱也不寄");
  check(await admin.from("projects").update({ ta_emails:["ta@example.com"] }).eq("id",pid));
  assert.equal((await claim(fresh)).outcome,"not_due");
  assert.equal((await claim(red)).outcome,"not_due");
  const results=await Promise.all([claim(expired),claim(expired)]);
  assert.deepEqual(results.map(x=>x.outcome).sort(),["busy","claimed"]);
  const job=results.find(x=>x.outcome==="claimed"); assert.equal(job.simulated,false);
  assert.deepEqual(job.payload.to,["ta@example.com"]); assert.equal(job.payload.subject,"[G4] 專題協調事件通知（測試專題）");
  assert.equal(await finish(expired,crypto.randomUUID(),true),false);
  assert.equal(await finish(expired,job.leaseToken,false),true);
  const row=async()=>check(await admin.from("events").select("emailed_at").eq("id",expired.id).single());
  assert.equal((await row()).emailed_at,null);
  const notices = async () => check(await admin.from("notifications").select("member_id,kind,title").eq("project_id",pid).eq("dedupe_key",`event_emailed:${expired.id}`));
  assert.equal((await notices()).length,0,"failed email must not announce success");
  assert.equal((await claim(expired)).outcome,"retry_later");
  check(await admin.from("week3_ta_email_jobs").update({next_attempt_at:new Date(Date.now()-1000).toISOString()}).eq("event_id",expired.id));
  const retry=await claim(expired); assert.equal(retry.outcome,"claimed"); assert.deepEqual(retry.payload,job.payload);
  assert.equal(await finish(expired,retry.leaseToken,true),true);
  assert.ok((await row()).emailed_at);
  const members = check(await admin.from("members").select("id").eq("project_id",pid));
  assert.equal((await notices()).length,members.length,"success notifies each member in the same transaction");
  assert.ok((await notices()).every(n=>n.kind==="event_emailed" && n.title.includes("已寄信通知助教")));
  assert.equal(await finish(expired,retry.leaseToken,true),false);
  assert.equal((await notices()).length,members.length,"no duplicate notices");
  assert.equal((await claim(expired)).outcome,"already_sent");
  assert.ok((await owner.client.from("week3_ta_email_jobs").select("*")).error);
  assert.ok((await owner.client.rpc("claim_week3_ta_email",{p_event_id:expired.id,p_sender:"x",p_site_url:"https://x"})).error);
  const stale=await createRed(25); const staleJob=await claim(stale);
  assert.equal(await finish(stale,staleJob.leaseToken,false),true);
  check(await admin.from("week3_ta_email_jobs").update({first_attempt_at:new Date(Date.now()-24*3600000).toISOString(),next_attempt_at:new Date(Date.now()-1000).toISOString()}).eq("event_id",stale.id));
  assert.equal((await claim(stale)).outcome,"manual_review");
  pass("No early send, single lease, failure/retry, frozen payload, dedupe, private outbox, retry cutoff");
  console.log("ALL WEEK 3 CONTRIBUTION AND EMAIL TESTS PASSED");
} finally { await cleanup(); }
