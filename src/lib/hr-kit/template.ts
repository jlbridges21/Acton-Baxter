/**
 * Turn the COO's task table into an ops workflow definition (one step per task), and decide
 * which tasks apply to a hire. Pure; shared by the server and tests.
 *
 * Step types follow the execution map's rule: anything in the Form or Other system column is a
 * task Sam opens, reminds on, and closes only when a human confirms with evidence. Access grants
 * are COO steps, finance work is routed to the head of finance, and the close-out sign-off is a
 * CEO/COO approval.
 */

import type { StepDefinition, WorkflowDefinition } from "@/lib/ops/definition";
import type { HireFacts, KitTask } from "./model";

export const KIT_TEMPLATE_KEYS = {
  onboarding: "kit-onboarding",
  offboarding: "kit-offboarding",
} as const;
export const KIT_TEMPLATE_NAMES = {
  onboarding: "Onboarding (Sam package task table)",
  offboarding: "Offboarding (Sam package task table)",
} as const;

export type KitPhase = keyof typeof KIT_TEMPLATE_KEYS;

export function stepKey(taskId: string): string {
  return taskId.toLowerCase();
}

function stepType(t: KitTask): StepDefinition["type"] {
  if (t.approval === "access_grant") return "access_request";
  if (t.approval === "coo_signoff") return "approval";
  if (t.id === "O01") return "approval";
  if (t.owner === "finance_owner" || /routes (task )?to (the )?finance/i.test(t.samRole))
    return "finance_handoff";
  return "manual_task";
}

function assignee(t: KitTask, type: StepDefinition["type"]): StepDefinition["assignee"] {
  if (type === "access_request") return { role: "coo", profileId: null };
  if (type === "finance_handoff") return { role: "finance_owner", profileId: null };
  if (type === "approval") return { role: t.owner === "ceo" ? "ceo" : "coo", profileId: null };
  return { role: t.owner, profileId: null };
}

export function definitionFromTasks(
  tasks: KitTask[],
  phase: KitPhase,
  version: number,
): WorkflowDefinition {
  const stages = [...new Set(tasks.map((t) => t.phase))].slice(0, 12);
  return {
    anchor: phase === "onboarding" ? "start_date" : "end_date",
    inputs:
      phase === "onboarding"
        ? [
            { key: "start_date", label: "Start date (Day 1)", type: "date", required: true },
            { key: "offer_date", label: "Offer accepted", type: "date", required: false },
            { key: "hiring_manager", label: "Hiring manager", type: "person", required: false },
          ]
        : [
            { key: "end_date", label: "Last day", type: "date", required: true },
            { key: "notice_date", label: "Notice date", type: "date", required: true },
            { key: "separation_type", label: "Separation type", type: "text", required: true },
            { key: "hiring_manager", label: "Manager", type: "person", required: false },
          ],
    entities: [],
    stages,
    steps: tasks.map((t): StepDefinition => {
      const type = stepType(t);
      return {
        key: stepKey(t.id),
        title: `${t.id} · ${t.task}`.slice(0, 160),
        description: [
          t.task,
          `Owner: ${t.ownerText}. System: ${t.system || "—"} (${t.kind}).`,
          `Evidence: ${t.evidence}.`,
          `Deadline: ${t.deadlineText}.`,
          `Sam: ${t.samRole}.`,
          t.approvalText && t.approvalText !== "No" ? `Approval: ${t.approvalText}.` : "",
        ]
          .filter(Boolean)
          .join("\n")
          .slice(0, 2000),
        type,
        stage: t.phase.slice(0, 60),
        assignee: assignee(t, type),
        dependsOn: t.dependsOn.map(stepKey).slice(0, 20),
        dueOffsetDays: null,
        reminder: { everyDays: null, escalateAfterDays: null },
        evidenceRequired: type !== "approval",
        checklist: [],
        fields: [],
        documentCategory: "",
        message: {
          channel: "email",
          recipient: "employee",
          customRecipient: "",
          subject: "",
          body: "",
        },
        action: { type: null, settings: {} },
        waitOffsetDays: null,
        lifecycle: null,
        kit: {
          taskId: t.id,
          version,
          phase: t.phase,
          ownerText: t.ownerText,
          system: t.system,
          kind: t.kind,
          approval: t.approval,
          approvalText: t.approvalText,
          evidence: t.evidence,
          deadlineText: t.deadlineText,
          samRole: t.samRole,
          legal: t.legal,
          blocksAssignment: t.blocksAssignment,
        },
      };
    }),
    lifecycle: null,
  };
}

/**
 * Whether a task applies to this hire. Unknown facts keep the task (never silently dropped);
 * the reason is shown on the case.
 */
export function taskApplies(t: KitTask, f: HireFacts): { applies: boolean; reason: string } {
  const text = t.task;
  if (/non-exempt/i.test(text) && f.exempt === true)
    return { applies: false, reason: "Exempt hire: this task is for non-exempt employees." };
  if (/^field roles/i.test(text) && !f.roles.includes("field"))
    return { applies: false, reason: "Not a field role." };
  if (/credit card/i.test(text) && f.companyCard === false)
    return { applies: false, reason: "The role doesn't get a company card." };
  if (/benefits|enrollment/i.test(text) && f.benefitsEligible === false)
    return { applies: false, reason: "Not benefit-eligible." };
  if (/cal-warn/i.test(text) && f.separation && f.separation !== "layoff")
    return { applies: false, reason: "Cal-WARN applies to layoffs only." };
  if (/HIPP|group health/i.test(text) && f.onGroupHealth === false)
    return { applies: true, reason: "Applies (the HIPP part is dropped: not on group health)." };
  return { applies: true, reason: "Applies to this hire." };
}
