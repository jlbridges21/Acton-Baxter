/**
 * BambooHR OAuth scopes Baxter may request. Names are taken verbatim from BambooHR's API
 * reference (security schemes on each endpoint) and the OpenID Connect page. The default connect
 * flow is read-only: no `.write`, compensation, identification, protected-info, address, or
 * dependent scopes. Write scopes live in WRITE_SCOPE_GROUPS and are requested only when the COO
 * reconnects with those groups named explicitly (on demand, per approved operation).
 * Shared by the server and the connection UI.
 */

export type ScopeGroup = {
  key: string;
  label: string;
  scopes: string[];
  why: string;
  optional: boolean;
};

export const SCOPE_GROUPS: ScopeGroup[] = [
  {
    key: "identity",
    label: "Sign-in identity",
    scopes: ["openid", "email", "company_id"],
    why: "Identify who connected and which BambooHR company (OpenID Connect).",
    optional: false,
  },
  {
    key: "offline",
    label: "Stay connected",
    scopes: ["offline_access"],
    why: "Receive a refresh token so the connection keeps working without daily reconnects.",
    optional: false,
  },
  {
    key: "company",
    label: "Company information",
    scopes: ["company:info"],
    why: "GET /api/v1/company_information — company name and domain.",
    optional: false,
  },
  {
    key: "names",
    label: "Employee names",
    scopes: ["employee:name"],
    why: "GET /api/v1/employees — list and search employees by name.",
    optional: false,
  },
  {
    key: "job",
    label: "Job information",
    scopes: ["employee:job"],
    why: "Job title, department, division, location, manager, hire date.",
    optional: false,
  },
  {
    key: "contact",
    label: "Work contact",
    scopes: ["employee:contact"],
    why: "Work email and phone — needed to link BambooHR employees to Baxter accounts.",
    optional: false,
  },
  {
    key: "directory",
    label: "Employee directory",
    scopes: ["employee_directory"],
    why: "GET /api/v1/employees/directory (if the directory is shared).",
    optional: false,
  },
  {
    key: "fields",
    label: "Field list",
    scopes: ["field"],
    why: "GET /api/v1/meta/fields — discover standard and custom field names.",
    optional: false,
  },
  {
    key: "custom",
    label: "Custom fields",
    scopes: ["employee:custom_fields"],
    why: "Read custom fields that leadership has allow-listed.",
    optional: true,
  },
  {
    key: "files",
    label: "Employee file list",
    scopes: ["employee:file"],
    why: "GET /api/v1/employees/{id}/files/view — file names and categories only (no downloads).",
    optional: true,
  },
  {
    key: "onboarding",
    label: "Onboarding status",
    scopes: ["onboarding"],
    why: "GET /api/v1/employees/{id}/onboarding-experiences — read-only status.",
    optional: true,
  },
];

/**
 * Write scopes for the approved Sam operations (Sam Operating Brief, 6 Nov 2026). Never part of the
 * default connect flow: each group is requested only when named explicitly (e.g. the OAuth start
 * route's `?groups=write_job,write_contact`). Names verified against BambooHR's API reference
 * (Create/Update Employee, Upload Employee File, Create Employee Training Record), 2026-12-02.
 */
export const WRITE_SCOPE_GROUPS: ScopeGroup[] = [
  {
    key: "write_name",
    label: "Write: employee names",
    scopes: ["employee:name.write"],
    why: "POST /api/v1/employees (create) and /employees/{id} — first/last/preferred name only.",
    optional: true,
  },
  {
    key: "write_job",
    label: "Write: job information",
    scopes: ["employee:job.write"],
    why: "Hire date (at creation), job title, department, division, location.",
    optional: true,
  },
  {
    key: "write_contact",
    label: "Write: work contact",
    scopes: ["employee:contact.write"],
    why: "Work email, work phone, extension.",
    optional: true,
  },
  {
    key: "write_files",
    label: "Write: employee files",
    scopes: ["employee:file", "employee:file.write"],
    why: "POST /api/v1/employees/{id}/files — upload approved signed documents (read lists categories and prevents duplicates).",
    optional: true,
  },
  {
    key: "write_training",
    label: "Write: training records",
    scopes: ["training", "training.write"],
    why: "POST /api/v1/training/record/employee/{id} — record IIPP, WVPP, Heat Illness, harassment-prevention completions.",
    optional: true,
  },
];

export const DEFAULT_SCOPE_GROUPS = SCOPE_GROUPS.filter((g) => !g.optional).map((g) => g.key);

/** Scopes Baxter must never request in the read-only groups. */
export const FORBIDDEN_SCOPE =
  /(\.write$|compensation|identification|protected_info|sensitive_employee|dependent|demographic|vaccination|creditcards|encrypted|management)/;

/** Write scopes Baxter must never request, even on demand (broad or sensitive). */
export const FORBIDDEN_WRITE_SCOPE =
  /(^employee\.write$|compensation|identification|protected_info|sensitive_employee|dependent|demographic|vaccination|creditcards|encrypted|management|payroll|emergency|assets|photo|education)/;

/**
 * Scopes for a connect request: the default read groups, any optional read groups named, and any
 * write groups named explicitly (write groups are never implied).
 */
export function scopesFor(groupKeys: string[]): string[] {
  const keys = new Set([...DEFAULT_SCOPE_GROUPS, ...groupKeys]);
  const read = SCOPE_GROUPS.filter((g) => keys.has(g.key))
    .flatMap((g) => g.scopes)
    .filter((s) => !FORBIDDEN_SCOPE.test(s));
  return [...new Set([...read, ...writeScopesFor(groupKeys)])];
}

/** Scopes for explicitly named write groups only. */
export function writeScopesFor(groupKeys: string[]): string[] {
  const keys = new Set(groupKeys);
  return [
    ...new Set(WRITE_SCOPE_GROUPS.filter((g) => keys.has(g.key)).flatMap((g) => g.scopes)),
  ].filter((s) => !FORBIDDEN_WRITE_SCOPE.test(s));
}

/** Requested scopes not present in the granted list. */
export function missingScopes(requested: string[], granted: string[]): string[] {
  const g = new Set(granted);
  return requested.filter((s) => !g.has(s));
}
