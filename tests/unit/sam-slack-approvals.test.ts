/**
 * Sam leadership approvals in Slack: posting, idempotency, CEO/COO-only decisions,
 * the override modal for QA BLOCKs, and message refresh after a decision.
 * Slack, identity, roles and the decision itself are mocked; approvals live in the memory store.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const slack = vi.hoisted(() => ({
  postSlackMessage: vi.fn(),
  postEphemeralSlackMessage: vi.fn(),
  openSlackModal: vi.fn(),
  resolveIdentity: vi.fn(),
  decideApproval: vi.fn(),
}));

vi.mock("@/lib/slack/client", () => ({
  postSlackMessage: slack.postSlackMessage,
  postEphemeralSlackMessage: slack.postEphemeralSlackMessage,
}));
vi.mock("@/lib/slack/provisioning", () => ({ openSlackModal: slack.openSlackModal }));
vi.mock("@/lib/slack/identity", () => ({
  resolveBaxterUserForSlackIdentity: slack.resolveIdentity,
}));
vi.mock("@/lib/ops/org", () => ({
  getOpsRoles: async () => ({ ceo: CEO_ID, coo: COO_ID, hrAdmins: [] }),
}));
vi.mock("@/lib/agents/approvals", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/agents/approvals")>();
  return { ...actual, decideApproval: slack.decideApproval };
});

import { createApproval, getApproval } from "@/lib/agents/approvals";
import { agentDb, eq } from "@/lib/agents/store";
import { resetEnvCacheForTests } from "@/lib/env";
import type { SlackInteractionPayload } from "@/lib/slack/interaction-payload";
import {
  handleSlackApprovalAction,
  ONLY_LEADERSHIP_MESSAGE,
  postApprovalToLeadership,
  SAM_APPROVAL_APPROVE_ACTION,
  SAM_APPROVAL_OVERRIDE_CALLBACK,
} from "@/lib/ops/slack-approvals";
import { getReportStore } from "@/lib/research/report-store";
import { setupAgentTestEnv } from "./agents-test-helpers";

const CEO_ID = "00000000-0000-4000-8000-0000000000b1";
const COO_ID = "00000000-0000-4000-8000-0000000000b2";
const OTHER_ID = "00000000-0000-4000-8000-0000000000e1";
const CHANNEL = "C0LEADERS";

type FetchCall = { url: string; body: Record<string, unknown> };
let fetchCalls: FetchCall[] = [];

async function makeApproval(opts: { blocking?: boolean } = {}) {
  return createApproval({
    taskId: null,
    agentId: "sam-agent",
    actionType: "ops.send_email",
    title: "Send offer letter to Jordan Example",
    summary: "Offer letter email",
    payload: {
      opsActionId: "action-1",
      actionLabel: "Send email",
      target: "Jordan Example <jordan@example.com>",
      effect: "Jordan receives the offer letter.",
      evidence: ["Signed requisition #12", "Comp band approved"],
      dataChanges: [{ field: "status", from: "candidate", to: "offered" }],
      preview: { subject: "Offer" },
      mode: "test",
      requestedBy: "Harper HR",
      risk: "medium",
      qa: {
        flags: opts.blocking
          ? [
              {
                key: "k1",
                ruleId: "pay_transparency",
                level: "BLOCK",
                subject: "Pay range",
                message: "Pay range missing from offer.",
                clearsWhen: "Range added",
              },
            ]
          : [],
        blocking: Boolean(opts.blocking),
      },
    },
    requestedForUserId: null,
  });
}

function click(
  approvalId: string,
  actionId = SAM_APPROVAL_APPROVE_ACTION,
): SlackInteractionPayload {
  return {
    type: "block_actions",
    user: { id: "U_SLACK" },
    team: { id: "T1" },
    trigger_id: "trigger-1",
    channel: { id: CHANNEL },
    actions: [{ action_id: actionId, value: approvalId }],
  };
}

function asUser(userId: string) {
  slack.resolveIdentity.mockResolvedValue({
    userId,
    displayName: "Casey CEO",
    matchedVia: "slack_user_mapping",
  });
}

/** Fake decision: mark the row decided in the memory store (the real one is covered elsewhere). */
function installFakeDecision() {
  slack.decideApproval.mockImplementation(
    async (input: { id: string; decision: string; userId: string; note: string | null }) => {
      await agentDb().update("ai_approval_requests", [eq("id", input.id)], {
        status: input.decision,
        decided_by: input.userId,
        decided_at: new Date().toISOString(),
        decision_note: input.note,
      });
      return getApproval(input.id);
    },
  );
}

beforeEach(async () => {
  await setupAgentTestEnv();
  process.env.ENABLE_SLACK_INTEGRATION = "true";
  process.env.SLACK_BOT_TOKEN = "xoxb-test";
  process.env.SAM_LEADERSHIP_SLACK_CHANNEL = CHANNEL;
  resetEnvCacheForTests();
  const now = new Date().toISOString();
  await getReportStore().ensureProfile({
    id: CEO_ID,
    full_name: "Casey CEO",
    role: "user",
    created_at: now,
    updated_at: now,
  });
  for (const fn of Object.values(slack)) fn.mockReset();
  slack.postSlackMessage.mockResolvedValue({ ok: true, ts: "1700000000.000100" });
  slack.postEphemeralSlackMessage.mockResolvedValue({ ok: true });
  slack.openSlackModal.mockResolvedValue(undefined);
  installFakeDecision();
  fetchCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      fetchCalls.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SAM_LEADERSHIP_SLACK_CHANNEL;
});

describe("postApprovalToLeadership", () => {
  it("does not post when no leadership channel is configured", async () => {
    delete process.env.SAM_LEADERSHIP_SLACK_CHANNEL;
    const approval = await makeApproval();
    const result = await postApprovalToLeadership(approval.id);
    expect(result.posted).toBe(false);
    expect(result.reason).toMatch(/SAM_LEADERSHIP_SLACK_CHANNEL/);
    expect(slack.postSlackMessage).not.toHaveBeenCalled();
  });

  it("posts once with buttons and stores channel + ts, then is idempotent", async () => {
    const approval = await makeApproval({ blocking: true });
    expect(await postApprovalToLeadership(approval.id)).toEqual({ posted: true });
    expect(await postApprovalToLeadership(approval.id)).toMatchObject({ posted: false });
    expect(slack.postSlackMessage).toHaveBeenCalledTimes(1);

    const sent = slack.postSlackMessage.mock.calls[0]![0] as { channel: string; blocks: unknown[] };
    expect(sent.channel).toBe(CHANNEL);
    const json = JSON.stringify(sent.blocks);
    expect(json).toContain("BLOCK — approving is an override");
    expect(json).toContain("Pay range missing from offer.");
    expect(json).toContain("sam_approval_approve");
    expect(json).toContain("sam_approval_reject");
    expect(json).toContain("https://baxter.example.com/ai/operations?tab=approvals");

    const stored = await getApproval(approval.id);
    expect(stored!.payload.slack).toEqual({ channel: CHANNEL, ts: "1700000000.000100" });
    // Other payload keys are untouched.
    expect(stored!.payload.actionLabel).toBe("Send email");
    expect((stored!.payload.qa as { blocking: boolean }).blocking).toBe(true);
  });

  it("ignores non-Sam approvals", async () => {
    const other = await createApproval({
      taskId: null,
      agentId: "x",
      actionType: "employee_communication",
      title: "Draft",
      summary: "",
      payload: {},
      requestedForUserId: null,
    });
    expect((await postApprovalToLeadership(other.id)).posted).toBe(false);
    expect(slack.postSlackMessage).not.toHaveBeenCalled();
  });
});

describe("handleSlackApprovalAction", () => {
  it("rejects clicks from anyone but the CEO/COO and changes nothing", async () => {
    const approval = await makeApproval();
    await postApprovalToLeadership(approval.id);
    asUser(OTHER_ID);
    await handleSlackApprovalAction(click(approval.id));
    expect(slack.decideApproval).not.toHaveBeenCalled();
    expect(slack.openSlackModal).not.toHaveBeenCalled();
    expect(slack.postEphemeralSlackMessage).toHaveBeenCalledWith(
      expect.objectContaining({ channel: CHANNEL, user: "U_SLACK", text: ONLY_LEADERSHIP_MESSAGE }),
    );
    expect((await getApproval(approval.id))!.status).toBe("pending");
  });

  it("rejects clicks from unmapped Slack users", async () => {
    const approval = await makeApproval();
    slack.resolveIdentity.mockResolvedValue(null);
    await handleSlackApprovalAction(click(approval.id));
    expect(slack.decideApproval).not.toHaveBeenCalled();
    expect(slack.postEphemeralSlackMessage).toHaveBeenCalled();
  });

  it("blocking approve opens an override modal and requires a reason", async () => {
    const approval = await makeApproval({ blocking: true });
    await postApprovalToLeadership(approval.id);
    asUser(CEO_ID);
    await handleSlackApprovalAction(click(approval.id));
    expect(slack.decideApproval).not.toHaveBeenCalled();
    expect(slack.openSlackModal).toHaveBeenCalledTimes(1);
    const view = slack.openSlackModal.mock.calls[0]![0].view as {
      callback_id: string;
      private_metadata: string;
    };
    expect(view.callback_id).toBe(SAM_APPROVAL_OVERRIDE_CALLBACK);

    const submit = (reason: string): SlackInteractionPayload => ({
      type: "view_submission",
      user: { id: "U_SLACK" },
      team: { id: "T1" },
      view: {
        callback_id: view.callback_id,
        private_metadata: view.private_metadata,
        state: { values: { reason: { reason_input: { value: reason } } } },
      },
    });

    const tooShort = await handleSlackApprovalAction(submit("ok"));
    expect(tooShort.response_action).toBe("errors");
    expect(slack.decideApproval).not.toHaveBeenCalled();

    const ok = await handleSlackApprovalAction(submit("Range is posted on the careers page."));
    expect(ok).toEqual({});
    expect(slack.decideApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        id: approval.id,
        decision: "approved",
        userId: CEO_ID,
        override: { reason: "Range is posted on the careers page." },
      }),
    );
  });

  it("non-blocking approve decides immediately and updates the message", async () => {
    const approval = await makeApproval();
    await postApprovalToLeadership(approval.id);
    asUser(COO_ID);
    await handleSlackApprovalAction(click(approval.id));
    expect(slack.openSlackModal).not.toHaveBeenCalled();
    expect(slack.decideApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        id: approval.id,
        decision: "approved",
        userId: COO_ID,
        override: null,
      }),
    );
    const update = fetchCalls.find((c) => c.url.endsWith("/chat.update"));
    expect(update).toBeDefined();
    expect(update!.body.channel).toBe(CHANNEL);
    expect(update!.body.ts).toBe("1700000000.000100");
    const json = JSON.stringify(update!.body.blocks);
    expect(json).toContain("Approved");
    expect(json).not.toContain("sam_approval_approve");
  });

  it("shows the decider name after a decision", async () => {
    const approval = await makeApproval();
    await postApprovalToLeadership(approval.id);
    asUser(CEO_ID);
    await handleSlackApprovalAction(click(approval.id));
    const update = fetchCalls.find((c) => c.url.endsWith("/chat.update"));
    expect(JSON.stringify(update!.body.blocks)).toContain("Casey CEO");
  });

  it("surfaces decision errors ephemerally", async () => {
    const approval = await makeApproval();
    await postApprovalToLeadership(approval.id);
    asUser(CEO_ID);
    slack.decideApproval.mockRejectedValueOnce(
      new Error("The action changed since approval was requested; a new approval is needed."),
    );
    await handleSlackApprovalAction(click(approval.id));
    expect(slack.postEphemeralSlackMessage).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining("a new approval is needed") }),
    );
  });

  it("tells the clicker when the request was already decided", async () => {
    const approval = await makeApproval();
    await postApprovalToLeadership(approval.id);
    await agentDb().update("ai_approval_requests", [eq("id", approval.id)], {
      status: "rejected",
      decided_by: CEO_ID,
    });
    asUser(COO_ID);
    await handleSlackApprovalAction(click(approval.id));
    expect(slack.decideApproval).not.toHaveBeenCalled();
    expect(slack.postEphemeralSlackMessage).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining("already rejected") }),
    );
  });
});
