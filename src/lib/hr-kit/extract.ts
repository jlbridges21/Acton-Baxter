/**
 * Text extraction for package files (server and tests only): PDF via unpdf, DOCX via mammoth,
 * XLSX via SheetJS. Returns plain text; scan.ts turns it into features.
 */

import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import * as XLSX from "xlsx";

export async function extractDocumentText(bytes: Uint8Array, filename: string): Promise<string> {
  const ext = /\.([a-z0-9]+)$/i.exec(filename)?.[1]?.toLowerCase();
  if (ext === "pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: true });
    return Array.isArray(text) ? text.join("\n") : text;
  }
  if (ext === "docx") {
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return value;
  }
  if (ext === "xlsx" || ext === "xls") {
    const wb = XLSX.read(bytes, { type: "array" });
    return wb.SheetNames.map((n) => XLSX.utils.sheet_to_csv(wb.Sheets[n]!)).join("\n");
  }
  if (ext === "txt" || ext === "csv" || ext === "html") return new TextDecoder().decode(bytes);
  return "";
}

/** The gaps document as HTML (its tables carry owner and status per item). */
export async function extractDocxHtml(bytes: Uint8Array): Promise<string> {
  const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
  return value;
}
