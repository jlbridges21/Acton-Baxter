/**
 * Minimal RFC 4180 CSV parser for the Sam package seed files (quoted fields, escaped quotes,
 * commas and newlines inside quotes, CRLF). The COO edits these files in a spreadsheet, so the
 * parser must accept whatever a spreadsheet exports: a BOM, trailing blank lines, CRLF.
 */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === "") inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (inQuotes) throw new Error("The CSV has an unclosed quote.");
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

/** Rows as objects keyed by the header row; every header in `required` must be present. */
export function csvRecords(text: string, required: readonly string[]): Record<string, string>[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error("The CSV is empty.");
  const cols = header.map((h) => h.trim());
  const missing = required.filter((r) => !cols.includes(r));
  if (missing.length) throw new Error(`The CSV is missing columns: ${missing.join(", ")}.`);
  return rows.map((r, n) => {
    if (r.length > cols.length)
      throw new Error(`Row ${n + 2} has ${r.length} fields; the header has ${cols.length}.`);
    return Object.fromEntries(cols.map((c, i) => [c, (r[i] ?? "").trim()]));
  });
}
