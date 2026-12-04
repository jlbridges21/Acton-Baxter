/**
 * Sam package kit: the server side. Loads the active COO-owned seeds, runs compliance QA and
 * keeps flag state, records leadership facts, runs onboarding/offboarding cases on the task
 * table, fills per-hire documents, proposes approval-bound actions, and posts reports.
 *
 * Nothing here acts on the world directly: every external effect is an ops action that runs
 * only after a CEO/COO approval bound to its payload (src/lib/ops/actions.ts), carrying the QA
 * flags. BLOCK flags make an approval an explicit, logged override.
 */

import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { recordAudit } from "@/lib/agents/audit";
import { agentDb, eq, inList, isUniqueViolation, selectOne } from "@/lib/agents/store";
import { AuthorizationError, NotFoundError, ValidationError } from "@/lib/errors";
import { finalPayDue } from "@/lib/hr-lifecycle/rules";
import {
  executeAction,
  proposeAction,
  type ActionRow,
  type QaFlagSummary,
} from "@/lib/ops/actions";
import { getOpsDocument, readOpsDocumentBytes, uploadOpsDocument } from "@/lib/ops/documents";
import {
  getInstanceDetail,
  getTemplateDetail,
  publishVersionNow,
  requestPublish,
  startWorkflow,
  type InstanceRow,
  type StepRow,
  type TemplateRow,
  type VersionRow,
} from "@/lib/ops/engine";
import { getOpsRoles, listEntities, requireOps, type OpsAccess } from "@/lib/ops/org";
import type { PersonRow } from "@/lib/ops/registers";
import {
  fillEquipmentLoan,
  fillWageTheftNotice,
  type EquipmentItem,
  type WageTheftData,
} from "./forms";
import {
  addBusinessDaysSigned,
  dueDate,
  parseBacklog,
  parseRegister,
  parseRules,
  parseTasks,
  type BacklogRow,
  type DeadlineAnchor,
  type HireFacts,
  type KitTask,
  type QaRuleDef,
  type RegisterRow,
} from "./model";
import {
  backlogClearances,
  countByLevel,
  DEFAULT_FACTS,
  evaluateAll,
  evaluateCase,
  evaluatePacket,
  evaluateVacancy,
  editionMismatch,
  type Clearance,
  type KitFacts,
  type PacketResult,
  type QaContext,
  type QaFlag,
} from "./qa";
import { extractFeatures, parseGapsHtml, type GapItem, type ScanFeatures } from "./scan";
import seedScan from "./seed-scan.json";
import {
  SEED_BACKLOG,
  SEED_OFFBOARDING_TASKS,
  SEED_ONBOARDING_TASKS,
  SEED_PACKAGE_DATE,
  SEED_REGISTER,
  SEED_RULES,
} from "./seed.generated";
import {
  definitionFromTasks,
  KIT_TEMPLATE_KEYS,
  KIT_TEMPLATE_NAMES,
  stepKey,
  taskApplies,
  type KitPhase,
} from "./template";

// ---------------------------------------------------------------------------
// Versions of the seed files
// ---------------------------------------------------------------------------
export const KIT_KINDS = [
  "onboarding_tasks",
  "offboarding_tasks",
  "register",
  "rules",
  "backlog",
] as const;
export type KitKind = (typeof KIT_KINDS)[number];
export const KIT_KIND_LABELS: Record<KitKind, string> = {
  onboarding_tasks: "Onboarding task table",
  offboarding_tasks: "Offboarding task table",
  register: "Document register",
  rules: "Compliance QA rules",
  backlog: "Opening QA backlog",
};
const SEEDS: Record<KitKind, string> = {
  onboarding_tasks: SEED_ONBOARDING_TASKS,
  offboarding_tasks: SEED_OFFBOARDING_TASKS,
  register: SEED_REGISTER,
  rules: SEED_RULES,
  backlog: SEED_BACKLOG,
};

export type KitVersionRow = {
  id: string;
  kind: KitKind;
  version: number;
  content: string;
  content_hash: string;
  status: "draft" | "pending_approval" | "active" | "superseded" | "rejected";
  change_summary: string;
  issues: string[];
  action_id: string | null;
  created_by: string | null;
  created_by_label: string | null;
  activated_at: string | null;
  created_at: string;
};

const sha = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
const actor = (a: OpsAccess, label: string) => ({ userId: a.userId, label });
export const todayIso = (now = new Date()) =>
  new Date(now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }))
    .toISOString()
    .slice(0, 10);

/** Validate a seed file's content for its kind; returns issues (errors throw). */
export function validateKitContent(kind: KitKind, content: string): string[] {
  switch (kind) {
    case "onboarding_tasks":
    case "offboarding_tasks": {
      const { tasks, issues } = parseTasks(content);
      if (!tasks.length) throw new ValidationError("The task table has no rows.");
      if (tasks.length > 80) throw new ValidationError("A task table can have at most 80 tasks.");
      const fatal = issues.filter((i) => /depends on|loop|appears twice|isn't like/.test(i));
      if (fatal.length) throw new ValidationError(fatal.join(" "));
      return issues;
    }
    case "register": {
      const { rows, issues } = parseRegister(content);
      if (!rows.length) throw new ValidationError("The register has no rows.");
      if (issues.some((i) => /twice/.test(i))) throw new ValidationError(issues.join(" "));
      return issues;
    }
    case "rules": {
      try {
        return parseRules(content).issues;
      } catch (e) {
        throw new ValidationError(`The rules file isn't valid JSON: ${(e as Error).message}`);
      }
    }
    case "backlog":
      parseBacklog(content);
      return [];
  }
}

let tablesReady: boolean | null = null;
/** False until migration 087 is applied (everything then falls back to the bundled seeds). */
export async function kitTablesReady(): Promise<boolean> {
  if (tablesReady) return true;
  try {
    await agentDb().select("ops_kit_versions", { limit: 1 });
    tablesReady = true;
  } catch {
    tablesReady = false;
  }
  return tablesReady;
}
export function resetKitForTests() {
  tablesReady = null;
}

/** Version 1 of each file from the 6 Nov 2026 package. The offboarding table is a draft. */
export async function ensureKitSeeded(): Promise<void> {
  if (!(await kitTablesReady())) return;
  for (const kind of KIT_KINDS) {
    const existing = await agentDb().select<KitVersionRow>("ops_kit_versions", {
      filters: [eq("kind", kind)],
      limit: 1,
    });
    if (existing.length) continue;
    const content = SEEDS[kind];
    await agentDb()
      .insert("ops_kit_versions", {
        kind,
        version: 1,
        content,
        content_hash: sha(content),
        status: kind === "offboarding_tasks" ? "draft" : "active",
        change_summary:
          kind === "offboarding_tasks"
            ? "Draft built from the Operating Brief's offboarding workflow and the Staff Lifecycle Checklist. The COO reviews and approves it before offboarding runs on it."
            : `Seed from the Sam package (${SEED_PACKAGE_DATE})`,
        issues: validateKitContent(kind, content),
        activated_at: kind === "offboarding_tasks" ? null : new Date().toISOString(),
        created_by_label: "Sam package seed",
      })
      .catch((e) => {
        if (!isUniqueViolation(e)) throw e;
      });
  }
}

export type KitData = {
  versions: Record<KitKind, { version: number; status: string; id: string | null }>;
  onboarding: KitTask[];
  offboarding: KitTask[];
  offboardingActive: boolean;
  register: RegisterRow[];
  rules: QaRuleDef[];
  rulesVersion: string;
  backlog: BacklogRow[];
  issues: string[];
};

export async function loadKitData(): Promise<KitData> {
  await ensureKitSeeded();
  const rows = (await kitTablesReady())
    ? await agentDb().select<KitVersionRow>("ops_kit_versions", {
        filters: [inList("status", ["active", "draft", "pending_approval"])],
        order: { col: "version", ascending: false },
      })
    : [];
  const pick = (kind: KitKind) =>
    rows.find((r) => r.kind === kind && r.status === "active") ??
    (kind === "offboarding_tasks" ? rows.find((r) => r.kind === kind) : undefined);
  const versions = {} as KitData["versions"];
  const content = {} as Record<KitKind, string>;
  for (const kind of KIT_KINDS) {
    const r = pick(kind);
    versions[kind] = r
      ? { version: r.version, status: r.status, id: r.id }
      : { version: 1, status: kind === "offboarding_tasks" ? "draft" : "active", id: null };
    content[kind] = r?.content ?? SEEDS[kind];
  }
  const onboarding = parseTasks(content.onboarding_tasks);
  const offboarding = parseTasks(content.offboarding_tasks);
  const register = parseRegister(content.register);
  const rules = parseRules(content.rules);
  return {
    versions,
    onboarding: onboarding.tasks,
    offboarding: offboarding.tasks,
    offboardingActive: versions.offboarding_tasks.status === "active",
    register: register.rows,
    rules: rules.rules,
    rulesVersion: rules.version,
    backlog: parseBacklog(content.backlog),
    issues: [
      ...onboarding.issues.map((i) => `Onboarding: ${i}`),
      ...offboarding.issues.map((i) => `Offboarding: ${i}`),
      ...register.issues.map((i) => `Register: ${i}`),
      ...rules.issues.map((i) => `Rules: ${i}`),
    ],
  };
}

export async function listKitVersions(): Promise<KitVersionRow[]> {
  if (!(await kitTablesReady())) return [];
  return agentDb().select<KitVersionRow>("ops_kit_versions", {
    order: { col: "created_at", ascending: false },
    limit: 100,
  });
}

/** The COO uploads a revised CSV/JSON (exported from the spreadsheet). Stored as a draft. */
export async function uploadKitVersion(input: {
  kind: KitKind;
  content: string;
  note: string;
  access: OpsAccess;
  actorLabel: string;
}): Promise<KitVersionRow> {
  requireOps(input.access, "configure");
  if (!(await kitTablesReady()))
    throw new ValidationError("Apply migration 087 before uploading revised package files.");
  if (input.content.length > 400_000) throw new ValidationError("That file is too large.");
  const issues = validateKitContent(input.kind, input.content);
  const prior = await agentDb().select<KitVersionRow>("ops_kit_versions", {
    filters: [eq("kind", input.kind)],
    order: { col: "version", ascending: false },
    limit: 1,
  });
  if (prior[0]?.content_hash === sha(input.content))
    throw new ValidationError("This file is identical to the latest version.");
  const [row] = await agentDb().insert<KitVersionRow>("ops_kit_versions", {
    kind: input.kind,
    version: (prior[0]?.version ?? 0) + 1,
    content: input.content,
    content_hash: sha(input.content),
    status: "draft",
    change_summary: input.note.slice(0, 1000),
    issues,
    created_by: input.access.userId,
    created_by_label: input.actorLabel,
  });
  await recordAudit({
    actor: actor(input.access, input.actorLabel),
    action: "ops.kit_version_uploaded",
    targetType: "ops_kit_version",
    targetId: row!.id,
    summary: `Uploaded ${KIT_KIND_LABELS[input.kind]} v${row!.version} (draft).`,
  });
  return row!;
}

function diffSummary(kind: KitKind, before: string, after: string): string[] {
  if (kind === "onboarding_tasks" || kind === "offboarding_tasks") {
    const a = new Map(parseTasks(before).tasks.map((t) => [t.id, JSON.stringify(t)]));
    const b = new Map(parseTasks(after).tasks.map((t) => [t.id, JSON.stringify(t)]));
    const added = [...b.keys()].filter((k) => !a.has(k));
    const removed = [...a.keys()].filter((k) => !b.has(k));
    const changed = [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k));
    return [
      added.length ? `Added: ${added.join(", ")}` : "",
      removed.length ? `Removed: ${removed.join(", ")}` : "",
      changed.length ? `Changed: ${changed.join(", ")}` : "",
    ].filter(Boolean);
  }
  if (kind === "register") {
    const a = new Map(parseRegister(before).rows.map((r) => [r.docId, JSON.stringify(r)]));
    const b = new Map(parseRegister(after).rows.map((r) => [r.docId, JSON.stringify(r)]));
    const changed = [...b.keys()].filter((k) => a.get(k) !== b.get(k));
    const removed = [...a.keys()].filter((k) => !b.has(k));
    return [
      changed.length ? `Added or changed: ${changed.join(", ")}` : "",
      removed.length ? `Removed: ${removed.join(", ")}` : "",
    ].filter(Boolean);
  }
  return [
    `${after.length - before.length >= 0 ? "+" : ""}${after.length - before.length} characters`,
  ];
}

/** Ask the CEO/COO to make a draft version active (one approval per version). */
export async function requestKitVersionActivation(input: {
  versionId: string;
  access: OpsAccess;
  actorLabel: string;
}): Promise<ActionRow> {
  requireOps(input.access, "configure");
  const v = await selectOne<KitVersionRow>("ops_kit_versions", {
    filters: [eq("id", input.versionId)],
  });
  if (!v) throw new NotFoundError("Version not found.");
  if (!["draft", "rejected"].includes(v.status))
    throw new ValidationError("Only draft versions can be submitted.");
  const active = await selectOne<KitVersionRow>("ops_kit_versions", {
    filters: [eq("kind", v.kind), eq("status", "active")],
  });
  const changes = diffSummary(v.kind, active?.content ?? "", v.content);
  const action = await proposeAction({
    logicalKey: `kit_version:${v.kind}`,
    actionType: "approve_item",
    title: `Make ${KIT_KIND_LABELS[v.kind]} v${v.version} active`,
    summary: v.change_summary || "Revised package file from the COO's spreadsheet.",
    payload: {
      register: "kit_version",
      refId: v.id,
      kind: v.kind,
      version: v.version,
      contentHash: v.content_hash,
    },
    display: {
      target: `${KIT_KIND_LABELS[v.kind]} v${v.version}${active ? ` (replaces v${active.version})` : ""}`,
      effect: v.kind.endsWith("_tasks")
        ? "New cases run on this table; running cases keep the version they started with."
        : "Sam's QA and packet selection use this version from now on.",
      evidence: [...changes, ...v.issues.map((i) => `Note: ${i}`)],
    },
    mode: "live",
    risk: "medium",
    requestedBy: actor(input.access, input.actorLabel),
  });
  await agentDb().update("ops_kit_versions", [eq("id", v.id)], {
    status: "pending_approval",
    action_id: action.id,
  });
  if (action.status === "approved") await executeAction(action.id);
  return action;
}

/** Called when the approve_item action for a kit version settles. */
export async function onKitVersionSettled(action: ActionRow): Promise<void> {
  const id = String(action.payload.refId ?? "");
  const v = await selectOne<KitVersionRow>("ops_kit_versions", { filters: [eq("id", id)] });
  if (!v) return;
  if (action.status === "succeeded" && v.content_hash === action.payload.contentHash) {
    const actives = await agentDb().select<KitVersionRow>("ops_kit_versions", {
      filters: [eq("kind", v.kind), eq("status", "active")],
    });
    for (const a of actives)
      if (a.id !== v.id)
        await agentDb().update("ops_kit_versions", [eq("id", a.id)], { status: "superseded" });
    await agentDb().update("ops_kit_versions", [eq("id", v.id)], {
      status: "active",
      activated_at: new Date().toISOString(),
    });
    if (v.kind === "onboarding_tasks" || v.kind === "offboarding_tasks") {
      const phase: KitPhase = v.kind === "onboarding_tasks" ? "onboarding" : "offboarding";
      await syncKitTemplate(phase, { publish: true, approverId: action.requested_by });
    }
    await runQa().catch((e: unknown) => console.warn("[kit] QA after activation failed", e));
  } else if (["rejected", "cancelled"].includes(action.status)) {
    await agentDb().update("ops_kit_versions", [eq("id", v.id), eq("status", "pending_approval")], {
      status: "rejected",
    });
  }
}

// ---------------------------------------------------------------------------
// Workflow templates generated from the task tables
// ---------------------------------------------------------------------------
async function kitTemplateRow(phase: KitPhase): Promise<TemplateRow | null> {
  return selectOne<TemplateRow>("ops_workflow_templates", {
    filters: [eq("key", KIT_TEMPLATE_KEYS[phase])],
  });
}

/**
 * Make sure the workflow template matches the active task table. A new task-table version
 * adds a workflow version; it is published straight away only when the task table itself was
 * just approved by the CEO/COO (`publish`). The first version is a draft leadership publishes.
 */
export async function syncKitTemplate(
  phase: KitPhase,
  opts: { publish?: boolean; approverId?: string | null } = {},
): Promise<{ templateId: string; versionId: string; published: boolean }> {
  const data = await loadKitData();
  const tasks = phase === "onboarding" ? data.onboarding : data.offboarding;
  const taskVersion =
    data.versions[phase === "onboarding" ? "onboarding_tasks" : "offboarding_tasks"].version;
  const def = definitionFromTasks(tasks, phase, taskVersion);
  let template: TemplateRow | null | undefined = await kitTemplateRow(phase);
  if (!template) {
    try {
      [template] = await agentDb().insert<TemplateRow>("ops_workflow_templates", {
        key: KIT_TEMPLATE_KEYS[phase],
        name: KIT_TEMPLATE_NAMES[phase],
        category: phase,
        description: `Generated from the COO's ${phase} task table (Sam package). Edit the spreadsheet, not this workflow.`,
        status: "draft",
        official: true,
        published_version_id: null,
        created_by: null,
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      template = await kitTemplateRow(phase);
    }
  }
  const { versions } = await getTemplateDetail(template!.id);
  const matching = versions.find(
    (v) => (v.definition.steps[0]?.kit as { version?: number } | null)?.version === taskVersion,
  );
  let version: VersionRow | undefined = matching;
  if (!version) {
    [version] = await agentDb().insert<VersionRow>("ops_workflow_versions", {
      template_id: template!.id,
      version: (versions[0]?.version ?? 0) + 1,
      status: "draft",
      definition: def,
      change_summary: `Built from ${phase} task table v${taskVersion}`,
      created_by: null,
    });
  }
  let published = version!.status === "published";
  if (opts.publish && !published) {
    await publishVersionNow(template!.id, version!.id, opts.approverId ?? null);
    published = true;
  }
  return { templateId: template!.id, versionId: version!.id, published };
}

export async function requestKitTemplatePublish(input: {
  phase: KitPhase;
  access: OpsAccess;
  actorLabel: string;
}) {
  const t = await syncKitTemplate(input.phase);
  if (t.published) throw new ValidationError("This template is already published.");
  return requestPublish({
    templateId: t.templateId,
    versionId: t.versionId,
    access: input.access,
    actorLabel: input.actorLabel,
  });
}

// ---------------------------------------------------------------------------
// Leadership facts
// ---------------------------------------------------------------------------
export const FACT_KEYS = [
  "headcount",
  "work_cities",
  "entity_relationship",
  "retired_systems",
  "employer",
  "carrier",
] as const;
export type FactKey = (typeof FACT_KEYS)[number];

export type EmployerFacts = { legalName: string; address: string; phone: string };
export type CarrierFacts = { name: string; policyNumber: string; phone: string };

type FactRow = {
  key: string;
  value: unknown;
  source: string;
  set_by: string | null;
  set_by_label: string | null;
  set_at: string;
  history: unknown[];
};

export type AllFacts = KitFacts & {
  employer: EmployerFacts;
  carrier: CarrierFacts | null;
  sources: Record<string, { by: string | null; at: string | null; source: string }>;
};

export async function loadFacts(): Promise<AllFacts> {
  const rows = (await kitTablesReady()) ? await agentDb().select<FactRow>("ops_kit_facts", {}) : [];
  const get = <T>(k: FactKey) => rows.find((r) => r.key === k)?.value as T | undefined;
  const hc = get<{ exact: number | null; atLeast: number | null }>("headcount");
  const cities = get<{ confirmed: boolean; cities: string[] }>("work_cities");
  const sources: AllFacts["sources"] = {};
  for (const r of rows) sources[r.key] = { by: r.set_by_label, at: r.set_at, source: r.source };
  return {
    headcount: hc
      ? {
          exact: hc.exact,
          atLeast: hc.atLeast,
          source: rows.find((r) => r.key === "headcount")!.source,
        }
      : DEFAULT_FACTS.headcount,
    workCitiesConfirmed: cities?.confirmed ?? DEFAULT_FACTS.workCitiesConfirmed,
    staffCities: cities?.cities ?? [],
    entityRelationship:
      get<"dba" | "subsidiary" | null>("entity_relationship") ?? DEFAULT_FACTS.entityRelationship,
    retiredSystemsConfirmed: {
      ...DEFAULT_FACTS.retiredSystemsConfirmed,
      ...(get<Record<string, boolean>>("retired_systems") ?? {}),
    },
    // The package's Wage Theft note gives the employer details (STATUS: 04_and_15_WHERE_ARE_THEY).
    employer: get<EmployerFacts>("employer") ?? {
      legalName: "Acton Construction, Inc. dba Acton ADU",
      address: "1257 Dell Ave, Campbell, CA 95008",
      phone: "",
    },
    carrier: get<CarrierFacts>("carrier") ?? null,
    sources,
  };
}

const LEADERSHIP_FACTS: FactKey[] = [
  "headcount",
  "work_cities",
  "entity_relationship",
  "retired_systems",
];

export async function setFact(input: {
  key: FactKey;
  value: unknown;
  source: string;
  access: OpsAccess;
  actorLabel: string;
}): Promise<void> {
  if (LEADERSHIP_FACTS.includes(input.key) && !input.access.isLeadership)
    throw new AuthorizationError("Only the CEO or COO can state this.");
  requireOps(input.access, "configure");
  if (!(await kitTablesReady())) throw new ValidationError("Apply migration 087 first.");
  const value = normalizeFact(input.key, input.value);
  const prior = await selectOne<FactRow>("ops_kit_facts", { filters: [eq("key", input.key)] });
  const entry = {
    key: input.key,
    value,
    source: input.source.slice(0, 500) || "Stated in Sam Operations",
    set_by: input.access.userId,
    set_by_label: input.actorLabel,
    set_at: new Date().toISOString(),
    history: [
      ...((prior?.history as unknown[]) ?? []),
      ...(prior ? [{ value: prior.value, by: prior.set_by_label, at: prior.set_at }] : []),
    ].slice(-20),
  };
  if (prior) await agentDb().update("ops_kit_facts", [eq("key", input.key)], entry);
  else await agentDb().insert("ops_kit_facts", entry);
  await recordAudit({
    actor: actor(input.access, input.actorLabel),
    action: "ops.kit_fact_set",
    targetType: "ops_kit_fact",
    targetId: null,
    summary: `${input.actorLabel} stated ${input.key.replace(/_/g, " ")}.`,
  });
}

function normalizeFact(key: FactKey, v: unknown): unknown {
  const o = (v ?? {}) as Record<string, unknown>;
  switch (key) {
    case "headcount": {
      const exact =
        o.exact === null || o.exact === "" || o.exact === undefined ? null : Number(o.exact);
      if (exact !== null && (!Number.isInteger(exact) || exact < 1 || exact > 5000))
        throw new ValidationError("Headcount must be a whole number.");
      return { exact, atLeast: exact ?? (o.atLeast == null ? null : Number(o.atLeast)) };
    }
    case "work_cities": {
      const cities = (Array.isArray(o.cities) ? o.cities : String(o.cities ?? "").split(","))
        .map((c) => String(c).trim())
        .filter(Boolean)
        .slice(0, 30);
      return { confirmed: true, cities };
    }
    case "entity_relationship":
      if (v !== "dba" && v !== "subsidiary")
        throw new ValidationError('Choose "dba" (one employer) or "subsidiary" (two employers).');
      return v;
    case "retired_systems":
      return Object.fromEntries(Object.entries(o).map(([k, b]) => [k, Boolean(b)]));
    case "employer":
      return {
        legalName: String(o.legalName ?? "").slice(0, 200),
        address: String(o.address ?? "").slice(0, 300),
        phone: String(o.phone ?? "").slice(0, 40),
      };
    case "carrier":
      return {
        name: String(o.name ?? "").slice(0, 200),
        policyNumber: String(o.policyNumber ?? "").slice(0, 80),
        phone: String(o.phone ?? "").slice(0, 40),
      };
  }
}

// ---------------------------------------------------------------------------
// Package files Sam reads
// ---------------------------------------------------------------------------
type KitFileRow = {
  id: string;
  doc_id: string;
  document_id: string | null;
  filename: string;
  sha256: string;
  edition_label: string;
  features: ScanFeatures & { gaps?: { items: GapItem[]; decisions: string[] } };
  active: boolean;
  scanned_at: string;
};

const SEED_SCAN = seedScan as unknown as {
  scans: ScanFeatures[];
  gaps: { items: GapItem[]; decisions: string[] } | null;
};

export async function loadScans(): Promise<{
  scans: ScanFeatures[];
  gaps: { items: GapItem[]; decisions: string[] } | null;
  uploaded: Record<string, { filename: string; at: string; documentId: string | null }>;
}> {
  const files = (await kitTablesReady())
    ? await agentDb().select<KitFileRow>("ops_kit_files", { filters: [eq("active", true)] })
    : [];
  const uploaded: Record<string, { filename: string; at: string; documentId: string | null }> = {};
  for (const f of files)
    uploaded[f.doc_id] = { filename: f.filename, at: f.scanned_at, documentId: f.document_id };
  const replaced = new Set(files.map((f) => f.doc_id));
  const scans = [
    ...SEED_SCAN.scans.filter((s) => !(s.docId && replaced.has(s.docId))),
    ...files.filter((f) => f.doc_id !== "gaps").map((f) => f.features),
  ];
  const gapsFile = files.find((f) => f.doc_id === "gaps");
  return { scans, gaps: gapsFile?.features.gaps ?? SEED_SCAN.gaps, uploaded };
}

/** Store a package file for a register row (or the gaps list), scan it, and re-run QA. */
export async function uploadKitFile(input: {
  docId: string;
  filename: string;
  bytes: Buffer;
  access: OpsAccess;
  actorLabel: string;
}): Promise<{ docId: string; features: ScanFeatures }> {
  requireOps(input.access, "configure");
  if (!(await kitTablesReady())) throw new ValidationError("Apply migration 087 first.");
  const data = await loadKitData();
  const row = data.register.find((r) => r.docId === input.docId);
  if (!row && input.docId !== "gaps")
    throw new ValidationError(`${input.docId} isn't in the document register.`);
  const { extractDocumentText, extractDocxHtml } = await import("./extract");
  const bytes = new Uint8Array(input.bytes);
  const doc = await uploadOpsDocument({
    filename: input.filename,
    buffer: input.bytes,
    category: `kit:${input.docId}`,
    title: row ? `${row.document} (${input.docId})` : "Package gaps list",
    entityId: null,
    access: input.access,
    actorLabel: input.actorLabel,
  });
  const text = await extractDocumentText(bytes, input.filename).catch(() => "");
  const features = extractFeatures(text, {
    path: `${row?.folder ?? "1_READ_FIRST"}/${input.filename}`,
    folder: row?.folder ?? "1_READ_FIRST",
    file: input.filename,
    area: row ? "register" : "guide",
    docId: row ? input.docId : null,
  });
  const stored =
    input.docId === "gaps" && /\.docx$/i.test(input.filename)
      ? { ...features, gaps: parseGapsHtml(await extractDocxHtml(bytes)) }
      : features;
  await agentDb().update("ops_kit_files", [eq("doc_id", input.docId), eq("active", true)], {
    active: false,
  });
  await agentDb().insert("ops_kit_files", {
    doc_id: input.docId,
    document_id: doc.id,
    filename: input.filename,
    sha256: sha(bytes),
    edition_label: features.editionLines[0] ?? "",
    features: stored,
    active: true,
    created_by: input.access.userId,
  });
  await recordAudit({
    actor: actor(input.access, input.actorLabel),
    action: "ops.kit_file_uploaded",
    targetType: "ops_kit_file",
    targetId: doc.id,
    summary: `Uploaded ${input.filename} for ${input.docId}; edition lines: ${features.editionLines.join("; ") || "none found"}.`,
  });
  await runQa();
  return { docId: input.docId, features };
}

async function kitFileBytes(docId: string): Promise<Buffer> {
  const f = (await kitTablesReady())
    ? await selectOne<KitFileRow>("ops_kit_files", {
        filters: [eq("doc_id", docId), eq("active", true)],
      })
    : null;
  if (!f?.document_id)
    throw new ValidationError(
      `Upload the ${docId} template in Sam Operations → Package & QA → Register first (or run the package import).`,
    );
  return readOpsDocumentBytes(await getOpsDocument(f.document_id));
}

// ---------------------------------------------------------------------------
// Agency checks (each 1 January and on demand): read the agency PDF's edition line
// ---------------------------------------------------------------------------
type AgencyCheck = {
  checkedAt: string;
  lines: string[];
  mismatch: string | null;
  error: string | null;
};

export async function checkAgencySources(input: { access?: OpsAccess; docIds?: string[] } = {}) {
  if (input.access) requireOps(input.access, "configure");
  const data = await loadKitData();
  const { extractDocumentText } = await import("./extract");
  const results: Record<string, AgencyCheck> = {};
  for (const r of data.register.filter(
    (x) =>
      x.government &&
      /^https?:\/\/.+\.pdf$/i.test(x.sourceUrl) &&
      (!input.docIds || input.docIds.includes(x.docId)),
  )) {
    try {
      const res = await fetch(r.sourceUrl, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const features = extractFeatures(await extractDocumentText(bytes, "agency.pdf"), {
        path: r.sourceUrl,
        folder: "agency",
        file: r.sourceUrl,
        area: "other",
        docId: r.docId,
      });
      results[r.docId] = {
        checkedAt: new Date().toISOString(),
        lines: features.editionLines,
        mismatch: editionMismatch(r.edition, features.editionLines),
        error: null,
      };
    } catch (e) {
      results[r.docId] = {
        checkedAt: new Date().toISOString(),
        lines: [],
        mismatch: null,
        error: e instanceof Error ? e.message : "Fetch failed",
      };
    }
  }
  if (await kitTablesReady()) {
    const prior = await selectOne<FactRow>("ops_kit_facts", {
      filters: [eq("key", "agency_checks")],
    });
    const value = { ...((prior?.value as Record<string, AgencyCheck>) ?? {}), ...results };
    const row = {
      key: "agency_checks",
      value,
      source: "Agency pages",
      set_by_label: "Sam",
      set_at: new Date().toISOString(),
    };
    if (prior) await agentDb().update("ops_kit_facts", [eq("key", "agency_checks")], row);
    else await agentDb().insert("ops_kit_facts", { ...row, history: [] });
  }
  await runQa();
  return results;
}

async function agencyFlags(ctx: QaContext): Promise<QaFlag[]> {
  if (!(await kitTablesReady())) return [];
  const row = await selectOne<FactRow>("ops_kit_facts", { filters: [eq("key", "agency_checks")] });
  const checks = (row?.value as Record<string, AgencyCheck>) ?? {};
  const out: QaFlag[] = [];
  for (const [docId, c] of Object.entries(checks)) {
    const r = ctx.register.find((x) => x.docId === docId);
    if (!r || !c.mismatch) continue;
    const evidence = `Agency page ${r.sourceUrl} (checked ${c.checkedAt.slice(0, 10)}): ${c.mismatch}`;
    out.push({
      key: `edition_match:${docId}:agency`,
      ruleId: "edition_match",
      level: "BLOCK",
      scope: "register",
      docId,
      subject: `${r.document} (${docId})`,
      evidence,
      fix: `Replace the kit file from ${r.sourceUrl} before sending it to anyone.`,
      message: `${r.document} (${docId}): ${evidence}. Replace the kit file from ${r.sourceUrl} before sending it to anyone.`,
      clearsWhen: "Current edition loaded and register updated",
      cleared: null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// QA: run, sync flag state, clear, answer, override, use
// ---------------------------------------------------------------------------
type FlagRow = {
  key: string;
  rule_id: string;
  level: QaFlag["level"];
  scope: string;
  doc_id: string | null;
  subject: string;
  evidence: string;
  fix: string;
  message: string;
  clears_when: string;
  status: "open" | "resolved" | "cleared" | "answered";
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  cleared_by_label: string | null;
  cleared_note: string | null;
  cleared_evidence: string | null;
  answer: unknown;
};

async function dbClearances(): Promise<Clearance[]> {
  if (!(await kitTablesReady())) return [];
  const rows = await agentDb().select<FlagRow>("ops_qa_flags", {
    filters: [inList("status", ["cleared", "answered"])],
  });
  return rows.map((r) => ({
    key: r.key,
    by: r.cleared_by_label ?? "COO",
    at: r.resolved_at ?? r.last_seen_at,
    note: r.cleared_note ?? (r.answer ? `Answered: ${JSON.stringify(r.answer)}` : ""),
    evidence: r.cleared_evidence,
  }));
}

export async function buildQaContext(
  today = todayIso(),
): Promise<{ ctx: QaContext; data: KitData; facts: AllFacts }> {
  const [data, facts, scans, clear] = await Promise.all([
    loadKitData(),
    loadFacts(),
    loadScans(),
    dbClearances(),
  ]);
  return {
    data,
    facts,
    ctx: {
      today,
      register: data.register,
      rules: data.rules,
      scans: scans.scans,
      gaps: scans.gaps,
      tasks: [...data.onboarding, ...data.offboarding],
      facts,
      clearances: [...backlogClearances(data.backlog), ...clear],
    },
  };
}

/** Register, org, and checklist QA, synced into ops_qa_flags. */
export async function runQa(opts: { today?: string } = {}): Promise<{
  flags: QaFlag[];
  counts: ReturnType<typeof countByLevel>;
  newBlocks: QaFlag[];
}> {
  const { ctx } = await buildQaContext(opts.today);
  const flags = [...evaluateAll(ctx), ...(await agencyFlags(ctx))];
  const newBlocks = await syncFlags(flags, ["register", "org", "checklist"]);
  if (newBlocks.length)
    await postQaRegisterReport({ trigger: "block", newBlocks, flags }).catch(() => {});
  return { flags, counts: countByLevel(flags), newBlocks };
}

/** Upsert current flags; resolve flags in the same scopes that no longer fire. Returns new BLOCKs. */
async function syncFlags(flags: QaFlag[], scopes: string[], keyPrefix?: string): Promise<QaFlag[]> {
  if (!(await kitTablesReady())) return [];
  const existing = await agentDb().select<FlagRow>("ops_qa_flags", {
    filters: [inList("scope", scopes)],
  });
  const byKey = new Map(existing.map((r) => [r.key, r]));
  const now = new Date().toISOString();
  const newBlocks: QaFlag[] = [];
  for (const f of flags) {
    const row = byKey.get(f.key);
    const base = {
      rule_id: f.ruleId,
      level: f.level,
      scope: f.scope,
      doc_id: f.docId,
      subject: f.subject.slice(0, 300),
      evidence: f.evidence.slice(0, 2000),
      fix: f.fix.slice(0, 1000),
      message: f.message.slice(0, 2500),
      clears_when: f.clearsWhen.slice(0, 500),
      last_seen_at: now,
    };
    if (!row) {
      await agentDb()
        .insert("ops_qa_flags", {
          key: f.key,
          ...base,
          status: f.cleared ? "cleared" : "open",
          cleared_by_label: f.cleared?.by ?? null,
          cleared_note: f.cleared?.note ?? null,
          resolved_at: f.cleared ? now : null,
        })
        .catch((e) => {
          if (!isUniqueViolation(e)) throw e;
        });
      if (!f.cleared) {
        await qaEvent({
          flagKey: f.key,
          docId: f.docId,
          level: f.level,
          event: "raised",
          note: f.evidence,
        });
        if (f.level === "BLOCK") newBlocks.push(f);
      }
      continue;
    }
    const reopened =
      row.status === "resolved" ||
      ((row.status === "cleared" || row.status === "answered") && !f.cleared);
    await agentDb().update("ops_qa_flags", [eq("key", f.key)], {
      ...base,
      ...(reopened ? { status: "open", resolved_at: null } : {}),
    });
    if (reopened) {
      await qaEvent({
        flagKey: f.key,
        docId: f.docId,
        level: f.level,
        event: "reopened",
        note: f.evidence,
      });
      if (f.level === "BLOCK") newBlocks.push(f);
    }
  }
  const current = new Set(flags.map((f) => f.key));
  for (const r of existing) {
    if (current.has(r.key) || r.status !== "open") continue;
    if (keyPrefix && !r.key.endsWith(keyPrefix)) continue;
    await agentDb().update("ops_qa_flags", [eq("key", r.key)], {
      status: "resolved",
      resolved_at: now,
    });
    await qaEvent({
      flagKey: r.key,
      docId: r.doc_id,
      level: r.level,
      event: "resolved",
      note: "No longer detected",
    });
  }
  return newBlocks;
}

async function qaEvent(e: {
  flagKey: string;
  docId: string | null;
  level: string | null;
  event:
    | "raised"
    | "resolved"
    | "used"
    | "cleared"
    | "reopened"
    | "overridden"
    | "answered"
    | "escalated";
  approvalId?: string | null;
  actionId?: string | null;
  actorId?: string | null;
  actorLabel?: string | null;
  note?: string;
}) {
  if (!(await kitTablesReady())) return;
  await agentDb().insert("ops_qa_events", {
    flag_key: e.flagKey,
    doc_id: e.docId,
    level: e.level,
    event: e.event,
    approval_id: e.approvalId ?? null,
    action_id: e.actionId ?? null,
    actor_id: e.actorId ?? null,
    actor_label: e.actorLabel ?? "Sam",
    note: e.note?.slice(0, 1000) ?? null,
  });
}

export async function listFlags(filter: { status?: string[] } = {}): Promise<FlagRow[]> {
  if (!(await kitTablesReady())) return [];
  return agentDb().select<FlagRow>("ops_qa_flags", {
    filters: filter.status ? [inList("status", filter.status)] : [],
    order: { col: "last_seen_at", ascending: false },
    limit: 500,
  });
}

export async function flagHistory(key: string) {
  if (!(await kitTablesReady())) return [];
  return agentDb().select("ops_qa_events", {
    filters: [eq("flag_key", key)],
    order: { col: "created_at", ascending: false },
    limit: 50,
  });
}

/** Record that the owner confirmed or fixed it. BLOCK and ASK need the CEO or COO. */
export async function clearFlag(input: {
  key: string;
  note: string;
  access: OpsAccess;
  actorLabel: string;
}): Promise<void> {
  const row = await selectOne<FlagRow>("ops_qa_flags", { filters: [eq("key", input.key)] });
  if (!row) throw new NotFoundError("Flag not found.");
  if (row.level !== "WARN" && !input.access.isLeadership)
    throw new AuthorizationError("Only the CEO or COO can clear a BLOCK or ASK.");
  requireOps(input.access, "configure");
  if (input.note.trim().length < 10)
    throw new ValidationError(
      "Say what clears it (at least 10 characters), e.g. which edition was loaded.",
    );
  await agentDb().update("ops_qa_flags", [eq("key", input.key)], {
    status: "cleared",
    resolved_at: new Date().toISOString(),
    cleared_by: input.access.userId,
    cleared_by_label: input.actorLabel,
    cleared_note: input.note.slice(0, 1000),
    cleared_evidence: row.evidence,
  });
  await qaEvent({
    flagKey: input.key,
    docId: row.doc_id,
    level: row.level,
    event: "cleared",
    actorId: input.access.userId,
    actorLabel: input.actorLabel,
    note: input.note,
  });
  await recordAudit({
    actor: actor(input.access, input.actorLabel),
    action: "ops.qa_cleared",
    targetType: "ops_qa_flag",
    targetId: null,
    summary: `${input.actorLabel} cleared ${row.level} ${row.rule_id} on ${row.subject}: ${input.note.slice(0, 200)}`,
  });
}

/** The COO answers an ASK. Known questions also update the matching fact. */
export async function answerFlag(input: {
  key: string;
  answer: string;
  access: OpsAccess;
  actorLabel: string;
}): Promise<void> {
  if (!input.access.isLeadership)
    throw new AuthorizationError("Only the CEO or COO answers Sam's questions.");
  const row = await selectOne<FlagRow>("ops_qa_flags", { filters: [eq("key", input.key)] });
  if (!row) throw new NotFoundError("Question not found.");
  if (row.level !== "ASK") throw new ValidationError("Only ASK flags take an answer.");
  const answer = input.answer.trim();
  if (!answer) throw new ValidationError("Write the answer.");
  const fact = (key: FactKey, value: unknown) =>
    setFact({
      key,
      value,
      source: `Answer to Sam: ${row.subject}`,
      access: input.access,
      actorLabel: input.actorLabel,
    });
  if (input.key === "headcount_threshold:org:headcount") {
    const n = Number(/\d+/.exec(answer)?.[0]);
    if (!n) throw new ValidationError("Give the headcount as a number.");
    await fact("headcount", { exact: n });
  } else if (input.key === "local_ordinance:org:work_cities") {
    await fact("work_cities", { cities: answer.split(/[,;\n]/) });
  } else if (input.key === "entity_mismatch:org:entity_relationship") {
    const v = /subsid|separate|two/i.test(answer)
      ? "subsidiary"
      : /dba|one|same/i.test(answer)
        ? "dba"
        : null;
    if (!v)
      throw new ValidationError('Answer "dba" (one employer) or "subsidiary" (two employers).');
    await fact("entity_relationship", v);
  } else if (input.key.startsWith("renamed_reference:org:retired:")) {
    const name = input.key.split(":").pop()!;
    const facts = await loadFacts();
    const yes = /^(y|yes|retired|confirm)/i.test(answer);
    await fact("retired_systems", { ...facts.retiredSystemsConfirmed, [name]: yes });
  }
  await agentDb().update("ops_qa_flags", [eq("key", input.key)], {
    status: "answered",
    answer: { text: answer.slice(0, 1000), by: input.actorLabel, at: new Date().toISOString() },
    resolved_at: new Date().toISOString(),
    cleared_by: input.access.userId,
    cleared_by_label: input.actorLabel,
    cleared_note: `Answered: ${answer.slice(0, 500)}`,
    cleared_evidence: row.evidence,
  });
  await qaEvent({
    flagKey: input.key,
    docId: row.doc_id,
    level: row.level,
    event: "answered",
    actorId: input.access.userId,
    actorLabel: input.actorLabel,
    note: answer,
  });
  await runQa();
}

/** A CEO/COO approved a request carrying BLOCK flags: log the override with their name. */
export async function recordQaOverride(input: {
  approvalId: string;
  actionId: string;
  flags: QaFlagSummary[];
  deciderId: string;
  reason: string;
}): Promise<void> {
  const { getReportStore } = await import("@/lib/research/report-store");
  const profile = await getReportStore()
    .getProfile(input.deciderId)
    .catch(() => null);
  const name = (profile as { full_name?: string } | null)?.full_name ?? "CEO/COO";
  for (const f of input.flags)
    await qaEvent({
      flagKey: f.key,
      docId: null,
      level: f.level,
      event: "overridden",
      approvalId: input.approvalId,
      actionId: input.actionId,
      actorId: input.deciderId,
      actorLabel: name,
      note: input.reason,
    });
  await recordAudit({
    actor: { userId: input.deciderId, label: name },
    action: "ops.qa_override",
    targetType: "approval",
    targetId: input.approvalId,
    summary: `${name} overrode ${input.flags.length} BLOCK flag(s): ${input.flags
      .map((f) => f.subject)
      .join("; ")
      .slice(0, 300)}. Reason: ${input.reason.slice(0, 300)}`,
  });
  await postQaRegisterReport({
    trigger: "override",
    overrides: { name, reason: input.reason, flags: input.flags },
  }).catch(() => {});
}

/**
 * An approved request carried these flags. WARN uses are counted per document: three in 90
 * days escalate to the COO as a register item.
 */
export async function recordQaUse(flags: QaFlagSummary[], approvalId: string): Promise<void> {
  if (!(await kitTablesReady())) return;
  const warnDocs = new Set<string>();
  for (const f of flags) {
    const row = await selectOne<FlagRow>("ops_qa_flags", { filters: [eq("key", f.key)] });
    await qaEvent({
      flagKey: f.key,
      docId: row?.doc_id ?? null,
      level: f.level,
      event: "used",
      approvalId,
    });
    if (f.level === "WARN" && row?.doc_id) warnDocs.add(row.doc_id);
  }
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  for (const docId of warnDocs) {
    const events = await agentDb().select<{
      event: string;
      level: string | null;
      created_at: string;
      approval_id: string | null;
    }>("ops_qa_events", { filters: [eq("doc_id", docId), inList("event", ["used", "escalated"])] });
    const recent = events.filter((e) => e.created_at >= since);
    const uses = new Set(
      recent.filter((e) => e.event === "used" && e.level === "WARN").map((e) => e.approval_id),
    );
    if (uses.size >= 3 && !recent.some((e) => e.event === "escalated")) {
      await qaEvent({
        flagKey: `register:${docId}`,
        docId,
        level: "WARN",
        event: "escalated",
        note: `${uses.size} approved uses with warnings in 90 days`,
      });
      await postQaRegisterReport({ trigger: "escalation", docId, uses: uses.size }).catch(() => {});
    }
  }
}

// ---------------------------------------------------------------------------
// Vacancies: pay scale (SB 1162)
// ---------------------------------------------------------------------------
export async function vacancyQa(vacancy: { title: string; text: string; payRange: string | null }) {
  const { ctx } = await buildQaContext();
  return evaluateVacancy(ctx, vacancy);
}

export function summarizeFlags(flags: QaFlag[]): QaFlagSummary[] {
  return flags
    .filter((f) => !f.cleared)
    .map((f) => ({
      key: f.key,
      ruleId: f.ruleId,
      level: f.level,
      subject: f.subject,
      message: f.message,
      clearsWhen: f.clearsWhen,
    }));
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------
export type KitCaseRow = {
  id: string;
  instance_id: string;
  phase: KitPhase;
  reference: string;
  person_id: string | null;
  entity_label: string | null;
  task_version: number;
  register_version: number;
  facts: HireFacts;
  dates: Partial<Record<DeadlineAnchor | "offer_date", string | null>> & {
    separation_type?: string;
  };
  windows: Record<string, string>;
  packet: PacketResult;
  filled: Record<string, string>;
  evaluation: {
    tasks?: Array<{
      taskId: string;
      due: string | null;
      done: boolean;
      reminders: string[];
      blocked: boolean;
    }>;
    flags?: QaFlagSummary[];
    outdoorBlocked?: boolean;
    finalPay?: { due: string | null; rule: string } | null;
  };
  last_evaluated_at: string | null;
  created_at: string;
};

export type CaseInput = {
  phase: KitPhase;
  personId: string;
  facts: HireFacts;
  dates: {
    start_date?: string | null;
    offer_date?: string | null;
    last_day?: string | null;
    notice_date?: string | null;
  };
  separationType?: HireFacts["separation"];
  hiringManagerProfileId?: string | null;
  entityLabel?: string | null;
};

async function entityName(person: PersonRow, override?: string | null): Promise<string | null> {
  if (override) return override;
  if (!person.entity_id) return null;
  const entities = await listEntities();
  return entities.find((e) => e.id === person.entity_id)?.name ?? null;
}

function tasksFor(data: KitData, phase: KitPhase) {
  return phase === "onboarding" ? data.onboarding : data.offboarding;
}

/** Preview a case: packet, QA, task applicability, due dates. Nothing is stored. */
export async function previewKitCase(input: CaseInput, access: OpsAccess) {
  requireOps(access, "viewAll");
  const person = await selectOne<PersonRow>("ops_people", { filters: [eq("id", input.personId)] });
  if (!person)
    throw new NotFoundError("Choose the employee record first (Employees or Recruitment).");
  const { ctx, data, facts } = await buildQaContext();
  const headcount = facts.headcount.exact ?? facts.headcount.atLeast;
  const hire: HireFacts = {
    ...input.facts,
    headcount,
    separation: input.separationType ?? input.facts.separation ?? null,
  };
  const entity = await entityName(person, input.entityLabel);
  const registerFlags = evaluateAll(ctx);
  const packet = evaluatePacket(ctx, {
    phase: input.phase,
    facts: hire,
    entity,
    filled: [],
    registerFlags,
  });
  const dates = {
    start_date: input.dates.start_date ?? null,
    last_day: input.dates.last_day ?? null,
    notice_date: input.dates.notice_date ?? null,
  };
  const finalPay =
    input.phase === "offboarding"
      ? finalPayDue(hire.separation ?? null, {
          last_day: dates.last_day,
          notice_date: dates.notice_date,
        } as never)
      : null;
  const tasks = tasksFor(data, input.phase).map((t) => {
    const a = taskApplies(t, hire);
    const due =
      /final pay/i.test(t.deadlineText) && finalPay?.due
        ? finalPay.due
        : dueDate(t.deadline, dates);
    return {
      id: t.id,
      task: t.task,
      owner: t.ownerText,
      applies: a.applies,
      reason: a.reason,
      due,
      approval: t.approvalText,
      deadline: t.deadlineText,
    };
  });
  const missing: string[] = [];
  if (input.phase === "onboarding" && !dates.start_date) missing.push("Start date");
  if (input.phase === "offboarding") {
    if (!dates.last_day) missing.push("Last day");
    if (!dates.notice_date) missing.push("Notice date");
    if (!hire.separation) missing.push("Separation type");
  }
  if (!entity)
    missing.push("Legal entity (Acton Construction or Acton ADU) on the employee record");
  for (const d of packet.included)
    for (const f of d.unknownFacts) if (!missing.includes(f)) missing.push(f);
  return {
    person: {
      id: person.id,
      name: person.full_name,
      testRecord: person.test_record,
      bambooId: person.bamboohr_id,
    },
    entity,
    hire,
    packet,
    tasks,
    finalPay,
    missing,
    blocking: packet.blocking,
    offboardingActive: data.offboardingActive,
    versions: data.versions,
  };
}

function caseReference(): string {
  return `KC-${randomBytes(3).toString("hex").toUpperCase()}`;
}

export async function startKitCase(
  input: CaseInput & {
    mode: "live" | "test";
    reason: string;
    idempotencyKey?: string;
    access: OpsAccess;
    actorLabel: string;
  },
) {
  requireOps(input.access, "configure");
  if (!(await kitTablesReady()))
    throw new ValidationError("Apply migration 087 before starting kit cases.");
  const preview = await previewKitCase(input, input.access);
  const data = await loadKitData();
  if (input.phase === "offboarding" && !data.offboardingActive)
    throw new ValidationError(
      "The offboarding task table is still a draft. The COO reviews it and requests activation in Package & QA → Versions.",
    );
  if (input.mode === "live" && preview.person.testRecord)
    throw new ValidationError("Test employee records can only start test cases.");
  const hardMissing = preview.missing.filter((m) =>
    ["Start date", "Last day", "Notice date", "Separation type"].includes(m),
  );
  if (hardMissing.length) throw new ValidationError(`Missing: ${hardMissing.join(", ")}.`);
  const tpl = await syncKitTemplate(input.phase);
  if (!tpl.published)
    throw new ValidationError(
      `The ${input.phase} workflow isn't published yet. Leadership publishes it from Package & QA (one approval), then cases can start.`,
    );
  const tasks = tasksFor(data, input.phase);
  const stepOverrides: NonNullable<Parameters<typeof startWorkflow>[0]["stepOverrides"]> = {};
  for (const t of tasks) {
    const p = preview.tasks.find((x) => x.id === t.id)!;
    stepOverrides[stepKey(t.id)] = p.applies
      ? {
          dueAt: p.due,
          data: {
            kit: { taskId: t.id, reason: p.reason, deadline: t.deadlineText, samRole: t.samRole },
          },
        }
      : {
          status: "not_applicable",
          dueAt: null,
          data: { notApplicable: { reason: p.reason, by: null, at: new Date().toISOString() } },
        };
  }
  const reference = caseReference();
  const flags = summarizeFlags(preview.packet.flags);
  const instance = await startWorkflow({
    templateId: tpl.templateId,
    entityId: (await selectOne<PersonRow>("ops_people", { filters: [eq("id", input.personId)] }))!
      .entity_id,
    personId: input.personId,
    subjectLabel: `${input.phase === "onboarding" ? "Onboarding" : "Offboarding"} ${reference}`,
    inputs:
      input.phase === "onboarding"
        ? {
            start_date: input.dates.start_date ?? "",
            offer_date: input.dates.offer_date ?? "",
            ...(input.hiringManagerProfileId
              ? { hiring_manager: input.hiringManagerProfileId }
              : {}),
          }
        : {
            end_date: input.dates.last_day ?? "",
            notice_date: input.dates.notice_date ?? "",
            separation_type: preview.hire.separation ?? "",
            ...(input.hiringManagerProfileId
              ? { hiring_manager: input.hiringManagerProfileId }
              : {}),
          },
    mode: input.mode,
    reason: input.reason || (input.mode === "test" ? "Test case with a synthetic record" : ""),
    idempotencyKey: input.idempotencyKey,
    access: input.access,
    actorLabel: input.actorLabel,
    stepOverrides,
    qa: flags,
    evidence: [
      `Packet: ${preview.packet.included.length} documents for ${preview.entity ?? "unknown entity"}`,
      preview.missing.length ? `Missing inputs: ${preview.missing.join(", ")}` : "",
      `Task table v${data.versions[input.phase === "onboarding" ? "onboarding_tasks" : "offboarding_tasks"].version}, register v${data.versions.register.version}`,
    ].filter(Boolean),
  });
  const [row] = await agentDb().insert<KitCaseRow>("ops_kit_cases", {
    instance_id: instance.id,
    phase: input.phase,
    reference,
    person_id: input.personId,
    entity_label: preview.entity,
    task_version:
      data.versions[input.phase === "onboarding" ? "onboarding_tasks" : "offboarding_tasks"]
        .version,
    register_version: data.versions.register.version,
    facts: preview.hire,
    dates: { ...input.dates, separation_type: preview.hire.separation ?? undefined },
    windows: {},
    packet: preview.packet,
    filled: {},
    evaluation: { finalPay: preview.finalPay },
  });
  await recordAudit({
    actor: actor(input.access, input.actorLabel),
    action: "ops.kit_case_requested",
    targetType: "ops_kit_case",
    targetId: row!.id,
    summary: `Requested ${input.phase} case ${reference} (${input.mode}) with ${flags.length} QA flag(s); waiting for CEO/COO approval.`,
  });
  return { case: row!, instance, preview };
}

export async function listKitCases(
  access: OpsAccess,
): Promise<Array<KitCaseRow & { status: string; subject: string }>> {
  if (!(await kitTablesReady())) return [];
  requireOps(access, "viewAll");
  const cases = await agentDb().select<KitCaseRow>("ops_kit_cases", {
    order: { col: "created_at", ascending: false },
    limit: 100,
  });
  const instances = cases.length
    ? await agentDb().select<InstanceRow>("ops_workflow_instances", {
        filters: [
          inList(
            "id",
            cases.map((c) => c.instance_id),
          ),
        ],
      })
    : [];
  return cases.map((c) => {
    const i = instances.find((x) => x.id === c.instance_id);
    return { ...c, status: i?.status ?? "unknown", subject: i?.subject_label ?? c.reference };
  });
}

async function loadCase(caseId: string): Promise<KitCaseRow> {
  const c = await selectOne<KitCaseRow>("ops_kit_cases", { filters: [eq("id", caseId)] });
  if (!c) throw new NotFoundError("Case not found.");
  return c;
}

export async function kitCaseDetail(caseId: string, access: OpsAccess) {
  requireOps(access, "viewAll");
  const c = await loadCase(caseId);
  const detail = await getInstanceDetail(c.instance_id);
  const flags = (await listFlags()).filter((f) => f.key.endsWith(`@${c.reference}`));
  return { case: c, instance: detail.instance, steps: detail.steps, flags };
}

/** Record a window end the case needs, e.g. the benefits enrollment deadline (D06). */
export async function setCaseWindow(input: {
  caseId: string;
  taskId: string;
  date: string;
  access: OpsAccess;
}) {
  requireOps(input.access, "configure");
  const c = await loadCase(input.caseId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new ValidationError("Use a date.");
  await agentDb().update("ops_kit_cases", [eq("id", c.id)], {
    windows: { ...c.windows, [input.taskId]: input.date },
  });
  return evaluateKitCase(c.id);
}

const DONE = new Set(["completed", "not_applicable", "skipped"]);

/** Deadline arithmetic and escalation points for one case; syncs case flags and reminders. */
export async function evaluateKitCase(caseId: string, today = todayIso()) {
  const c = await loadCase(caseId);
  const detail = await getInstanceDetail(c.instance_id);
  if (["cancelled", "pending_approval"].includes(detail.instance.status)) return c;
  const { ctx, data } = await buildQaContext(today);
  const all = tasksFor(data, c.phase);
  const doneIds = detail.steps
    .filter((s: StepRow) => DONE.has(s.status))
    .map((s: StepRow) => s.step_key.toUpperCase());
  const applicable = all.filter((t) =>
    detail.steps.some(
      (s: StepRow) => s.step_key === stepKey(t.id) && s.status !== "not_applicable",
    ),
  );
  const finalPay = c.phase === "offboarding" ? (c.evaluation.finalPay ?? null) : null;
  const states = evaluateCase(ctx, {
    tasks: applicable,
    dates: {
      start_date: c.dates.start_date ?? null,
      last_day: c.dates.last_day ?? null,
      notice_date: c.dates.notice_date ?? null,
    },
    done: doneIds,
    windows: c.windows,
    finalPayDue: finalPay?.due ?? null,
    subjectLabel: c.reference,
  });
  const flags = states
    .flatMap((s) => s.flags)
    .map((f) => ({ ...f, key: `${f.key}@${c.reference}` }));
  await syncFlags(flags, ["case"], `@${c.reference}`);
  const roles = await getOpsRoles();
  for (const s of states) {
    if (!s.reminders.length && !s.blocked) continue;
    const step = detail.steps.find((x: StepRow) => x.step_key === stepKey(s.taskId));
    if (!step) continue;
    for (const r of s.reminders) {
      await agentDb()
        .insert("ops_reminders", {
          ref_type: "kit_case",
          ref_id: step.id,
          threshold: `${s.taskId}:${r}`,
          recipient_profile_id: r.startsWith("BLOCK") ? roles.coo : step.assignee_profile_id,
          channel: "in_app",
          message: `${c.reference} ${s.taskId}: ${r.startsWith("BLOCK") ? "BLOCKED — " : ""}${step.title}${s.due ? ` (due ${s.due})` : ""}`,
        })
        .catch((e) => {
          if (!isUniqueViolation(e)) throw e;
        });
    }
    if (s.blocked && !(step.last_error ?? "").startsWith("BLOCK"))
      await agentDb().update("ops_workflow_steps", [eq("id", step.id)], {
        last_error: `BLOCK: ${s.flags[0]?.evidence ?? "checklist block point reached"}. The COO has been told.`,
      });
  }
  const outdoorBlocked =
    c.phase === "onboarding" && c.facts.roles.includes("field") && !doneIds.includes("D10");
  const [updated] = await agentDb().update<KitCaseRow>("ops_kit_cases", [eq("id", c.id)], {
    evaluation: {
      ...c.evaluation,
      tasks: states.map(({ flags: _f, ...rest }) => rest),
      flags: summarizeFlags(flags),
      outdoorBlocked,
    },
    last_evaluated_at: new Date().toISOString(),
  });
  return updated ?? c;
}

// ---------------------------------------------------------------------------
// Per-hire documents and actions
// ---------------------------------------------------------------------------
export async function fillCaseDocument(input: {
  caseId: string;
  kind: "wage_theft" | "equipment_loan";
  values: Record<string, unknown>;
  access: OpsAccess;
  actorLabel: string;
}) {
  requireOps(input.access, "configure");
  const c = await loadCase(input.caseId);
  const person = (await selectOne<PersonRow>("ops_people", {
    filters: [eq("id", c.person_id ?? "-")],
  }))!;
  if (!person) throw new NotFoundError("The case's employee record is missing.");
  const facts = await loadFacts();
  let bytes: Uint8Array;
  let filename: string;
  let docId: string;
  if (input.kind === "wage_theft") {
    if (c.facts.exempt === true)
      throw new ValidationError("The Wage Theft notice is for non-exempt hires.");
    docId = "G04";
    const v = input.values as Partial<WageTheftData>;
    const data: WageTheftData = {
      employeeName: person.full_name,
      startDate: c.dates.start_date ?? "",
      employerLegalName: facts.employer.legalName,
      employerAddress: facts.employer.address,
      employerPhone: facts.employer.phone,
      carrierName: facts.carrier?.name ?? "",
      carrierPolicyNumber: facts.carrier?.policyNumber ?? "",
      carrierPhone: facts.carrier?.phone ?? "",
      payRate: "",
      payBasis: "",
      overtimeRate: "",
      regularPayday: "",
      ...v,
    };
    bytes = await fillWageTheftNotice(new Uint8Array(await kitFileBytes(docId)), data);
    filename = `Wage_Theft_Notice_${c.reference}.pdf`;
  } else {
    docId = "A06";
    const items = (input.values.items as EquipmentItem[]) ?? [];
    bytes = await fillEquipmentLoan(new Uint8Array(await kitFileBytes(docId)), {
      employeeName: person.full_name,
      entityName: c.entity_label ?? facts.employer.legalName,
      date: String(input.values.date ?? c.dates.start_date ?? ""),
      items,
    });
    filename = `Equipment_Loan_Agreement_${c.reference}.docx`;
  }
  const doc = await uploadOpsDocument({
    filename,
    buffer: Buffer.from(bytes),
    category: `kit:${docId}:filled`,
    title: `${docId === "G04" ? "Wage Theft notice" : "Equipment Loan Agreement"} — ${c.reference}`,
    entityId: person.entity_id,
    personId: person.id,
    instanceId: c.instance_id,
    access: input.access,
    actorLabel: input.actorLabel,
  });
  const filled = { ...c.filled, [docId]: doc.id };
  const { ctx } = await buildQaContext();
  const packet = evaluatePacket(ctx, {
    phase: c.phase,
    facts: c.facts,
    entity: c.entity_label,
    filled: Object.keys(filled),
  });
  await agentDb().update("ops_kit_cases", [eq("id", c.id)], { filled, packet });
  await recordAudit({
    actor: actor(input.access, input.actorLabel),
    action: "ops.kit_document_filled",
    targetType: "ops_kit_case",
    targetId: c.id,
    summary: `Prepared ${filename} for ${c.reference}; HR spot-checks the figures before it is sent.`,
  });
  return { documentId: doc.id, filename };
}

type CaseActionKind =
  | "create_bamboohr_record"
  | "assign_packet"
  | "welcome_email"
  | "upload_filled"
  | "training_record"
  | "chase"
  | "survey_launch";

const TASK_ACTIONS: Record<string, CaseActionKind> = {
  P04: "create_bamboohr_record",
  P05: "assign_packet",
  P06: "welcome_email",
  P07: "upload_filled",
  P09: "upload_filled",
  D02: "chase",
  D03: "chase",
  D04: "chase",
  D05: "chase",
  D08: "training_record",
  D09: "training_record",
  D10: "training_record",
  M04: "training_record",
  M07: "survey_launch",
  O13: "create_bamboohr_record",
};
const TRAINING: Record<string, "iipp" | "wvpp" | "heat_illness" | "harassment_prevention"> = {
  D08: "iipp",
  D09: "wvpp",
  D10: "heat_illness",
  M04: "harassment_prevention",
};

export function caseActionFor(taskId: string): CaseActionKind | null {
  return TASK_ACTIONS[taskId] ?? null;
}

/**
 * Sam prepares the action a task calls for and asks the CEO/COO to approve it. The approval
 * carries the QA flags for the documents involved. Completing the action completes the step.
 */
export async function proposeCaseAction(input: {
  caseId: string;
  taskId: string;
  values: Record<string, string>;
  access: OpsAccess;
  actorLabel: string;
}): Promise<ActionRow> {
  requireOps(input.access, "configure");
  const c = await loadCase(input.caseId);
  const kind = caseActionFor(input.taskId);
  if (!kind)
    throw new ValidationError(
      `${input.taskId} is tracked only; a person completes it with evidence.`,
    );
  const detail = await getInstanceDetail(c.instance_id);
  if (detail.instance.status !== "active")
    throw new ValidationError("The case starts once leadership approves it.");
  const step = detail.steps.find((s: StepRow) => s.step_key === stepKey(input.taskId));
  if (!step) throw new NotFoundError("That task isn't in this case.");
  if (DONE.has(step.status)) throw new ValidationError("That task is already done.");
  const person = (await selectOne<PersonRow>("ops_people", {
    filters: [eq("id", c.person_id ?? "-")],
  }))!;
  const docFlags = (ids: string[]) =>
    summarizeFlags(
      c.packet.flags.filter(
        (f) =>
          f.docId &&
          ids.includes(f.docId) &&
          !(f.ruleId === "personal_data_in_template" && c.filled[f.docId]),
      ),
    );
  const needBamboo = () => {
    if (!person.bamboohr_id)
      throw new ValidationError("Link the employee's BambooHR record first (P04).");
    return person.bamboohr_id;
  };
  const base = {
    logicalKey: `kit:${c.reference}:${input.taskId}`,
    mode: detail.instance.mode,
    instanceId: c.instance_id,
    stepId: step.id,
    entityId: person.entity_id,
    requestedBy: actor(input.access, input.actorLabel),
  };
  let action: ActionRow;
  switch (kind) {
    case "create_bamboohr_record": {
      if (input.taskId === "O13") {
        action = await proposeAction({
          ...base,
          actionType: "bamboohr_update",
          title: `${c.reference} O13: update BambooHR for the separation`,
          summary:
            "Record the separation in BambooHR (termination fields are entered by HR in BambooHR).",
          payload: {
            operation: "assign_packet",
            employeeId: needBamboo(),
            documents: [
              "Termination date, reason, rehire eligibility (entered by HR)",
              "Separation documents filed",
            ],
            packetName: "Separation record",
          },
          display: {
            target: person.full_name,
            effect: "HR records the separation in BambooHR; Sam tracks it to confirmation.",
          },
          qa: docFlags(["S01", "S02", "S03", "S04"]),
          risk: "high",
        });
        break;
      }
      const [first, ...rest] = person.full_name.trim().split(/\s+/);
      action = await proposeAction({
        ...base,
        actionType: "bamboohr_update",
        title: `${c.reference} P04: create the BambooHR record`,
        summary: `Create ${person.full_name} under ${c.entity_label ?? "the employee's entity"}.`,
        payload: {
          operation: "create_employee",
          firstName: first ?? "",
          lastName: rest.join(" "),
          fields: Object.fromEntries(
            Object.entries({
              hireDate: c.dates.start_date ?? "",
              jobTitle: person.position ?? "",
              department: person.department ?? "",
              division: c.entity_label ?? "",
              location: c.facts.workCity ?? "",
              workEmail: person.work_email ?? "",
            }).filter(([, v]) => v),
          ),
        },
        display: {
          target: `${person.full_name} (${c.entity_label ?? "entity unknown"})`,
          effect:
            "A new BambooHR employee record. The manager confirms the details; pick the Office or Field template in BambooHR.",
          dataChanges: [
            { field: "Name", current: null, proposed: person.full_name },
            { field: "Hire date", current: null, proposed: c.dates.start_date ?? "" },
            { field: "Job title", current: null, proposed: person.position ?? "" },
            { field: "Entity (division)", current: null, proposed: c.entity_label ?? "" },
          ],
        },
        qa: summarizeFlags(c.packet.flags.filter((f) => f.ruleId === "entity_mismatch")),
        risk: "high",
      });
      break;
    }
    case "assign_packet": {
      const docs = c.packet.included.map(
        (d) => `${d.docId} ${d.document}${d.needsFill ? " (fill per hire first)" : ""}`,
      );
      action = await proposeAction({
        ...base,
        actionType: "bamboohr_update",
        title: `${c.reference} P05: assign the New Hire Packet`,
        summary: `${docs.length} documents by role track, each QA-checked against the register.`,
        payload: {
          operation: "assign_packet",
          employeeId: person.bamboohr_id ?? undefined,
          employeeName: person.full_name,
          packetName: c.facts.roles.includes("field") ? "Field" : "Office",
          documents: docs,
          dueDate: c.dates.start_date ? addBusinessDaysSigned(c.dates.start_date, -3) : undefined,
        },
        display: {
          target: person.full_name,
          effect: "The packet is sent to the employee to complete before Day 1.",
          evidence: docs,
        },
        qa: summarizeFlags(c.packet.flags),
        risk: "high",
      });
      break;
    }
    case "welcome_email": {
      if (!person.personal_email)
        throw new ValidationError("Add the hire's personal email to the employee record.");
      const v = input.values;
      const missing = ["arrivalTime", "address", "parking", "dressCode"].filter(
        (k) => !v[k]?.trim(),
      );
      if (missing.length) throw new ValidationError(`Fill in: ${missing.join(", ")}.`);
      const body = [
        `Hi ${person.full_name.split(" ")[0]},`,
        "",
        `Welcome to ${c.entity_label ?? "Acton"}! We're glad you're joining us on ${c.dates.start_date}.`,
        "",
        `When: ${c.dates.start_date} at ${v.arrivalTime}`,
        `Where: ${v.address}`,
        `Parking: ${v.parking}`,
        `Dress code: ${v.dressCode}`,
        "",
        "Please bring:",
        "• Your I-9 identity documents: one from List A, or one from List B and one from List C (originals, not copies)",
        "• A voided check for direct deposit",
        "",
        "Your new-hire packet is in BambooHR; please complete it before your first day.",
        "",
        v.signature?.trim() || "The Acton team",
      ].join("\n");
      action = await proposeAction({
        ...base,
        actionType: "send_email",
        title: `${c.reference} P06: welcome email`,
        summary: `Welcome email to ${person.full_name}.`,
        payload: {
          to: person.personal_email,
          subject: `Welcome to ${c.entity_label ?? "Acton"} — your first day`,
          body,
        },
        display: {
          target: person.personal_email,
          effect: "Email to the new hire.",
          evidence: [body],
        },
        risk: "medium",
      });
      break;
    }
    case "upload_filled": {
      const docId = input.taskId === "P07" ? "G04" : "A06";
      const documentId = c.filled[docId];
      if (!documentId)
        throw new ValidationError(
          `Prepare the ${docId === "G04" ? "Wage Theft notice" : "Equipment Loan Agreement"} for this hire first.`,
        );
      action = await proposeAction({
        ...base,
        actionType: "bamboohr_update",
        title: `${c.reference} ${input.taskId}: ${docId === "G04" ? "Wage Theft notice" : "Equipment Loan Agreement"} to the employee`,
        summary: "Upload the filled document to the employee's BambooHR packet for signature.",
        payload: {
          operation: "upload_file",
          employeeId: needBamboo(),
          documentId,
          category: input.values.category || "Onboarding",
        },
        display: {
          target: person.full_name,
          effect:
            "The document goes to the employee for signature. HR has spot-checked the figures.",
          evidence: [`Prepared document ${documentId}`],
        },
        qa: docFlags([docId]),
        risk: "high",
      });
      break;
    }
    case "training_record": {
      const completed = input.values.completed;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(completed ?? ""))
        throw new ValidationError("Enter the training date HR confirmed.");
      action = await proposeAction({
        ...base,
        actionType: "bamboohr_update",
        title: `${c.reference} ${input.taskId}: record ${TRAINING[input.taskId]!.replace(/_/g, " ")} training`,
        summary: `Training on ${completed}, confirmed by HR.`,
        payload: {
          operation: "add_training_record",
          employeeId: needBamboo(),
          training: TRAINING[input.taskId],
          completed,
          ...(input.values.instructor ? { instructor: input.values.instructor } : {}),
        },
        display: {
          target: person.full_name,
          effect: `BambooHR Training record${TRAINING[input.taskId] === "wvpp" ? " with a 1-year renewal" : TRAINING[input.taskId] === "harassment_prevention" ? " with a 2-year renewal" : ""}.`,
          evidence: [input.values.evidence ?? "HR confirmation"].filter(Boolean),
        },
        risk: "medium",
      });
      break;
    }
    case "chase": {
      if (!person.profile_id)
        throw new ValidationError(
          "The employee isn't linked to a Baxter account yet, so Baxter can't message them.",
        );
      const open = input.values.items?.trim() || "the open items in your BambooHR packet";
      action = await proposeAction({
        ...base,
        actionType: "notify_slack",
        title: `${c.reference} ${input.taskId}: chase unsigned items through Baxter`,
        summary: `Reminder to ${person.full_name} about ${open}.`,
        payload: {
          profileIds: [person.profile_id],
          text: `Hi ${person.full_name.split(" ")[0]} — Baxter here. Please complete ${open} in BambooHR today. Ask HR if anything is unclear.`,
        },
        display: {
          target: person.full_name,
          effect: "Baxter sends the employee one Slack message (only their own items).",
        },
        risk: "low",
      });
      break;
    }
    case "survey_launch":
      action = await proposeAction({
        ...base,
        actionType: "approve_item",
        title: `${c.reference} M07: launch the Day 90 onboarding survey`,
        summary:
          "BambooHR Surveys has no public API: HR launches it; Sam reports aggregated results only.",
        payload: { caseTask: input.taskId, reference: c.reference },
        display: {
          target: "Onboarding survey",
          effect:
            "HR launches the survey in BambooHR; results are reported in aggregate (no individual responses).",
        },
        risk: "low",
      });
      break;
  }
  await agentDb().update("ops_workflow_steps", [eq("id", step.id)], {
    data: { ...step.data, actionId: action.id },
    status: step.status === "blocked" ? step.status : "awaiting_approval",
  });
  if (action.status === "approved") await executeAction(action.id);
  return action;
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------
type ReportRow = {
  id: string;
  kind: string;
  case_id: string | null;
  period_key: string;
  title: string;
  content: Record<string, unknown>;
  posted: unknown;
  created_at: string;
};

async function saveReport(r: {
  kind: string;
  caseId: string | null;
  periodKey: string;
  title: string;
  content: Record<string, unknown>;
  text: string;
}): Promise<boolean> {
  if (!(await kitTablesReady())) return false;
  const existing = await agentDb().select<ReportRow>("ops_kit_reports", {
    filters: [
      eq("kind", r.kind),
      eq("period_key", r.periodKey),
      ...(r.caseId ? [eq("case_id", r.caseId)] : []),
    ],
    limit: 1,
  });
  if (existing.length) return false;
  let posted: unknown = null;
  const channel = process.env.SAM_LEADERSHIP_SLACK_CHANNEL;
  if (channel && process.env.SLACK_BOT_TOKEN) {
    try {
      const { postSlackMessage } = await import("@/lib/slack/client");
      const res = await postSlackMessage({ channel, text: r.text.slice(0, 3500) });
      posted = { channel, ts: res.ts ?? null };
    } catch (e) {
      posted = { error: e instanceof Error ? e.message : "Slack post failed" };
    }
  }
  try {
    await agentDb().insert("ops_kit_reports", {
      kind: r.kind,
      case_id: r.caseId,
      period_key: r.periodKey,
      title: r.title,
      content: { ...r.content, text: r.text },
      posted,
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    return false;
  }
  return true;
}

export async function listReports(access: OpsAccess) {
  requireOps(access, "viewAll");
  if (!(await kitTablesReady())) return [];
  return agentDb().select<ReportRow>("ops_kit_reports", {
    order: { col: "created_at", ascending: false },
    limit: 60,
  });
}

async function postQaRegisterReport(input: {
  trigger: "annual" | "block" | "override" | "escalation" | "manual";
  newBlocks?: QaFlag[];
  flags?: QaFlag[];
  overrides?: { name: string; reason: string; flags: QaFlagSummary[] };
  docId?: string;
  uses?: number;
}) {
  const flags = input.flags ?? (await runQaPassive());
  const counts = countByLevel(flags);
  const open = flags.filter((f) => !f.cleared);
  const pastReverify = open.filter((f) => f.key.endsWith(":reverify")).map((f) => f.subject);
  const lines = [
    `*Sam QA register* (${input.trigger === "annual" ? "1 January review" : input.trigger === "block" ? "new BLOCK" : input.trigger === "override" ? "override logged" : input.trigger === "escalation" ? "WARN escalation" : "on request"})`,
    `Open: ${counts.BLOCK} BLOCK, ${counts.ASK} ASK, ${counts.WARN} WARN.`,
    ...(input.newBlocks?.length
      ? ["New BLOCKs:", ...input.newBlocks.slice(0, 8).map((f) => `• ${f.message}`)]
      : []),
    ...(pastReverify.length ? [`Past re-verify date: ${pastReverify.join("; ")}`] : []),
    ...(input.overrides
      ? [
          `Override by ${input.overrides.name}: ${input.overrides.reason}`,
          ...input.overrides.flags.map((f) => `• ${f.subject}: ${f.message}`),
        ]
      : []),
    ...(input.docId
      ? [
          `${input.docId} has carried warnings on ${input.uses} approved requests in 90 days. It goes on the COO's register list.`,
        ]
      : []),
  ];
  const periodKey =
    input.trigger === "annual"
      ? `annual:${todayIso().slice(0, 4)}`
      : input.trigger === "block"
        ? `block:${(input.newBlocks ?? [])
            .map((f) => f.key)
            .sort()
            .join("|")
            .slice(0, 300)}`
        : `${input.trigger}:${new Date().toISOString()}`;
  return saveReport({
    kind: "qa_register",
    caseId: null,
    periodKey,
    title: `QA register — ${input.trigger}`,
    content: {
      counts,
      open: open.map((f) => ({ key: f.key, level: f.level, message: f.message })),
    },
    text: lines.join("\n"),
  });
}

async function runQaPassive(): Promise<QaFlag[]> {
  const { ctx } = await buildQaContext();
  return evaluateAll(ctx);
}

export async function requestQaReport(access: OpsAccess) {
  requireOps(access, "viewAll");
  return postQaRegisterReport({ trigger: "manual" });
}

/** Onboarding Day 1, 3, 20, 90; offboarding last day and Day 7 after (Operating Brief, Reporting). */
async function caseReports(c: KitCaseRow, today: string) {
  const anchor = c.phase === "onboarding" ? c.dates.start_date : c.dates.last_day;
  if (!anchor) return 0;
  const points = c.phase === "onboarding" ? [1, 3, 20, 90] : [0, 7];
  const detail = await getInstanceDetail(c.instance_id);
  if (detail.instance.status === "pending_approval" || detail.instance.status === "cancelled")
    return 0;
  let n = 0;
  for (const p of points) {
    const at =
      c.phase === "onboarding"
        ? new Date(Date.parse(`${anchor}T00:00:00Z`) + (p - 1) * 86_400_000)
            .toISOString()
            .slice(0, 10)
        : new Date(Date.parse(`${anchor}T00:00:00Z`) + p * 86_400_000).toISOString().slice(0, 10);
    if (at > today) continue;
    const steps = detail.steps as StepRow[];
    const done = steps.filter((s) => DONE.has(s.status));
    const overdue = steps.filter(
      (s) => !DONE.has(s.status) && s.due_at && s.due_at.slice(0, 10) < today,
    );
    const access = steps.filter((s) => s.type === "access_request" && !DONE.has(s.status));
    const missing = c.packet.included.flatMap((d) => d.unknownFacts);
    const flags = c.evaluation.flags ?? [];
    const label = c.phase === "onboarding" ? `Day ${p}` : p === 0 ? "Last day" : "Day 7 audit";
    const text = [
      `*${c.reference} ${c.phase} status — ${label}*`,
      `Done ${done.length}/${steps.length}. Overdue ${overdue.length}${overdue.length ? `: ${overdue.map((s) => s.step_key.toUpperCase()).join(", ")}` : ""}.`,
      access.length
        ? `COO access tasks outstanding: ${access.map((s) => s.step_key.toUpperCase()).join(", ")}`
        : "COO access tasks: all confirmed.",
      missing.length ? `Missing inputs: ${[...new Set(missing)].join(", ")}` : "",
      flags.length ? `Flags: ${flags.map((f) => `${f.level} ${f.subject}`).join("; ")}` : "",
      c.phase === "offboarding" && c.evaluation.finalPay?.due
        ? `Final pay due ${c.evaluation.finalPay.due} (${c.evaluation.finalPay.rule})`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    if (
      await saveReport({
        kind: c.phase === "onboarding" ? "onboarding_status" : "offboarding_status",
        caseId: c.id,
        periodKey: label,
        title: `${c.reference} — ${label}`,
        content: {
          done: done.length,
          total: steps.length,
          overdue: overdue.map((s) => s.step_key),
          access: access.map((s) => s.step_key),
          missing,
          flags,
        },
        text,
      })
    )
      n++;
  }
  return n;
}

/** 1 January: agency checks and the QA register report; Know Your Rights to all staff by 1 Feb. */
async function annualTasks(today: string): Promise<number> {
  const year = today.slice(0, 4);
  const md = today.slice(5);
  let n = 0;
  if (md >= "01-01" && md <= "01-31") {
    const done = await agentDb().select<ReportRow>("ops_kit_reports", {
      filters: [eq("kind", "annual"), eq("period_key", `jan:${year}`)],
      limit: 1,
    });
    if (!done.length) {
      await checkAgencySources().catch(() => ({}));
      await postQaRegisterReport({ trigger: "annual" });
      await saveReport({
        kind: "annual",
        caseId: null,
        periodKey: `jan:${year}`,
        title: `${year} annual compliance tasks`,
        content: {
          tasks: [
            "Re-verify every register row",
            "Distribute Know Your Rights notice to all staff by 1 Feb",
            "WVPP annual training refreshers",
            "Holiday calendar for the year",
          ],
        },
        text: `*${year} annual compliance (Sam)*\n• Register re-verified against agency pages; see the QA register report.\n• Know Your Rights notice to every employee by 1 February (HR).\n• WVPP annual training refreshers due per BambooHR Training.\n• Confirm the ${year} holiday calendar (COO).`,
      });
      n++;
    }
  }
  if (md >= "07-01" && md <= "07-31") {
    n += (await saveReport({
      kind: "annual",
      caseId: null,
      periodKey: `jul:${year}`,
      title: `${year} July city notice check`,
      content: { docs: ["G20", "G21"] },
      text: "*City minimum wage notices (Sam)*\nSan Jose and LA City rates change 1 July. Re-download G20 and G21 and update the register.",
    }))
      ? 1
      : 0;
  }
  return n;
}

/** The scheduled sweep (every ~15 minutes via the Sam Operations sweep). */
export async function sweepKit(now = new Date()): Promise<Record<string, number>> {
  if (!(await kitTablesReady())) return {};
  const today = todayIso(now);
  const qa = await runQa({ today });
  const cases = await agentDb().select<KitCaseRow>("ops_kit_cases", { limit: 200 });
  let evaluated = 0;
  let reports = 0;
  for (const c of cases) {
    try {
      await evaluateKitCase(c.id, today);
      evaluated++;
      reports += await caseReports(await loadCase(c.id), today);
    } catch (e) {
      console.warn("[kit] case sweep failed", c.reference, e);
    }
  }
  const annual = await annualTasks(today);
  return {
    kitFlags: qa.flags.length,
    kitNewBlocks: qa.newBlocks.length,
    kitCases: evaluated,
    kitReports: reports + annual,
  };
}

/** Everything the Package & QA tab shows. */
export async function kitOverview(access: OpsAccess) {
  requireOps(access, "viewAll");
  const ready = await kitTablesReady();
  const { ctx, data, facts } = await buildQaContext();
  const flags = [...evaluateAll(ctx), ...(await agencyFlags(ctx))];
  const scans = await loadScans();
  const db = ready ? await listFlags() : [];
  return {
    ready,
    today: ctx.today,
    versions: data.versions,
    issues: data.issues,
    rulesVersion: data.rulesVersion,
    rules: data.rules,
    register: data.register.map((r) => ({
      ...r,
      scanned: ctx.scans.find((s) => s.docId === r.docId)?.editionLines ?? [],
      uploaded: scans.uploaded[r.docId] ?? null,
      flags: flags
        .filter((f) => f.docId === r.docId && !f.cleared)
        .map((f) => ({ key: f.key, level: f.level, ruleId: f.ruleId })),
    })),
    onboarding: data.onboarding,
    offboarding: data.offboarding,
    offboardingActive: data.offboardingActive,
    backlog: data.backlog,
    flags: flags.map((f) => {
      const row = db.find((r) => r.key === f.key);
      return {
        ...f,
        status: f.cleared ? "cleared" : (row?.status ?? "open"),
        firstSeen: row?.first_seen_at ?? null,
        answer: row?.answer ?? null,
      };
    }),
    counts: countByLevel(flags),
    facts,
    gaps: scans.gaps,
  };
}
