// owner: C. Local DB only; no Next.js or LLM calls.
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

const fixtures = [];

async function insert(table, row, columns = "id") {
  return check(
    await admin.from(table).insert(row).select(columns).single()
  );
}

async function fixture(userId, label) {
  const { id: pid } = await insert("projects", {
    course: "HCI",
    team_name: "FK regression",
    title: `${tag}-${label}`,
    member_count: 2,
    final_deadline: "2099-01-01",
    created_by: userId,
  });

  projectIds.push(pid);
  const f = { pid };
  fixtures.push(f);

  const { id: mid } = await insert("members", {
    project_id: pid,
    user_id: userId,
    display_name: label,
    color: "#ef4444",
  });
  f.mid = mid;

  const { id: iid } = await insert("transcript_imports", {
    project_id: pid,
    title: "FK fixture",
    meeting_date: "2026-11-20",
    message_count: 1,
    status: "done",
    created_by: mid,
  });
  f.iid = iid;

  await insert("transcript_messages", {
    import_id: iid,
    idx: 0,
    speaker_raw: label,
    member_id: mid,
    text: "test evidence",
  }, "idx");

  await insert("speaker_aliases", {
    project_id: pid,
    alias: label,
    member_id: mid,
  }, "alias");

  const { id: did } = await insert("division_drafts", {
    project_id: pid,
    version: 1,
    source: "txt",
    import_id: iid,
    status: "active",
    created_by: mid,
  });
  f.did = did;

  await insert("division_confirmations", {
    draft_id: did,
    member_id: mid,
    result: "confirmed",
  }, "draft_id");

  const { id: tid } = await insert("tasks", {
    project_id: pid,
    draft_id: did,
    title: "FK fixture task",
    deadline: "2099-01-01",
    evidence: [0],
  });
  f.tid = tid;

  await insert("task_assignees", {
    task_id: tid,
    member_id: mid,
  }, "task_id");

  await insert("invites", {
    code: crypto.randomUUID(),
    project_id: pid,
    expires_at: "2099-01-01T00:00:00Z",
  }, "code");

  return f;
}

const related = (f) => [
  ["projects", "id", f.pid],
  ["members", "project_id", f.pid],
  ["invites", "project_id", f.pid],
  ["transcript_imports", "project_id", f.pid],
  ["transcript_messages", "import_id", f.iid],
  ["speaker_aliases", "project_id", f.pid],
  ["division_drafts", "project_id", f.pid],
  ["division_confirmations", "draft_id", f.did],
  ["tasks", "project_id", f.pid],
  ["task_assignees", "task_id", f.tid],
];

async function verify(f, expected) {
  for (const [table, col, val] of related(f)) {
    const r = await admin
      .from(table)
      .select("*", { count: "exact", head: true })
      .eq(col, val);

    check(r);

    assert.equal(
      r.count,
      expected,
      `${table}: expected ${expected} row(s)`
    );
  }
}

try {
  const { user } = await account("fk-delete");

  const target = await fixture(user.id, "target");
  const control = await fixture(user.id, "control");

  await verify(target, 1);
  await verify(control, 1);

  // Individual deletion must remain blocked.
  for (const [table, id] of [
    ["members", target.mid],
    ["division_drafts", target.did],
    ["transcript_imports", target.iid],
  ]) {
    const result = await admin
      .from(table)
      .delete()
      .eq("id", id);

    assert.equal(
      result.error?.code,
      "23503",
      `${table}: individual deletion must remain blocked`
    );

    await verify(target, 1);
  }

  pass(
    "Individual member/draft/import deletion preserves references"
  );

  // Delete the entire project.
  const removed = await admin
    .from("projects")
    .delete()
    .eq("id", target.pid)
    .select("id");

  assert.equal(
    removed.error,
    null,
    JSON.stringify(removed.error)
  );

  assert.deepEqual(removed.data, [{ id: target.pid }]);

  await verify(target, 0);

  pass("Project deletion removes all ten fixture tables");

  // The other project must remain unaffected.
  await verify(control, 1);

  pass("Other project unaffected");

} finally {
  if (!process.argv.includes("--keep")) {
    // Ordered fallback cleanup for the original schema.
    for (const f of fixtures) {
      for (const [table, col, val] of [
        ["tasks", "project_id", f.pid],
        ["division_drafts", "project_id", f.pid],
        ["transcript_imports", "project_id", f.pid],
        ["speaker_aliases", "project_id", f.pid],
      ]) {
        const r = await admin
          .from(table)
          .delete()
          .eq(col, val);

        if (r.error) {
          console.warn(
            `Cleanup ${table}: ${r.error.message}`
          );

          process.exitCode = 1;
        }
      }
    }
  }

  await cleanup();
}