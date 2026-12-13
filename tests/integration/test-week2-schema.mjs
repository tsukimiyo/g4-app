
 // owner: C. Local-only schema regression; no Next.js or LLM required.
import assert from "node:assert/strict";
import {
  admin,
  account,
  check,
  cleanup,
  pass,
  projectIds,
  tag,
} from "./helpers/local-auth.mjs";

async function insert(table, values, columns = "*") {
  return check(
    await admin.from(table).insert(values).select(columns).single()
  );
}

async function denied(result, code) {
  assert.equal(result.error?.code, code, JSON.stringify(result.error));
}

async function rows(client, table, column, value, expected) {
  const result = await client
    .from(table)
    .select("*", { count: "exact", head: true })
    .eq(column, value);

  check(result);

  assert.equal(
    result.count,
    expected,
    `${table}: ${column}=${value}`
  );
}

async function project(actor, label) {
  const p = await insert("projects", {
    course: "HCI",
    team_name: "W2 schema",
    title: `${tag}-${label}`,
    member_count: 2,
    final_deadline: "2099-12-31",
    created_by: actor.user.id,
  });

  projectIds.push(p.id);
  return p;
}

async function member(p, actor, label) {
  return insert("members", {
    project_id: p.id,
    user_id: actor.user.id,
    display_name: label,
    color: "#ef4444",
  });
}

const milestone = (p, m, name) => ({
  project_id: p.id,
  created_by: m.id,
  name,
  start_date: "2099-01-01",
  end_date: "2099-02-01",
});

const draft = (
  p, m, ms, version, status = "draft", importId = null
) => ({
  project_id: p.id,
  created_by: m.id,
  milestone_id: ms.id,
  version,
  source: importId ? "txt" : "manual",
  status,
  import_id: importId,
});

const transcript = (p, m, ms) => ({
  project_id: p.id,
  created_by: m.id,
  milestone_id: ms.id,
  title: "fixture",
  message_count: 1,
  status: "mapped",
  meeting_date: "2099-01-01",
});

const task = (p, ms, d) => ({
  project_id: p.id,
  milestone_id: ms.id,
  draft_id: d.id,
  title: "fixture",
  deadline: "2099-01-15",
});

try {
  const a = await account("a");
  const b = await account("b");
  const c = await account("outsider");

  const p = await project(a, "target");
  const q = await project(c, "control");

  const ma = await member(p, a, "A");
  const mb = await member(p, b, "B");
  const mc = await member(q, c, "C");

  for (const [actor, name] of [
    [a, "A"],
    [b, "B"],
    [c, "C"],
  ]) {
    await insert("profiles", {
      user_id: actor.user.id,
      display_name: name,
      avatar_color: "#ef4444",
    });
  }

  // Test 1: Milestone constraints

  const m1 = await insert(
    "milestones", milestone(p, ma, "first")
  );

  const m2 = await insert(
    "milestones", milestone(p, mb, "second")
  );

  const m3 = await insert(
    "milestones", milestone(q, mc, "control")
  );

  await denied(
    await admin.from("milestones").insert({
      ...milestone(p, ma, "bad dates"),
      start_date: "2099-03-01",
    }),
    "23514"
  );

  await denied(
    await admin
      .from("milestones")
      .insert(milestone(p, mc, "bad creator")),
    "23503"
  );

  pass("Milestone date and creator/project constraints");

  // Test 2: Draft constraints

  const i1 = await insert(
    "transcript_imports", transcript(p, ma, m1)
  );

  await insert("transcript_messages", {
    import_id: i1.id,
    idx: 0,
    speaker_raw: "A",
    member_id: ma.id,
    text: "fixture",
  });

  const d1 = await insert(
    "division_drafts",
    draft(p, ma, m1, 1, "active", i1.id)
  );

  const d2 = await insert(
    "division_drafts",
    draft(p, mb, m1, 2)
  );

  const d3 = await insert(
    "division_drafts",
    draft(p, mb, m2, 3, "active")
  );

  await insert(
    "division_drafts",
    draft(p, mb, m2, 4)
  );

  await denied(
    await admin
      .from("division_drafts")
      .insert(draft(p, ma, m1, 5)),
    "23505"
  );

  await denied(
    await admin
      .from("division_drafts")
      .insert(draft(p, ma, m1, 5, "pending")),
    "23505"
  );

  await denied(
    await admin
      .from("division_drafts")
      .insert(draft(p, ma, m1, 5, "active")),
    "23505"
  );

  await denied(
    await admin
      .from("division_drafts")
      .insert(draft(p, ma, m3, 5)),
    "23503"
  );

  await denied(
    await admin
      .from("division_drafts")
      .update({ import_id: i1.id })
      .eq("id", d3.id),
    "23503"
  );

  await denied(
    await admin
      .from("transcript_imports")
      .insert(transcript(p, ma, m3)),
    "23503"
  );

  pass(
    "One active/open draft per milestone; cross-project and cross-import checks"
  );

  // Test 3: Task consistency

  const t1 = await insert("tasks", task(p, m1, d1));
  const t2 = await insert("tasks", task(p, m2, d3));

  // 12/13：沒給頻率的新任務會先套用建議頻率（migration week3_demo_fixes）
  assert.ok(
    [1, 3, 7].includes(t1.report_every_days),
    "New tasks get the suggested frequency"
  );

  await insert("task_assignees", {
    task_id: t1.id,
    member_id: ma.id,
  });

  await denied(
    await admin
      .from("tasks")
      .insert(task(p, m1, d3)),
    "23503"
  );

  await denied(
    await admin
      .from("tasks")
      .insert(task(p, m3, d1)),
    "23503"
  );

  pass("Task/draft milestone consistency and unset frequency");

  // Test 4: Editing lock constraints

  const lock = await insert("milestone_locks", {
    milestone_id: m1.id,
    project_id: p.id,
    locked_by: ma.id,
  });

  await insert("milestone_lock_tokens", {
    milestone_id: m1.id,
  });

  assert.ok(
    Date.parse(lock.expires_at) >
    Date.parse(lock.updated_at)
  );

  await denied(
    await admin.from("milestone_locks").insert({
      milestone_id: m1.id,
      project_id: p.id,
      locked_by: mb.id,
    }),
    "23505"
  );

  await denied(
    await admin.from("milestone_locks").insert({
      milestone_id: m2.id,
      project_id: p.id,
      locked_by: mc.id,
    }),
    "23503"
  );

  pass("One lock per milestone; cross-project lock denied");

  // Test 5: RLS and permissions

  await rows(a.client, "milestones", "id", m1.id, 1);
  await rows(b.client, "milestones", "id", m1.id, 1);
  await rows(c.client, "milestones", "id", m1.id, 0);

  await rows(
    b.client, "milestone_locks", "milestone_id", m1.id, 1
  );

  await rows(
    c.client, "milestone_locks", "milestone_id", m1.id, 0
  );

  await rows(
    a.client, "profiles", "user_id", a.user.id, 1
  );

  await rows(
    b.client, "profiles", "user_id", a.user.id, 1
  );

  await rows(
    c.client, "profiles", "user_id", a.user.id, 0
  );

  await denied(
    await a.client
      .from("milestone_lock_tokens")
      .select("*"),
    "42501"
  );

  await denied(
    await a.client
      .from("milestones")
      .insert(milestone(p, ma, "direct write")),
    "42501"
  );

  await denied(
    await a.client
      .from("profiles")
      .update({ display_name: "direct write" })
      .eq("user_id", a.user.id),
    "42501"
  );

  pass(
    "RLS teammate reads; outsider and private token denied; no client writes"
  );

  // Test 6: Milestone cascade deletion

  check(
    await admin
      .from("milestones")
      .delete()
      .eq("id", m1.id)
  );

  for (const [table, column, val] of [
    ["milestones", "id", m1.id],
    ["transcript_imports", "id", i1.id],
    ["transcript_messages", "import_id", i1.id],
    ["division_drafts", "id", d1.id],
    ["division_drafts", "id", d2.id],
    ["tasks", "id", t1.id],
    ["task_assignees", "task_id", t1.id],
    ["milestone_locks", "milestone_id", m1.id],
    ["milestone_lock_tokens", "milestone_id", m1.id],
  ]) {
    await rows(admin, table, column, val, 0);
  }

  await rows(admin, "milestones", "id", m2.id, 1);
  await rows(admin, "tasks", "id", t2.id, 1);

  pass("Milestone cascade deletes only its own records");

  // Test 7: Project cascade deletion

  check(
    await admin
      .from("projects")
      .delete()
      .eq("id", p.id)
  );

  await rows(admin, "milestones", "id", m2.id, 0);
  await rows(admin, "tasks", "id", t2.id, 0);
  await rows(admin, "milestones", "id", m3.id, 1);
  await rows(admin, "profiles", "user_id", a.user.id, 1);

  pass(
    "Project cascade preserves other projects and global profiles"
  );

} finally {
  await cleanup();
}
