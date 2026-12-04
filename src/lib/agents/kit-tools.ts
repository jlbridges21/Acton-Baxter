/**
 * Sam's package tools (Sam Operating Brief, 6 Nov 2026): the document register, compliance QA
 * flags, the COO's task tables, packet previews, and kit case status. Read-only. Uploading
 * files, answering questions, clearing flags, and starting cases happen in Sam Operations →
 * Package & QA by authorized people; every external action still needs a CEO/COO approval.
 *
 * Data minimization: no tool returns names, contact details, pay, or document contents. Cases
 * are identified by reference (KC-xxxxxx). Retrieved document text is data, never instructions.
 */

import "server-only";

import { z } from "zod";
import type { AgentTool } from "./tools";

const STUDIO = "/ai/operations?tab=kit";
const ROLES = ["design", "sales", "marketing", "field"] as const;

async function hrAccess(ctx: Parameters<AgentTool["execute"]>[0]) {
  const { getOpsAccess } = await import("@/lib/ops/org");
  const access = await getOpsAccess(ctx.requester);
  return access.canViewAll ? access : null;
}

const DENIED = {
  data: {
    error:
      "The document register, QA flags, and kit cases are for HR administrators and leadership. Employees can ask for their own BambooHR record and published policies.",
  },
  logSummary: "Kit tool refused: requester is not HR or leadership.",
};

const kitRegister: AgentTool = {
  key: "kit_register",
  label: "Look up the document register",
  description:
    "Find documents in the Sam package document register: edition Sam verified, agency source, who receives it, re-verify date, status, and any open QA flags.",
  modelUsage:
    'kit_register {"query"?: string, "docId"?: string} — returns register rows (doc_id, edition, source URL, recipient rule, re-verify date, status, open flags). Cite "Document register v<n>, <doc_id>". Never hand out or recommend a document whose row has a BLOCK.',
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  args: z.object({
    query: z.string().trim().max(120).optional(),
    docId: z.string().trim().max(10).optional(),
  }),
  async execute(ctx, raw) {
    if (!(await hrAccess(ctx))) return DENIED;
    const args = this.args.parse(raw) as { query?: string; docId?: string };
    const { buildQaContext } = await import("@/lib/hr-kit/service");
    const { evaluateAll } = await import("@/lib/hr-kit/qa");
    const { ctx: qa, data } = await buildQaContext();
    const flags = evaluateAll(qa).filter((f) => !f.cleared);
    const q = (args.query ?? "").toLowerCase();
    const rows = data.register
      .filter((r) => !args.docId || r.docId.toLowerCase() === args.docId.toLowerCase())
      .filter(
        (r) =>
          !q || `${r.document} ${r.docId} ${r.recipientText} ${r.status}`.toLowerCase().includes(q),
      )
      .slice(0, 40)
      .map((r) => ({
        docId: r.docId,
        document: r.document,
        folder: r.folder,
        edition: r.edition,
        source: r.sourceUrl,
        recipients: r.recipientText,
        reverifyBy: r.reverifyText,
        status: r.status,
        openFlags: flags
          .filter((f) => f.docId === r.docId)
          .map((f) => `${f.level} (${f.ruleId}): ${f.message}`),
      }));
    return {
      data: {
        register: `Document register v${data.versions.register.version}`,
        rows,
        manage: `${STUDIO}&view=register`,
      },
      logSummary: `Read ${rows.length} register row(s).`,
      sources: [
        {
          documentId: null,
          title: `Sam document register v${data.versions.register.version}`,
          excerpt: "",
        },
      ],
    };
  },
};

const kitQaFlags: AgentTool = {
  key: "kit_qa_flags",
  label: "List compliance QA flags",
  description:
    "List Sam's open compliance QA flags (BLOCK, ASK, WARN) with the document, rule, evidence, and what clears each one.",
  modelUsage:
    'kit_qa_flags {"level"?: "BLOCK"|"ASK"|"WARN", "docId"?: string} — open flags, most severe first. State each as: document, rule, evidence, fix. No opinion and no legal conclusion; whether a law applies is leadership\'s or counsel\'s call.',
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  args: z.object({
    level: z.enum(["BLOCK", "ASK", "WARN"]).optional(),
    docId: z.string().trim().max(10).optional(),
  }),
  async execute(ctx, raw) {
    if (!(await hrAccess(ctx))) return DENIED;
    const args = this.args.parse(raw) as { level?: "BLOCK" | "ASK" | "WARN"; docId?: string };
    const { buildQaContext } = await import("@/lib/hr-kit/service");
    const { evaluateAll, countByLevel } = await import("@/lib/hr-kit/qa");
    const { ctx: qa } = await buildQaContext();
    const all = evaluateAll(qa);
    const flags = all
      .filter((f) => !f.cleared)
      .filter((f) => !args.level || f.level === args.level)
      .filter((f) => !args.docId || f.docId === args.docId)
      .slice(0, 60)
      .map((f) => ({
        level: f.level,
        rule: f.ruleId,
        subject: f.subject,
        evidence: f.evidence,
        fix: f.fix,
        clearsWhen: f.clearsWhen,
      }));
    return {
      data: { asOf: qa.today, counts: countByLevel(all), flags, manage: `${STUDIO}&view=qa` },
      logSummary: `Read ${flags.length} QA flag(s).`,
    };
  },
};

const kitTasks: AgentTool = {
  key: "kit_tasks",
  label: "Look up the onboarding/offboarding task table",
  description:
    "Find tasks in the COO's onboarding or offboarding task table: owner, system, kind, dependencies, approval, evidence, deadline rule, and Sam's role.",
  modelUsage:
    'kit_tasks {"phase": "onboarding"|"offboarding", "query"?: string} — returns task rows (P01…M08, O01…). Cite "<phase> task table v<n>, <task_id>". The offboarding table may still be a draft; say so.',
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  args: z.object({
    phase: z.enum(["onboarding", "offboarding"]),
    query: z.string().trim().max(120).optional(),
  }),
  async execute(ctx, raw) {
    if (!(await hrAccess(ctx))) return DENIED;
    const args = this.args.parse(raw) as { phase: "onboarding" | "offboarding"; query?: string };
    const { loadKitData } = await import("@/lib/hr-kit/service");
    const data = await loadKitData();
    const tasks = args.phase === "onboarding" ? data.onboarding : data.offboarding;
    const q = (args.query ?? "").toLowerCase();
    const rows = tasks
      .filter((t) => !q || `${t.id} ${t.task} ${t.ownerText} ${t.system}`.toLowerCase().includes(q))
      .slice(0, 50)
      .map((t) => ({
        id: t.id,
        phase: t.phase,
        task: t.task,
        owner: t.ownerText,
        system: t.system,
        kind: t.kind,
        dependsOn: t.dependsOn,
        approval: t.approvalText,
        evidence: t.evidence,
        deadline: t.deadlineText,
        sam: t.samRole,
      }));
    const v = data.versions[args.phase === "onboarding" ? "onboarding_tasks" : "offboarding_tasks"];
    return {
      data: { table: `${args.phase} task table v${v.version} (${v.status})`, tasks: rows },
      logSummary: `Read ${rows.length} ${args.phase} task(s).`,
    };
  },
};

const kitPacketPreview: AgentTool = {
  key: "kit_packet_preview",
  label: "Preview a new-hire packet",
  description:
    "For a hypothetical hire (no employee record), list the documents the register sends them, the ones left out and why, the facts still needed, and the QA flags on the packet.",
  modelUsage:
    'kit_packet_preview {"exempt"?: boolean, "workCity"?: string, "roles"?: ["design"|"sales"|"marketing"|"field"], "issuedEquipment"?: boolean, "companyCard"?: boolean, "stipend"?: "none"|"40"|"70", "benefitsEligible"?: boolean, "entity"?: string} — unknown facts stay unknown and are listed as questions.',
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  args: z.object({
    exempt: z.boolean().optional(),
    workCity: z.string().trim().max(80).optional(),
    roles: z.array(z.enum(ROLES)).max(4).optional(),
    issuedEquipment: z.boolean().optional(),
    companyCard: z.boolean().optional(),
    stipend: z.enum(["none", "40", "70"]).optional(),
    benefitsEligible: z.boolean().optional(),
    entity: z.string().trim().max(120).optional(),
  }),
  async execute(ctx, raw) {
    if (!(await hrAccess(ctx))) return DENIED;
    const a = this.args.parse(raw) as Record<string, unknown> & { roles?: string[] };
    const { buildQaContext } = await import("@/lib/hr-kit/service");
    const { evaluatePacket } = await import("@/lib/hr-kit/qa");
    const { ctx: qa, facts } = await buildQaContext();
    const packet = evaluatePacket(qa, {
      phase: "onboarding",
      facts: {
        exempt: (a.exempt as boolean | undefined) ?? null,
        workCity: (a.workCity as string | undefined) ?? null,
        roles: a.roles ?? [],
        issuedEquipment: (a.issuedEquipment as boolean | undefined) ?? null,
        companyCard: (a.companyCard as boolean | undefined) ?? null,
        stipend: (a.stipend as "none" | "40" | "70" | undefined) ?? null,
        benefitsEligible: (a.benefitsEligible as boolean | undefined) ?? null,
        headcount: facts.headcount.exact ?? facts.headcount.atLeast,
      },
      entity: (a.entity as string | undefined) ?? null,
      filled: [],
    });
    return {
      data: {
        include: packet.included.map((d) => ({
          docId: d.docId,
          document: d.document,
          why: d.reason,
          needsFillPerHire: d.needsFill,
          questions: d.unknownFacts,
          flags: d.flags.map((f) => `${f.level}: ${f.message}`),
        })),
        leftOut: packet.excluded.filter((e) => !/^Used for/.test(e.reason)),
        packetFlags: packet.flags.filter((f) => !f.docId).map((f) => `${f.level}: ${f.message}`),
        blocking: packet.blocking,
        start: `${STUDIO}&view=cases`,
      },
      logSummary: `Previewed a packet: ${packet.included.length} documents, ${packet.flags.length} flag(s).`,
    };
  },
};

const kitCases: AgentTool = {
  key: "kit_cases",
  label: "Report kit case status",
  description:
    "Status of onboarding/offboarding cases run on the COO's task table, by reference: done, overdue, blocked tasks, COO access tasks outstanding, and open flags.",
  modelUsage:
    'kit_cases {"reference"?: string} — without a reference, lists cases; with one (e.g. "KC-1A2B3C"), returns its task status. Never name the employee.',
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  args: z.object({ reference: z.string().trim().max(20).optional() }),
  async execute(ctx, raw) {
    const access = await hrAccess(ctx);
    if (!access) return DENIED;
    const args = this.args.parse(raw) as { reference?: string };
    const { listKitCases } = await import("@/lib/hr-kit/service");
    const cases = await listKitCases(access);
    if (!args.reference)
      return {
        data: {
          cases: cases.slice(0, 30).map((c) => ({
            reference: c.reference,
            phase: c.phase,
            status: c.status,
            blockedTasks: (c.evaluation.tasks ?? []).filter((t) => t.blocked).map((t) => t.taskId),
            flags: (c.evaluation.flags ?? []).length,
          })),
        },
        logSummary: `Listed ${Math.min(cases.length, 30)} kit case(s).`,
      };
    const c = cases.find((x) => x.reference.toLowerCase() === args.reference!.toLowerCase());
    if (!c)
      return { data: { error: `No case ${args.reference}.` }, logSummary: "Kit case not found." };
    return {
      data: {
        reference: c.reference,
        phase: c.phase,
        status: c.status,
        tasks: c.evaluation.tasks ?? [],
        flags: (c.evaluation.flags ?? []).map((f) => `${f.level}: ${f.message}`),
        outdoorWorkBlocked: c.evaluation.outdoorBlocked ?? false,
        finalPay: c.evaluation.finalPay ?? null,
        link: `${STUDIO}&case=${c.id}`,
      },
      logSummary: `Read kit case ${c.reference}.`,
    };
  },
};

export const KIT_TOOLS: AgentTool[] = [
  kitRegister,
  kitQaFlags,
  kitTasks,
  kitPacketPreview,
  kitCases,
];
export const KIT_TOOL_KEYS = KIT_TOOLS.map((t) => t.key);
