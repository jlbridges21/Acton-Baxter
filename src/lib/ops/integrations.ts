/**
 * Integration adapters for Sam Operations. Each adapter reports an honest status and
 * executes only approved actions (called from actions.ts after the approval re-check).
 *
 * Verified capabilities (2026-10-22):
 *   BambooHR   OAuth (src/lib/bamboohr). Reads always; approved writes via bambooWrite, gated by
 *              BAMBOOHR_WRITES_ENABLED + write scopes (see docs/sam-operations/bamboohr.md).
 *              No public API for eNPS surveys or new-hire packets → manual.
 *   DocuSign   eSignature REST v2.1 with JWT grant (integration key + user + RSA key, one-time consent).
 *   Google     The existing Baxter connection grants Drive + Sheets. Gmail send and Calendar need
 *              additional scopes (gmail.send, calendar) before those actions can run.
 *   Betterteam No public developer API found → publication is a tracked manual step.
 *   JobTread   Read-only; organization.timeEntries is empty for Acton → timecards are manual.
 *   Slack      Existing bot; DMs go to people whose Slack account is mapped to their Baxter account.
 *
 * Credentials live only in environment variables; nothing secret is stored in the database
 * or returned to the browser.
 */

import "server-only";

import { createSign } from "node:crypto";
import { agentDb, eq, selectOne, usesAgentMemoryStore } from "@/lib/agents/store";
import { getEnv } from "@/lib/env";

export type IntegrationKey =
  | "bamboohr"
  | "google_drive"
  | "gmail"
  | "google_calendar"
  | "docusign"
  | "betterteam"
  | "jobtread"
  | "slack";

export type IntegrationState =
  | "connected"
  | "configured_untested"
  | "missing_credentials"
  | "missing_permission"
  | "unsupported"
  | "error";

export const STATE_LABELS: Record<IntegrationState, string> = {
  connected: "Connected and verified",
  configured_untested: "Configured, not yet tested",
  missing_credentials: "Missing credentials",
  missing_permission: "Needs additional permission",
  unsupported: "No supported API — manual workflow",
  error: "Error",
};

export type IntegrationStatus = {
  key: IntegrationKey;
  label: string;
  state: IntegrationState;
  detail: string;
  nextStep: string | null;
  lastTestedAt: string | null;
  lastError: string | null;
  capabilities: string[];
};

export class IntegrationError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** Thrown when an action can't run automatically; the person gets instructions instead. */
export class ManualRequired extends Error {
  constructor(readonly instructions: string) {
    super(instructions);
  }
}

type SettingsRow = {
  key: string;
  config: Record<string, unknown>;
  last_tested_at: string | null;
  last_status: string | null;
  last_error: string | null;
};

export async function getIntegrationSettings(key: IntegrationKey): Promise<SettingsRow> {
  return (
    (await selectOne<SettingsRow>("ops_integration_settings", { filters: [eq("key", key)] })) ?? {
      key,
      config: {},
      last_tested_at: null,
      last_status: null,
      last_error: null,
    }
  );
}

export async function saveIntegrationSettings(
  key: IntegrationKey,
  patch: Partial<Omit<SettingsRow, "key">>,
  userId: string | null,
) {
  const current = await getIntegrationSettings(key);
  await agentDb().upsert(
    "ops_integration_settings",
    { ...current, ...patch, key, updated_by: userId, updated_at: new Date().toISOString() },
    ["key"],
  );
}

const env = (name: string) => (process.env[name] ?? "").trim();

// ---------------------------------------------------------------------------
// HTTP seam (tests replace it)
// ---------------------------------------------------------------------------
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
let fetcher: Fetcher = (url, init) => fetch(url, { ...init, cache: "no-store" });
export function setOpsFetcherForTests(f: Fetcher | null) {
  fetcher = f ?? ((url, init) => fetch(url, { ...init, cache: "no-store" }));
}

async function call(url: string, init: RequestInit, label: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetcher(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    throw new IntegrationError(
      `${label} is unreachable (${error instanceof Error ? error.message : "network error"}).`,
      true,
    );
  }
  if (res.ok) return res;
  const text = (await res.text().catch(() => "")).slice(0, 300);
  if (res.status === 401 || res.status === 403)
    throw new IntegrationError(
      `${label} rejected the credentials or permission (${res.status}).`,
      false,
    );
  if (res.status === 429 || res.status >= 500)
    throw new IntegrationError(
      `${label} is temporarily unavailable (${res.status}). Retry later.`,
      true,
    );
  throw new IntegrationError(`${label} refused the request (${res.status}): ${text}`, false);
}

// ---------------------------------------------------------------------------
// BambooHR
// ---------------------------------------------------------------------------

/** Never writable through Sam, regardless of configuration (pay, identity, lifecycle). */
export { BAMBOOHR_BLOCKED_FIELDS } from "@/lib/bamboohr/writes";

/**
 * BambooHR goes through the OAuth integration in src/lib/bamboohr. Reads are always available
 * when connected; writes go only through bambooWrite (approved operations, runtime-gated).
 */
async function bambooConnected(): Promise<boolean> {
  const { getConnection } = await import("@/lib/bamboohr/connection");
  const row = await getConnection().catch(() => null);
  return Boolean(row && row.status === "connected");
}

export async function bambooListFields(): Promise<
  Array<{ id: string; name: string; type: string; alias?: string }>
> {
  if (!(await bambooConnected()))
    throw new ManualRequired(
      "BambooHR isn't connected (Sam Operations → Integrations → BambooHR).",
    );
  const { listFieldMetadata } = await import("@/lib/bamboohr/service");
  return (await listFieldMetadata()).data
    .filter((f) => !f.sensitive)
    .map((f) => ({ id: f.id, name: f.name, type: f.type, alias: f.alias ?? undefined }));
}

export async function bambooGetEmployee(
  employeeId: string,
  fields: string[],
): Promise<Record<string, unknown>> {
  if (!(await bambooConnected())) throw new ManualRequired("BambooHR isn't connected.");
  const { getEmployeeFields } = await import("@/lib/bamboohr/service");
  const { STANDARD_FIELD_IDS } = await import("@/lib/bamboohr/fields");
  const custom = fields.filter((f) => !STANDARD_FIELD_IDS.includes(f));
  return (await getEmployeeFields(employeeId, ["basic", "job", "contact"], custom)).data.fields;
}

/** Back-compat: `{ employeeId, changes }` is an update_fields write through the same gate. */
export async function bambooUpdateEmployee(
  employeeId: string,
  changes: Record<string, string>,
): Promise<Record<string, unknown>> {
  return bambooWrite({ operation: "update_fields", employeeId, changes }, "");
}

// --- Approved BambooHR writes ----------------------------------------------------------------

export type BambooTrainingKey = "iipp" | "wvpp" | "heat_illness" | "harassment_prevention";

/** Payloads for action type `bamboohr_update` (bound to the approval hash in ops_actions). */
export type BambooWritePayload =
  | {
      operation: "create_employee";
      firstName: string;
      lastName: string;
      /** Allowlisted: middleName, preferredName, hireDate (YYYY-MM-DD), jobTitle, department, division, location, workEmail, workPhone, workPhoneExtension. Needs workEmail or hireDate (duplicate guard). */
      fields?: Record<string, string>;
    }
  | {
      operation: "update_fields";
      employeeId: string;
      /** Allowlisted: preferredName, jobTitle, department, division, location, workEmail, workPhone, workPhoneExtension. */
      changes: Record<string, string>;
    }
  | {
      operation: "add_training_record";
      employeeId: string;
      training: BambooTrainingKey;
      /** YYYY-MM-DD, not in the future. */
      completed: string;
      /** BambooHR training type id; otherwise resolved by name from GET /v1/training/type. */
      trainingTypeId?: number;
      hours?: number;
      instructor?: string;
      notes?: string;
    }
  | {
      operation: "upload_file";
      employeeId: string;
      /** ops_documents id of a signed document. */
      documentId: string;
      /** BambooHR employee-file category id, or its exact name. */
      category: number | string;
      /** Display name in BambooHR; defaults to the document's filename. */
      fileName?: string;
    }
  | {
      operation: "assign_packet";
      employeeId?: string;
      employeeName?: string;
      packetName?: string;
      /** Documents the packet must contain (names as they appear in BambooHR). */
      documents: string[];
      dueDate?: string;
    };

const EMPLOYEE_ID_RE = /^[0-9]{1,12}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (message: string) => new IntegrationError(message, false);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const fmtFields = (f: Record<string, string>) =>
  Object.entries(f)
    .map(([k, v]) => `${k} = ${v}`)
    .join("; ");

function employeeIdOf(p: Record<string, unknown>): string {
  const id = String(p.employeeId ?? "").trim();
  if (!EMPLOYEE_ID_RE.test(id)) throw bad("The BambooHR employee id must be a number.");
  return id;
}

function stringMap(v: unknown, label: string): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw bad(`${label} must be an object.`);
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val !== "string") throw bad(`"${k}" must be text.`);
    out[k] = val.trim();
  }
  return out;
}

async function checkFields(
  operation: "create_employee" | "update_fields",
  fields: Record<string, string>,
): Promise<string[]> {
  const { checkWriteFields } = await import("@/lib/bamboohr/writes");
  const r = checkWriteFields(operation, fields);
  if (r.ok) return r.scopes;
  if (r.reason === "blocked") throw bad(`"${r.field}" can never be updated by Sam.`);
  if (r.reason === "not_allowlisted")
    throw bad(
      `"${r.field}" isn't on the approved BambooHR write list for ${operation === "create_employee" ? "new employees" : "updates"}. Change it in BambooHR by hand if it's needed.`,
    );
  throw bad(`"${r.field}" has an invalid value.`);
}

/**
 * The runtime gate: env switch, live connection, and every needed write scope granted. Anything
 * missing becomes a manual task carrying `manual` (exact steps in BambooHR).
 */
async function bambooWriteGate(neededScopes: string[], manual: string): Promise<void> {
  const { bambooWritesEnabled } = await import("@/lib/bamboohr/writes");
  if (!bambooWritesEnabled())
    throw new ManualRequired(
      `Baxter's BambooHR writes are switched off (BAMBOOHR_WRITES_ENABLED isn't "true"). ${manual}`,
    );
  const { getConnection } = await import("@/lib/bamboohr/connection");
  const row = await getConnection().catch(() => null);
  // "error" is a transient health flag (e.g. one 5xx); only a lost or expired grant stops writes.
  if (!row || row.status === "disconnected" || row.status === "reauthorization_required")
    throw new ManualRequired(
      `BambooHR isn't connected (Sam Operations → Integrations → BambooHR). ${manual}`,
    );
  const granted = new Set(row.granted_scopes ?? []);
  const missing = [...new Set(neededScopes)].filter((s) => !granted.has(s));
  if (missing.length) {
    const { WRITE_SCOPE_GROUPS } = await import("@/lib/bamboohr/scopes");
    const groups = WRITE_SCOPE_GROUPS.filter((g) => g.scopes.some((s) => missing.includes(s))).map(
      (g) => g.key,
    );
    throw new ManualRequired(
      `The BambooHR connection doesn't have write permission (${missing.join(", ")}). The COO can reconnect BambooHR requesting ${groups.join(", ")}. Until then: ${manual}`,
    );
  }
}

/** Map BambooHR client errors onto the ops retry contract: 4xx not retryable, 429/5xx retryable. */
function asIntegrationError(error: unknown): unknown {
  if (error instanceof IntegrationError || error instanceof ManualRequired) return error;
  if (error && typeof error === "object" && (error as { name?: string }).name === "BambooError") {
    const e = error as { message: string; retryable?: boolean };
    return new IntegrationError(`BambooHR: ${e.message}`, Boolean(e.retryable));
  }
  return error;
}

async function client() {
  return import("@/lib/bamboohr/client");
}

async function readFields(employeeId: string, fields: string[]): Promise<Record<string, string>> {
  const { bambooGet } = await client();
  const { body } = await bambooGet<Record<string, unknown>>(
    `/v1/employees/${employeeId}?fields=${encodeURIComponent(fields.join(","))}`,
    { scopeHint: "employee:job", what: "this employee's record" },
  );
  return Object.fromEntries(fields.map((f) => [f, body?.[f] == null ? "" : String(body[f])]));
}

type FieldDiff = { field: string; before: string | null; requested: string; after: string };
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Checklist 9: read the fields back; a mismatch is a non-retryable failure for a person to check. */
async function verifyFields(
  employeeId: string,
  requested: Record<string, string>,
  before: Record<string, string> | null,
): Promise<FieldDiff[]> {
  const after = await readFields(employeeId, Object.keys(requested));
  const diff = Object.entries(requested).map(([field, value]) => ({
    field,
    before: before ? (before[field] ?? "") : null,
    requested: value,
    after: after[field] ?? "",
  }));
  const wrong = diff.filter((d) => !same(d.after, d.requested));
  if (wrong.length)
    throw bad(
      `BambooHR accepted the change for employee #${employeeId}, but reading it back shows ${wrong
        .map((d) => `${d.field} = "${d.after}" (expected "${d.requested}")`)
        .join("; ")}. Check the record in BambooHR by hand.`,
    );
  return diff;
}

async function bambooUpdateFields(p: Record<string, unknown>): Promise<Record<string, unknown>> {
  const employeeId = employeeIdOf(p);
  const changes = stringMap(p.changes, "changes");
  if (!Object.keys(changes).length) throw bad("There are no BambooHR changes to make.");
  const scopes = await checkFields("update_fields", changes);
  await bambooWriteGate(
    scopes,
    `Make this change in BambooHR by hand for employee #${employeeId}: ${fmtFields(changes)}.`,
  );
  const before = await readFields(employeeId, Object.keys(changes)); // checklist 4
  const { bambooSend } = await client();
  await bambooSend(
    `/v1/employees/${employeeId}`,
    { json: changes },
    { what: "this employee's record", scopeHint: scopes.join(" + "), idempotent: true },
  );
  const verification = await verifyFields(employeeId, changes, before);
  return { operation: "update_fields", employeeId, verified: true, verification };
}

/** Duplicate guard for P04: same work email, or same first + last name + hire date. */
async function findExistingEmployee(
  firstName: string,
  lastName: string,
  fields: Record<string, string>,
): Promise<{ id: string; matchedOn: string } | null> {
  if (fields.workEmail) {
    const { findByWorkEmail } = await import("@/lib/bamboohr/service");
    const [id] = await findByWorkEmail(fields.workEmail);
    if (id) return { id, matchedOn: "workEmail" };
  }
  if (!fields.hireDate) return null;
  const { bambooGet } = await client();
  const q = [
    `fields=${encodeURIComponent("firstName,lastName,hireDate")}`,
    `filter[lastName]=${encodeURIComponent(lastName)}`,
    `filter[firstName]=${encodeURIComponent(firstName)}`,
    "page[limit]=50",
  ];
  const { body } = await bambooGet<{ data?: Array<Record<string, unknown>> }>(
    `/v1/employees?${q.join("&")}`,
    { scopeHint: "employee:name", what: "the employee list" },
  );
  for (const r of body?.data ?? []) {
    const id = String(r.employeeId ?? r.id ?? "");
    if (!EMPLOYEE_ID_RE.test(id)) continue;
    if (!same(String(r.firstName ?? ""), firstName) || !same(String(r.lastName ?? ""), lastName))
      continue;
    const hire =
      typeof r.hireDate === "string" ? r.hireDate : (await readFields(id, ["hireDate"])).hireDate;
    if (hire === fields.hireDate) return { id, matchedOn: "firstName+lastName+hireDate" };
  }
  return null;
}

async function bambooCreateEmployee(p: Record<string, unknown>): Promise<Record<string, unknown>> {
  const extra = p.fields === undefined ? {} : stringMap(p.fields, "fields");
  const firstName = str(p.firstName) || extra.firstName || "";
  const lastName = str(p.lastName) || extra.lastName || "";
  if (!firstName || !lastName) throw bad("A new BambooHR employee needs a first and last name.");
  const fields: Record<string, string> = { ...extra, firstName, lastName };
  for (const [k, v] of Object.entries(fields)) if (!v) delete fields[k];
  if (!fields.workEmail && !fields.hireDate)
    throw bad("A new BambooHR employee needs a work email or hire date (to prevent duplicates).");
  const { OPERATION_SCOPES } = await import("@/lib/bamboohr/writes");
  const scopes = [
    ...OPERATION_SCOPES.create_employee,
    ...(await checkFields("create_employee", fields)),
  ];
  await bambooWriteGate(
    scopes,
    `In BambooHR, first search People for this person (to avoid a duplicate), then add a new employee with: ${fmtFields(fields)}.`,
  );
  const existing = await findExistingEmployee(firstName, lastName, fields);
  if (existing)
    return {
      operation: "create_employee",
      alreadyExists: existing.id,
      matchedOn: existing.matchedOn,
      created: false,
    };
  const { bambooSend } = await client();
  const res = await bambooSend<Record<string, unknown>>(
    "/v1/employees",
    { json: fields },
    { what: "a new employee", scopeHint: scopes.join(" + "), idempotent: false },
  );
  const fromBody = res.body?.id == null ? "" : String(res.body.id);
  const fromLocation = /(\d+)\/?$/.exec(res.headers.get("location") ?? "")?.[1] ?? "";
  const employeeId = EMPLOYEE_ID_RE.test(fromBody) ? fromBody : fromLocation;
  if (!EMPLOYEE_ID_RE.test(employeeId))
    throw bad(
      `BambooHR reported the employee as created but returned no id. Search People for ${firstName} ${lastName} and record the employee id by hand.`,
    );
  const verification = await verifyFields(employeeId, fields, null);
  return { operation: "create_employee", employeeId, created: true, verified: true, verification };
}

function addMonths(date: string, months: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

type TrainingRecord = { id?: unknown; completed?: unknown; type?: unknown };
function trainingRecords(body: unknown): TrainingRecord[] {
  if (!body || typeof body !== "object") return [];
  return (Array.isArray(body) ? body : Object.values(body)) as TrainingRecord[];
}

async function bambooAddTrainingRecord(
  p: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const employeeId = employeeIdOf(p);
  const { TRAININGS, OPERATION_SCOPES } = await import("@/lib/bamboohr/writes");
  const key = str(p.training) as BambooTrainingKey;
  const training = TRAININGS[key];
  if (!training)
    throw bad(
      `Unknown training "${String(p.training)}". Use one of ${Object.keys(TRAININGS).join(", ")}.`,
    );
  const completed = str(p.completed);
  if (!DATE_RE.test(completed) || Number.isNaN(Date.parse(completed)))
    throw bad("The training completion date must be YYYY-MM-DD.");
  if (completed > new Date().toISOString().slice(0, 10))
    throw bad("The training completion date can't be in the future.");
  const hours = p.hours === undefined ? undefined : Number(p.hours);
  if (hours !== undefined && !(hours > 0 && hours <= 100)) throw bad("Training hours are invalid.");
  const instructor = str(p.instructor).slice(0, 120) || undefined;
  const notes = str(p.notes).slice(0, 500) || undefined;
  const renewsOn = training.renewalMonths ? addMonths(completed, training.renewalMonths) : null;
  const manual = `In BambooHR, open employee #${employeeId} → Training → add a completed "${training.label}" record dated ${completed}${hours ? ` (${hours} h)` : ""}${instructor ? `, instructor ${instructor}` : ""}${renewsOn ? `; it renews on ${renewsOn}` : ""}.`;
  await bambooWriteGate(OPERATION_SCOPES.add_training_record, manual);

  const { bambooGet, bambooSend } = await client();
  const { body: typesBody } = await bambooGet<Record<string, Record<string, unknown>>>(
    "/v1/training/type",
    { scopeHint: "training", what: "the training types" },
  );
  const types = Object.values(typesBody ?? {}).map((t) => ({
    id: Number(t.id),
    name: String(t.name ?? ""),
    renewable: t.renewable === true,
    frequency: typeof t.frequency === "number" ? t.frequency : Number(t.frequency) || null,
  }));
  let type: (typeof types)[number] | undefined;
  if (p.trainingTypeId !== undefined) {
    type = types.find((t) => t.id === Number(p.trainingTypeId));
    if (!type || !training.match.test(type.name))
      throw bad(
        `BambooHR training type ${String(p.trainingTypeId)} isn't the "${training.label}" training.`,
      );
  } else {
    const matches = types.filter((t) => training.match.test(t.name));
    if (matches.length !== 1)
      throw new ManualRequired(
        `${matches.length ? `Several BambooHR training types match "${training.label}" (${matches.map((t) => t.name).join(", ")})` : `No BambooHR training type matches "${training.label}"`}, so Baxter can't pick one. ${manual}`,
      );
    type = matches[0]!;
  }
  const renewalWarning =
    training.renewalMonths && (!type.renewable || type.frequency !== training.renewalMonths)
      ? `BambooHR's "${type.name}" training type isn't set to renew every ${training.renewalMonths} months; fix it in BambooHR → Settings → Training so renewal reminders are right.`
      : null;

  const listPath = `/v1/training/record/employee/${employeeId}?type=${type.id}`;
  const list = async () =>
    trainingRecords(
      (await bambooGet<unknown>(listPath, { scopeHint: "training", what: "training records" }))
        .body,
    );
  const dup = (await list()).find((r) => String(r.completed) === completed);
  if (dup)
    return {
      operation: "add_training_record",
      employeeId,
      alreadyExists: String(dup.id),
      trainingTypeId: type.id,
      completed,
    };
  const res = await bambooSend<TrainingRecord>(
    `/v1/training/record/employee/${employeeId}`,
    {
      json: {
        completed,
        type: type.id,
        ...(hours ? { hours } : {}),
        ...(instructor ? { instructor } : {}),
        ...(notes ? { notes } : {}),
      },
    },
    { what: "a training record", scopeHint: "training.write", idempotent: false },
  );
  const saved = (await list()).find(
    (r) =>
      (res.body?.id != null && String(r.id) === String(res.body.id)) ||
      String(r.completed) === completed,
  );
  if (!saved)
    throw bad(
      `BambooHR accepted the training record but it doesn't appear on employee #${employeeId}'s training list. Check it by hand.`,
    );
  return {
    operation: "add_training_record",
    employeeId,
    trainingRecordId: String(saved.id),
    trainingTypeId: type.id,
    training: key,
    completed,
    renewsOn,
    renewalWarning,
    verified: true,
  };
}

type FileCategory = {
  id: number;
  name: string;
  files: Array<{ id: string; name: string }>;
};
async function listFileCategories(employeeId: string): Promise<FileCategory[]> {
  const { bambooGet } = await client();
  const { body } = await bambooGet<{
    categories?: Array<{ id?: unknown; name?: unknown; files?: Array<Record<string, unknown>> }>;
  }>(`/v1/employees/${employeeId}/files/view`, {
    scopeHint: "employee:file",
    what: "this employee's file list",
  });
  return (body?.categories ?? []).map((c) => ({
    id: Number(c.id),
    name: String(c.name ?? ""),
    files: (c.files ?? []).map((f) => ({
      id: String(f.id ?? ""),
      name: String(f.name ?? f.originalFileName ?? ""),
    })),
  }));
}

async function bambooUploadFile(p: Record<string, unknown>): Promise<Record<string, unknown>> {
  const employeeId = employeeIdOf(p);
  const documentId = str(p.documentId);
  if (!documentId) throw bad("Choose the Baxter document to upload.");
  const category = typeof p.category === "number" ? p.category : str(p.category);
  if (category === "" || (typeof category === "number" && !Number.isInteger(category)))
    throw bad("Choose the BambooHR file category.");
  const { getOpsDocument, readOpsDocumentBytes } = await import("./documents");
  const doc = await getOpsDocument(documentId);
  if (!doc.signed)
    throw bad(`"${doc.title}" isn't marked signed; only signed documents go to BambooHR.`);
  if (doc.status === "rejected" || doc.status === "archived")
    throw bad(`"${doc.title}" is ${doc.status} and can't be filed.`);
  const { BAMBOOHR_MAX_FILE_BYTES, OPERATION_SCOPES } = await import("@/lib/bamboohr/writes");
  if (doc.size_bytes > BAMBOOHR_MAX_FILE_BYTES)
    throw bad(`"${doc.filename}" is over BambooHR's 20 MB file limit.`);
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(doc.filename)?.[0] ?? "";
  let fileName = (str(p.fileName) || doc.filename).replace(/[\\/\r\n]/g, " ").slice(0, 200);
  if (ext && !fileName.toLowerCase().endsWith(ext.toLowerCase())) fileName += ext;
  await bambooWriteGate(
    OPERATION_SCOPES.upload_file,
    `Download "${doc.filename}" from Baxter (document ${documentId}, "${doc.title}") and upload it in BambooHR to employee #${employeeId} → Documents → folder "${category}" as "${fileName}", not shared with the employee.`,
  );
  const categories = await listFileCategories(employeeId);
  const matches = categories.filter((c) =>
    typeof category === "number" ? c.id === category : same(c.name, category),
  );
  if (matches.length !== 1)
    throw bad(
      `BambooHR has ${matches.length ? "several" : "no"} employee file categories matching "${category}" (available: ${categories.map((c) => `${c.name} #${c.id}`).join(", ") || "none"}).`,
    );
  const cat = matches[0]!;
  const dup = cat.files.find((f) => same(f.name, fileName));
  if (dup)
    return {
      operation: "upload_file",
      employeeId,
      alreadyExists: dup.id,
      category: { id: cat.id, name: cat.name },
      fileName,
    };
  const bytes = await readOpsDocumentBytes(doc);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: doc.mime_type }), fileName);
  form.append("fileName", fileName);
  form.append("category", String(cat.id));
  form.append("share", "no");
  const { bambooSend } = await client();
  const res = await bambooSend(
    `/v1/employees/${employeeId}/files`,
    { multipart: form },
    { what: "this employee's files", scopeHint: "employee:file.write", idempotent: false },
  );
  const saved = (await listFileCategories(employeeId))
    .find((c) => c.id === cat.id)
    ?.files.find((f) => same(f.name, fileName));
  if (!saved)
    throw bad(
      `BambooHR accepted "${fileName}" but it doesn't appear in employee #${employeeId}'s "${cat.name}" files. Check it by hand.`,
    );
  return {
    operation: "upload_file",
    employeeId,
    fileId: saved.id || (/(\d+)\/?$/.exec(res.headers.get("location") ?? "")?.[1] ?? null),
    category: { id: cat.id, name: cat.name },
    fileName,
    shared: false,
    verified: true,
  };
}

/** New-hire packets have no public API: always a manual task with the exact documents. */
function bambooAssignPacket(p: Record<string, unknown>): never {
  const documents = Array.isArray(p.documents)
    ? p.documents.map((d) => str(d)).filter(Boolean)
    : [];
  if (!documents.length) throw bad("List the documents the new-hire packet must contain.");
  const who =
    [str(p.employeeName), p.employeeId ? `employee #${str(String(p.employeeId))}` : ""]
      .filter(Boolean)
      .join(", ") || "the new hire";
  const due = str(p.dueDate);
  throw new ManualRequired(
    `BambooHR has no public API for new-hire packets, so do this by hand: in BambooHR open ${who} → Onboarding → send a New Hire Packet${str(p.packetName) ? ` ("${str(p.packetName)}")` : ""} containing exactly these documents:\n${documents.map((d, i) => `${i + 1}. ${d}`).join("\n")}${due ? `\nDue ${due}.` : ""}\nThen mark this task done.`,
  );
}

/**
 * Executes one approved BambooHR write (action type `bamboohr_update`). Reached only after a
 * CEO/COO approval bound to this payload's hash; ops_actions guarantees a single claim, and the
 * duplicate guards here make a retry after an ambiguous failure safe. `idempotencyKey` is the
 * ops_actions key (BambooHR has no idempotency header; it's echoed in the result for the audit).
 * Legacy payloads `{ employeeId, changes }` (no operation) are update_fields.
 */
export async function bambooWrite(
  payload: Record<string, unknown>,
  idempotencyKey: string,
): Promise<Record<string, unknown>> {
  const operation =
    payload.operation === undefined && payload.changes !== undefined
      ? "update_fields"
      : String(payload.operation ?? "");
  const { ALL_WRITE_OPERATIONS } = await import("@/lib/bamboohr/writes");
  if (!(ALL_WRITE_OPERATIONS as readonly string[]).includes(operation))
    throw new ManualRequired(
      `"${operation || "(none)"}" isn't an approved BambooHR operation for Sam, so nothing was written. If the change is still needed, make it in BambooHR by hand.`,
    );
  try {
    let result: Record<string, unknown>;
    switch (operation) {
      case "create_employee":
        result = await bambooCreateEmployee(payload);
        break;
      case "update_fields":
        result = await bambooUpdateFields(payload);
        break;
      case "add_training_record":
        result = await bambooAddTrainingRecord(payload);
        break;
      case "upload_file":
        result = await bambooUploadFile(payload);
        break;
      default:
        return bambooAssignPacket(payload);
    }
    return idempotencyKey ? { ...result, idempotencyKey } : result;
  } catch (error) {
    throw asIntegrationError(error);
  }
}

// ---------------------------------------------------------------------------
// Google (Drive / Gmail / Calendar) via the existing Baxter connection
// ---------------------------------------------------------------------------
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar",
  "https://www.googleapis.com/auth/calendar.events",
];

let googleTestOverride: { scopes: string[]; token: string } | null = null;
/** Tests: pretend Google is connected with these scopes (calls still go through the fake fetcher). */
export function setGoogleForTests(v: { scopes: string[]; token: string } | null) {
  googleTestOverride = v;
}

export async function googleScopes(): Promise<{ configured: boolean; scopes: string[] | null }> {
  if (googleTestOverride) return { configured: true, scopes: googleTestOverride.scopes };
  // Sandbox/test mode has no Google connection table to query.
  if (usesAgentMemoryStore()) return { configured: false, scopes: null };
  try {
    const { isGoogleWorkspaceConfigured } = await import("@/lib/connectors/google/auth");
    if (!isGoogleWorkspaceConfigured()) return { configured: false, scopes: null };
    const { getActiveGoogleConnection } = await import("@/lib/connectors/google/connections");
    const conn = await getActiveGoogleConnection().catch(() => null);
    return { configured: true, scopes: conn ? conn.granted_scopes : null };
  } catch {
    return { configured: false, scopes: null };
  }
}

async function gFetch<T>(url: string, init: RequestInit): Promise<T> {
  const token =
    googleTestOverride?.token ??
    (await (await import("@/lib/connectors/google/auth")).mintAccessToken());
  const res = await call(
    url,
    { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } },
    "Google",
  );
  return (await res.json()) as T;
}

export async function driveUpload(input: {
  folderId: string;
  name: string;
  mimeType: string;
  bytes: Buffer;
}): Promise<{ id: string; webViewLink?: string }> {
  const { configured } = await googleScopes();
  if (!configured)
    throw new ManualRequired(
      `Google Drive isn't connected. Upload "${input.name}" to the designated folder by hand.`,
    );
  if (!/^[A-Za-z0-9_-]{10,}$/.test(input.folderId))
    throw new IntegrationError(
      "The Drive folder isn't configured for this document type and entity.",
      false,
    );
  const boundary = `ops${Date.now()}`;
  const meta = JSON.stringify({ name: input.name, parents: [input.folderId] });
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`,
    ),
    input.bytes,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const file = await gFetch<{ id: string; webViewLink?: string; parents?: string[] }>(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink,parents",
    {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body: new Uint8Array(body),
    },
  );
  // Verify the resulting file reference landed in the approved folder.
  if (!file.parents?.includes(input.folderId))
    throw new IntegrationError("Drive created the file outside the approved folder.", false);
  return { id: file.id, webViewLink: file.webViewLink };
}

export async function gmailSend(input: {
  to: string;
  subject: string;
  body: string;
  from?: string;
}): Promise<{ id: string; threadId: string }> {
  const { configured, scopes } = await googleScopes();
  if (!configured || !scopes?.includes(GMAIL_SCOPE)) {
    throw new ManualRequired(
      `Gmail sending isn't enabled for Sam yet. Send this email yourself:\nTo: ${input.to}\nSubject: ${input.subject}\n\n${input.body}`,
    );
  }
  const raw = Buffer.from(
    [
      `To: ${input.to}`,
      ...(input.from ? [`From: ${input.from}`] : []),
      `Subject: ${input.subject.replace(/[\r\n]/g, " ")}`,
      "Content-Type: text/plain; charset=UTF-8",
      "",
      input.body,
    ].join("\r\n"),
  ).toString("base64url");
  return gFetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
  });
}

export async function calendarFreeBusy(input: {
  calendars: string[];
  timeMin: string;
  timeMax: string;
  timeZone: string;
}): Promise<Record<string, Array<{ start: string; end: string }>>> {
  const { configured, scopes } = await googleScopes();
  if (!configured || !scopes?.some((s) => CALENDAR_SCOPES.includes(s)))
    throw new ManualRequired(
      "Calendar access isn't enabled for Sam yet, so availability can't be checked automatically.",
    );
  const data = await gFetch<{
    calendars: Record<string, { busy: Array<{ start: string; end: string }>; errors?: unknown[] }>;
  }>("https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      timeMin: input.timeMin,
      timeMax: input.timeMax,
      timeZone: input.timeZone,
      items: input.calendars.map((id) => ({ id })),
    }),
  });
  for (const [id, c] of Object.entries(data.calendars))
    if (c.errors?.length)
      throw new IntegrationError(`Couldn't read the calendar for ${id}.`, false);
  return Object.fromEntries(Object.entries(data.calendars).map(([id, c]) => [id, c.busy]));
}

export async function calendarCreateEvent(input: {
  calendarId: string;
  summary: string;
  description: string;
  start: string;
  end: string;
  timeZone: string;
  attendees: string[];
  requestId: string;
}): Promise<{ id: string; htmlLink?: string }> {
  const { configured, scopes } = await googleScopes();
  if (!configured || !scopes?.some((s) => CALENDAR_SCOPES.includes(s))) {
    throw new ManualRequired(
      `Calendar access isn't enabled for Sam yet. Create this invitation yourself: "${input.summary}" ${input.start} – ${input.end} (${input.timeZone}) with ${input.attendees.join(", ")}.`,
    );
  }
  // Re-check for conflicts right before creating (availability may have changed since approval).
  const busy = await calendarFreeBusy({
    calendars: [input.calendarId],
    timeMin: input.start,
    timeMax: input.end,
    timeZone: input.timeZone,
  });
  if ((busy[input.calendarId] ?? []).length)
    throw new IntegrationError(
      "The organizer's calendar is no longer free at that time. Propose a new time.",
      false,
    );
  return gFetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(input.calendarId)}/events?sendUpdates=all`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Deterministic event id (base32hex) makes retries idempotent: Google rejects a duplicate id.
      body: JSON.stringify({
        id: Buffer.from(input.requestId)
          .toString("hex")
          .replace(/[^a-v0-9]/g, "")
          .slice(0, 60)
          .padEnd(5, "0"),
        summary: input.summary,
        description: input.description,
        start: { dateTime: input.start, timeZone: input.timeZone },
        end: { dateTime: input.end, timeZone: input.timeZone },
        attendees: input.attendees.map((email) => ({ email })),
      }),
    },
  );
}

// ---------------------------------------------------------------------------
// DocuSign (JWT grant)
// ---------------------------------------------------------------------------
function docusignConfig() {
  const integrationKey = env("DOCUSIGN_INTEGRATION_KEY");
  const userId = env("DOCUSIGN_USER_ID");
  const accountId = env("DOCUSIGN_ACCOUNT_ID");
  const privateKey = env("DOCUSIGN_PRIVATE_KEY").replace(/\\n/g, "\n");
  if (!integrationKey || !userId || !accountId || !privateKey) return null;
  const production = env("DOCUSIGN_ENVIRONMENT") === "production";
  return {
    integrationKey,
    userId,
    accountId,
    privateKey,
    authHost: production ? "account.docusign.com" : "account-d.docusign.com",
    baseUri: env("DOCUSIGN_BASE_URI") || (production ? "" : "https://demo.docusign.net"),
  };
}

async function docusignToken(cfg: NonNullable<ReturnType<typeof docusignConfig>>): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: cfg.integrationKey, sub: cfg.userId, aud: cfg.authHost, iat: now, exp: now + 3600, scope: "signature impersonation" })}`;
  const signature = createSign("RSA-SHA256")
    .update(unsigned)
    .sign(cfg.privateKey)
    .toString("base64url");
  const res = await call(
    `https://${cfg.authHost}/oauth/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${signature}`,
      }).toString(),
    },
    "DocuSign",
  ).catch((error: unknown) => {
    throw error instanceof IntegrationError && /rejected/.test(error.message)
      ? new IntegrationError(
          "DocuSign refused the login. Grant one-time consent for the integration key, then retry.",
          false,
        )
      : error;
  });
  return ((await res.json()) as { access_token: string }).access_token;
}

export async function docusignSend(input: {
  emailSubject: string;
  document: { name: string; base64: string; extension: string };
  signers: Array<{ name: string; email: string; routingOrder?: number }>;
  requestId: string;
}): Promise<{ envelopeId: string; status: string }> {
  const cfg = docusignConfig();
  if (!cfg || !cfg.baseUri)
    throw new ManualRequired(
      `DocuSign isn't connected. Send "${input.document.name}" for signature by hand to ${input.signers.map((s) => `${s.name} <${s.email}>`).join(", ")}.`,
    );
  const token = await docusignToken(cfg);
  const res = await call(
    `${cfg.baseUri}/restapi/v2.1/accounts/${cfg.accountId}/envelopes`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        emailSubject: input.emailSubject.slice(0, 100),
        documents: [
          {
            documentId: "1",
            name: input.document.name,
            fileExtension: input.document.extension,
            documentBase64: input.document.base64,
          },
        ],
        recipients: {
          signers: input.signers.map((s, i) => ({
            recipientId: String(i + 1),
            routingOrder: String(s.routingOrder ?? i + 1),
            name: s.name,
            email: s.email,
          })),
        },
        // Our idempotency key travels with the envelope so a retry can be reconciled.
        customFields: {
          textCustomFields: [{ name: "baxter_request_id", value: input.requestId, show: "false" }],
        },
        status: "sent",
      }),
    },
    "DocuSign",
  );
  const body = (await res.json()) as { envelopeId: string; status: string };
  return { envelopeId: body.envelopeId, status: body.status };
}

export async function docusignStatus(
  envelopeId: string,
): Promise<{ status: string; completedAt: string | null }> {
  const cfg = docusignConfig();
  if (!cfg || !cfg.baseUri) throw new ManualRequired("DocuSign isn't connected.");
  const token = await docusignToken(cfg);
  const res = await call(
    `${cfg.baseUri}/restapi/v2.1/accounts/${cfg.accountId}/envelopes/${encodeURIComponent(envelopeId)}`,
    { headers: { Authorization: `Bearer ${token}` } },
    "DocuSign",
  );
  const body = (await res.json()) as { status: string; completedDateTime?: string };
  return { status: body.status, completedAt: body.completedDateTime ?? null };
}

export async function docusignCompletedDocument(envelopeId: string): Promise<Buffer> {
  const cfg = docusignConfig();
  if (!cfg || !cfg.baseUri) throw new ManualRequired("DocuSign isn't connected.");
  const token = await docusignToken(cfg);
  const res = await call(
    `${cfg.baseUri}/restapi/v2.1/accounts/${cfg.accountId}/envelopes/${encodeURIComponent(envelopeId)}/documents/combined`,
    { headers: { Authorization: `Bearer ${token}` } },
    "DocuSign",
  );
  return Buffer.from(await res.arrayBuffer());
}

// ---------------------------------------------------------------------------
// Slack (existing bot)
// ---------------------------------------------------------------------------
async function slackUserFor(profileId: string): Promise<string | null> {
  if (usesAgentMemoryStore()) return null;
  const { createServiceClient } = await import("@/lib/supabase/admin");
  const { data } = await createServiceClient()
    .from("slack_user_mappings")
    .select("slack_user_id")
    .eq("app_user_id", profileId)
    .limit(1)
    .maybeSingle();
  return (data?.slack_user_id as string | undefined) ?? null;
}

export async function slackDm(input: {
  profileId: string;
  text: string;
}): Promise<{ ts?: string }> {
  if (!getEnv().SLACK_BOT_TOKEN)
    throw new ManualRequired(`Slack isn't connected. Send this message yourself:\n${input.text}`);
  const slackUser = await slackUserFor(input.profileId);
  if (!slackUser)
    throw new ManualRequired(
      `This person's Slack account isn't linked to Baxter. Send this message yourself:\n${input.text}`,
    );
  const { openSlackDm } = await import("@/lib/slack/provisioning");
  const { postSlackMessage } = await import("@/lib/slack/client");
  const { channelId } = await openSlackDm(slackUser);
  return postSlackMessage({ channel: channelId, text: input.text.slice(0, 3500) });
}

// ---------------------------------------------------------------------------
// JobTread timecards (read-only)
// ---------------------------------------------------------------------------
export async function jobtreadTimeEntryCount(): Promise<number | null> {
  const { isJobTreadConfigured, pave, getJobTreadConfig } = await import("@/lib/jobtread/client");
  if (!isJobTreadConfigured()) return null;
  const res = await pave<{ organization: { timeEntries: { count: number } } }>({
    organization: { $: { id: getJobTreadConfig()!.organizationId }, timeEntries: { count: {} } },
  });
  return res.organization.timeEntries.count;
}

// ---------------------------------------------------------------------------
// Status & tests
// ---------------------------------------------------------------------------
async function bambooStatus(): Promise<IntegrationStatus> {
  const { getConnection, configProblems } = await import("@/lib/bamboohr/connection");
  const { missingScopes } = await import("@/lib/bamboohr/scopes");
  const problems = configProblems();
  const row = await getConnection().catch(() => null);
  const missing = row ? missingScopes(row.requested_scopes, row.granted_scopes) : [];
  const state: IntegrationState = problems.length
    ? "missing_credentials"
    : !row || row.status === "disconnected"
      ? "configured_untested"
      : row.status === "reauthorization_required"
        ? "missing_permission"
        : row.status === "error"
          ? "error"
          : missing.length
            ? "missing_permission"
            : "connected";
  return {
    key: "bamboohr",
    label: "BambooHR",
    state,
    detail:
      row?.status === "connected"
        ? `Connected to ${row.company_name ?? row.company_domain} (OAuth, read-only).${missing.length ? ` Missing scopes: ${missing.join(", ")}.` : ""}`
        : "Read-only employee records through the Baxter OAuth app. Updates are off until approved SOPs enable them. Surveys: no public API.",
    nextStep: problems.length
      ? `Set ${problems.join(", ")} in Vercel.`
      : !row || row.status === "disconnected"
        ? "The COO connects BambooHR from the BambooHR card below."
        : row.status === "reauthorization_required"
          ? "Reconnect BambooHR (the authorization expired or was revoked)."
          : null,
    lastTestedAt: row?.last_success_at ?? null,
    lastError: row?.last_error ?? null,
    capabilities: [
      "Read employee profiles (permitted fields)",
      "Field discovery",
      "Onboarding status (if granted)",
      "File list (if granted)",
      "Writes: off",
      "Surveys: manual",
    ],
  };
}

export async function integrationStatuses(): Promise<IntegrationStatus[]> {
  const settings = new Map(
    (await agentDb().select<SettingsRow>("ops_integration_settings", {})).map((r) => [r.key, r]),
  );
  const s = (key: IntegrationKey) => settings.get(key);
  const tested = (key: IntegrationKey, base: IntegrationState): IntegrationState => {
    const row = s(key);
    if (base !== "configured_untested") return base;
    if (row?.last_status === "connected") return "connected";
    if (row?.last_status === "error") return "error";
    return base;
  };
  const g = await googleScopes();
  const ds = docusignConfig();
  const out: IntegrationStatus[] = [
    await bambooStatus(),
    {
      key: "google_drive",
      label: "Google Drive",
      state: tested("google_drive", g.configured ? "configured_untested" : "missing_credentials"),
      detail: "Filing approved documents into designated folders, verified after upload.",
      nextStep: g.configured
        ? "Set the designated folders per entity, then test."
        : "Connect Google Workspace in Admin → Connectors.",
      lastTestedAt: s("google_drive")?.last_tested_at ?? null,
      lastError: s("google_drive")?.last_error ?? null,
      capabilities: ["Upload to configured folder", "Verify file location"],
    },
    {
      key: "gmail",
      label: "Gmail",
      state: !g.configured
        ? "missing_credentials"
        : g.scopes?.includes(GMAIL_SCOPE)
          ? tested("gmail", "configured_untested")
          : "missing_permission",
      detail:
        "Sending approved emails from Sam's configured identity. Until enabled, approved emails become a 'send it yourself' task.",
      nextStep: g.scopes?.includes(GMAIL_SCOPE)
        ? null
        : "Reconnect Google with the gmail.send permission for Sam's mailbox.",
      lastTestedAt: s("gmail")?.last_tested_at ?? null,
      lastError: s("gmail")?.last_error ?? null,
      capabilities: ["Send approved email"],
    },
    {
      key: "google_calendar",
      label: "Google Calendar",
      state: !g.configured
        ? "missing_credentials"
        : g.scopes?.some((x) => CALENDAR_SCOPES.includes(x))
          ? tested("google_calendar", "configured_untested")
          : "missing_permission",
      detail:
        "Availability checks and approved interview invitations (conflicts re-checked before creating).",
      nextStep: g.scopes?.some((x) => CALENDAR_SCOPES.includes(x))
        ? null
        : "Reconnect Google with Calendar permission for the involved employees' calendars.",
      lastTestedAt: s("google_calendar")?.last_tested_at ?? null,
      lastError: s("google_calendar")?.last_error ?? null,
      capabilities: ["Free/busy", "Create approved event", "Reschedule/cancel (approved)"],
    },
    {
      key: "docusign",
      label: "DocuSign",
      state: tested("docusign", ds && ds.baseUri ? "configured_untested" : "missing_credentials"),
      detail:
        "Approved signature requests, status tracking, and completed-document retrieval. DocuSign MSP involvement still to be confirmed.",
      nextStep: ds
        ? "Grant one-time consent for the integration key, then test."
        : "Add DOCUSIGN_INTEGRATION_KEY, DOCUSIGN_USER_ID, DOCUSIGN_ACCOUNT_ID, DOCUSIGN_PRIVATE_KEY (and DOCUSIGN_BASE_URI for production).",
      lastTestedAt: s("docusign")?.last_tested_at ?? null,
      lastError: s("docusign")?.last_error ?? null,
      capabilities: ["Send envelope (approved)", "Status", "Download completed"],
    },
    {
      key: "betterteam",
      label: "BetterTeams",
      state: "unsupported",
      detail:
        "No public developer API was found. Sam prepares publication-ready listings; a person publishes and confirms the posting URL.",
      nextStep:
        "Ask BetterTeams whether a partner API exists; until then publication stays manual.",
      lastTestedAt: null,
      lastError: null,
      capabilities: ["Prepare listing", "Track manual publication"],
    },
    {
      key: "jobtread",
      label: "JobTread timecards",
      state:
        s("jobtread")?.last_status === "connected"
          ? "connected"
          : s("jobtread")?.last_status === "unsupported"
            ? "unsupported"
            : "configured_untested",
      detail:
        "Read-only check of time entries. Acton's JobTread had 0 time entries on 2026-10-22, so completeness can't be checked automatically yet.",
      nextStep:
        "Confirm whether crews will log time in JobTread and what 'complete' means for a week.",
      lastTestedAt: s("jobtread")?.last_tested_at ?? null,
      lastError: s("jobtread")?.last_error ?? null,
      capabilities: ["Count time entries", "Weekly check (manual until data exists)"],
    },
    {
      key: "slack",
      label: "Slack",
      state: getEnvSafe("SLACK_BOT_TOKEN")
        ? tested("slack", "configured_untested")
        : "missing_credentials",
      detail:
        "Approved DMs to people whose Slack account is linked to their Baxter account; CEO/COO talk to Sam through Baxter's Slack app.",
      nextStep: "Confirm the CEO's and COO's Slack accounts are linked (Admin → Slack).",
      lastTestedAt: s("slack")?.last_tested_at ?? null,
      lastError: s("slack")?.last_error ?? null,
      capabilities: ["Approved DMs", "Leadership routing via Baxter"],
    },
  ];
  return out;
}

function getEnvSafe(name: "SLACK_BOT_TOKEN"): string {
  try {
    return getEnv()[name] ?? "";
  } catch {
    return "";
  }
}

/** Read-only connectivity test; records the result. */
export async function testIntegration(
  key: IntegrationKey,
  userId: string | null,
): Promise<{ ok: boolean; message: string }> {
  let ok = false;
  let message = "";
  let status = "error";
  try {
    if (key === "bamboohr") {
      const fields = await bambooListFields();
      ok = true;
      message = `Connected — ${fields.length} non-sensitive fields available. Run full diagnostics on the BambooHR card.`;
      await saveIntegrationSettings(
        "bamboohr",
        {
          config: {
            ...(await getIntegrationSettings("bamboohr")).config,
            availableFields: fields.map((f) => ({
              id: f.alias ?? f.id,
              name: f.name,
              type: f.type,
            })),
          },
        },
        userId,
      );
    } else if (key === "docusign") {
      const cfg = docusignConfig();
      if (!cfg) throw new ManualRequired("DocuSign credentials are missing.");
      await docusignToken(cfg);
      ok = true;
      message = "Connected — DocuSign accepted the integration's login.";
    } else if (key === "jobtread") {
      const count = await jobtreadTimeEntryCount();
      if (count === null) throw new ManualRequired("JobTread isn't connected.");
      ok = count > 0;
      status = count > 0 ? "connected" : "unsupported";
      message =
        count > 0
          ? `${count} time entries found.`
          : "JobTread has 0 time entries, so timecards stay manual.";
    } else if (key === "google_drive" || key === "gmail" || key === "google_calendar") {
      const g = await googleScopes();
      if (!g.configured) throw new ManualRequired("Google Workspace isn't connected.");
      await gFetch("https://www.googleapis.com/drive/v3/about?fields=user", { method: "GET" });
      ok =
        key === "google_drive" ||
        (key === "gmail"
          ? Boolean(g.scopes?.includes(GMAIL_SCOPE))
          : Boolean(g.scopes?.some((x) => CALENDAR_SCOPES.includes(x))));
      message = ok ? "Connected." : "Google is connected, but this permission hasn't been granted.";
    } else if (key === "slack") {
      ok = Boolean(getEnvSafe("SLACK_BOT_TOKEN"));
      message = ok ? "Slack bot token present." : "SLACK_BOT_TOKEN is missing.";
    } else {
      message = "No supported API to test.";
      status = "unsupported";
    }
    if (ok) status = "connected";
  } catch (error) {
    message = error instanceof Error ? error.message : "Test failed.";
  }
  await saveIntegrationSettings(
    key,
    {
      last_tested_at: new Date().toISOString(),
      last_status: status,
      last_error: ok ? null : message.slice(0, 300),
    },
    userId,
  );
  return { ok, message };
}
