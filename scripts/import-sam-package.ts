/**
 * Import the Sam package files into Sam Operations (one-time, or after a package reissue).
 *
 * For every document-register row whose file is in the package folder, this uploads the file to
 * the private ops-documents bucket, records what Sam read from it (edition lines, expirations,
 * entity names …) in ops_kit_files, and does the same for the gaps list. Archive (folder 9) and
 * legacy files are never imported: Sam must never hand them out. The WVPP Incident Log and
 * Investigation Report (COO only) are skipped.
 *
 * Usage (from the repo root; needs migration 087 and .env.local Supabase service keys):
 *   node_modules/.bin/jiti scripts/import-sam-package.ts --dry-run
 *   node_modules/.bin/jiti scripts/import-sam-package.ts --root="Sam HR Bot"
 *
 * After importing, open Sam Operations → Package & QA and press "Re-run QA" (or wait for the
 * 15-minute sweep).
 */

import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { extractDocumentText, extractDocxHtml } from "../src/lib/hr-kit/extract";
import { parseRegister } from "../src/lib/hr-kit/model";
import { extractFeatures, parseGapsHtml } from "../src/lib/hr-kit/scan";
import { SEED_REGISTER } from "../src/lib/hr-kit/seed.generated";

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k!, v ?? "true"];
  }),
);
const DRY = args.get("dry-run") === "true";
const ROOT = args.get("root") ?? "Sam HR Bot";
const PKG = path.join(ROOT, "3_Reference", "Acton_Onboarding_Package_2026");
const BUCKET = "ops-documents";
const NEVER = new Set(["C05", "C06"]);

function loadEnv() {
  if (!existsSync(".env.local")) return;
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!.replace(/^"|"$/g, "");
  }
}

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

async function main() {
  loadEnv();
  if (!existsSync(PKG)) throw new Error(`Package folder not found: ${PKG}`);
  const register = parseRegister(SEED_REGISTER).rows;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const db =
    !DRY && url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
  if (!DRY && !db) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");

  const jobs: Array<{ docId: string; file: string; folder: string; title: string }> = register
    .filter((r) => !NEVER.has(r.docId) && !r.outsidePackage && !r.missing)
    .map((r) => ({
      docId: r.docId,
      file: r.file,
      folder: r.folder,
      title: `${r.document} (${r.docId})`,
    }));
  jobs.push({
    docId: "gaps",
    file: "What_Is_Not_In_This_Package_Yet.docx",
    folder: "1_READ_FIRST",
    title: "Package gaps list",
  });

  let done = 0;
  for (const j of jobs) {
    const abs = path.join(PKG, j.folder, j.file);
    if (!existsSync(abs)) {
      console.warn(`skip ${j.docId}: ${abs} not found`);
      continue;
    }
    const bytes = new Uint8Array(readFileSync(abs));
    const ext = path.extname(j.file).slice(1).toLowerCase();
    const text = await extractDocumentText(bytes, j.file).catch(() => "");
    const features = extractFeatures(text, {
      path: `${j.folder}/${j.file}`,
      folder: j.folder,
      file: j.file,
      area: j.docId === "gaps" ? "guide" : "register",
      docId: j.docId === "gaps" ? null : j.docId,
    });
    const stored =
      j.docId === "gaps"
        ? { ...features, gaps: parseGapsHtml(await extractDocxHtml(bytes)) }
        : features;
    console.log(
      `${DRY ? "[dry] " : ""}${j.docId.padEnd(5)} ${j.file} — ${features.editionLines.join("; ") || "no edition line"}`,
    );
    if (!db) continue;
    const storagePath = `unassigned/${randomUUID()}.${ext}`;
    const up = await db.storage
      .from(BUCKET)
      .upload(storagePath, Buffer.from(bytes), { contentType: MIME[ext], upsert: false });
    if (up.error) throw new Error(`${j.docId}: upload failed: ${up.error.message}`);
    const { data: doc, error: docErr } = await db
      .from("ops_documents")
      .insert({
        entity_id: null,
        category: `kit:${j.docId}`,
        title: j.title.slice(0, 200),
        filename: j.file.replace(/[^\w .()-]/g, "_").slice(0, 160),
        mime_type: MIME[ext],
        size_bytes: bytes.byteLength,
        storage_path: storagePath,
        signed: false,
        status: "received",
        version: 1,
        restricted: true,
        extracted_text: text.slice(0, 200_000) || null,
      })
      .select("id")
      .single();
    if (docErr) throw new Error(`${j.docId}: document row failed: ${docErr.message}`);
    await db
      .from("ops_kit_files")
      .update({ active: false })
      .eq("doc_id", j.docId)
      .eq("active", true);
    const { error: kitErr } = await db.from("ops_kit_files").insert({
      doc_id: j.docId,
      document_id: doc.id,
      filename: j.file,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      edition_label: features.editionLines[0] ?? "",
      features: stored,
      active: true,
    });
    if (kitErr) throw new Error(`${j.docId}: kit file row failed: ${kitErr.message}`);
    done++;
  }
  console.log(
    DRY
      ? `Dry run: ${jobs.length} files checked.`
      : `Imported ${done} files. Re-run QA in Package & QA.`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
