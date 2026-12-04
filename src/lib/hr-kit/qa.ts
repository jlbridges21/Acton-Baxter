/**
 * Sam's internal compliance QA (Operating Brief, "Internal compliance QA"). One question of every
 * document and every checklist step: is there a reason to doubt this is current and correct for
 * California in 2026 or later? Doubt produces a flag, never a silent fix.
 *
 *   BLOCK  Sam does not send, file, or mark the step complete; CEO/COO override only, logged.
 *   WARN   Proceeds if approved; the warning rides on the request. 3 WARNs on one document in
 *          90 days escalate to the COO as a register item.
 *   ASK    A one-line question to the COO; silence is not an answer; the step waits.
 *
 * Flags state the document, the rule, the evidence, and the fix. No opinion, no legal
 * conclusion: Sam reads pages and dates; people and counsel decide.
 *
 * Pure: everything Sam knows is passed in, so the Day 7 acceptance test runs this exact code.
 */

import {
  daysBetween,
  dueDate,
  editionDate,
  escalationDate,
  LEVEL_RANK,
  recipientApplies,
  type DeadlineAnchor,
  type HireFacts,
  type KitTask,
  type QaLevel,
  type QaRuleDef,
  type QaRuleId,
  type RegisterRow,
} from "./model";
import {
  gapSubjects,
  REFERENCE_ALIASES,
  RETIRED_NAMES,
  type GapItem,
  type ScanFeatures,
} from "./scan";

export type QaScope = "register" | "org" | "checklist" | "packet" | "case" | "vacancy";

export type QaFlag = {
  /** Stable identity: `${ruleId}:${subject}`. Clearances and overrides attach to it. */
  key: string;
  ruleId: QaRuleId;
  level: QaLevel;
  scope: QaScope;
  docId: string | null;
  /** The document or question the flag is about, e.g. "DE 2515" or "Headcount". */
  subject: string;
  /** What Sam saw (quoted where possible). */
  evidence: string;
  /** What would clear it. */
  fix: string;
  /** One sentence in the brief's phrasing: document, rule, evidence, fix. */
  message: string;
  clearsWhen: string;
  /** Set when a recorded clearance suppresses this flag (it is still reported as cleared). */
  cleared?: { by: string; at: string; note: string } | null;
};

/** A recorded clearance (from the opening backlog or a COO decision in the app). */
export type Clearance = {
  key: string;
  by: string;
  at: string;
  note: string;
  /** If set, the clearance only holds while the evidence is unchanged. */
  evidence?: string | null;
};

/** Facts leadership states (the package's "decisions leadership still owes"). */
export type KitFacts = {
  headcount: { exact: number | null; atLeast: number | null; source: string };
  /** The COO has stated which staff physically work in San Jose or the City of LA. */
  workCitiesConfirmed: boolean;
  staffCities: string[];
  /** How the two names relate: "dba" (one employer) or "subsidiary" (two employers). */
  entityRelationship: "dba" | "subsidiary" | null;
  /** Systems the COO has confirmed retired (renamed_reference). */
  retiredSystemsConfirmed: Record<string, boolean>;
};

export const DEFAULT_FACTS: KitFacts = {
  headcount: {
    exact: null,
    atLeast: 15,
    source: "Package gaps list, 6 Nov 2026: 15 insured, so at or above 15 employees",
  },
  workCitiesConfirmed: false,
  staffCities: [],
  entityRelationship: null,
  // HubSpot is retired per the rules file (GoHighLevel replaced it); BuilderTrend awaits the COO.
  retiredSystemsConfirmed: { HubSpot: true, BuilderTrend: false },
};

/** California changes the statutory_delta rule watches (rules file), with the subjects they touch. */
export type StatutoryChange = { id: string; date: string; label: string; subjects: string[] };
export const STATUTORY_CHANGES: StatutoryChange[] = [
  {
    id: "sick_leave_5_days",
    date: "2024-01-01",
    label: "Paid sick leave 5 days (Jan 2024)",
    subjects: ["sick_leave"],
  },
  {
    id: "reproductive_loss",
    date: "2024-01-01",
    label: "Reproductive loss leave (Jan 2024)",
    subjects: ["leave"],
  },
  {
    id: "cannabis",
    date: "2024-01-01",
    label: "Off-duty cannabis (Jan 2024)",
    subjects: ["conduct"],
  },
  {
    id: "wvpp",
    date: "2024-07-01",
    label: "Workplace Violence Prevention Plan (Jul 2024)",
    subjects: ["wvpp"],
  },
  {
    id: "stay_or_pay",
    date: "2026-01-01",
    label: "Stay-or-pay agreements void (Jan 2026)",
    subjects: ["training_repayment"],
  },
  {
    id: "know_your_rights",
    date: "2026-02-01",
    label: "Know Your Rights notice (Feb 2026)",
    subjects: ["kyr"],
  },
  {
    id: "emergency_contact",
    date: "2026-03-30",
    label: "Emergency contact designation (Mar 2026)",
    subjects: ["emergency_contact"],
  },
];

/** Subjects each register document touches (statutory_delta). "*" = every listed change. */
export const DOC_SUBJECTS: Record<string, string[]> = {
  A01: ["*"],
  A14: ["training_repayment"],
  G13: ["sick_leave"],
  G05: ["kyr"],
  C01: ["emergency_contact"],
  C04: ["wvpp"],
  C05: ["wvpp"],
  C06: ["wvpp"],
  A04: ["confidentiality"],
};

/**
 * How the opening backlog's rows map to Sam's flag subjects. Used twice: cleared rows become
 * clearances (so a fixed item doesn't re-raise), and the Day 7 test checks every open row is
 * reproduced. Subjects are docIds, `ref:<label>` for unregistered documents, or `org:<fact>`.
 */
export const BACKLOG_SUBJECTS: Record<number, { subjects: string[]; clears?: string[] }> = {
  1: { subjects: ["G01"] },
  2: { subjects: ["G02"] },
  3: { subjects: ["G03"] },
  4: { subjects: ["G06"] },
  5: {
    subjects: [
      "ref:Injury and Illness Prevention Program plan",
      "ref:Heat Illness Prevention Plan",
      "ref:Workplace Violence Prevention Program plan",
    ],
  },
  6: { subjects: ["G07"] },
  7: { subjects: ["G08"] },
  8: { subjects: ["G09"] },
  9: { subjects: ["A01"] },
  10: { subjects: ["A15"] },
  11: { subjects: ["A06"], clears: ["wage_deduction:A06", "personal_data_in_template:A06:prior"] },
  12: { subjects: ["A08", "A09"], clears: ["stale_date:A08", "stale_date:A09"] },
  13: { subjects: ["ref:QuickBooks Workforce pay stub instructions"] },
  14: { subjects: ["ref:2026 holiday calendar"] },
  15: { subjects: ["A11", "A13"] },
  16: { subjects: ["org:headcount"] },
  17: { subjects: ["org:retired:BuilderTrend"] },
  18: { subjects: ["org:work_cities"] },
  19: { subjects: ["ref:PALO Template", "ref:ADU Action Plan"] },
  20: { subjects: ["ref:Workplace Violence Prevention Program plan"] },
  21: { subjects: ["A04"] },
  22: { subjects: ["G04"] },
  23: { subjects: ["G15"] },
  24: { subjects: ["S02", "S03", "S04"] },
  25: { subjects: ["X01"] },
};

export type QaContext = {
  today: string;
  register: RegisterRow[];
  rules: QaRuleDef[];
  scans: ScanFeatures[];
  gaps: { items: GapItem[]; decisions: string[] } | null;
  tasks: KitTask[];
  facts: KitFacts;
  clearances: Clearance[];
};

/** The subject part of a flag key (`ruleId:subject[:detail]`). */
export function flagSubject(key: string): string {
  return key.split(":").slice(1).join(":");
}

function ruleText(ctx: QaContext, id: QaRuleId) {
  return ctx.rules.find((r) => r.id === id);
}

function makeFlag(
  ctx: QaContext,
  f: Omit<QaFlag, "clearsWhen" | "message" | "cleared"> & { clearsWhen?: string },
): QaFlag {
  const rule = ruleText(ctx, f.ruleId);
  const message = `${f.subject}: ${f.evidence}${f.evidence.endsWith(".") ? "" : "."} ${f.fix}`;
  return {
    ...f,
    clearsWhen: f.clearsWhen ?? rule?.clearsWhen ?? "",
    message,
    cleared: null,
  };
}

function applyClearances(ctx: QaContext, flags: QaFlag[]): QaFlag[] {
  return flags.map((f) => {
    const c = ctx.clearances.find(
      (c) => c.key === f.key && (c.evidence == null || c.evidence === f.evidence),
    );
    return c ? { ...f, cleared: { by: c.by, at: c.at, note: c.note } } : f;
  });
}

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** Comparable keys from an edition string: revision number, month-year, or full date. */
export function editionKeys(s: string): {
  rev: string | null;
  monthYear: string | null;
  day: string | null;
} {
  const t = s.toLowerCase();
  const rev = /rev\.?\s*(\d+)\s*\(/.exec(t)?.[1] ?? null;
  let monthYear: string | null = null;
  let m = /(?<!\d)(\d{1,2})[-/](\d{4})\b/.exec(t);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) monthYear = `${Number(m[1])}-${m[2]}`;
  m = new RegExp(`(${MONTH_NAMES.join("|")})\\s+(\\d{4})`).exec(t);
  if (m) monthYear = `${MONTH_NAMES.indexOf(m[1]!) + 1}-${m[2]}`;
  m = /\((\d{1,2})-(\d{2})\)/.exec(t);
  if (m) monthYear = `${Number(m[1])}-20${m[2]}`;
  const d = /(\d{2})\/(\d{2})\/(\d{2})\b/.exec(t);
  const day = d ? `${d[1]}/${d[2]}/${d[3]}` : null;
  return { rev, monthYear, day };
}

/** Compare the register's edition with edition lines read from the file (same kind only). */
export function editionMismatch(registerEdition: string, lines: string[]): string | null {
  const want = editionKeys(registerEdition);
  for (const line of lines) {
    const got = editionKeys(line);
    if (want.rev && got.rev && want.rev !== got.rev)
      return `file shows "${line}", register says "${registerEdition}"`;
    if (want.day && got.day && want.day !== got.day)
      return `file shows "${line}", register says "${registerEdition}"`;
    if (
      !want.rev &&
      want.monthYear &&
      got.monthYear &&
      !got.rev &&
      want.monthYear !== got.monthYear
    )
      return `file shows "${line}", register says "${registerEdition}"`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Register, org, and checklist scope
// ---------------------------------------------------------------------------
export function evaluateRegister(ctx: QaContext): QaFlag[] {
  const flags: QaFlag[] = [];
  const scanFor = (docId: string) =>
    ctx.scans.find((s) => s.docId === docId && s.area === "register");

  for (const r of ctx.register) {
    const scan = scanFor(r.docId);
    const subject = `${r.document} (${r.docId})`;
    const base = { scope: "register" as const, docId: r.docId, subject };

    // edition_match
    if (r.reverifyBy && r.reverifyBy < ctx.today)
      flags.push(
        makeFlag(ctx, {
          ...base,
          key: `edition_match:${r.docId}:reverify`,
          ruleId: "edition_match",
          level: "BLOCK",
          evidence: `Register row is past its re-verify date (${r.reverifyBy}); edition on file is "${r.edition || "unknown"}"`,
          fix: `Check ${r.sourceUrl || "the source"} for the current edition, replace the file if it changed, and update the re-verify date.`,
        }),
      );
    if (r.missing || (!scan && r.outsidePackage))
      flags.push(
        makeFlag(ctx, {
          ...base,
          key: `edition_match:${r.docId}:no_file`,
          ruleId: "edition_match",
          level: "BLOCK",
          evidence: r.missing
            ? `No file on record (${r.file || "none"}); status "${r.status}"`
            : `File is outside the package (${r.folder}); Sam can't read its edition`,
          fix: r.sourceUrl.startsWith("http")
            ? `Download it from ${r.sourceUrl}, add it to ${r.folder.startsWith("review") ? "the package" : `folder ${r.folder}`}, and record the edition.`
            : `Get the current version from ${r.sourceUrl || "its owner"} and add it to the package.`,
        }),
      );
    if (scan && r.government) {
      const mismatch = editionMismatch(r.edition, scan.editionLines);
      if (mismatch)
        flags.push(
          makeFlag(ctx, {
            ...base,
            key: `edition_match:${r.docId}:file`,
            ruleId: "edition_match",
            level: "BLOCK",
            evidence: `Edition differs: ${mismatch}`,
            fix: `Replace the file from ${r.sourceUrl} or correct the register edition.`,
          }),
        );
    }

    // expired_form
    const expiries = [
      ...(scan?.expirations ?? []),
      ...[...r.edition.matchAll(/exp\.?\s*(\d{2})[/-](\d{2})[/-](\d{4})/gi)].map(
        (m) => `${m[3]}-${m[1]}-${m[2]}`,
      ),
    ];
    for (const exp of [...new Set(expiries)])
      if (exp < ctx.today)
        flags.push(
          makeFlag(ctx, {
            ...base,
            key: `expired_form:${r.docId}`,
            ruleId: "expired_form",
            level: "BLOCK",
            evidence: `Form expired ${exp}${scan?.quotes.expiration ? ` ("${scan.quotes.expiration}")` : ""}`,
            fix: `Load the current edition from ${r.sourceUrl}.`,
          }),
        );

    // stale_date (Acton and carrier documents; government forms are governed by edition_match,
    // where an older agency edition can still be the current one, e.g. DE 2515 Rev. 68 (01-22))
    const ed = editionDate(r.edition);
    if (ed && ed.date < "2024-01-01" && !r.government)
      flags.push(
        makeFlag(ctx, {
          ...base,
          key: `stale_date:${r.docId}`,
          ruleId: "stale_date",
          level: "WARN",
          evidence: `Edition "${r.edition}" is dated before 1 January 2024`,
          fix: `${r.pendingWith ? `Owner (${r.pendingWith})` : "Owner"} confirms it is current or replaces it.`,
        }),
      );

    // statutory_delta
    const subjects = DOC_SUBJECTS[r.docId] ?? [];
    if (ed && subjects.length) {
      const hits = STATUTORY_CHANGES.filter(
        (c) =>
          ed.date < c.date &&
          (subjects.includes("*") || c.subjects.some((s) => subjects.includes(s))),
      );
      if (hits.length)
        flags.push(
          makeFlag(ctx, {
            ...base,
            key: `statutory_delta:${r.docId}`,
            ruleId: "statutory_delta",
            level: "WARN",
            evidence: `Edition "${r.edition}"${ed.precision === "year" ? " (year only, read as 31 Dec)" : ""} predates ${hits.map((h) => h.label).join("; ")}`,
            fix: "Revise the document or issue an addendum; counsel decides whether the change applies.",
          }),
        );
    }
    if (scan?.confidentiality) {
      const problems: string[] = [];
      if (!scan.confidentiality.dtsaNotice)
        problems.push(
          "no whistleblower immunity notice (Defend Trade Secrets Act, 18 U.S.C. 1833(b))",
        );
      if (scan.confidentiality.compensationConfidential)
        problems.push(
          `lists compensation as confidential ("${scan.quotes.compensation ?? "compensation arrangements"}"), which Labor Code 232 limits for employees`,
        );
      if (problems.length)
        flags.push(
          makeFlag(ctx, {
            ...base,
            key: `statutory_delta:${r.docId}:content`,
            ruleId: "statutory_delta",
            level: "WARN",
            evidence: `Text check: ${problems.join("; ")}`,
            fix: "Counsel decides on an employee version before it is used with employees.",
          }),
        );
    }

    // wage_deduction
    if (scan?.wageDeduction.length)
      flags.push(
        makeFlag(ctx, {
          ...base,
          key: `wage_deduction:${r.docId}`,
          ruleId: "wage_deduction",
          level: "BLOCK",
          evidence: `Deduction language: "${scan.wageDeduction[0]}"`,
          fix: "Route to counsel; remove the clause or record counsel's confirmation.",
        }),
      );

    // personal_data_in_template
    if (r.template) {
      flags.push(
        makeFlag(ctx, {
          ...base,
          key: `personal_data_in_template:${r.docId}:unfilled`,
          ruleId: "personal_data_in_template",
          level: "BLOCK",
          evidence: `Blank template (${scan ? `${scan.blankFields} blanks` : "file not read"}); it must be completed per hire`,
          fix: "Sam populates it per hire from approved data; the filled copy, not the template, goes in the packet.",
          clearsWhen: "A filled copy exists for the hire",
        }),
      );
    }

    // counsel_pending (register status)
    if (r.pendingWith)
      flags.push(
        makeFlag(ctx, {
          ...base,
          key: `counsel_pending:${r.docId}`,
          ruleId: "counsel_pending",
          level: "WARN",
          evidence: `Register status "${r.status}" (review with ${r.pendingWith})`,
          fix: `${r.pendingWith === "counsel" ? "COO records counsel's confirmation" : `${r.pendingWith} completes the review`}; Sam warns on each use until then.`,
        }),
      );
  }

  // renamed_reference (register documents and guides; legacy only for unconfirmed systems)
  for (const s of ctx.scans) {
    if (s.area === "archive") continue;
    for (const name of s.retiredNames) {
      const quote = s.quotes[`retired:${name}`] ?? name;
      if (/replace/i.test(quote)) continue;
      const retired = RETIRED_NAMES.find((r) => r.name === name)!;
      if (s.area === "legacy") continue;
      flags.push(
        makeFlag(ctx, {
          key: `renamed_reference:${s.docId ?? s.file}:${name}`,
          ruleId: "renamed_reference",
          level: "WARN",
          scope: s.area === "register" ? "register" : "checklist",
          docId: s.docId,
          subject: s.file,
          evidence: `Refers to ${name}: "${quote}"`,
          fix: `Update the reference to ${retired.now}.`,
        }),
      );
    }
  }
  return applyClearances(ctx, flags);
}

export function evaluateOrg(ctx: QaContext): QaFlag[] {
  const flags: QaFlag[] = [];
  const h = ctx.facts.headcount;
  const thresholds = [5, 15, 20, 75];
  const unknown = thresholds.filter((t) =>
    h.exact !== null ? Math.abs(h.exact - t) <= 2 : !(h.atLeast !== null && h.atLeast >= t),
  );
  if (unknown.length)
    flags.push(
      makeFlag(ctx, {
        key: "headcount_threshold:org:headcount",
        ruleId: "headcount_threshold",
        level: "ASK",
        scope: "org",
        docId: null,
        subject: "Headcount",
        evidence:
          h.exact !== null
            ? `Headcount ${h.exact} is within 2 of ${unknown.join(" and ")}`
            : `Exact headcount unknown (${h.atLeast !== null ? `at least ${h.atLeast}; ` : ""}${h.source}); thresholds ${unknown.join(" and ")} undecided (federal COBRA at 20, Cal-WARN at 75)`,
        fix: "COO states the exact headcount. Whether a threshold applies to Acton is leadership's or counsel's call.",
      }),
    );

  if (!ctx.facts.workCitiesConfirmed)
    flags.push(
      makeFlag(ctx, {
        key: "local_ordinance:org:work_cities",
        ruleId: "local_ordinance",
        level: "ASK",
        scope: "org",
        docId: null,
        subject: "Staff work cities",
        evidence:
          "Which employees physically work in San Jose or the City of Los Angeles is not stated, so Sam can't tell which city notices go in each packet",
        fix: "COO states the work city for each location. Until then Sam asks per hire.",
        clearsWhen: "COO states locations",
      }),
    );

  // Systems named in legacy checklists that the COO hasn't confirmed retired.
  const legacyNames = new Set(
    ctx.scans.filter((s) => s.area === "legacy").flatMap((s) => s.retiredNames),
  );
  for (const name of legacyNames) {
    if (ctx.facts.retiredSystemsConfirmed[name] !== false) continue;
    const where = ctx.scans.find((s) => s.area === "legacy" && s.retiredNames.includes(name))!;
    flags.push(
      makeFlag(ctx, {
        key: `renamed_reference:org:retired:${name}`,
        ruleId: "renamed_reference",
        level: "ASK",
        scope: "org",
        docId: null,
        subject: `${name} (legacy checklist)`,
        evidence: `${where.file} lists "${name}"; the current checklist assumes ${RETIRED_NAMES.find((r) => r.name === name)!.now}`,
        fix: `COO confirms ${name} is retired.`,
        clearsWhen: "COO confirms retirement",
      }),
    );
  }

  const entityNames = new Set(
    ctx.scans.filter((s) => s.area !== "archive").flatMap((s) => s.entityNames),
  );
  if (
    ctx.facts.entityRelationship === null &&
    entityNames.has("Acton Construction, Inc. dba Acton ADU")
  )
    flags.push(
      makeFlag(ctx, {
        key: "entity_mismatch:org:entity_relationship",
        ruleId: "entity_mismatch",
        level: "ASK",
        scope: "org",
        docId: null,
        subject: "Legal entity naming",
        evidence:
          'Package documents name "Acton Construction, Inc. dba Acton ADU" (one employer), while the brief tags every employee as Acton Construction or Acton ADU (a subsidiary)',
        fix: "COO states whether Acton ADU is a dba of Acton Construction, Inc. or a separate employer, so Sam can check entity names on each document.",
        clearsWhen: "COO states the entity relationship",
      }),
    );
  return applyClearances(ctx, flags);
}

/** Checklist scope: documents the guides and task table call for that the register doesn't hold. */
export function evaluateChecklist(ctx: QaContext): QaFlag[] {
  const flags: QaFlag[] = [];
  const registerIds = new Set(ctx.register.map((r) => r.docId));
  const seen = new Set<string>();
  const sources: Array<{ name: string; text: string }> = [
    ...ctx.tasks.map((t) => ({ name: `task ${t.id}`, text: t.task })),
  ];
  const refs: Array<{ label: string; docId: string | null; where: string }> = [];
  for (const s of ctx.scans.filter((x) => x.area === "guide"))
    for (const label of s.references) {
      const a = REFERENCE_ALIASES.find((x) => x.label === label)!;
      refs.push({ label, docId: a.docId, where: s.file });
    }
  for (const src of sources)
    for (const a of REFERENCE_ALIASES)
      if (a.re.test(src.text)) refs.push({ label: a.label, docId: a.docId, where: src.name });

  for (const ref of refs) {
    if (ref.docId && registerIds.has(ref.docId)) continue;
    if (seen.has(ref.label)) continue;
    seen.add(ref.label);
    const wheres = [...new Set(refs.filter((r) => r.label === ref.label).map((r) => r.where))];
    flags.push(
      makeFlag(ctx, {
        key: `unknown_document:ref:${ref.label}`,
        ruleId: "unknown_document",
        level: "ASK",
        scope: "checklist",
        docId: null,
        subject: ref.label,
        evidence: `Called for by ${wheres.slice(0, 3).join(", ")}${wheres.length > 3 ? ` and ${wheres.length - 3} more` : ""}, but not in the document register`,
        fix: "Add it to the register with its edition and source, or remove the step. Sam won't hand it out until then.",
      }),
    );
  }

  // The package's gaps list: items under review or being obtained.
  const registerPending = new Set(ctx.register.filter((r) => r.pendingWith).map((r) => r.docId));
  for (const g of ctx.gaps?.items ?? []) {
    if (g.resolved) continue;
    for (const sub of gapSubjects(g.item)) {
      // The register already carries the pending review for this document.
      if (sub.docId && registerPending.has(sub.docId)) continue;
      const subjectKey = sub.docId ?? `ref:${sub.label}`;
      flags.push(
        makeFlag(ctx, {
          key: `counsel_pending:${subjectKey}:gaps`,
          ruleId: "counsel_pending",
          level: "WARN",
          scope: "checklist",
          docId: sub.docId,
          subject: sub.docId ? `${sub.label} (${sub.docId})` : sub.label,
          evidence: `Package gaps list (${g.section.replace(/^\d\.\s*/, "")}): "${g.item}" — ${g.status}`,
          fix: `${g.owner} closes it; Sam warns on each use until then.`,
          clearsWhen: "Owner closes the item and the gaps list is reissued",
        }),
      );
    }
  }
  return applyClearances(ctx, flags);
}

/** Everything at once, deduplicated by key, most severe first. */
export function evaluateAll(ctx: QaContext): QaFlag[] {
  const all = [...evaluateRegister(ctx), ...evaluateOrg(ctx), ...evaluateChecklist(ctx)];
  const byKey = new Map<string, QaFlag>();
  for (const f of all) if (!byKey.has(f.key)) byKey.set(f.key, f);
  return [...byKey.values()].sort(
    (a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || a.key.localeCompare(b.key),
  );
}

/** All subject keys a flag speaks to (for matching backlog rows and documents). */
export function flagSubjects(f: QaFlag): string[] {
  const out = new Set<string>();
  if (f.docId) out.add(f.docId);
  const parts = f.key.split(":");
  if (parts[1] === "ref")
    out.add(
      `ref:${parts
        .slice(2)
        .join(":")
        .replace(/:gaps$/, "")}`,
    );
  if (parts[1] === "org") out.add(`org:${parts.slice(2).join(":")}`);
  return [...out];
}

/** Turn the opening backlog's cleared rows into clearances. */
export function backlogClearances(
  rows: Array<{ id: number; open: boolean; clearedOn: string | null; clearsWhen: string }>,
): Clearance[] {
  const out: Clearance[] = [];
  for (const r of rows) {
    if (r.open) continue;
    for (const key of BACKLOG_SUBJECTS[r.id]?.clears ?? [])
      out.push({
        key,
        by: "Opening QA backlog",
        at: r.clearedOn ?? "2026-11-05",
        note: `Backlog #${r.id} cleared: ${r.clearsWhen}`,
      });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Packet scope: one hire's documents
// ---------------------------------------------------------------------------
export type PacketDoc = {
  docId: string;
  document: string;
  reason: string;
  unknownFacts: string[];
  needsFill: boolean;
  flags: QaFlag[];
};

export type PacketResult = {
  phase: "onboarding" | "offboarding";
  included: PacketDoc[];
  excluded: Array<{ docId: string; document: string; reason: string }>;
  flags: QaFlag[];
  blocking: boolean;
};

export function evaluatePacket(
  ctx: QaContext,
  input: {
    phase: "onboarding" | "offboarding";
    facts: HireFacts;
    entity: string | null;
    /** Register ids that already have a filled per-hire copy (templates). */
    filled: string[];
    /** Register-scope flags (evaluateAll), so packet docs carry them. */
    registerFlags?: QaFlag[];
  },
): PacketResult {
  const registerFlags = input.registerFlags ?? evaluateAll(ctx);
  const open = registerFlags.filter((f) => !f.cleared);
  const included: PacketDoc[] = [];
  const excluded: PacketResult["excluded"] = [];
  const flags: QaFlag[] = [];
  const subject = (r: RegisterRow) => `${r.document} (${r.docId})`;

  for (const r of ctx.register) {
    if (r.use !== input.phase) {
      excluded.push({ docId: r.docId, document: r.document, reason: `Used for ${r.use}` });
      continue;
    }
    const res = recipientApplies(r.recipient, input.facts);
    if (!res.applies) {
      excluded.push({ docId: r.docId, document: r.document, reason: res.reason });
      continue;
    }
    const docFlags = open
      .filter((f) => f.docId === r.docId)
      .filter((f) => !(f.ruleId === "personal_data_in_template" && input.filled.includes(r.docId)));
    for (const fact of res.unknown)
      docFlags.push(
        makeFlag(ctx, {
          key: `headcount_threshold:packet:${r.docId}:${fact}`,
          ruleId:
            fact === "Headcount"
              ? "headcount_threshold"
              : fact === "Work city"
                ? "local_ordinance"
                : "unknown_document",
          level: "ASK",
          scope: "packet",
          docId: r.docId,
          subject: subject(r),
          evidence: `${res.reason}; Sam needs: ${fact}`,
          fix: `Answer "${fact}" for this hire so Sam can include or drop it.`,
        }),
      );
    // entity_mismatch
    const scan = ctx.scans.find((s) => s.docId === r.docId && s.area === "register");
    if (input.entity && scan?.entityNames.length) {
      const ok = scan.entityNames.some((n) =>
        entityMatches(n, input.entity!, ctx.facts.entityRelationship),
      );
      if (!ok)
        docFlags.push(
          makeFlag(ctx, {
            key: `entity_mismatch:${r.docId}:${input.entity}`,
            ruleId: "entity_mismatch",
            level: "BLOCK",
            scope: "packet",
            docId: r.docId,
            subject: subject(r),
            evidence: `Document names ${scan.entityNames.join(", ")}; the employee record is ${input.entity}`,
            fix: "Use the version for the employee's entity, or correct the record.",
          }),
        );
    }
    included.push({
      docId: r.docId,
      document: r.document,
      reason: res.reason,
      unknownFacts: res.unknown,
      needsFill: r.template && !input.filled.includes(r.docId),
      flags: docFlags,
    });
    flags.push(...docFlags);
  }

  // local_ordinance: a San Jose or LA City hire must carry that city's notice.
  if (input.phase === "onboarding" && input.facts.workCity) {
    for (const [city, docId] of [
      ["San Jose", "G20"],
      ["Los Angeles", "G21"],
    ] as const) {
      if (!input.facts.workCity.toLowerCase().includes(city.toLowerCase())) continue;
      const doc = included.find((d) => d.docId === docId);
      const usable = doc && !doc.flags.some((f) => f.level === "BLOCK");
      if (!usable)
        flags.push(
          makeFlag(ctx, {
            key: `local_ordinance:packet:${docId}`,
            ruleId: "local_ordinance",
            level: "BLOCK",
            scope: "packet",
            docId,
            subject: `${city} city notice`,
            evidence: doc
              ? `Employee works in ${city}; the city notice is in the packet but blocked (${doc.flags.find((f) => f.level === "BLOCK")!.evidence})`
              : `Employee works in ${city} and no ${city} notice is in the packet`,
            fix: `Add the current ${city} notice to the packet.`,
          }),
        );
    }
  }
  const dedup = [...new Map(flags.map((f) => [f.key, f])).values()];
  return {
    phase: input.phase,
    included,
    excluded,
    flags: dedup,
    blocking: dedup.some((f) => f.level === "BLOCK" && !f.cleared),
  };
}

export function entityMatches(
  docEntity: string,
  employeeEntity: string,
  relationship: KitFacts["entityRelationship"],
): boolean {
  const norm = (s: string) => s.toLowerCase();
  if (norm(docEntity) === norm(employeeEntity)) return true;
  if (norm(docEntity).includes("dba")) return relationship !== "subsidiary";
  if (relationship === "dba") return true;
  return false;
}

// ---------------------------------------------------------------------------
// Case scope: deadline arithmetic and escalation points for one hire or departure
// ---------------------------------------------------------------------------
export type CaseTaskState = {
  taskId: string;
  due: string | null;
  done: boolean;
  /** Escalation points that have arrived and the next one ahead. */
  reminders: string[];
  blocked: boolean;
  flags: QaFlag[];
};

/** Statutory windows the deadline_arithmetic rule tracks, by task id or label. */
const LEGAL_WINDOWS: Array<{ match: RegExp; label: string }> = [
  { match: /^I-9 Section 2/i, label: "I-9 Section 2 (3 business days)" },
  { match: /^DE 34/i, label: "DE 34 (20 days)" },
  { match: /^Harassment prevention/i, label: "Harassment training (6 months)" },
  { match: /final pay/i, label: "Final pay" },
];

export function evaluateCase(
  ctx: QaContext,
  input: {
    tasks: KitTask[];
    dates: Partial<Record<DeadlineAnchor, string | null>>;
    done: string[];
    /** Per-task window ends recorded on the case, e.g. the benefits enrollment deadline. */
    windows?: Record<string, string>;
    /** Final pay due date (computed from separation type and notice). */
    finalPayDue?: string | null;
    subjectLabel: string;
  },
): CaseTaskState[] {
  const start = input.dates.start_date ?? null;
  return input.tasks.map((t) => {
    const done = input.done.includes(t.id);
    const due =
      /final pay/i.test(t.deadlineText) && input.finalPayDue
        ? input.finalPayDue
        : dueDate(t.deadline, input.dates);
    const reminders: string[] = [];
    const flags: QaFlag[] = [];
    let blocked = false;
    if (!done) {
      const anchor = t.deadline.kind === "relative" ? input.dates[t.deadline.anchor] : start;
      for (const e of t.escalations) {
        const at = anchor ? escalationDate(e, anchor, input.windows?.[t.id] ?? null) : null;
        if (!at || at > ctx.today) continue;
        if (e.level === "block") blocked = true;
        reminders.push(`${e.level === "block" ? "BLOCK" : "Reminder"} ${at}`);
      }
      const window =
        LEGAL_WINDOWS.find((w) => w.match.test(t.task)) ??
        (t.legal ? { label: t.deadlineText } : null);
      if (window && due && anchor) {
        const span = Math.max(1, daysBetween(anchor, due));
        const half = addDaysSafe(anchor, Math.floor(span / 2));
        if (due < ctx.today) {
          blocked = true;
          flags.push(
            makeFlag(ctx, {
              key: `deadline_arithmetic:case:${t.id}`,
              ruleId: "deadline_arithmetic",
              level: "BLOCK",
              scope: "case",
              docId: null,
              subject: `${input.subjectLabel} · ${t.id}`,
              evidence: `${window.label}: due ${due}, not evidenced (today ${ctx.today})`,
              fix: `Record the evidence (${t.evidence}); the COO is told the same day.`,
            }),
          );
        } else if (half <= ctx.today && span > 1) {
          flags.push(
            makeFlag(ctx, {
              key: `deadline_arithmetic:case:${t.id}`,
              ruleId: "deadline_arithmetic",
              level: "WARN",
              scope: "case",
              docId: null,
              subject: `${input.subjectLabel} · ${t.id}`,
              evidence: `${window.label}: more than half the window used (due ${due})`,
              fix: `Complete ${t.id} and record the evidence before ${due}.`,
            }),
          );
        }
      }
      for (const extra of t.extraDeadlines) {
        const d = dueDate(extra.deadline, input.dates);
        if (d && d < ctx.today)
          flags.push(
            makeFlag(ctx, {
              key: `deadline_arithmetic:case:${t.id}:${extra.label}`,
              ruleId: "deadline_arithmetic",
              level: "BLOCK",
              scope: "case",
              docId: null,
              subject: `${input.subjectLabel} · ${t.id}`,
              evidence: `${extra.label}: due ${d}, not evidenced`,
              fix: `Deliver ${extra.label} and record it.`,
            }),
          );
      }
      if (blocked && !flags.some((f) => f.level === "BLOCK"))
        flags.push(
          makeFlag(ctx, {
            key: `deadline_arithmetic:case:${t.id}:checklist`,
            ruleId: "deadline_arithmetic",
            level: "BLOCK",
            scope: "case",
            docId: null,
            subject: `${input.subjectLabel} · ${t.id}`,
            evidence: `Checklist block point reached (${t.samRole})`,
            fix: `Complete ${t.id} with evidence (${t.evidence}).`,
          }),
        );
    }
    return { taskId: t.id, due, done, reminders, blocked, flags };
  });
}

function addDaysSafe(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Vacancy scope: pay_scale
// ---------------------------------------------------------------------------
export function evaluateVacancy(
  ctx: QaContext,
  vacancy: { title: string; text: string; payRange: string | null },
): QaFlag[] {
  const h = ctx.facts.headcount;
  const atLeast15 = (h.exact ?? h.atLeast ?? 0) >= 15;
  const hasRange =
    !!vacancy.payRange?.trim() || /\$\s?\d[\d,.]*\s*(?:-|–|to)\s*\$?\s?\d/.test(vacancy.text);
  if (hasRange) return [];
  if (!atLeast15 && h.exact === null && h.atLeast === null)
    return [
      makeFlag(ctx, {
        key: `headcount_threshold:vacancy:${vacancy.title}`,
        ruleId: "headcount_threshold",
        level: "ASK",
        scope: "vacancy",
        docId: null,
        subject: vacancy.title,
        evidence: "No pay range and headcount unknown (pay scale is required at 15+ employees)",
        fix: "COO states headcount, or add the pay range.",
      }),
    ];
  if (!atLeast15) return [];
  return [
    makeFlag(ctx, {
      key: `pay_scale:vacancy:${vacancy.title}`,
      ruleId: "pay_scale",
      level: "BLOCK",
      scope: "vacancy",
      docId: null,
      subject: vacancy.title,
      evidence: `Job listing has no pay range and Acton has ${h.exact ?? `at least ${h.atLeast}`} employees`,
      fix: "Add the pay scale to the listing (Labor Code 432.3, SB 1162).",
    }),
  ];
}

/** Level summary for reports. */
export function countByLevel(flags: QaFlag[]): Record<QaLevel, number> {
  const out: Record<QaLevel, number> = { BLOCK: 0, ASK: 0, WARN: 0 };
  for (const f of flags) if (!f.cleared) out[f.level]++;
  return out;
}

export type { HireFacts };
