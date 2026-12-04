/**
 * HTTP-facing layer for Sam Operations → Package & QA: one state loader scoped to the viewer
 * and one validated command dispatcher. Every command re-checks authorization in the service.
 */

import "server-only";

import { z } from "zod";
import type { AiContext } from "@/lib/agents/http";
import { AuthorizationError, ValidationError } from "@/lib/errors";
import { getOpsAccess } from "@/lib/ops/org";
import * as svc from "./service";

const label = (ctx: AiContext) => ctx.user.profile.full_name || ctx.user.email;

export async function loadKitState(ctx: AiContext, opts: { caseId?: string | null } = {}) {
  const access = await getOpsAccess(ctx.requester);
  const base = {
    access: {
      canViewAll: access.canViewAll,
      canConfigure: access.canConfigure,
      isLeadership: access.isLeadership,
      isCoo: access.isCoo,
    },
  };
  if (!access.canViewAll) return { ...base, limited: true as const };
  const [overview, cases, reports, versions] = await Promise.all([
    svc.kitOverview(access),
    svc.listKitCases(access),
    svc.listReports(access),
    svc.listKitVersions(),
  ]);
  return {
    ...base,
    limited: false as const,
    overview,
    cases,
    reports,
    versions: versions.map((v) => ({
      ...v,
      content:
        v.status === "active" || v.status === "draft" || v.status === "pending_approval"
          ? v.content
          : "",
    })),
    caseDetail: opts.caseId ? await svc.kitCaseDetail(opts.caseId, access) : null,
  };
}

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optIso = iso.nullable().optional();
const hireFacts = z.object({
  exempt: z.boolean().nullable(),
  workCity: z.string().trim().max(80).nullable(),
  roles: z.array(z.enum(["design", "sales", "marketing", "field"])).max(4),
  issuedEquipment: z.boolean().nullable(),
  companyCard: z.boolean().nullable(),
  stipend: z.enum(["none", "40", "70"]).nullable(),
  benefitsEligible: z.boolean().nullable(),
  headcount: z.number().int().nullable().default(null),
  onGroupHealth: z.boolean().nullable().optional(),
});
const caseInput = z.object({
  phase: z.enum(["onboarding", "offboarding"]),
  personId: z.string().uuid(),
  facts: hireFacts,
  dates: z.object({
    start_date: optIso,
    offer_date: optIso,
    last_day: optIso,
    notice_date: optIso,
  }),
  separationType: z
    .enum(["resignation_with_notice", "resignation_without_notice", "involuntary", "layoff"])
    .nullable()
    .optional(),
  hiringManagerProfileId: z.string().uuid().nullable().optional(),
  entityLabel: z.string().trim().max(120).nullable().optional(),
});

const command = z.discriminatedUnion("op", [
  z.object({ op: z.literal("qa_run") }),
  z.object({ op: z.literal("qa_report") }),
  z.object({ op: z.literal("qa_clear"), key: z.string().max(500), note: z.string().max(1000) }),
  z.object({ op: z.literal("qa_answer"), key: z.string().max(500), answer: z.string().max(1000) }),
  z.object({ op: z.literal("qa_history"), key: z.string().max(500) }),
  z.object({
    op: z.literal("fact_set"),
    key: z.enum(svc.FACT_KEYS),
    value: z.unknown(),
    source: z.string().max(500).default(""),
  }),
  z.object({
    op: z.literal("version_upload"),
    kind: z.enum(svc.KIT_KINDS),
    content: z.string().max(400_000),
    note: z.string().max(1000).default(""),
  }),
  z.object({ op: z.literal("version_activate"), versionId: z.string().uuid() }),
  z.object({ op: z.literal("template_publish"), phase: z.enum(["onboarding", "offboarding"]) }),
  z.object({
    op: z.literal("agency_check"),
    docIds: z.array(z.string().max(10)).max(60).optional(),
  }),
  z.object({ op: z.literal("case_preview"), input: caseInput }),
  z.object({
    op: z.literal("case_start"),
    input: caseInput,
    mode: z.enum(["live", "test"]),
    reason: z.string().max(1000).default(""),
    idempotencyKey: z.string().max(100).optional(),
  }),
  z.object({ op: z.literal("case_evaluate"), caseId: z.string().uuid() }),
  z.object({
    op: z.literal("case_window"),
    caseId: z.string().uuid(),
    taskId: z.string().max(10),
    date: iso,
  }),
  z.object({
    op: z.literal("case_fill"),
    caseId: z.string().uuid(),
    kind: z.enum(["wage_theft", "equipment_loan"]),
    values: z.record(z.string(), z.unknown()),
  }),
  z.object({
    op: z.literal("case_action"),
    caseId: z.string().uuid(),
    taskId: z.string().max(10),
    values: z.record(z.string(), z.string().max(4000)).default({}),
  }),
]);

export async function runKitCommand(ctx: AiContext, body: unknown) {
  const access = await getOpsAccess(ctx.requester);
  if (!access.canViewAll)
    throw new AuthorizationError("Package & QA is for HR administrators and leadership.");
  const cmd = command.parse(body);
  const actorLabel = label(ctx);
  switch (cmd.op) {
    case "qa_run":
      return svc.runQa();
    case "qa_report":
      return svc.requestQaReport(access);
    case "qa_clear":
      return svc.clearFlag({ key: cmd.key, note: cmd.note, access, actorLabel });
    case "qa_answer":
      return svc.answerFlag({ key: cmd.key, answer: cmd.answer, access, actorLabel });
    case "qa_history":
      return svc.flagHistory(cmd.key);
    case "fact_set":
      await svc.setFact({ key: cmd.key, value: cmd.value, source: cmd.source, access, actorLabel });
      return svc.runQa();
    case "version_upload":
      return svc.uploadKitVersion({
        kind: cmd.kind,
        content: cmd.content,
        note: cmd.note,
        access,
        actorLabel,
      });
    case "version_activate":
      return svc.requestKitVersionActivation({ versionId: cmd.versionId, access, actorLabel });
    case "template_publish":
      return svc.requestKitTemplatePublish({ phase: cmd.phase, access, actorLabel });
    case "agency_check":
      return svc.checkAgencySources({ access, docIds: cmd.docIds });
    case "case_preview":
      return svc.previewKitCase(cmd.input, access);
    case "case_start":
      return svc.startKitCase({
        ...cmd.input,
        mode: cmd.mode,
        reason: cmd.reason,
        idempotencyKey: cmd.idempotencyKey,
        access,
        actorLabel,
      });
    case "case_evaluate":
      return svc.evaluateKitCase(cmd.caseId);
    case "case_window":
      return svc.setCaseWindow({ caseId: cmd.caseId, taskId: cmd.taskId, date: cmd.date, access });
    case "case_fill":
      return svc.fillCaseDocument({
        caseId: cmd.caseId,
        kind: cmd.kind,
        values: cmd.values,
        access,
        actorLabel,
      });
    case "case_action":
      return svc.proposeCaseAction({
        caseId: cmd.caseId,
        taskId: cmd.taskId,
        values: cmd.values,
        access,
        actorLabel,
      });
  }
}

export async function uploadKitFileFromForm(ctx: AiContext, form: FormData) {
  const access = await getOpsAccess(ctx.requester);
  const file = form.get("file");
  const docId = String(form.get("docId") ?? "").trim();
  if (!(file instanceof File)) throw new ValidationError("Attach a file.");
  if (file.size > 25 * 1024 * 1024) throw new ValidationError("Files must be 25 MB or smaller.");
  return svc.uploadKitFile({
    docId,
    filename: file.name,
    bytes: Buffer.from(await file.arrayBuffer()),
    access,
    actorLabel: label(ctx),
  });
}
