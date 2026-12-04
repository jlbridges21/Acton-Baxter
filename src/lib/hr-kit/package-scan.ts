/**
 * Scan a Sam package folder on disk (the Day 7 test, and the bulk import script). Walks the
 * reference package, the legacy sources, and the guides; extracts text; returns features and
 * the parsed gaps list. Node only.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { extractDocumentText, extractDocxHtml } from "./extract";
import type { RegisterRow } from "./model";
import {
  areaFor,
  extractFeatures,
  parseGapsHtml,
  registerIdFor,
  type GapItem,
  type ScanFeatures,
} from "./scan";

const READABLE = /\.(pdf|docx|xlsx)$/i;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (READABLE.test(name)) out.push(p);
  }
  return out;
}

export type PackageScan = {
  scans: ScanFeatures[];
  gaps: { items: GapItem[]; decisions: string[] } | null;
};

/**
 * `root` is the folder holding 3_Reference and 4_Legacy_Sources (the "Sam HR Bot" folder).
 * Duplicate copies of a guide (the Manual sits in two places) are scanned once.
 */
export async function scanPackageFolder(
  root: string,
  register: RegisterRow[],
): Promise<PackageScan> {
  const files = walk(root);
  const scans: ScanFeatures[] = [];
  const seenGuides = new Set<string>();
  let gaps: PackageScan["gaps"] = null;
  for (const abs of files) {
    const rel = relative(root, abs).split("\\").join("/");
    const parts = rel.split("/");
    const file = parts[parts.length - 1]!;
    const folder = parts[parts.length - 2] ?? "";
    // Sam's own brief and roadmap are specifications, not package documents.
    if (/^1_READ_FIRST\/Sam_/.test(rel)) continue;
    const area = areaFor(rel);
    if (area === "guide") {
      if (seenGuides.has(file)) continue;
      seenGuides.add(file);
    }
    const bytes = new Uint8Array(readFileSync(abs));
    if (/What_Is_Not_In_This_Package_Yet\.docx$/.test(file)) {
      gaps = parseGapsHtml(await extractDocxHtml(bytes));
      continue;
    }
    if (/What_Is_Not_In_This_Package_Yet\.pdf$/.test(file)) continue; // same content as the .docx
    let text = "";
    try {
      text = await extractDocumentText(bytes, file);
    } catch {
      text = "";
    }
    scans.push(
      extractFeatures(text, {
        path: rel,
        folder,
        file,
        area,
        docId: area === "register" ? registerIdFor(register, folder, file) : null,
      }),
    );
  }
  return { scans, gaps };
}
