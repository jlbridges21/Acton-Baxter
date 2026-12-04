/**
 * Sam leadership approvals in Slack.
 *
 * Every ops.* approval request is posted once to the leadership channel
 * (`SAM_LEADERSHIP_SLACK_CHANNEL`, a channel id). The channel MUST be private and limited to
 * the CEO and COO: the message carries the approval payload (target, evidence, data changes,
 * QA flags) and nothing beyond it, but that payload can still name employees.
 *
 * Only the confirmed CEO or COO (getOpsRoles) may decide from Slack. Silence and elapsed time
 * are never approval: buttons only ever call decideApproval for an explicit click by a mapped
 * leadership user. A QA BLOCK makes approval an override, which needs a typed reason (≥ 10 chars).
 *
 * Slack ids used here:
 *   action_ids:   sam_approval_approve, sam_approval_reject, sam_approval_open (link button)
 *   callback_ids: sam_approval_override (approve over a BLOCK), sam_approval_reject (reject note)
 */

import "server-only";

import { decideApproval, getApproval } from "@/lib/agents/approvals";
import { agentDb, eq } from "@/lib/agents/store";
import type { ApprovalRow } from "@/lib/agents/types";
import { getEnv } from "@/lib/env";
import { getReportStore } from "@/lib/research/report-store";
import { postEphemeralSlackMessage, postSlackMessage } from "@/lib/slack/client";
import { resolveBaxterUserForSlackIdentity } from "@/lib/slack/identity";
import type { SlackInteractionPayload } from "@/lib/slack/interaction-payload";
import { openSlackModal } from "@/lib/slack/provisioning";
import { getOpsRoles } from "./org";

export const SAM_APPROVAL_PREFIX = "sam_approval_";
export const SAM_APPROVAL_APPROVE_ACTION = "sam_approval_approve";
export const SAM_APPROVAL_REJECT_ACTION = "sam_approval_reject";
export const SAM_APPROVAL_OPEN_ACTION = "sam_approval_open";
export const SAM_APPROVAL_OVERRIDE_CALLBACK = "sam_approval_override";
export const SAM_APPROVAL_REJECT_CALLBACK = "sam_approval_reject";

const REASON_BLOCK = "reason";
const REASON_INPUT = "reason_input";
const OVERRIDE_MIN = 10;

export const ONLY_LEADERSHIP_MESSAGE =
  "Only the CEO or COO can decide Sam's requests. Nothing was changed.";

type QaFlag = {
  key?: string;
  ruleId?: string;
  level: "BLOCK" | "WARN" | "ASK";
  subject?: string;
  message?: string;
  clearsWhen?: string;
};

type SlackRef = { channel: string; ts: string };

type OpsApproval = ApprovalRow & { invalidated_at?: string | null };

/** Work the route schedules after acking (Next `after`). Tests may run it inline. */
export type DeferWork = (work: () => Promise<void>) => void;

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const clip = (value: unknown, max: number): string => {
  const text = typeof value === "string" ? value : value == null ? "" : JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/** Escape Slack mrkdwn control characters in untrusted text. */
const esc = (value: unknown, max = 500): string =>
  clip(value, max).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function qaOf(payload: Record<string, unknown>): { flags: QaFlag[]; blocking: boolean } {
  const qa = payload.qa as { flags?: QaFlag[]; blocking?: boolean } | undefined;
  return { flags: listOf(qa?.flags) as QaFlag[], blocking: Boolean(qa?.blocking) };
}

function slackRefOf(payload: Record<string, unknown>): SlackRef | null {
  const s = payload.slack as Partial<SlackRef> | undefined;
  return s && typeof s.channel === "string" && typeof s.ts === "string"
    ? { channel: s.channel, ts: s.ts }
    : null;
}

function approvalsUrl(): string {
  const base = (getEnv().APP_BASE_URL || "").replace(/\/$/, "");
  return `${base}/ai/operations?tab=approvals`;
}

const section = (text: string) => ({ type: "section", text: { type: "mrkdwn", text } });

function lineItem(item: unknown): string {
  if (typeof item === "string") return item;
  if (item && typeof item === "object") {
    const o = item as Record<string, unknown>;
    if ("field" in o || "from" in o || "to" in o) {
      const from = o.from === undefined ? "" : ` ${clip(o.from, 80)} →`;
      return `${clip(o.field ?? o.label ?? "", 80)}:${from} ${clip(o.to ?? o.value ?? "", 120)}`;
    }
    if ("label" in o || "text" in o) return clip(o.label ?? o.text, 200);
  }
  return clip(item, 200);
}

function bulletList(items: unknown[], maxItems: number, maxChars: number): string {
  const shown = items.slice(0, maxItems).map((i) => `• ${esc(lineItem(i), 200)}`);
  if (items.length > maxItems) shown.push(`• …and ${items.length - maxItems} more in Baxter`);
  return clip(shown.join("\n"), maxChars);
}

function outcomeLine(approval: OpsApproval, deciderName: string | null): string | null {
  const who = deciderName ? esc(deciderName, 80) : "leadership";
  const note = approval.decision_note ? `\n>${esc(approval.decision_note, 400)}` : "";
  const blocking = qaOf(approval.payload).blocking;
  if (approval.status === "approved")
    return `:white_check_mark: *${blocking ? "Approved as an override" : "Approved"}* by ${who}${note}`;
  if (approval.status === "rejected") return `:x: *Rejected* by ${who}${note}`;
  if (approval.status === "cancelled")
    return ":heavy_minus_sign: *Cancelled* — this request was withdrawn or superseded.";
  if (approval.invalidated_at)
    return ":warning: *Superseded* — the request changed after it was posted. Review the new request instead.";
  return null;
}

/** Block Kit message for an approval. Pending → buttons; decided/invalidated → outcome only. */
export function buildLeadershipMessage(
  approval: OpsApproval,
  deciderName: string | null = null,
): { text: string; blocks: unknown[] } {
  const p = approval.payload ?? {};
  const qa = qaOf(p);
  const mode = p.mode === "live" ? "LIVE" : "TEST";
  const label = esc(p.actionLabel ?? approval.action_type, 120);
  const blocks: unknown[] = [
    {
      type: "header",
      text: { type: "plain_text", text: clip(`Sam approval: ${approval.title}`, 150) },
    },
    section(
      [
        `*Action:* ${label}`,
        `*Recipient / record:* ${esc(p.target ?? "—", 300)}`,
        `*Expected effect:* ${esc(p.effect ?? "—", 600)}`,
      ].join("\n"),
    ),
  ];

  const evidence = listOf(p.evidence);
  if (evidence.length) blocks.push(section(`*Evidence*\n${bulletList(evidence, 6, 1500)}`));
  const changes = listOf(p.dataChanges);
  if (changes.length) blocks.push(section(`*Data changes*\n${bulletList(changes, 8, 1500)}`));

  if (qa.flags.length) {
    if (qa.blocking)
      blocks.push(
        section(
          ":no_entry: *BLOCK — approving is an override.* A reason is required and is logged with your name.",
        ),
      );
    for (const level of ["BLOCK", "ASK", "WARN"] as const) {
      const flags = qa.flags.filter((f) => f.level === level);
      if (!flags.length) continue;
      const lines = flags
        .slice(0, 6)
        .map(
          (f) =>
            `• ${esc(f.subject ?? f.ruleId ?? "", 80)}: ${esc(f.message ?? "", 240)}${
              f.clearsWhen ? ` _(clears when: ${esc(f.clearsWhen, 160)})_` : ""
            }`,
        );
      if (flags.length > 6) lines.push(`• …and ${flags.length - 6} more in Baxter`);
      blocks.push(section(clip(`*QA ${level}*\n${lines.join("\n")}`, 2900)));
    }
  }

  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: `Mode: *${mode}* · Risk: ${esc(p.risk ?? "medium", 20)} · Requested by ${esc(p.requestedBy ?? "Sam", 80)}`,
      },
    ],
  });

  const outcome = outcomeLine(approval, deciderName);
  const openButton = {
    type: "button",
    action_id: SAM_APPROVAL_OPEN_ACTION,
    text: { type: "plain_text", text: "Open in Baxter" },
    url: approvalsUrl(),
  };
  if (outcome) {
    blocks.push(section(outcome));
    blocks.push({ type: "actions", elements: [openButton] });
  } else {
    blocks.push({
      type: "actions",
      block_id: `sam_approval:${approval.id}`,
      elements: [
        {
          type: "button",
          action_id: SAM_APPROVAL_APPROVE_ACTION,
          style: qa.blocking ? "danger" : "primary",
          text: { type: "plain_text", text: qa.blocking ? "Approve (override)…" : "Approve" },
          value: approval.id,
        },
        {
          type: "button",
          action_id: SAM_APPROVAL_REJECT_ACTION,
          text: { type: "plain_text", text: "Reject…" },
          value: approval.id,
        },
        openButton,
      ],
    });
  }

  const state = outcome ? ` — ${approval.status}` : "";
  return { text: clip(`Sam approval${state}: ${approval.title}`, 300), blocks };
}

// ---------------------------------------------------------------------------
// Posting / refreshing
// ---------------------------------------------------------------------------

function leadershipChannel(): string | null {
  return process.env.SAM_LEADERSHIP_SLACK_CHANNEL?.trim() || null;
}

async function slackChatUpdate(input: {
  channel: string;
  ts: string;
  text: string;
  blocks: unknown[];
}): Promise<{ ok: boolean; error?: string }> {
  const token = getEnv().SLACK_BOT_TOKEN;
  if (!token) return { ok: false, error: "missing_bot_token" };
  const response = await fetch("https://slack.com/api/chat.update", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(input),
  });
  const data = (await response.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
  } | null;
  return data?.ok ? { ok: true } : { ok: false, error: data?.error ?? "chat_update_failed" };
}

/**
 * Post an ops.* approval to the leadership channel once. Never throws for configuration gaps;
 * Slack API failures throw (the caller, proposeAction, already treats this as best effort).
 */
export async function postApprovalToLeadership(
  approvalId: string,
): Promise<{ posted: boolean; reason?: string }> {
  const channel = leadershipChannel();
  if (!channel) return { posted: false, reason: "SAM_LEADERSHIP_SLACK_CHANNEL is not set." };
  const env = getEnv();
  if (!env.ENABLE_SLACK_INTEGRATION || !env.SLACK_BOT_TOKEN)
    return { posted: false, reason: "Slack integration is not enabled." };

  const approval = (await getApproval(approvalId)) as OpsApproval | null;
  if (!approval) return { posted: false, reason: "Approval not found." };
  if (!approval.action_type.startsWith("ops."))
    return { posted: false, reason: "Not a Sam operations request." };
  if (approval.status !== "pending") return { posted: false, reason: "Already decided." };
  if (slackRefOf(approval.payload)) return { posted: false, reason: "Already posted." };

  const message = buildLeadershipMessage(approval);
  const result = await postSlackMessage({ channel, ...message });
  if (!result.ts) return { posted: false, reason: "Slack returned no message timestamp." };

  // Merge only payload.slack. Re-read so nothing written since the first read is lost.
  const fresh = await getApproval(approvalId);
  await agentDb().update("ai_approval_requests", [eq("id", approvalId)], {
    payload: { ...(fresh ?? approval).payload, slack: { channel, ts: result.ts } },
  });
  return { posted: true };
}

async function deciderNameFor(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const profile = await getReportStore()
    .getProfile(userId)
    .catch(() => null);
  return profile?.full_name ?? null;
}

/**
 * Re-render the leadership message for an approval (after any decision, from Slack or web).
 * No-op when the approval was never posted.
 */
export async function refreshLeadershipMessage(
  approvalId: string,
): Promise<{ updated: boolean; reason?: string }> {
  const approval = (await getApproval(approvalId)) as OpsApproval | null;
  if (!approval) return { updated: false, reason: "Approval not found." };
  const ref = slackRefOf(approval.payload);
  if (!ref) return { updated: false, reason: "Not posted to Slack." };
  const message = buildLeadershipMessage(approval, await deciderNameFor(approval.decided_by));
  const result = await slackChatUpdate({ channel: ref.channel, ts: ref.ts, ...message });
  return result.ok ? { updated: true } : { updated: false, reason: result.error };
}

// ---------------------------------------------------------------------------
// Interactions
// ---------------------------------------------------------------------------

type Metadata = { approvalId: string; channel: string | null };

function parseMetadata(raw: string | undefined): Metadata | null {
  try {
    const m = JSON.parse(raw ?? "") as Partial<Metadata>;
    return typeof m.approvalId === "string"
      ? { approvalId: m.approvalId, channel: typeof m.channel === "string" ? m.channel : null }
      : null;
  } catch {
    return null;
  }
}

/** Map the Slack user to a Baxter profile and confirm CEO/COO. */
async function resolveLeader(
  payload: SlackInteractionPayload,
): Promise<{ userId: string; name: string | null } | null> {
  const slackUserId = payload.user?.id;
  const slackTeamId = payload.team?.id;
  if (!slackUserId || !slackTeamId) return null;
  const match = await resolveBaxterUserForSlackIdentity({ slackUserId, slackTeamId }).catch(
    () => null,
  );
  if (!match) return null;
  const roles = await getOpsRoles();
  if (match.userId !== roles.ceo && match.userId !== roles.coo) return null;
  return { userId: match.userId, name: match.displayName };
}

async function tellUser(payload: SlackInteractionPayload, channel: string | null, text: string) {
  const user = payload.user?.id;
  if (!channel || !user) return;
  const result = await postEphemeralSlackMessage({ channel, user, text });
  if (!result.ok) console.warn("[sam/slack-approvals] ephemeral failed", result.error);
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

function notPendingMessage(approval: OpsApproval | null): string | null {
  if (!approval) return "This request no longer exists.";
  if (approval.invalidated_at)
    return "This request changed after it was submitted. Review the new request instead.";
  if (approval.status !== "pending") return `This request was already ${approval.status}.`;
  return null;
}

function reasonModal(
  kind: "override" | "reject",
  approval: OpsApproval,
  channel: string | null,
): Record<string, unknown> {
  const override = kind === "override";
  return {
    type: "modal",
    callback_id: override ? SAM_APPROVAL_OVERRIDE_CALLBACK : SAM_APPROVAL_REJECT_CALLBACK,
    private_metadata: JSON.stringify({ approvalId: approval.id, channel }),
    title: { type: "plain_text", text: override ? "Approve as override" : "Reject request" },
    submit: { type: "plain_text", text: override ? "Approve override" : "Reject" },
    close: { type: "plain_text", text: "Cancel" },
    blocks: [
      section(
        override
          ? `*${esc(approval.title, 200)}*\nThis request carries a compliance *BLOCK*. Approving it is an override and is logged with your name.`
          : `*${esc(approval.title, 200)}*\nSam will not take this action.`,
      ),
      {
        type: "input",
        block_id: REASON_BLOCK,
        optional: !override,
        label: {
          type: "plain_text",
          text: override ? "Override reason (at least 10 characters)" : "Note (optional)",
        },
        element: {
          type: "plain_text_input",
          action_id: REASON_INPUT,
          multiline: true,
          max_length: 1000,
          ...(override ? { min_length: OVERRIDE_MIN } : {}),
        },
      },
    ],
  };
}

async function decideAndRefresh(input: {
  payload: SlackInteractionPayload;
  channel: string | null;
  approvalId: string;
  decision: "approved" | "rejected";
  userId: string;
  note: string | null;
  override: { reason: string } | null;
}): Promise<void> {
  try {
    await decideApproval({
      id: input.approvalId,
      decision: input.decision,
      userId: input.userId,
      note: input.note,
      override: input.override,
    });
  } catch (error) {
    await tellUser(input.payload, input.channel, `Couldn't record that: ${errorText(error)}`);
  }
  // Always re-render: on success to show the outcome, on failure to show the true state.
  await refreshLeadershipMessage(input.approvalId).catch((error: unknown) =>
    console.warn("[sam/slack-approvals] message refresh failed", errorText(error)),
  );
}

/**
 * Handle a `sam_approval_*` block_actions click or view_submission. Returns the body to ack
 * Slack with (`{}` for block_actions / closing a modal, or a `response_action: "errors"` body).
 * Slow work (deciding, executing, refreshing the message) goes through `defer`; when omitted
 * it is awaited inline (tests).
 */
export async function handleSlackApprovalAction(
  payload: SlackInteractionPayload,
  options: { defer?: DeferWork } = {},
): Promise<Record<string, unknown>> {
  const pendingWork: Array<() => Promise<void>> = [];
  const defer: DeferWork = options.defer ?? ((work) => void pendingWork.push(work));
  const flush = async () => {
    for (const work of pendingWork.splice(0)) await work();
  };

  const result =
    payload.type === "view_submission"
      ? await handleViewSubmission(payload, defer)
      : await handleBlockAction(payload, defer);
  if (!options.defer) await flush();
  return result;
}

async function handleBlockAction(
  payload: SlackInteractionPayload,
  defer: DeferWork,
): Promise<Record<string, unknown>> {
  const action = payload.actions?.[0];
  const actionId = action?.action_id ?? "";
  if (actionId !== SAM_APPROVAL_APPROVE_ACTION && actionId !== SAM_APPROVAL_REJECT_ACTION)
    return {}; // Link button or unknown — Slack still sends block_actions; ack only.
  const channel = payload.channel?.id ?? null;
  const approvalId = action?.value ?? "";

  const leader = await resolveLeader(payload);
  if (!leader) {
    defer(() => tellUser(payload, channel, ONLY_LEADERSHIP_MESSAGE));
    return {};
  }

  const approval = (await getApproval(approvalId)) as OpsApproval | null;
  const stale =
    notPendingMessage(approval) ??
    (approval?.action_type.startsWith("ops.") ? null : "Not a Sam request.");
  if (stale || !approval) {
    defer(async () => {
      await tellUser(payload, channel, stale ?? "This request no longer exists.");
      if (approval) await refreshLeadershipMessage(approval.id).catch(() => undefined);
    });
    return {};
  }

  if (actionId === SAM_APPROVAL_REJECT_ACTION || qaOf(approval.payload).blocking) {
    const kind = actionId === SAM_APPROVAL_REJECT_ACTION ? "reject" : "override";
    if (!payload.trigger_id) {
      defer(() =>
        tellUser(payload, channel, "Couldn't open the form — open the request in Baxter."),
      );
      return {};
    }
    try {
      await openSlackModal({
        triggerId: payload.trigger_id,
        view: reasonModal(kind, approval, channel),
      });
    } catch (error) {
      defer(() => tellUser(payload, channel, `Couldn't open the form: ${errorText(error)}`));
    }
    return {};
  }

  defer(() =>
    decideAndRefresh({
      payload,
      channel,
      approvalId: approval.id,
      decision: "approved",
      userId: leader.userId,
      note: null,
      override: null,
    }),
  );
  return {};
}

async function handleViewSubmission(
  payload: SlackInteractionPayload,
  defer: DeferWork,
): Promise<Record<string, unknown>> {
  const callbackId = payload.view?.callback_id ?? "";
  const override = callbackId === SAM_APPROVAL_OVERRIDE_CALLBACK;
  const fail = (message: string) => ({
    response_action: "errors",
    errors: { [REASON_BLOCK]: clip(message, 300) },
  });
  if (!override && callbackId !== SAM_APPROVAL_REJECT_CALLBACK) return {};

  const meta = parseMetadata(payload.view?.private_metadata);
  if (!meta) return fail("This form is out of date. Open the request in Baxter.");
  const leader = await resolveLeader(payload);
  if (!leader) return fail(ONLY_LEADERSHIP_MESSAGE);

  const reason = payload.view?.state?.values?.[REASON_BLOCK]?.[REASON_INPUT]?.value?.trim() ?? "";
  if (override && reason.length < OVERRIDE_MIN)
    return fail(
      `Give a reason of at least ${OVERRIDE_MIN} characters. It is logged with your name.`,
    );

  const approval = (await getApproval(meta.approvalId)) as OpsApproval | null;
  const stale = notPendingMessage(approval);
  if (stale || !approval) return fail(stale ?? "This request no longer exists.");
  if (override && !qaOf(approval.payload).blocking)
    return fail("This request no longer carries a BLOCK. Use Approve on the message instead.");

  defer(() =>
    decideAndRefresh({
      payload,
      channel: meta.channel,
      approvalId: approval.id,
      decision: override ? "approved" : "rejected",
      userId: leader.userId,
      note: reason ? (override ? `Override: ${reason}` : reason) : null,
      override: override ? { reason } : null,
    }),
  );
  return {};
}
