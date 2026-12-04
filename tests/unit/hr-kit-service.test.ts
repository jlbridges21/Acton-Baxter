/**
 * Sam package kit (Operating Brief + Build Roadmap, 6 Nov 2026) on the in-memory store with
 * synthetic people only. Covers the approval loop with QA flags (BLOCK needs a logged override),
 * leadership facts, flag clearing authority, kit cases with deadline arithmetic, case actions,
 * WARN escalation, and COO-owned task-table versions.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { decideApproval } from "@/lib/agents/approvals";
import { agentDb, eq, selectOne } from "@/lib/agents/store";
import type { Requester } from "@/lib/agents/types";
import type { ActionRow } from "@/lib/ops/actions";
import { getInstanceDetail } from "@/lib/ops/engine";
import { getOpsAccess, listEntities, resetOpsOrgForTests, setDecision } from "@/lib/ops/org";
import * as reg from "@/lib/ops/registers";
import * as kit from "@/lib/hr-kit/service";
import { SEED_ONBOARDING_TASKS } from "@/lib/hr-kit/seed.generated";
import { getReportStore } from "@/lib/research/report-store";
import { ADMIN_ID, EMPLOYEE_ID, HR_ID, setupAgentTestEnv } from "./agents-test-helpers";

const CEO_ID = "00000000-0000-4000-8000-0000000000f1";
const COO_ID = "00000000-0000-4000-8000-0000000000f2";

const req = (id: string, role = "user"): Requester => ({
  userId: id,
  role,
  departmentId: null,
  label: "Tester",
  verifiedVia: "web_session",
});
const access = (id: string, role = "user") => getOpsAccess(req(id, role));

async function bootstrap() {
  const admin = await access(ADMIN_ID, "admin");
  await setDecision({
    key: "ceo_account",
    status: "confirmed",
    value: CEO_ID,
    access: admin,
    actorLabel: "Admin",
  });
  const ceo = await access(CEO_ID);
  await setDecision({
    key: "coo_account",
    status: "confirmed",
    value: COO_ID,
    access: ceo,
    actorLabel: "CEO",
  });
  await setDecision({
    key: "hr_admins",
    status: "confirmed",
    value: [HR_ID],
    access: ceo,
    actorLabel: "CEO",
  });
  return { hr: await access(HR_ID), ceo, coo: await access(COO_ID) };
}

async function person(hr: Awaited<ReturnType<typeof access>>) {
  const [entity] = await listEntities();
  return reg.savePerson({
    values: {
      full_name: "Taylor Test",
      personal_email: "taylor.test@example.com",
      entity_id: entity!.id,
      status: "pre_hire",
      start_date: "2026-11-02",
      profile_id: EMPLOYEE_ID,
      bamboohr_id: "42",
      test_record: true,
    },
    access: hr,
    actorLabel: "HR",
  });
}

const FACTS = {
  exempt: false,
  workCity: "San Jose",
  roles: ["field"],
  issuedEquipment: true,
  companyCard: false,
  stipend: "40" as const,
  benefitsEligible: true,
  headcount: null,
};

beforeEach(async () => {
  await setupAgentTestEnv();
  resetOpsOrgForTests();
  kit.resetKitForTests();
  const store = getReportStore();
  const now = new Date().toISOString();
  for (const [id, full_name] of [
    [CEO_ID, "Casey CEO"],
    [COO_ID, "Morgan COO"],
  ] as const)
    await store.ensureProfile({ id, full_name, role: "user", created_at: now, updated_at: now });
});

describe("seeds and QA state", () => {
  it("seeds version 1 (offboarding as a draft) and syncs flags", async () => {
    await bootstrap();
    const data = await kit.loadKitData();
    expect(data.onboarding).toHaveLength(45);
    expect(data.register.length).toBeGreaterThan(40);
    expect(data.offboardingActive).toBe(false);
    const { flags } = await kit.runQa({ today: "2026-12-02" });
    expect(flags.some((f) => f.key === "edition_match:G20:reverify" && f.level === "BLOCK")).toBe(
      true,
    );
    const rows = await kit.listFlags({ status: ["open"] });
    expect(rows.some((r) => r.key === "headcount_threshold:org:headcount")).toBe(true);
    // A second run raises nothing new.
    const again = await kit.runQa({ today: "2026-12-02" });
    expect(again.newBlocks).toHaveLength(0);
  });

  it("only leadership answers an ASK; the answer becomes a fact and the flag stops", async () => {
    const { hr, coo } = await bootstrap();
    await kit.runQa();
    const key = "headcount_threshold:org:headcount";
    await expect(
      kit.answerFlag({ key, answer: "30", access: hr, actorLabel: "HR" }),
    ).rejects.toThrow(/CEO or COO/);
    await kit.answerFlag({ key, answer: "30 employees", access: coo, actorLabel: "Morgan COO" });
    expect((await kit.loadFacts()).headcount.exact).toBe(30);
    const { flags } = await kit.runQa();
    expect(flags.some((f) => f.key === key && !f.cleared)).toBe(false);
  });

  it("HR can clear a WARN with a note; a BLOCK needs the CEO or COO", async () => {
    const { hr, ceo } = await bootstrap();
    await kit.runQa({ today: "2026-12-02" });
    await kit.clearFlag({
      key: "stale_date:A07",
      note: "COO confirmed the 2022 gas policy is current.",
      access: hr,
      actorLabel: "HR",
    });
    await expect(
      kit.clearFlag({
        key: "edition_match:G20:reverify",
        note: "Downloaded the 2027 San Jose notice.",
        access: hr,
        actorLabel: "HR",
      }),
    ).rejects.toThrow(/CEO or COO/);
    await kit.clearFlag({
      key: "edition_match:G20:reverify",
      note: "Downloaded the 2027 San Jose notice.",
      access: ceo,
      actorLabel: "CEO",
    });
    const { flags } = await kit.runQa({ today: "2026-12-02" });
    expect(flags.find((f) => f.key === "stale_date:A07")?.cleared?.by).toBe("HR");
    expect(flags.find((f) => f.key === "edition_match:G20:reverify")?.cleared).toBeTruthy();
  });

  it("three approved uses of a WARN document in 90 days escalate to the COO", async () => {
    await bootstrap();
    await kit.runQa();
    const flag = {
      key: "counsel_pending:A15",
      ruleId: "counsel_pending",
      level: "WARN" as const,
      subject: "Arbitration",
      message: "x",
      clearsWhen: "y",
    };
    for (const id of ["a1", "a2", "a3"])
      await kit.recordQaUse([flag], `00000000-0000-4000-8000-00000000000${id.slice(1)}`);
    const events = await agentDb().select<{ event: string }>("ops_qa_events", {
      filters: [eq("doc_id", "A15")],
    });
    expect(events.filter((e) => e.event === "escalated")).toHaveLength(1);
    const reports = await agentDb().select<{ kind: string }>("ops_kit_reports", {});
    expect(reports.some((r) => r.kind === "qa_register")).toBe(true);
  });
});

describe("kit cases", () => {
  it("a packet with a BLOCK can only start with a logged override, then deadlines escalate", async () => {
    const { hr, ceo } = await bootstrap();
    await expect(
      kit.startKitCase({
        phase: "onboarding",
        personId: "00000000-0000-4000-8000-000000000099",
        facts: FACTS,
        dates: { start_date: "2026-11-02" },
        mode: "test",
        reason: "x",
        access: hr,
        actorLabel: "HR",
      }),
    ).rejects.toThrow();
    await kit.requestKitTemplatePublish({ phase: "onboarding", access: ceo, actorLabel: "CEO" });
    const p = await person(hr);
    const preview = await kit.previewKitCase(
      { phase: "onboarding", personId: p.id, facts: FACTS, dates: { start_date: "2026-11-02" } },
      hr,
    );
    expect(preview.packet.included.some((d) => d.docId === "G20")).toBe(true);
    expect(preview.packet.included.find((d) => d.docId === "G04")?.needsFill).toBe(true);
    expect(preview.packet.excluded.some((d) => d.docId === "A07")).toBe(true); // no company card
    expect(preview.tasks.find((t) => t.id === "D10")?.applies).toBe(true); // field role
    expect(preview.tasks.find((t) => t.id === "P10")?.applies).toBe(false); // no card

    const started = await kit.startKitCase({
      phase: "onboarding",
      personId: p.id,
      facts: FACTS,
      dates: { start_date: "2026-11-02" },
      mode: "test",
      reason: "Synthetic test hire",
      access: hr,
      actorLabel: "HR",
    });
    const approvalId = started.instance.start_approval_id!;
    const approval = await selectOne<{ payload: { qa: { blocking: boolean } } }>(
      "ai_approval_requests",
      { filters: [eq("id", approvalId)] },
    );
    expect(approval!.payload.qa.blocking).toBe(true);
    await expect(
      decideApproval({ id: approvalId, decision: "approved", userId: CEO_ID, note: null }),
    ).rejects.toThrow(/BLOCK/);
    await decideApproval({
      id: approvalId,
      decision: "approved",
      userId: CEO_ID,
      note: null,
      override: { reason: "Test case: city notice is being replaced today." },
    });
    const overrides = await agentDb().select<{ event: string; actor_label: string }>(
      "ops_qa_events",
      { filters: [eq("event", "overridden")] },
    );
    expect(overrides.length).toBeGreaterThan(0);
    expect(overrides[0]!.actor_label).toBe("Casey CEO");
    expect((await getInstanceDetail(started.instance.id)).instance.status).toBe("active");

    // Day 9 after a 2 Nov start: I-9 Section 2 (3 business days) is past due → BLOCK.
    const evaluated = await kit.evaluateKitCase(started.case.id, "2026-11-10");
    const d01 = evaluated.evaluation.tasks!.find((t) => t.taskId === "D01")!;
    expect(d01.due).toBe("2026-11-05");
    expect(d01.blocked).toBe(true);
    expect(evaluated.evaluation.outdoorBlocked).toBe(true);
    const caseFlags = await kit.listFlags({ status: ["open"] });
    expect(
      caseFlags.some(
        (f) =>
          f.key === `deadline_arithmetic:case:D01@${started.case.reference}` && f.level === "BLOCK",
      ),
    ).toBe(true);
    const reminders = await agentDb().select<{ ref_type: string; threshold: string }>(
      "ops_reminders",
      { filters: [eq("ref_type", "kit_case")] },
    );
    expect(reminders.some((r) => r.threshold.startsWith("D01:BLOCK"))).toBe(true);
  });

  it("case actions are approval-bound and refuse to run without their inputs", async () => {
    const { hr, ceo } = await bootstrap();
    await kit.requestKitTemplatePublish({ phase: "onboarding", access: ceo, actorLabel: "CEO" });
    const p = await person(hr);
    const facts = { ...FACTS, workCity: "Campbell" };
    const started = await kit.startKitCase({
      phase: "onboarding",
      personId: p.id,
      facts,
      dates: { start_date: "2030-01-15" },
      mode: "test",
      reason: "Synthetic",
      access: hr,
      actorLabel: "HR",
    });
    const approval = await selectOne<{ payload: { qa: { blocking: boolean } } }>(
      "ai_approval_requests",
      { filters: [eq("id", started.instance.start_approval_id!)] },
    );
    await decideApproval({
      id: started.instance.start_approval_id!,
      decision: "approved",
      userId: CEO_ID,
      note: null,
      override: approval!.payload.qa.blocking
        ? { reason: "Synthetic test hire with templates." }
        : null,
    });
    await expect(
      kit.proposeCaseAction({
        caseId: started.case.id,
        taskId: "P06",
        values: {},
        access: hr,
        actorLabel: "HR",
      }),
    ).rejects.toThrow(/arrivalTime/);
    const a = await kit.proposeCaseAction({
      caseId: started.case.id,
      taskId: "P06",
      values: {
        arrivalTime: "9:00 AM",
        address: "1257 Dell Ave, Campbell",
        parking: "Lot behind the office",
        dressCode: "Work casual",
      },
      access: hr,
      actorLabel: "HR",
    });
    const row = await selectOne<ActionRow>("ops_actions", { filters: [eq("id", a.id)] });
    expect(row!.status).toBe("pending_approval");
    expect(String(row!.payload.body)).toMatch(/List A, or one from List B and one from List C/);
    await expect(
      kit.proposeCaseAction({
        caseId: started.case.id,
        taskId: "P07",
        values: {},
        access: hr,
        actorLabel: "HR",
      }),
    ).rejects.toThrow(/Prepare the Wage Theft notice/);
    await expect(
      kit.proposeCaseAction({
        caseId: started.case.id,
        taskId: "D01",
        values: {},
        access: hr,
        actorLabel: "HR",
      }),
    ).rejects.toThrow(/tracked only/);
  });

  it("offboarding waits until the COO activates the draft task table", async () => {
    const { hr } = await bootstrap();
    const p = await person(hr);
    await expect(
      kit.startKitCase({
        phase: "offboarding",
        personId: p.id,
        facts: FACTS,
        dates: { last_day: "2030-02-01", notice_date: "2030-01-20" },
        separationType: "resignation_with_notice",
        mode: "test",
        reason: "Synthetic",
        access: hr,
        actorLabel: "HR",
      }),
    ).rejects.toThrow(/still a draft/);
  });
});

describe("task-table versions", () => {
  it("a revised CSV becomes active only after a CEO/COO approval, and the workflow follows", async () => {
    const { hr, ceo } = await bootstrap();
    await kit.loadKitData();
    const revised = `${SEED_ONBOARDING_TASKS.trimEnd()}\r\nM09,Day 90,Synthetic extra task,HR,BambooHR,BHR task,M08,No,Task ticked,Day 90,Tracks\r\n`;
    await expect(
      kit.uploadKitVersion({
        kind: "onboarding_tasks",
        content: "task_id,phase\nX1,Bad",
        note: "",
        access: hr,
        actorLabel: "HR",
      }),
    ).rejects.toThrow(/missing columns/);
    const v = await kit.uploadKitVersion({
      kind: "onboarding_tasks",
      content: revised,
      note: "Adds M09",
      access: hr,
      actorLabel: "HR",
    });
    expect(v.status).toBe("draft");
    expect((await kit.loadKitData()).onboarding).toHaveLength(45);
    const action = await kit.requestKitVersionActivation({
      versionId: v.id,
      access: hr,
      actorLabel: "HR",
    });
    await decideApproval({
      id: action.approval_request_id!,
      decision: "approved",
      userId: CEO_ID,
      note: null,
    });
    const data = await kit.loadKitData();
    expect(data.onboarding).toHaveLength(46);
    expect(data.versions.onboarding_tasks.version).toBe(2);
    const tpl = await kit.syncKitTemplate("onboarding");
    expect(tpl.published).toBe(true);
    void ceo;
  });
});
