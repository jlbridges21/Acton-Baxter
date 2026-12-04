/**
 * Per-hire onboarding document fillers for the Sam HR agent.
 *
 * - Wage Theft Prevention Act notice (Labor Code 2810.5, DIR form DLSE-NTE rev 11/2023).
 *   The official PDF has no AcroForm fields, so values are overlaid at fixed coordinates
 *   measured from the rev 11/2023 template (see WT_* constants below).
 * - Equipment Loan Agreement (Acton DOCX template): text placeholders (underscore blanks)
 *   are replaced in word/document.xml and the inventory table rows are regenerated from the
 *   template's own blank row so formatting is preserved.
 *
 * Pure functions: bytes in, bytes out. No signatures are ever written, and no wage-deduction
 * language is ever introduced.
 */
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { ValidationError } from "@/lib/errors";

// ---------------------------------------------------------------------------
// Wage Theft Prevention Act notice (DLSE-NTE)
// ---------------------------------------------------------------------------

type SickLeaveOption = 1 | 2 | 3 | 4;

export type WageTheftData = {
  employeeName: string;
  startDate: string;
  /** Rate(s) of pay, e.g. "$32.00/hr". */
  payRate: string;
  /** Basis, e.g. "hourly", "salary", "day". Unrecognized values check "Other" and print the text. */
  payBasis: string;
  overtimeRate: string;
  regularPayday: string;
  employerLegalName: string;
  /** Physical address of hiring employer's main office. */
  employerAddress: string;
  employerPhone: string;
  carrierName: string;
  carrierPolicyNumber: string;
  carrierPhone: string;

  // Optional DLSE-NTE sections. Left blank / unchecked when omitted.
  /** "Is hiring employer a staffing agency/business?" Yes/No checkbox. */
  isStaffingAgency?: boolean;
  /** Other names hiring employer is "doing business as". */
  employerDba?: string;
  /** Mailing address, only if different from the physical address. */
  employerMailingAddress?: string;
  /** Other entity for whom the employee will perform work (staffing agencies only). */
  staffingClientName?: string;
  staffingClientAddress?: string;
  staffingClientMailingAddress?: string;
  staffingClientPhone?: string;
  /** "Does a written agreement exist providing the rate(s) of pay?" */
  writtenAgreementExists?: boolean;
  /** "If yes, are all rate(s) of pay and bases thereof contained in that written agreement?" */
  writtenAgreementCoversAllRates?: boolean;
  /** Allowances claimed as part of minimum wage (meal/lodging). */
  allowances?: string;
  carrierAddress?: string;
  /** If set, checks "Self-Insured" and prints the certificate number. */
  selfInsuredCertificateNumber?: string;
  /** Paid sick leave option 1-4 (check one box). */
  sickLeaveOption?: SickLeaveOption;
  /** Required by the form when sickLeaveOption is 4: exemption and subsection. */
  sickLeaveExemption?: string;
  /** If set, checks the emergency/disaster box and prints this declaration text. */
  emergencyDisclosure?: string;
};

export const WAGE_THEFT_REQUIRED: Array<keyof WageTheftData> = [
  "employeeName",
  "startDate",
  "payRate",
  "payBasis",
  "overtimeRate",
  "regularPayday",
  "employerLegalName",
  "employerAddress",
  "employerPhone",
  "carrierName",
  "carrierPolicyNumber",
  "carrierPhone",
];

const WAGE_THEFT_LABELS: Partial<Record<keyof WageTheftData, string>> = {
  employeeName: "Employee name",
  startDate: "Start date",
  payRate: "Rate(s) of pay",
  payBasis: "Pay basis (hourly, salary, etc.)",
  overtimeRate: "Overtime rate(s) of pay",
  regularPayday: "Regular payday",
  employerLegalName: "Employer legal name",
  employerAddress: "Employer main office address",
  employerPhone: "Employer telephone number",
  carrierName: "Workers' comp carrier name",
  carrierPolicyNumber: "Workers' comp policy number",
  carrierPhone: "Workers' comp carrier telephone",
};

function blank(v: unknown): boolean {
  return typeof v !== "string" || v.trim() === "";
}

export function missingWageTheftFields(d: Partial<WageTheftData>): string[] {
  const missing = WAGE_THEFT_REQUIRED.filter((k) => blank(d[k])).map(
    (k) => WAGE_THEFT_LABELS[k] ?? k,
  );
  if (d.sickLeaveOption === 4 && blank(d.sickLeaveExemption)) {
    missing.push("Paid sick leave exemption and subsection (required for option 4)");
  }
  return missing;
}

// Coordinates are in PDF points for the DLSE-NTE rev 11/2023 template (612x792).
// `line` is the top-down y of the printed underline (measured by rasterizing the template at
// 72 dpi); text baselines sit 2pt above it. `x0`/`x1` are the underline's horizontal extent.
type Slot = { page: 0 | 1; x0: number; x1: number; line: number };
// Checkbox glyph bounds from `pdftotext -bbox-layout` (top-down).
type Box = { page: 0 | 1; xMin: number; xMax: number; yMin: number; yMax: number };

const PAGE_HEIGHT = 792;

const WT_SLOTS = {
  employeeName: { page: 0, x0: 114, x1: 433, line: 121 },
  startDate: { page: 0, x0: 85, x1: 433, line: 140 },
  employerLegalName: { page: 0, x0: 181, x1: 577, line: 186 },
  employerDba: { page: 0, x0: 73, x1: 577, line: 261 },
  employerAddress: { page: 0, x0: 76, x1: 577, line: 298 },
  employerMailingAddress: { page: 0, x0: 73, x1: 577, line: 336 },
  employerPhone: { page: 0, x0: 208, x1: 577, line: 354 },
  staffingClientName: { page: 0, x0: 104, x1: 577, line: 421 },
  staffingClientAddress: { page: 0, x0: 216, x1: 577, line: 439 },
  staffingClientMailingAddress: { page: 0, x0: 147, x1: 577, line: 458 },
  staffingClientPhone: { page: 0, x0: 162, x1: 541, line: 477 },
  payRate: { page: 0, x0: 101, x1: 280, line: 526 },
  overtimeRate: { page: 0, x0: 396, x1: 577, line: 526 },
  payBasisOther: { page: 0, x0: 157, x1: 577, line: 564 },
  allowances: { page: 0, x0: 55, x1: 541, line: 639 },
  regularPayday: { page: 0, x0: 107, x1: 289, line: 709 },
  carrierName: { page: 1, x0: 144, x1: 544, line: 72 },
  carrierAddress: { page: 1, x0: 68, x1: 541, line: 85 },
  carrierPhone: { page: 1, x0: 120, x1: 540, line: 98 },
  carrierPolicyNumber: { page: 1, x0: 79, x1: 253, line: 111 },
  selfInsuredCertificateNumber: { page: 1, x0: 426, x1: 544, line: 124 },
  sickLeaveExemption: { page: 1, x0: 169, x1: 567, line: 405 },
  // The emergency section has two rows of printed underscores (no ruled lines).
  emergency1: { page: 1, x0: 24, x1: 565, line: 472 },
  emergency2: { page: 1, x0: 24, x1: 565, line: 485 },
} satisfies Record<string, Slot>;

const box = (page: 0 | 1, xMin: number, yMin: number, w = 6.67, h = 14.27): Box => ({
  page,
  xMin,
  xMax: xMin + w,
  yMin,
  yMax: yMin + h,
});

const WT_BOXES = {
  staffingYes: box(0, 359.01, 211.0),
  staffingNo: box(0, 501.09, 211.0),
  basisHour: box(0, 149.88, 533.19),
  basisShift: box(0, 201.72, 533.19),
  basisDay: box(0, 251.77, 533.19),
  basisWeek: box(0, 299.3, 533.19),
  basisSalary: box(0, 355.46, 533.19),
  basisPiece: box(0, 414.62, 533.19),
  basisCommission: box(0, 492.26, 533.19),
  basisOther: box(0, 36.75, 551.8),
  agreementYes: box(0, 409.64, 570.63),
  agreementNo: box(0, 459.68, 570.63),
  allRatesYes: box(0, 484.29, 589.36),
  allRatesNo: box(0, 528.45, 589.36),
  selfInsured: box(1, 24.12, 112.12, 6.96, 14.9),
  sick1: box(1, 24.0, 311.56),
  sick2: box(1, 24.0, 338.56),
  sick3: box(1, 24.0, 365.68),
  sick4: box(1, 24.0, 379.48),
  emergency: box(1, 24.12, 422.44, 6.96, 14.9),
} satisfies Record<string, Box>;

type BasisBox =
  | "basisHour"
  | "basisShift"
  | "basisDay"
  | "basisWeek"
  | "basisSalary"
  | "basisPiece"
  | "basisCommission";

const BASIS_PATTERNS: Array<[RegExp, BasisBox]> = [
  [/^(per\s+)?(hour|hourly|hr)$/i, "basisHour"],
  [/^(per\s+)?shift$/i, "basisShift"],
  [/^(per\s+)?(day|daily)$/i, "basisDay"],
  [/^(per\s+)?(week|weekly)$/i, "basisWeek"],
  [/^(salary|salaried)$/i, "basisSalary"],
  [/^piece(\s*|-)?(rate|work)?$/i, "basisPiece"],
  [/^commission(ed)?$/i, "basisCommission"],
];

function payBasisBox(payBasis: string): BasisBox | null {
  const v = payBasis.trim();
  for (const [re, key] of BASIS_PATTERNS) if (re.test(v)) return key;
  return null;
}

const TEXT_SIZE = 10;
const MIN_TEXT_SIZE = 6;
const INK = rgb(0, 0, 0.55);

function normalizeText(s: string): string {
  return s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
}

function measure(font: PDFFont, text: string, size: number, label: string): number {
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    throw new ValidationError(`${label} contains characters that cannot be printed on the form.`);
  }
}

function pageAt(pages: PDFPage[], i: number): PDFPage {
  const page = pages[i];
  if (!page) throw new ValidationError("Unexpected Wage Theft notice template page count.");
  return page;
}

function drawInSlot(pages: PDFPage[], font: PDFFont, slot: Slot, raw: string, label: string): void {
  const text = normalizeText(raw);
  if (!text) return;
  const x = slot.x0 + 3;
  const maxWidth = slot.x1 - x - 2;
  let size = TEXT_SIZE;
  while (size > MIN_TEXT_SIZE && measure(font, text, size, label) > maxWidth) size -= 0.5;
  if (measure(font, text, size, label) > maxWidth) {
    throw new ValidationError(`${label} is too long to fit on the form; shorten it.`);
  }
  pageAt(pages, slot.page).drawText(text, {
    x,
    y: PAGE_HEIGHT - slot.line + 2,
    size,
    font,
    color: INK,
  });
}

function check(pages: PDFPage[], font: PDFFont, b: Box): void {
  const size = 8;
  const w = font.widthOfTextAtSize("X", size);
  const cx = (b.xMin + b.xMax) / 2;
  // The box glyph sits roughly between 55% and 85% of the line box height.
  const glyphBottom = b.yMin + (b.yMax - b.yMin) * 0.8;
  pageAt(pages, b.page).drawText("X", {
    x: cx - w / 2,
    y: PAGE_HEIGHT - glyphBottom + 0.2,
    size,
    font,
    color: INK,
  });
}

function wrapTwoLines(font: PDFFont, text: string, maxWidth: number, label: string): string[] {
  const words = normalizeText(text).split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (measure(font, next, TEXT_SIZE, label) <= maxWidth || !cur) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > 2) {
    throw new ValidationError(`${label} is too long to fit on the form; shorten it.`);
  }
  return lines;
}

const PREPARED_NOTE = "Prepared by Sam - HR verifies figures before sending";

export async function fillWageTheftNotice(
  template: Uint8Array,
  d: WageTheftData,
): Promise<Uint8Array> {
  const missing = missingWageTheftFields(d);
  if (missing.length) {
    throw new ValidationError(`Wage Theft notice is missing: ${missing.join(", ")}`);
  }

  const doc = await PDFDocument.load(template);
  const pages = doc.getPages();
  if (pages.length !== 2) {
    throw new ValidationError("Unexpected Wage Theft notice template (expected 2-page DLSE-NTE).");
  }
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const put = (slot: Slot, value: string | undefined, label: string) => {
    if (!blank(value)) drawInSlot(pages, font, slot, value as string, label);
  };

  // Employee
  put(WT_SLOTS.employeeName, d.employeeName, "Employee name");
  put(WT_SLOTS.startDate, d.startDate, "Start date");

  // Employer
  put(WT_SLOTS.employerLegalName, d.employerLegalName, "Employer legal name");
  if (d.isStaffingAgency === true) check(pages, bold, WT_BOXES.staffingYes);
  if (d.isStaffingAgency === false) check(pages, bold, WT_BOXES.staffingNo);
  put(WT_SLOTS.employerDba, d.employerDba, "DBA name");
  put(WT_SLOTS.employerAddress, d.employerAddress, "Employer address");
  put(WT_SLOTS.employerMailingAddress, d.employerMailingAddress, "Employer mailing address");
  put(WT_SLOTS.employerPhone, d.employerPhone, "Employer telephone");
  put(WT_SLOTS.staffingClientName, d.staffingClientName, "Staffing client name");
  put(WT_SLOTS.staffingClientAddress, d.staffingClientAddress, "Staffing client address");
  put(
    WT_SLOTS.staffingClientMailingAddress,
    d.staffingClientMailingAddress,
    "Staffing client mailing address",
  );
  put(WT_SLOTS.staffingClientPhone, d.staffingClientPhone, "Staffing client telephone");

  // Wage information
  put(WT_SLOTS.payRate, d.payRate, "Rate(s) of pay");
  put(WT_SLOTS.overtimeRate, d.overtimeRate, "Overtime rate(s) of pay");
  const basis = payBasisBox(d.payBasis);
  if (basis) {
    check(pages, bold, WT_BOXES[basis]);
  } else {
    check(pages, bold, WT_BOXES.basisOther);
    put(WT_SLOTS.payBasisOther, d.payBasis, "Pay basis");
  }
  if (d.writtenAgreementExists === true) check(pages, bold, WT_BOXES.agreementYes);
  if (d.writtenAgreementExists === false) check(pages, bold, WT_BOXES.agreementNo);
  if (d.writtenAgreementExists === true) {
    if (d.writtenAgreementCoversAllRates === true) check(pages, bold, WT_BOXES.allRatesYes);
    if (d.writtenAgreementCoversAllRates === false) check(pages, bold, WT_BOXES.allRatesNo);
  }
  put(WT_SLOTS.allowances, d.allowances, "Allowances");
  put(WT_SLOTS.regularPayday, d.regularPayday, "Regular payday");

  // Workers' compensation
  put(WT_SLOTS.carrierName, d.carrierName, "Carrier name");
  put(WT_SLOTS.carrierAddress, d.carrierAddress, "Carrier address");
  put(WT_SLOTS.carrierPhone, d.carrierPhone, "Carrier telephone");
  put(WT_SLOTS.carrierPolicyNumber, d.carrierPolicyNumber, "Policy number");
  if (!blank(d.selfInsuredCertificateNumber)) {
    check(pages, bold, WT_BOXES.selfInsured);
    put(
      WT_SLOTS.selfInsuredCertificateNumber,
      d.selfInsuredCertificateNumber,
      "Self-insurance certificate number",
    );
  }

  // Paid sick leave
  if (d.sickLeaveOption !== undefined) {
    const key = (["sick1", "sick2", "sick3", "sick4"] as const)[d.sickLeaveOption - 1];
    if (!key) throw new ValidationError("Paid sick leave option must be 1, 2, 3, or 4.");
    check(pages, bold, WT_BOXES[key]);
    if (d.sickLeaveOption === 4) {
      put(WT_SLOTS.sickLeaveExemption, d.sickLeaveExemption, "Sick leave exemption");
    }
  }

  // Emergency or disaster disclosure
  if (!blank(d.emergencyDisclosure)) {
    check(pages, bold, WT_BOXES.emergency);
    const slot = WT_SLOTS.emergency1;
    const lines = wrapTwoLines(
      font,
      d.emergencyDisclosure as string,
      slot.x1 - slot.x0 - 5,
      "Emergency disclosure",
    );
    lines.forEach((line, i) =>
      drawInSlot(
        pages,
        font,
        i === 0 ? WT_SLOTS.emergency1 : WT_SLOTS.emergency2,
        line,
        "Emergency disclosure",
      ),
    );
  }

  // Acknowledgement of receipt (names, signatures, dates) is intentionally left blank.

  // Bottom margin of page 1, right of the "DLSE-NTE (rev 11/2023)" footer and below the
  // form border (border ends at y=722; footer text spans x 36-160) — clear space.
  const noteSize = 7;
  const noteWidth = font.widthOfTextAtSize(PREPARED_NOTE, noteSize);
  pageAt(pages, 0).drawText(PREPARED_NOTE, {
    x: 576 - noteWidth,
    y: PAGE_HEIGHT - 752,
    size: noteSize,
    font,
    color: rgb(0.45, 0.45, 0.45),
  });

  return doc.save();
}

// ---------------------------------------------------------------------------
// Equipment Loan Agreement (DOCX)
// ---------------------------------------------------------------------------

export type EquipmentItem = {
  item: string;
  description: string;
  serialNumber: string;
  replacementCost: string;
};

export type EquipmentLoanData = {
  employeeName: string;
  /** Lending entity's legal name; replaces "Acton Construction, Inc. dba Acton ADU" in the opening line. */
  entityName: string;
  /** Hire / issue date: fills the hire-date blank and each row's "Issued date" column. */
  date: string;
  items: EquipmentItem[];
};

// Template text (as it appears, XML-escaped, in word/document.xml).
const EL_TEMPLATE_ENTITY = "Acton Construction, Inc. dba Acton ADU";
const EL_OPENING_BLANK = /(and )_{10,}( \(&quot;Employee&quot;\))/;
const EL_HIRE_DATE_BLANK = /(hire date of )_{2,}\/_{2,}\/_{2,}/;
const EL_PRINTED_NAME_BLANK = /(Employee printed name: )_{10,}/;
const EL_TABLE_HEADER = "Replacement cost";

// Inputs must not smuggle payroll-deduction terms into the agreement.
const DEDUCTION_LANGUAGE = /\b(deduct\w*|withh[oe]ld\w*|garnish\w*|payroll)\b/i;

export function missingEquipmentLoanFields(d: Partial<EquipmentLoanData>): string[] {
  const missing: string[] = [];
  if (blank(d.employeeName)) missing.push("Employee name");
  if (blank(d.entityName)) missing.push("Entity name");
  if (blank(d.date)) missing.push("Date");
  if (!Array.isArray(d.items) || d.items.length === 0) {
    missing.push("At least one equipment item");
  } else {
    d.items.forEach((it, i) => {
      const n = i + 1;
      if (blank(it?.item)) missing.push(`Item ${n}: item name`);
      if (blank(it?.serialNumber)) missing.push(`Item ${n}: serial number or asset tag`);
      if (blank(it?.replacementCost)) missing.push(`Item ${n}: replacement cost`);
    });
  }
  return missing;
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function cellText(text: string): string {
  return xmlEscape(text.replace(/\s+/g, " ").trim());
}

function describeEquipmentItem(it: EquipmentItem): string {
  const parts = [it.item.trim()];
  if (!blank(it.description)) parts.push(it.description.trim());
  let s = parts.join(" - ");
  if (!blank(it.serialNumber)) s += ` (S/N ${it.serialNumber.trim()})`;
  return s;
}

function replaceOnce(xml: string, re: RegExp, value: string, what: string): string {
  if (!re.test(xml)) {
    throw new ValidationError(`Equipment Loan template changed: could not find ${what}.`);
  }
  // Function replacer so "$" in user values is never treated as a replacement pattern.
  return xml.replace(re, (_m, before: string, after?: string) => `${before}${value}${after ?? ""}`);
}

export async function fillEquipmentLoan(
  template: Uint8Array,
  d: EquipmentLoanData,
): Promise<Uint8Array> {
  const missing = missingEquipmentLoanFields(d);
  if (missing.length) {
    throw new ValidationError(`Equipment Loan Agreement is missing: ${missing.join(", ")}`);
  }
  const inputs = [
    d.employeeName,
    d.entityName,
    d.date,
    ...d.items.flatMap((it) => [it.item, it.description, it.serialNumber, it.replacementCost]),
  ];
  if (inputs.some((v) => typeof v === "string" && DEDUCTION_LANGUAGE.test(v))) {
    throw new ValidationError(
      "Equipment Loan Agreement inputs may not contain wage-deduction language.",
    );
  }

  const zip = await JSZip.loadAsync(template);
  const file = zip.file("word/document.xml");
  if (!file) throw new ValidationError("Equipment Loan template is missing word/document.xml.");
  let xml = await file.async("string");

  const name = cellText(d.employeeName);
  const date = cellText(d.date);

  // Opening line: entity + employee blank.
  if (!xml.includes(`between ${EL_TEMPLATE_ENTITY} (`)) {
    throw new ValidationError("Equipment Loan template changed: could not find entity name.");
  }
  xml = xml.replace(`between ${EL_TEMPLATE_ENTITY} (`, () => `between ${cellText(d.entityName)} (`);
  xml = replaceOnce(xml, EL_OPENING_BLANK, name, "employee name blank");
  xml = replaceOnce(xml, EL_HIRE_DATE_BLANK, date, "hire date blank");
  xml = replaceOnce(xml, EL_PRINTED_NAME_BLANK, name, "employee printed name blank");

  // Inventory table: keep the header row, rebuild body rows from the first blank row.
  const tables = [...xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)];
  const table = tables.find((m) => m[0].includes(EL_TABLE_HEADER));
  if (!table || table.index === undefined) {
    throw new ValidationError("Equipment Loan template changed: inventory table not found.");
  }
  const tableXml = table[0];
  const rows = [...tableXml.matchAll(/<w:tr>[\s\S]*?<\/w:tr>/g)];
  const firstBody = rows[1];
  const lastRow = rows[rows.length - 1];
  const blankRow = rows.slice(1).find((r) => !/<w:t[^>]*>[^<]+<\/w:t>/.test(r[0]));
  if (!firstBody || !lastRow || !blankRow || firstBody.index === undefined) {
    throw new ValidationError("Equipment Loan template changed: no blank inventory row.");
  }
  const emptyT = /<w:t xml:space="preserve"><\/w:t>/g;
  if ((blankRow[0].match(emptyT) ?? []).length !== 3) {
    throw new ValidationError("Equipment Loan template changed: inventory row is not 3 columns.");
  }
  const newRows = d.items
    .map((it) => {
      const cells = [describeEquipmentItem(it), d.date, it.replacementCost].map(cellText);
      let i = 0;
      return blankRow[0].replace(emptyT, () => `<w:t xml:space="preserve">${cells[i++]}</w:t>`);
    })
    .join("");
  const bodyStart = firstBody.index;
  const bodyEnd = (lastRow.index ?? 0) + lastRow[0].length;
  const newTable = tableXml.slice(0, bodyStart) + newRows + tableXml.slice(bodyEnd);
  xml = xml.slice(0, table.index) + newTable + xml.slice(table.index + tableXml.length);

  zip.file("word/document.xml", xml);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
