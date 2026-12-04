/**
 * BambooHR write policy — the single gate every write passes through. Leadership's Sam Operating
 * Brief (6 Nov 2026): "Sam writes to BambooHR only through the API, only on approval, and only to
 * fields and documents on the approved list." The executor is bambooWrite in
 * src/lib/ops/integrations.ts; this module holds the policy (operations, field allowlists, scopes,
 * runtime switch) and is safe to import from the server and the browser.
 *
 * Every write satisfies, in order:
 *   1. An approved, published workflow step (Sam Operations) requested it.
 *   2. The requesting identity is verified (web session or mapped Slack user).
 *   3. The approver is the confirmed CEO or COO.
 *   4. The target employee id exists and is readable.
 *   5. A field-by-field preview (current → proposed) was shown.
 *   6. The approval is bound to the exact payload hash (ops_actions).
 *   7. Server-side permission + field allowlist checks pass (never sensitive fields).
 *   8. Execution is idempotent (ops_actions idempotency key + single claim + duplicate guards).
 *   9. The result is verified by reading the fields back.
 *  10. Everything is written to the audit log.
 * Points 1–3, 5, 6, 8 (claim) and 10 are enforced upstream in src/lib/ops/actions.ts; 4, 7, 8
 * (duplicate guards) and 9 in bambooWrite.
 *
 * Runtime gate: writes run only when env BAMBOOHR_WRITES_ENABLED === "true", the connection has
 * the operation's write scopes, the operation is approved, and every field is allowlisted.
 * Anything else becomes a manual task with exact instructions — never a silent success.
 */

import { BambooError } from "./errors";
import { isSensitiveField } from "./fields";

/** Runtime switch (env, default off). Read on every call so it can be flipped without a deploy. */
export function bambooWritesEnabled(): boolean {
  return (process.env.BAMBOOHR_WRITES_ENABLED ?? "").trim() === "true";
}

export type BambooWriteOperation =
  "create_employee" | "update_fields" | "add_training_record" | "upload_file" | "assign_packet";

/** Operations with an API path. assign_packet has no public API and is always a manual task. */
export const API_WRITE_OPERATIONS = [
  "create_employee",
  "update_fields",
  "add_training_record",
  "upload_file",
] as const satisfies readonly BambooWriteOperation[];

export const ALL_WRITE_OPERATIONS: readonly BambooWriteOperation[] = [
  ...API_WRITE_OPERATIONS,
  "assign_packet",
];

/**
 * Never writable through Sam, regardless of configuration: pay, identity numbers, demographics,
 * banking/tax, employment status/lifecycle, personal contact. Superset of the read-side
 * SENSITIVE_FIELD check, which every field must also pass.
 */
export const BAMBOOHR_BLOCKED_FIELDS =
  /(pay|salary|wage|compensation|bonus|commission|ssn|socialinsurance|taxid|tax|bank|routing|account|dateofbirth|birth|gender|ethnic|race|marital|veteran|disab|citizen|passport|visa|employmenttype|employmenthistory|terminationdate|status|password)/i;

/** Field → write scope group (scopes.ts WRITE_SCOPE_GROUPS). */
const FIELD_SCOPE: Record<string, string> = {
  firstName: "employee:name.write",
  lastName: "employee:name.write",
  middleName: "employee:name.write",
  preferredName: "employee:name.write",
  hireDate: "employee:job.write",
  jobTitle: "employee:job.write",
  department: "employee:job.write",
  division: "employee:job.write",
  location: "employee:job.write",
  workEmail: "employee:contact.write",
  workPhone: "employee:contact.write",
  workPhoneExtension: "employee:contact.write",
};

/** Fields allowed when creating an employee (task P04). firstName and lastName are required. */
export const CREATE_EMPLOYEE_FIELDS = [
  "firstName",
  "lastName",
  "middleName",
  "preferredName",
  "hireDate",
  "jobTitle",
  "department",
  "division",
  "location",
  "workEmail",
  "workPhone",
  "workPhoneExtension",
] as const;

/** Fields allowed in update_fields. Names and hire date are fixed after creation (change by hand). */
export const UPDATE_EMPLOYEE_FIELDS = [
  "preferredName",
  "jobTitle",
  "department",
  "division",
  "location",
  "workEmail",
  "workPhone",
  "workPhoneExtension",
] as const;

export type FieldCheck =
  | { ok: true; scopes: string[] }
  | { ok: false; field: string; reason: "blocked" | "not_allowlisted" | "invalid" };

/** Validate a field map for an operation; returns the write scopes those fields need. */
export function checkWriteFields(
  operation: "create_employee" | "update_fields",
  fields: Record<string, unknown>,
): FieldCheck {
  const allow: readonly string[] =
    operation === "create_employee" ? CREATE_EMPLOYEE_FIELDS : UPDATE_EMPLOYEE_FIELDS;
  const scopes = new Set<string>();
  for (const [field, value] of Object.entries(fields)) {
    if (BAMBOOHR_BLOCKED_FIELDS.test(field) || isSensitiveField(field))
      return { ok: false, field, reason: "blocked" };
    if (!allow.includes(field)) return { ok: false, field, reason: "not_allowlisted" };
    if (typeof value !== "string" || value.length > 200 || /[\r\n]/.test(value))
      return { ok: false, field, reason: "invalid" };
    if (field === "hireDate" && !/^\d{4}-\d{2}-\d{2}$/.test(value))
      return { ok: false, field, reason: "invalid" };
    if (field === "workEmail" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value))
      return { ok: false, field, reason: "invalid" };
    scopes.add(FIELD_SCOPE[field]!);
  }
  return { ok: true, scopes: [...scopes] };
}

/** Required trainings (Cal/OSHA + CA law) and their renewal periods. */
export const TRAININGS = {
  iipp: {
    label: "Injury and Illness Prevention Program (IIPP)",
    match: /\bIIPP\b|injury\s*(and|&)\s*illness\s*prevention/i,
    renewalMonths: null,
  },
  wvpp: {
    label: "Workplace Violence Prevention Plan (WVPP)",
    match: /\bWVPP\b|workplace\s*violence/i,
    renewalMonths: 12,
  },
  heat_illness: {
    label: "Heat Illness Prevention",
    match: /heat\s*illness/i,
    renewalMonths: null,
  },
  harassment_prevention: {
    label: "Sexual Harassment Prevention",
    match: /harassment/i,
    renewalMonths: 24,
  },
} as const satisfies Record<string, { label: string; match: RegExp; renewalMonths: number | null }>;
export type TrainingKey = keyof typeof TRAININGS;

/** Write scopes each operation needs beyond any per-field scopes. */
export const OPERATION_SCOPES: Record<BambooWriteOperation, string[]> = {
  create_employee: ["employee:name.write"],
  update_fields: [],
  add_training_record: ["training", "training.write"],
  upload_file: ["employee:file", "employee:file.write"],
  assign_packet: [],
};

/** BambooHR's employee-file size limit. */
export const BAMBOOHR_MAX_FILE_BYTES = 20 * 1024 * 1024;

/** Approved write capabilities (shown in the admin panel and diagnostics). */
export const PLANNED_WRITES = [
  {
    key: "employee_create",
    operation: "create_employee",
    label: "Create the employee record (P04)",
    scope: "employee:name.write + employee:job.write + employee:contact.write",
    status: "approved_gated",
  },
  {
    key: "contact_update",
    operation: "update_fields",
    label: "Employee work-contact updates",
    scope: "employee:contact.write",
    status: "approved_gated",
  },
  {
    key: "job_update",
    operation: "update_fields",
    label: "Job information updates",
    scope: "employee:job.write",
    status: "approved_gated",
  },
  {
    key: "training_record",
    operation: "add_training_record",
    label: "Training completions (IIPP, WVPP, Heat Illness, Harassment prevention)",
    scope: "training.write",
    status: "approved_gated",
  },
  {
    key: "file_upload",
    operation: "upload_file",
    label: "Signed-document uploads to employee files",
    scope: "employee:file.write",
    status: "approved_gated",
  },
  {
    key: "new_hire_packet",
    operation: "assign_packet",
    label: "New-hire packets (no public API — manual task)",
    scope: "—",
    status: "manual_only",
  },
] as const;

export const PLANNED_WRITE_STATUS_LABELS: Record<
  (typeof PLANNED_WRITES)[number]["status"],
  string
> = {
  approved_gated:
    "Approved operation, gated by BAMBOOHR_WRITES_ENABLED and the connection's write scope.",
  manual_only: "No public API — always a manual task with exact instructions.",
};

/** Throws unless writes are switched on (env). Kept for callers that only need the switch. */
export function assertBambooWriteAllowed(operation: string): void {
  if (!bambooWritesEnabled())
    throw new BambooError(
      `BambooHR updates are turned off. "${operation}" runs only when BAMBOOHR_WRITES_ENABLED is "true", the connection has the write scope, and a CEO/COO approves the exact change.`,
      "write_disabled",
    );
}
