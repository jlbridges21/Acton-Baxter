/**
 * The Sam package (6 November 2026) as data: the onboarding task table, the document register,
 * the compliance QA rules, and the opening QA backlog. These come from the COO-owned CSV and
 * JSON files ("the CSV and JSON files are the ones that change"), never from code. This module
 * parses and validates them and derives what Sam needs: owners, dependencies, deadlines,
 * escalation points, and recipient rules. Shared by the server and the browser.
 */

import { addDays, addMonths } from "../hr-lifecycle/rules";
import type { AssigneeRole } from "@/lib/ops/definition";
import { csvRecords } from "./csv";

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------
export function isIso(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
}

/** Signed business-day arithmetic (weekends skipped; holidays are not, and Sam says so). */
export function addBusinessDaysSigned(date: string, days: number): string {
  let d = date;
  let left = Math.abs(days);
  const step = days < 0 ? -1 : 1;
  while (left > 0) {
    d = addDays(d, step);
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6) left--;
  }
  return d;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * The date an edition string stands for, with its precision. Year-only editions resolve to the
 * last day of that year so a bare "2024" never looks older than it might be (rules that need
 * precision say so in their evidence).
 */
export function editionDate(
  edition: string,
): { date: string; precision: "day" | "month" | "year" } | null {
  const e = edition.toLowerCase();
  let m = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(e);
  if (m) {
    const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return { date: iso(y, Number(m[1]), Number(m[2])), precision: "day" };
  }
  m = /rev\.?\s*\d+\s*\((\d{1,2})-(\d{2})\)/.exec(e);
  if (m && validMonth(m[1]))
    return { date: endOfMonth(2000 + Number(m[2]), Number(m[1])), precision: "month" };
  m = /(?<!\d)(\d{1,2})[/-](\d{4})\b/.exec(e);
  if (m && validMonth(m[1]))
    return { date: endOfMonth(Number(m[2]), Number(m[1])), precision: "month" };
  m = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4})/.exec(e);
  if (m) return { date: endOfMonth(Number(m[2]), MONTHS[m[1]!]!), precision: "month" };
  m = /\b(19|20)(\d{2})\b/.exec(e);
  if (m) return { date: `${m[1]}${m[2]}-12-31`, precision: "year" };
  return null;
}

function validMonth(v: string | undefined) {
  const n = Number(v);
  return n >= 1 && n <= 12;
}
function iso(y: number, mo: number, d: number) {
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
function endOfMonth(y: number, mo: number) {
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Task table
// ---------------------------------------------------------------------------
export const TASK_COLUMNS = [
  "task_id",
  "phase",
  "task",
  "owner",
  "system",
  "kind",
  "depends_on",
  "approval_required",
  "evidence",
  "deadline_rule",
  "sam_role",
] as const;

export type DeadlineAnchor = "start_date" | "last_day" | "notice_date";

export type Deadline =
  | {
      kind: "relative";
      anchor: DeadlineAnchor;
      unit: "days" | "business_days" | "months";
      offset: number;
      /** e.g. "Labor Code 2810.5" when the rule cites one. */
      citation: string | null;
    }
  | { kind: "event"; note: string; citation: string | null };

/** A dated escalation point from the sam_role column ("reminds Day 2; BLOCK Day 3"). */
export type Escalation = {
  at:
    | { unit: "day"; n: number }
    | { unit: "month"; n: number }
    | { unit: "window_fraction"; fraction: number };
  level: "remind" | "block";
};

export type ApprovalKind =
  | "none"
  | "coo"
  | "record_write"
  | "sends_to_employee"
  | "external_message"
  | "document_to_employee"
  | "document"
  | "access_grant"
  | "chase_message"
  | "training_record_write"
  | "survey_launch"
  | "coo_signoff";

export type KitTask = {
  id: string;
  phase: string;
  task: string;
  ownerText: string;
  owner: AssigneeRole;
  system: string;
  kind: string;
  dependsOn: string[];
  approvalText: string;
  approval: ApprovalKind;
  evidence: string;
  deadlineText: string;
  deadline: Deadline;
  /** Additional deadlines inside the rule, e.g. "ACA within 14 days". */
  extraDeadlines: Array<{ label: string; deadline: Deadline }>;
  samRole: string;
  escalations: Escalation[];
  /** Tags from the rule text: "law" when it cites a statute or says federal/CA. */
  legal: boolean;
  /** Blocks a downstream assignment until done, e.g. outdoor work before heat illness training. */
  blocksAssignment: string | null;
};

const OWNER_ROLES: Array<[RegExp, AssigneeRole]> = [
  [/^manager/i, "hiring_manager"],
  [/^hr/i, "hr_admin"],
  [/^coo/i, "coo"],
  [/^ceo/i, "ceo"],
  [/^finance/i, "finance_owner"],
  [/^tech ops/i, "tech_ops_manager"],
  [/^marketing/i, "hr_admin"],
];

export function ownerRole(owner: string): AssigneeRole {
  const first = owner.split(/;| or /)[0]!.trim();
  for (const [re, role] of OWNER_ROLES) if (re.test(first)) return role;
  return "hr_admin";
}

export function approvalKind(text: string): ApprovalKind {
  const t = text.toLowerCase();
  if (!t || t === "no") return "none";
  if (t.includes("access grant")) return "access_grant";
  if (t.includes("record write") && t.includes("training")) return "training_record_write";
  if (t.includes("training record")) return "training_record_write";
  if (t.includes("record write")) return "record_write";
  if (t.includes("sends to employee")) return "sends_to_employee";
  if (t.includes("external message")) return "external_message";
  if (t.includes("document to employee")) return "document_to_employee";
  if (t.includes("survey launch")) return "survey_launch";
  if (t.includes("sign-off") || t.includes("signoff")) return "coo_signoff";
  if (t.includes("chase")) return "chase_message";
  if (t.includes("document")) return "document";
  if (t.includes("coo")) return "coo";
  return "coo";
}

/** "P12;P13", "D01-D14", "M01-M07", "O08;O09" → ids. Ranges expand within one prefix. */
export function expandDependencies(text: string): string[] {
  const out: string[] = [];
  for (const part of text
    .split(/[;,]/)
    .map((p) => p.trim())
    .filter(Boolean)) {
    const range = /^([A-Z]+)(\d+)\s*-\s*([A-Z]+)?(\d+)$/.exec(part);
    if (range) {
      const [, prefix, from, prefix2, to] = range;
      if (prefix2 && prefix2 !== prefix) throw new Error(`Range "${part}" mixes prefixes.`);
      const width = from!.length;
      for (let n = Number(from); n <= Number(to); n++)
        out.push(`${prefix}${String(n).padStart(width, "0")}`);
    } else out.push(part);
  }
  return out;
}

function citationOf(text: string): string | null {
  const m = /\(([^)]*(?:code|ccr|cfr|federal|ca\b|labor|gov)[^)]*)\)/i.exec(text);
  return m ? m[1]!.trim() : null;
}

/** Parse the deadline_rule column into a structured deadline (unknown wording stays an event). */
export function parseDeadline(text: string): {
  deadline: Deadline;
  extra: Array<{ label: string; deadline: Deadline }>;
} {
  const citation = citationOf(text);
  const [primary, ...rest] = text.split(";").map((s) => s.trim());
  const extra: Array<{ label: string; deadline: Deadline }> = [];
  for (const r of rest) {
    const m = /^(.*?)\s*within (\d+) days$/i.exec(r);
    if (m)
      extra.push({
        label: m[1]!.trim() || r,
        deadline: {
          kind: "relative",
          anchor: "start_date",
          unit: "days",
          offset: Number(m[2]),
          citation: null,
        },
      });
  }
  const p = (primary ?? "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .trim();
  const rel = (
    anchor: DeadlineAnchor,
    unit: "days" | "business_days" | "months",
    offset: number,
  ): Deadline => ({ kind: "relative", anchor, unit, offset, citation });
  let m: RegExpExecArray | null;
  let deadline: Deadline;
  if ((m = /^(\d+) business days? before day 1/.exec(p)))
    deadline = rel("start_date", "business_days", -Number(m[1]));
  else if (/^before day 1/.test(p)) deadline = rel("start_date", "days", -1);
  else if ((m = /^within (\d+) business days of start/.exec(p)))
    deadline = rel("start_date", "business_days", Number(m[1]));
  else if ((m = /^(\d+) days from start/.exec(p)))
    deadline = rel("start_date", "days", Number(m[1]));
  else if ((m = /^(\d+) months from hire/.exec(p)))
    deadline = rel("start_date", "months", Number(m[1]));
  else if ((m = /^day (\d+) after last day/.exec(p)))
    deadline = rel("last_day", "days", Number(m[1]));
  else if ((m = /^(\d+) business days? after last day/.exec(p)))
    deadline = rel("last_day", "business_days", Number(m[1]));
  else if ((m = /^(\d+) business days? after notice/.exec(p)))
    deadline = rel("notice_date", "business_days", Number(m[1]));
  else if (/^last day/.test(p)) deadline = rel("last_day", "days", 0);
  else if (/^on notice/.test(p)) deadline = rel("notice_date", "days", 0);
  else if ((m = /^within (\d+) days$/.exec(p))) deadline = rel("last_day", "days", Number(m[1]));
  else if ((m = /^day (\d+)$/.exec(p))) deadline = rel("start_date", "days", Number(m[1]) - 1);
  else if (/^week 1$/.test(p)) deadline = rel("start_date", "days", 6);
  else if (/^before any outdoor work/.test(p)) deadline = rel("start_date", "days", 0);
  else deadline = { kind: "event", note: primary ?? text, citation };
  return { deadline, extra };
}

/** Escalation points from the sam_role column. */
export function parseEscalations(samRole: string): Escalation[] {
  const out: Escalation[] = [];
  const t = samRole.toLowerCase();
  for (const m of t.matchAll(/\b(remind|reminds|block|blocks)\s+(?:at\s+)?(day|month)\s+(\d+)/g)) {
    out.push({
      at: { unit: m[2] as "day" | "month", n: Number(m[3]) },
      level: m[1]!.startsWith("block") ? "block" : "remind",
    });
  }
  const pct = /reminds? at (\d+) percent of window/.exec(t);
  if (pct)
    out.push({ at: { unit: "window_fraction", fraction: Number(pct[1]) / 100 }, level: "remind" });
  return out;
}

export function parseTasks(csv: string): { tasks: KitTask[]; issues: string[] } {
  const records = csvRecords(csv, TASK_COLUMNS);
  const issues: string[] = [];
  const tasks = records.map((r): KitTask => {
    const { deadline, extra } = parseDeadline(r.deadline_rule!);
    const legal =
      /\b(labor code|ccr|gov code|federal|\(ca\)|cfr)\b/i.test(r.deadline_rule!) ||
      /\blaw\b/i.test(r.task!);
    return {
      id: r.task_id!,
      phase: r.phase!,
      task: r.task!,
      ownerText: r.owner!,
      owner: ownerRole(r.owner!),
      system: r.system!,
      kind: r.kind!,
      dependsOn: expandDependencies(r.depends_on!),
      approvalText: r.approval_required!,
      approval: approvalKind(r.approval_required!),
      evidence: r.evidence!,
      deadlineText: r.deadline_rule!,
      deadline,
      extraDeadlines: extra,
      samRole: r.sam_role!,
      escalations: parseEscalations(r.sam_role!),
      legal,
      blocksAssignment: /block outdoor assignment/i.test(r.sam_role!) ? "outdoor work" : null,
    };
  });
  const ids = new Set<string>();
  for (const t of tasks) {
    if (!/^[A-Z]+\d+$/.test(t.id)) issues.push(`Task id "${t.id}" isn't like P01 or D12.`);
    if (ids.has(t.id)) issues.push(`Task id ${t.id} appears twice.`);
    ids.add(t.id);
  }
  for (const t of tasks) {
    for (const d of t.dependsOn)
      if (!ids.has(d)) issues.push(`${t.id} depends on ${d}, which isn't in the table.`);
    if (t.dependsOn.includes(t.id)) issues.push(`${t.id} depends on itself.`);
    if (t.deadline.kind === "event" && !/^before |^on |final pay|^day 1$/i.test(t.deadlineText))
      issues.push(
        `${t.id}: deadline "${t.deadlineText}" isn't a date rule; it is tracked as an event.`,
      );
  }
  // Cycles.
  const graph = new Map(tasks.map((t) => [t.id, t.dependsOn]));
  const state = new Map<string, number>();
  const visit = (id: string, path: string[]): void => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      issues.push(`Tasks depend on each other in a loop: ${[...path, id].join(" → ")}.`);
      return;
    }
    state.set(id, 1);
    for (const d of graph.get(id) ?? []) if (graph.has(d)) visit(d, [...path, id]);
    state.set(id, 2);
  };
  for (const id of graph.keys()) visit(id, []);
  return { tasks, issues };
}

/** The date a task is due, or null when it is event-driven or the anchor is unknown. */
export function dueDate(
  deadline: Deadline,
  dates: Partial<Record<DeadlineAnchor, string | null>>,
): string | null {
  if (deadline.kind !== "relative") return null;
  const anchor = dates[deadline.anchor];
  if (!isIso(anchor)) return null;
  if (deadline.unit === "days") return addDays(anchor, deadline.offset);
  if (deadline.unit === "months") return addMonths(anchor, deadline.offset);
  return addBusinessDaysSigned(anchor, deadline.offset);
}

/** The calendar date of an escalation point ("Day 3" = start + 2; "month 4" = start + 4 months). */
export function escalationDate(
  e: Escalation,
  start: string,
  windowEnd: string | null,
): string | null {
  if (e.at.unit === "day") return addDays(start, e.at.n - 1);
  if (e.at.unit === "month") return addMonths(start, e.at.n);
  if (!windowEnd) return null;
  return addDays(start, Math.floor(daysBetween(start, windowEnd) * e.at.fraction));
}

// ---------------------------------------------------------------------------
// Document register
// ---------------------------------------------------------------------------
export const REGISTER_COLUMNS = [
  "doc_id",
  "document",
  "package_folder",
  "file",
  "edition",
  "source_url",
  "recipient_rule",
  "reverify_by",
  "status",
] as const;

/** Facts a recipient rule can test. Null = unknown (never silently excluded). */
export type HireFacts = {
  exempt: boolean | null;
  workCity: string | null;
  roles: string[];
  issuedEquipment: boolean | null;
  companyCard: boolean | null;
  stipend: "none" | "40" | "70" | null;
  benefitsEligible: boolean | null;
  headcount: number | null;
  /** Offboarding only. */
  separation?:
    "resignation_with_notice" | "resignation_without_notice" | "involuntary" | "layoff" | null;
  onGroupHealth?: boolean | null;
};

export type RecipientRule =
  | { kind: "all" }
  | { kind: "non_exempt" }
  | { kind: "headcount_at_least"; n: number }
  | { kind: "city"; city: string }
  | { kind: "equipment" }
  | { kind: "card_holder" }
  | { kind: "stipend"; amount: "40" | "70" }
  | { kind: "benefits" }
  | { kind: "field_role" }
  | { kind: "candidates" }
  | { kind: "hourly_offer" }
  | { kind: "restricted_coo" }
  | { kind: "separating"; only?: "discharged" | "group_health" }
  | { kind: "unknown"; text: string };

export function parseRecipientRule(text: string): RecipientRule {
  const t = text.toLowerCase();
  if (/coo only/.test(t)) return { kind: "restricted_coo" };
  if (/separating employees on group health/.test(t))
    return { kind: "separating", only: "group_health" };
  if (/discharged or laid off/.test(t)) return { kind: "separating", only: "discharged" };
  if (/separating/.test(t)) return { kind: "separating" };
  if (/non-exempt/.test(t)) return { kind: "non_exempt" };
  if (/san jose/.test(t)) return { kind: "city", city: "San Jose" };
  if (/la city|los angeles/.test(t)) return { kind: "city", city: "Los Angeles" };
  if (/\((\d+)\+ employees\)/.test(t))
    return { kind: "headcount_at_least", n: Number(/\((\d+)\+ employees\)/.exec(t)![1]) };
  if (/issued equipment/.test(t)) return { kind: "equipment" };
  if (/card holders/.test(t)) return { kind: "card_holder" };
  if (/^remote/.test(t)) return { kind: "stipend", amount: "70" };
  if (/personal phone/.test(t)) return { kind: "stipend", amount: "40" };
  if (/benefit-eligible|eligible hires/.test(t)) return { kind: "benefits" };
  if (/field roles/.test(t)) return { kind: "field_role" };
  if (/^candidates/.test(t)) return { kind: "candidates" };
  if (/hourly hires/.test(t)) return { kind: "hourly_offer" };
  if (/^all hires|^all staff/.test(t)) return { kind: "all" };
  return { kind: "unknown", text };
}

/** Where a document sits in Sam's workflow. */
export type RegisterUse = "onboarding" | "offboarding" | "candidate" | "offer" | "restricted";

export type RegisterRow = {
  docId: string;
  document: string;
  folder: string;
  file: string;
  edition: string;
  sourceUrl: string;
  recipientText: string;
  recipient: RecipientRule;
  reverifyText: string;
  /** ISO date when the column is a date; null for event triggers ("open enrollment"). */
  reverifyBy: string | null;
  status: string;
  use: RegisterUse;
  /** Derived from the status column. */
  missing: boolean;
  template: boolean;
  /** Who holds a pending review: "counsel", "HR", "COO", "carrier" … */
  pendingWith: string | null;
  /** True when the file sits outside the package (a review package) or isn't downloaded. */
  outsidePackage: boolean;
  government: boolean;
};

export function parseRegister(csv: string): { rows: RegisterRow[]; issues: string[] } {
  const records = csvRecords(csv, REGISTER_COLUMNS);
  const issues: string[] = [];
  const rows = records.map((r): RegisterRow => {
    const recipient = parseRecipientRule(r.recipient_rule!);
    const status = r.status!;
    const s = status.toLowerCase();
    const pending =
      /with counsel|counsel/.test(s) && !/^current$/.test(s)
        ? "counsel"
        : /with hr/.test(s)
          ? "HR"
          : /with coo|plan with coo/.test(s)
            ? "COO"
            : /requested/.test(s)
              ? "carrier"
              : null;
    const use: RegisterUse =
      recipient.kind === "separating"
        ? "offboarding"
        : recipient.kind === "candidates"
          ? "candidate"
          : recipient.kind === "hourly_offer"
            ? "offer"
            : recipient.kind === "restricted_coo"
              ? "restricted"
              : "onboarding";
    const outside =
      /review package/i.test(r.package_folder!) ||
      /not yet downloaded/i.test(r.file!) ||
      !r.file ||
      /^\(none\)$/.test(r.package_folder!);
    if (recipient.kind === "unknown")
      issues.push(
        `${r.doc_id}: recipient rule "${r.recipient_rule}" isn't recognised; Sam asks before using it.`,
      );
    return {
      docId: r.doc_id!,
      document: r.document!,
      folder: r.package_folder!,
      file: r.file!,
      edition: r.edition!,
      sourceUrl: r.source_url!,
      recipientText: r.recipient_rule!,
      recipient,
      reverifyText: r.reverify_by!,
      reverifyBy: isIso(r.reverify_by) ? r.reverify_by! : null,
      status,
      use,
      missing: /missing/.test(s) || /not yet downloaded/i.test(r.file!),
      template: /template/.test(s),
      pendingWith: pending,
      outsidePackage: outside,
      government: /^G/.test(r.doc_id!) || /^S0[2-4]$/.test(r.doc_id!),
    };
  });
  const ids = new Set<string>();
  for (const r of rows) {
    if (ids.has(r.docId)) issues.push(`Document id ${r.docId} appears twice.`);
    ids.add(r.docId);
  }
  return { rows, issues };
}

/** Does a hire get this document? `unknown` lists facts that must be answered first. */
export function recipientApplies(
  rule: RecipientRule,
  f: HireFacts,
): { applies: boolean; unknown: string[]; reason: string } {
  const unknown: string[] = [];
  const yes = (reason: string) => ({ applies: true, unknown, reason });
  const no = (reason: string) => ({ applies: false, unknown, reason });
  const maybe = (fact: string, reason: string) => {
    unknown.push(fact);
    return { applies: true, unknown, reason };
  };
  switch (rule.kind) {
    case "all":
      return yes("All hires");
    case "non_exempt":
      return f.exempt === null
        ? maybe("Exempt or non-exempt", "Non-exempt hires; exemption not known yet")
        : f.exempt
          ? no("Exempt hire")
          : yes("Non-exempt hire");
    case "headcount_at_least":
      return f.headcount === null
        ? maybe("Headcount", `Applies at ${rule.n}+ employees; headcount not confirmed`)
        : f.headcount >= rule.n
          ? yes(`${rule.n}+ employees`)
          : no(`Under ${rule.n} employees`);
    case "city":
      return f.workCity === null
        ? maybe("Work city", `Staff working in ${rule.city}; work city not known yet`)
        : f.workCity.toLowerCase().includes(rule.city.toLowerCase())
          ? yes(`Works in ${rule.city}`)
          : no(`Doesn't work in ${rule.city}`);
    case "equipment":
      return f.issuedEquipment === null
        ? maybe("Equipment issued", "Hires issued equipment")
        : f.issuedEquipment
          ? yes("Issued equipment")
          : no("No equipment issued");
    case "card_holder":
      return f.companyCard === null
        ? maybe("Company card", "Company card holders")
        : f.companyCard
          ? yes("Company card holder")
          : no("No company card");
    case "stipend":
      return f.stipend === null
        ? maybe("Stipend", `$${rule.amount} stipend recipients`)
        : f.stipend === rule.amount
          ? yes(`$${rule.amount} stipend`)
          : no(`No $${rule.amount} stipend`);
    case "benefits":
      return f.benefitsEligible === null
        ? maybe("Benefits eligibility", "Benefit-eligible hires")
        : f.benefitsEligible
          ? yes("Benefit-eligible")
          : no("Not benefit-eligible");
    case "field_role":
      return f.roles.includes("field") ? yes("Field role") : no("Not a field role");
    case "separating":
      if (rule.only === "discharged")
        return f.separation == null
          ? maybe("Separation type", "Discharged or laid off")
          : ["involuntary", "layoff"].includes(f.separation)
            ? yes("Discharged or laid off")
            : no("Resignation");
      if (rule.only === "group_health")
        return f.onGroupHealth == null
          ? maybe("On group health", "Separating employees on group health")
          : f.onGroupHealth
            ? yes("On group health")
            : no("Not on group health");
      return yes("Separating employee");
    case "candidates":
    case "hourly_offer":
    case "restricted_coo":
      return no("Not part of a new-hire packet");
    case "unknown":
      return maybe("Recipient rule", `Unrecognised rule: ${rule.text}`);
  }
}

// ---------------------------------------------------------------------------
// QA rules and backlog
// ---------------------------------------------------------------------------
export const QA_LEVELS = ["WARN", "ASK", "BLOCK"] as const;
export type QaLevel = (typeof QA_LEVELS)[number];
/** WARN < ASK < BLOCK: a stricter flag than the backlog's still reproduces it. */
export const LEVEL_RANK: Record<QaLevel, number> = { WARN: 1, ASK: 2, BLOCK: 3 };

export type QaRuleDef = {
  id: string;
  test: string;
  flag: string;
  level: QaLevel;
  clearsWhen: string;
};

export const IMPLEMENTED_RULES = [
  "edition_match",
  "expired_form",
  "stale_date",
  "statutory_delta",
  "renamed_reference",
  "headcount_threshold",
  "local_ordinance",
  "deadline_arithmetic",
  "wage_deduction",
  "pay_scale",
  "personal_data_in_template",
  "entity_mismatch",
  "counsel_pending",
  "unknown_document",
] as const;
export type QaRuleId = (typeof IMPLEMENTED_RULES)[number];

export function parseRules(json: string): {
  version: string;
  semantics: Record<string, string>;
  rules: QaRuleDef[];
  issues: string[];
} {
  const raw = JSON.parse(json) as {
    version?: string;
    flag_semantics?: Record<string, string>;
    rules?: Array<{ id: string; test: string; flag: string; clears_when: string }>;
  };
  const issues: string[] = [];
  const rules = (raw.rules ?? []).map((r) => {
    const level = (QA_LEVELS.find((l) => r.flag.toUpperCase().startsWith(l)) ?? "ASK") as QaLevel;
    if (!(IMPLEMENTED_RULES as readonly string[]).includes(r.id))
      issues.push(
        `Rule "${r.id}" has no implementation yet; Sam lists it but can't evaluate it. Ask Jackson to add it.`,
      );
    return { id: r.id, test: r.test, flag: r.flag, level, clearsWhen: r.clears_when };
  });
  for (const id of IMPLEMENTED_RULES)
    if (!rules.some((r) => r.id === id))
      issues.push(`Rule "${id}" is missing from the rules file.`);
  return { version: raw.version ?? "", semantics: raw.flag_semantics ?? {}, rules, issues };
}

export type BacklogRow = {
  id: number;
  status: string;
  open: boolean;
  level: QaLevel | null;
  clearedOn: string | null;
  document: string;
  evidence: string;
  clearsWhen: string;
};

export function parseBacklog(csv: string): BacklogRow[] {
  return csvRecords(csv, ["id", "status", "document", "evidence", "clears_when"]).map((r) => {
    const s = r.status!.toUpperCase();
    const cleared = s.startsWith("CLEARED");
    const level = (QA_LEVELS.find((l) => s.startsWith(l)) ??
      (s.startsWith("PARTLY") ? "WARN" : null)) as QaLevel | null;
    return {
      id: Number(r.id),
      status: r.status!,
      open: !cleared,
      level: cleared ? null : level,
      clearedOn: cleared ? (/(\d{4}-\d{2}-\d{2})/.exec(r.status!)?.[1] ?? null) : null,
      document: r.document!,
      evidence: r.evidence!,
      clearsWhen: r.clears_when!,
    };
  });
}
