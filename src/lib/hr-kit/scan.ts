/**
 * What Sam reads from a document: edition lines, expiration dates, retired names, legal entity
 * names, wage-deduction language, confidentiality notices, blanks in a template, and which
 * other documents a guide refers to. Pure functions over extracted text, so the same features
 * are computed in the browser preview, on the server, and in the Day 7 acceptance test.
 *
 * Sam reads pages and dates; it does not interpret statutes. Every feature here is something a
 * person can see in the document, and each flag quotes it.
 */

import { isIso } from "./model";

export type ScanArea = "register" | "archive" | "legacy" | "guide" | "other";

export type ScanFeatures = {
  path: string;
  folder: string;
  file: string;
  area: ScanArea;
  docId: string | null;
  chars: number;
  /** Agency-style edition lines found in the text, e.g. "DE 4 Rev. 56 (1-26)". */
  editionLines: string[];
  /** Form-level expiration dates (ISO), e.g. the I-9's "Expires 05/31/2027". */
  expirations: string[];
  retiredNames: string[];
  /** Legal entity names as written. */
  entityNames: string[];
  /** Sentences that would deduct from wages for property, training, or loss. */
  wageDeduction: string[];
  /** Confidentiality agreements only. */
  confidentiality: { dtsaNotice: boolean; compensationConfidential: boolean } | null;
  /** Runs of blanks ("_____") that a template expects to be filled. */
  blankFields: number;
  /** Other documents this document refers to (guides and checklists). */
  references: string[];
  /** Short evidence quotes keyed by feature, for flags. */
  quotes: Record<string, string>;
};

/** Names the register marks retired (rules file: renamed_reference). */
export const RETIRED_NAMES: Array<{ name: string; re: RegExp; now: string }> = [
  { name: "DFEH", re: /\bDFEH\b/, now: "CRD (Civil Rights Department)" },
  { name: "ViewMyPaycheck", re: /view\s*my\s*paycheck/i, now: "QuickBooks Workforce" },
  {
    name: "BuilderTrend",
    re: /\bbuilder\s*trend\b|\bBT\b/i,
    now: "JobTread (to be confirmed by the COO)",
  },
  { name: "HubSpot", re: /\bhub\s*spot\b/i, now: "GoHighLevel" },
];

const ENTITY_RE =
  /acton\s+construction(?:,?\s+inc\.?)?(?:\s+dba\s+acton\s+adu)?|acton\s+adu(?:,?\s+inc\.?)?/gi;

export function normalizeEntity(raw: string): string {
  const t = raw.toLowerCase().replace(/\s+/g, " ");
  if (t.includes("dba")) return "Acton Construction, Inc. dba Acton ADU";
  if (t.startsWith("acton construction")) return "Acton Construction, Inc.";
  return "Acton ADU";
}

/**
 * Documents a guide or checklist can mention, mapped to register ids. A mention that maps to
 * `null` names a document the register doesn't hold (rule unknown_document).
 */
export const REFERENCE_ALIASES: Array<{ label: string; re: RegExp; docId: string | null }> = [
  { label: "Form I-9", re: /\bI-9\b/, docId: "G01" },
  { label: "Form W-4", re: /\bW-4\b/, docId: "G02" },
  { label: "DE 4", re: /\bDE\s?4\b/, docId: "G03" },
  { label: "Wage Theft notice", re: /wage theft/i, docId: "G04" },
  { label: "Know Your Rights notice", re: /know your rights/i, docId: "G05" },
  { label: "Time of Hire notice", re: /time of hire/i, docId: "G06" },
  { label: "DE 2511", re: /\bDE\s?2511\b/, docId: "G07" },
  { label: "DE 2515", re: /\bDE\s?2515\b/, docId: "G08" },
  { label: "CRD-185", re: /CRD-185/, docId: "G09" },
  { label: "CFRA pamphlet", re: /\bCFRA\b/, docId: "G10" },
  { label: "Pregnancy rights notice", re: /\bPDL\b|pregnancy/i, docId: "G11" },
  { label: "Survivors of Violence notice", re: /survivors/i, docId: "G12" },
  { label: "Paid Sick Leave notice", re: /paid sick leave/i, docId: "G13" },
  { label: "EITC Notice 797", re: /\bEITC\b|notice 797/i, docId: "G14" },
  { label: "ACA Marketplace notice", re: /\bACA\b/, docId: "G15" },
  { label: "San Jose notice", re: /san jose/i, docId: "G20" },
  {
    label: "LA City notice",
    re: /los angeles city|\bLA city\b|city of los angeles/i,
    docId: "G21",
  },
  { label: "Team Handbook", re: /handbook/i, docId: "A01" },
  { label: "Acton Way poster", re: /acton way/i, docId: "A02" },
  { label: "Employment Application", re: /employment application/i, docId: "A03" },
  { label: "NDA", re: /\bNDA\b|confidentiality agreement/i, docId: "A04" },
  { label: "Tool Policy", re: /tool policy/i, docId: "A05" },
  { label: "Equipment Loan Agreement", re: /equipment loan/i, docId: "A06" },
  { label: "Gasoline Policy", re: /gasoline/i, docId: "A07" },
  { label: "Stipend acknowledgment", re: /stipend/i, docId: "A08" },
  { label: "Direct Deposit Authorization", re: /direct deposit/i, docId: "A10" },
  { label: "Kaiser enrollment", re: /kaiser/i, docId: "A11" },
  { label: "ChoiceBuilder enrollment", re: /choicebuilder/i, docId: "A12" },
  { label: "Principal 401k kit", re: /principal/i, docId: "A13" },
  { label: "Offer letter", re: /offer letter/i, docId: "A14" },
  { label: "Arbitration agreement", re: /arbitrat/i, docId: "A15" },
  { label: "Emergency Contact and Designation Form", re: /emergency contact/i, docId: "C01" },
  { label: "IIPP Acknowledgment", re: /IIPP acknowledg/i, docId: "C02" },
  { label: "Heat Illness Training Record", re: /heat illness training record/i, docId: "C03" },
  { label: "WVPP Training Roster", re: /WVPP training roster|training roster/i, docId: "C04" },
  { label: "WVPP Incident Log", re: /incident log/i, docId: "C05" },
  { label: "DE 2320", re: /\bDE\s?2320\b/, docId: "S02" },
  { label: "Change in Relationship notice", re: /change in relationship/i, docId: "S03" },
  { label: "HIPP notice", re: /\bHIPP\b|DHCS 9061/i, docId: "S04" },
  { label: "MPN notice", re: /\bMPN\b|medical provider network/i, docId: "X01" },
  // Named in guides or checklists but not held by the register.
  { label: "Delta Dental enrollment form", re: /delta dental/i, docId: null },
  {
    label: "QuickBooks Workforce pay stub instructions",
    re: /quickbooks workforce/i,
    docId: null,
  },
  { label: "2026 holiday calendar", re: /holiday calendar/i, docId: null },
  { label: "Team Handbook 2026 addendum", re: /addendum/i, docId: null },
  {
    label: "Injury and Illness Prevention Program plan",
    re: /injury and illness prevention program(?! training)|IIPP plan/i,
    docId: null,
  },
  { label: "Heat Illness Prevention Plan", re: /heat illness prevention plan/i, docId: null },
  {
    label: "Workplace Violence Prevention Program plan",
    re: /(?:workplace violence prevention|WVPP) (?:program )?plan/i,
    docId: null,
  },
  { label: "PALO Template", re: /\bPALO\b/, docId: null },
  { label: "ADU Action Plan", re: /ADU action plan/i, docId: null },
];

function sentenceAround(text: string, index: number, span = 160): string {
  const start = Math.max(0, text.lastIndexOf(".", index) + 1, index - span);
  const endDot = text.indexOf(".", index);
  const end = Math.min(text.length, endDot === -1 ? index + span : endDot + 1, index + span);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

const EDITION_PATTERNS: RegExp[] = [
  /\bDE\s?\d{3,4}\s+Rev\.\s*\d+\s*\(\d{1,2}-\d{2}\)/gi,
  /\bDLSE-NTE\s*\(rev\.?\s*[\d/]+\)/gi,
  /\(Rev\.\s*(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\)/gi,
  /\bRev\.\s*\d{1,2}-\d{4}\b/gi,
  /\bForm\s+W-4\s*\(\d{4}\)/gi,
  /\bEdition\s+\d{2}\/\d{2}\/\d{2}\b/g,
  /\bCRD-[A-Z0-9-]+\s*\([^)]*\)/gi,
];

/** Pure feature extraction over a document's text. */
export function extractFeatures(
  text: string,
  meta: { path: string; folder: string; file: string; area: ScanArea; docId: string | null },
): ScanFeatures {
  const flat = text.replace(/\s+/g, " ");
  const quotes: Record<string, string> = {};

  const editionLines = new Set<string>();
  for (const re of EDITION_PATTERNS)
    for (const m of flat.matchAll(re)) editionLines.add(m[0].replace(/\s+/g, " ").trim());

  const expirations: string[] = [];
  for (const m of flat.matchAll(/\bExpires\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/g)) {
    const isoDate = `${m[3]}-${m[1]!.padStart(2, "0")}-${m[2]!.padStart(2, "0")}`;
    if (isIso(isoDate) && !expirations.includes(isoDate)) {
      expirations.push(isoDate);
      quotes.expiration ??= m[0];
    }
  }

  const retiredNames: string[] = [];
  for (const r of RETIRED_NAMES) {
    const m = r.re.exec(flat);
    if (m) {
      retiredNames.push(r.name);
      quotes[`retired:${r.name}`] = sentenceAround(flat, m.index, 90);
    }
  }

  const entityNames = [...new Set([...flat.matchAll(ENTITY_RE)].map((m) => normalizeEntity(m[0])))];

  const wageDeduction: string[] = [];
  for (const m of flat.matchAll(/deduct\w*/gi)) {
    const s = sentenceAround(flat, m.index!);
    const lower = s.toLowerCase();
    const aboutProperty =
      /(property|equipment|tool|training|loss|lost|damage|unreturned|not returned|replacement cost)/.test(
        lower,
      );
    const negated =
      /(will not|won't|shall not|never|may not|does not|do not|no)\s+(?:\w+\s+){0,3}deduct/.test(
        lower,
      ) || /no (?:wage )?deductions?/.test(lower);
    if (aboutProperty && !negated && !wageDeduction.includes(s)) wageDeduction.push(s);
  }

  const isConfidentiality = /confidential(ity)? agreement|non-?disclosure/i.test(
    flat.slice(0, 600),
  );
  const confidentiality = isConfidentiality
    ? {
        dtsaNotice: /1833|whistleblower|defend trade secrets/i.test(flat),
        compensationConfidential:
          /(compensation|salary|wage|pay)\s+(arrangements|information|rates|levels)/i.test(flat),
      }
    : null;
  if (confidentiality?.compensationConfidential) {
    const m = /(compensation|salary|wage|pay)\s+(arrangements|information|rates|levels)/i.exec(
      flat,
    )!;
    quotes.compensation = sentenceAround(flat, m.index, 80);
  }

  const blankFields = (flat.match(/_{5,}/g) ?? []).length;

  const references: string[] = [];
  if (meta.area === "guide" || meta.area === "legacy")
    for (const a of REFERENCE_ALIASES) if (a.re.test(flat)) references.push(a.label);

  return {
    ...meta,
    chars: flat.length,
    editionLines: [...editionLines],
    expirations,
    retiredNames,
    entityNames,
    wageDeduction,
    confidentiality,
    blankFields,
    references,
    quotes,
  };
}

/** Which register row a package file belongs to (by folder and file name). */
export function registerIdFor(
  rows: Array<{ docId: string; folder: string; file: string }>,
  folder: string,
  file: string,
): string | null {
  return rows.find((r) => r.file === file && (r.folder === folder || !r.folder))?.docId ?? null;
}

export function areaFor(relativePath: string): ScanArea {
  if (/(^|\/)9_Archive/.test(relativePath)) return "archive";
  if (/4_Legacy_Sources/.test(relativePath)) return "legacy";
  if (/1_READ_FIRST|Onboarding_Manual/.test(relativePath)) return "guide";
  if (/Acton_Onboarding_Package_2026\/[2-5]_/.test(relativePath)) return "register";
  return "other";
}

// ---------------------------------------------------------------------------
// The package's gaps list ("What Is Not In This Package Yet")
// ---------------------------------------------------------------------------
export type GapItem = {
  section: string;
  item: string;
  status: string;
  owner: string;
  resolved: boolean;
};

const cell = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

/** Parse the gaps document (mammoth HTML): table rows and the "decisions owed" bullets. */
export function parseGapsHtml(html: string): { items: GapItem[]; decisions: string[] } {
  const items: GapItem[] = [];
  const parts = html.split(/<p><strong>(\d\.[^<]*)<\/strong><\/p>/);
  for (let i = 1; i < parts.length; i += 2) {
    const section = parts[i]!.trim();
    const body = parts[i + 1] ?? "";
    const tbody = /<tbody>([\s\S]*?)<\/tbody>/.exec(body)?.[1];
    if (!tbody) continue;
    for (const tr of tbody.split("</tr>")) {
      const cells = [...tr.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => cell(m[1]!));
      if (cells.length < 3) continue;
      items.push({
        section,
        item: cells[0]!,
        status: cells[1]!,
        owner: cells[2]!,
        resolved: /^resolved/i.test(cells[1]!),
      });
    }
  }
  const decisionsBlock = /4\. Decisions leadership still owes[\s\S]*?<ul>([\s\S]*?)<\/ul>/.exec(
    html,
  )?.[1];
  const decisions = decisionsBlock
    ? [...decisionsBlock.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => cell(m[1]!))
    : [];
  return { items, decisions };
}

/** Map a gap item to the register documents (or unregistered subjects) it is about. */
export function gapSubjects(item: string): Array<{ docId: string | null; label: string }> {
  // Parenthetical asides ("dental now uses the ChoiceBuilder form") aren't the item itself.
  const core = item.replace(/\([^)]*\)/g, " ");
  const hits = REFERENCE_ALIASES.filter((a) => a.re.test(core)).map((a) => ({
    docId: a.docId,
    label: a.label,
  }));
  return hits.length ? hits : [{ docId: null, label: item }];
}
