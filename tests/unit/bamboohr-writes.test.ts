/**
 * Approved BambooHR writes (Sam Operating Brief, 6 Nov 2026) against a fake BambooHR for the
 * synthetic company "acmesynthetic": runtime gate, field allowlist, per-operation dispatch,
 * read-back verification, and duplicate guards. Nothing real is contacted.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const docs = vi.hoisted(() => ({
  row: null as null | Record<string, unknown>,
  bytes: Buffer.from("%PDF-1.4 synthetic"),
}));
vi.mock("@/lib/ops/documents", () => ({
  getOpsDocument: async (id: string) => {
    if (!docs.row || docs.row.id !== id) throw new Error("Document not found.");
    return docs.row;
  },
  readOpsDocumentBytes: async () => docs.bytes,
}));

import { setBambooSleepForTests } from "@/lib/bamboohr/client";
import {
  completeAuthorization,
  setBambooFetcherForTests,
  startAuthorization,
} from "@/lib/bamboohr/connection";
import { scopesFor, writeScopesFor, FORBIDDEN_SCOPE } from "@/lib/bamboohr/scopes";
import { bambooWritesEnabled, checkWriteFields, PLANNED_WRITES } from "@/lib/bamboohr/writes";
import {
  bambooUpdateEmployee,
  bambooWrite,
  IntegrationError,
  ManualRequired,
} from "@/lib/ops/integrations";
import { setupAgentTestEnv } from "./agents-test-helpers";

const COO_ID = "00000000-0000-4000-8000-0000000000b2";
const DOMAIN = "acmesynthetic";
const ALL_WRITE_GROUPS = [
  "write_name",
  "write_job",
  "write_contact",
  "write_files",
  "write_training",
];

type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
let grantedScope = "";
let tokenCounter = 0;
let nextId = 200;
let failCreate: number | null = null;

let employees: Record<string, Record<string, string>> = {};
let files: Record<string, Array<{ id: number; name: string }>> = {};
let trainings: Record<string, Array<{ id: number; completed: string; type: string }>> = {};
const TRAINING_TYPES = {
  "11": { id: 11, name: "IIPP — Injury and Illness Prevention", renewable: false },
  "12": { id: 12, name: "Workplace Violence Prevention (WVPP)", renewable: true, frequency: 12 },
  "13": { id: 13, name: "Heat Illness Prevention", renewable: false },
  "14": { id: 14, name: "Sexual Harassment Prevention", renewable: true, frequency: 12 },
};

async function fakeBamboo(c: Call): Promise<Response> {
  const u = new URL(c.url);
  expect(u.hostname).toBe(`${DOMAIN}.bamboohr.com`);
  if (u.pathname === "/token.php" && u.searchParams.get("request") === "token") {
    tokenCounter++;
    return Response.json({
      access_token: `access-${tokenCounter}`,
      refresh_token: `refresh-${tokenCounter}`,
      expires_in: 3600,
      token_type: "Bearer",
      scope: grantedScope,
      companyDomain: DOMAIN,
      id_token: "x",
    });
  }
  if (u.pathname === "/token.php" && u.searchParams.get("request") === "userInfo")
    return Response.json({ sub: "5", email: "coo@acme.test", company_id: "77" });

  if (u.pathname === "/api/v1/employees" && c.method === "GET") {
    const fields = (u.searchParams.get("fields") ?? "").split(",");
    let rows = Object.entries(employees);
    const fl = u.searchParams.get("filter[lastName]");
    const ff = u.searchParams.get("filter[firstName]");
    const fe = u.searchParams.get("filter[workEmail]");
    if (fl)
      rows = rows.filter(([, e]) => (e.lastName ?? "").toLowerCase().includes(fl.toLowerCase()));
    if (ff)
      rows = rows.filter(([, e]) => (e.firstName ?? "").toLowerCase().includes(ff.toLowerCase()));
    if (fe) rows = rows.filter(([, e]) => e.workEmail === fe);
    return Response.json({
      data: rows.map(([id, e]) => ({
        employeeId: Number(id),
        ...Object.fromEntries(fields.filter((f) => f in e).map((f) => [f, e[f]])),
      })),
      meta: { total: rows.length, page: { nextCursor: null } },
    });
  }
  if (u.pathname === "/api/v1/employees" && c.method === "POST") {
    if (failCreate) return new Response("", { status: failCreate });
    const id = String(nextId++);
    employees[id] = JSON.parse(String(c.body));
    return Response.json(
      { id },
      { status: 201, headers: { Location: `https://${DOMAIN}.bamboohr.com/employees/${id}` } },
    );
  }
  if (u.pathname === "/api/v1/training/type") return Response.json(TRAINING_TYPES);
  const tr = /^\/api\/v1\/training\/record\/employee\/(\d+)$/.exec(u.pathname);
  if (tr) {
    const list = (trainings[tr[1]!] ??= []);
    if (c.method === "POST") {
      const b = JSON.parse(String(c.body));
      const rec = { id: nextId++, completed: b.completed, type: String(b.type) };
      list.push(rec);
      return Response.json({ ...rec, type: Number(rec.type), employeeId: tr[1] }, { status: 201 });
    }
    const type = u.searchParams.get("type");
    const rows = list.filter((r) => !type || r.type === type);
    return Response.json(rows.length ? Object.fromEntries(rows.map((r) => [r.id, r])) : []);
  }
  const m = /^\/api\/v1\/employees\/(\d+)(\/.*)?$/.exec(u.pathname);
  if (m) {
    const [, id, rest] = m;
    const e = employees[id!];
    if (!e) return new Response("", { status: 404 });
    if (rest === "/files/view")
      return Response.json({
        categories: [
          { id: 1, name: "Signed Documents", files: files[id!] ?? [] },
          { id: 2, name: "Training", files: [] },
        ],
      });
    if (rest === "/files" && c.method === "POST") {
      const form = c.body as FormData;
      expect(form.get("share")).toBe("no");
      expect(form.get("category")).toBe("1");
      expect(form.get("file")).toBeInstanceOf(Blob);
      const fid = nextId++;
      (files[id!] ??= []).push({ id: fid, name: String(form.get("fileName")) });
      return new Response(null, {
        status: 201,
        headers: { Location: `https://${DOMAIN}.bamboohr.com/api/v1/employees/${id}/files/${fid}` },
      });
    }
    if (!rest && c.method === "POST") {
      Object.assign(e, JSON.parse(String(c.body)));
      return Response.json({ id });
    }
    if (!rest) {
      const fields = (u.searchParams.get("fields") ?? "").split(",");
      return Response.json({
        id,
        ...Object.fromEntries(fields.filter((f) => f in e).map((f) => [f, e[f]])),
      });
    }
  }
  return new Response("", { status: 404 });
}

async function connect(groups: string[] = ALL_WRITE_GROUPS) {
  grantedScope = scopesFor(groups).join(" ");
  const { url } = await startAuthorization({ userId: COO_ID, optionalGroups: groups });
  const state = new URL(url).searchParams.get("state")!;
  return completeAuthorization({ code: "good-code", state, userId: COO_ID, actorLabel: "COO" });
}

const apiWrites = () => calls.filter((c) => c.url.includes("/api/v1/") && c.method !== "GET");

beforeEach(async () => {
  await setupAgentTestEnv();
  process.env.BAMBOOHR_CLIENT_ID = "synthetic-client-id";
  process.env.BAMBOOHR_CLIENT_SECRET = "synthetic-client-secret";
  process.env.BAMBOOHR_COMPANY_DOMAIN = DOMAIN;
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = "synthetic-test-encryption-key";
  process.env.BAMBOOHR_WRITES_ENABLED = "true";
  delete process.env.BAMBOOHR_REDIRECT_URI;
  calls = [];
  tokenCounter = 0;
  nextId = 200;
  failCreate = null;
  employees = {
    "101": {
      firstName: "Avery",
      lastName: "Synthetic",
      jobTitle: "Project Manager",
      department: "Operations",
      hireDate: "2024-03-04",
      workEmail: "avery@acme.test",
    },
  };
  files = {};
  trainings = {};
  docs.row = {
    id: "doc-1",
    title: "Signed offer letter",
    filename: "offer-letter.pdf",
    mime_type: "application/pdf",
    size_bytes: 1000,
    signed: true,
    status: "verified",
  };
  setBambooSleepForTests(async () => undefined);
  setBambooFetcherForTests(async (url, init) => {
    const c = { url, method: init.method ?? "GET", body: init.body };
    calls.push(c);
    return fakeBamboo(c);
  });
});

afterEach(() => {
  delete process.env.BAMBOOHR_WRITES_ENABLED;
  setBambooFetcherForTests(null);
  setBambooSleepForTests(null);
});

describe("policy", () => {
  it('is off unless BAMBOOHR_WRITES_ENABLED is exactly "true"', () => {
    expect(bambooWritesEnabled()).toBe(true);
    process.env.BAMBOOHR_WRITES_ENABLED = "1";
    expect(bambooWritesEnabled()).toBe(false);
    delete process.env.BAMBOOHR_WRITES_ENABLED;
    expect(bambooWritesEnabled()).toBe(false);
  });

  it("requests write scopes only on demand, never broad or sensitive ones", () => {
    expect(scopesFor([]).some((s) => s.endsWith(".write"))).toBe(false);
    expect(scopesFor(["files", "custom", "onboarding"]).some((s) => FORBIDDEN_SCOPE.test(s))).toBe(
      false,
    );
    expect(writeScopesFor(ALL_WRITE_GROUPS).sort()).toEqual(
      [
        "employee:contact.write",
        "employee:file",
        "employee:file.write",
        "employee:job.write",
        "employee:name.write",
        "training",
        "training.write",
      ].sort(),
    );
    expect(scopesFor(["write_job"])).toContain("employee:job.write");
  });

  it("allowlists fields per operation and blocks sensitive ones", () => {
    expect(
      checkWriteFields("update_fields", { jobTitle: "Estimator", workEmail: "a@b.co" }),
    ).toEqual({ ok: true, scopes: ["employee:job.write", "employee:contact.write"] });
    for (const field of [
      "payRate",
      "ssn",
      "dateOfBirth",
      "gender",
      "ethnicity",
      "bankAccount",
      "employmentHistoryStatus",
      "status",
      "mobilePhone",
      "homeAddress",
    ])
      expect(checkWriteFields("create_employee", { [field]: "x" })).toMatchObject({
        ok: false,
        reason: "blocked",
      });
    expect(checkWriteFields("update_fields", { firstName: "X" })).toMatchObject({
      reason: "not_allowlisted",
    });
    expect(checkWriteFields("update_fields", { customShirtSize: "L" })).toMatchObject({
      reason: "not_allowlisted",
    });
    expect(checkWriteFields("create_employee", { hireDate: "03/04/2024" })).toMatchObject({
      reason: "invalid",
    });
    expect(PLANNED_WRITES.find((w) => w.key === "new_hire_packet")?.status).toBe("manual_only");
  });
});

describe("gate", () => {
  it("turns an approved write into a manual task when the switch is off", async () => {
    await connect();
    delete process.env.BAMBOOHR_WRITES_ENABLED;
    const err = await bambooWrite(
      { operation: "update_fields", employeeId: "101", changes: { jobTitle: "Estimator" } },
      "k1",
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ManualRequired);
    expect(err.instructions).toMatch(/switched off/);
    expect(err.instructions).toMatch(/employee #101: jobTitle = Estimator/);
    expect(apiWrites()).toEqual([]);
  });

  it("needs a live connection and the operation's write scope", async () => {
    const notConnected = await bambooUpdateEmployee("101", { jobTitle: "Estimator" }).catch(
      (e) => e,
    );
    expect(notConnected).toBeInstanceOf(ManualRequired);
    expect(notConnected.instructions).toMatch(/isn't connected/);

    await connect(["write_contact"]);
    const noScope = await bambooWrite(
      { operation: "update_fields", employeeId: "101", changes: { jobTitle: "Estimator" } },
      "k2",
    ).catch((e) => e);
    expect(noScope).toBeInstanceOf(ManualRequired);
    expect(noScope.instructions).toMatch(/employee:job\.write/);
    expect(noScope.instructions).toMatch(/write_job/);
    expect(apiWrites()).toEqual([]);
  });

  it("rejects blocked and unlisted fields before anything else, even with writes on", async () => {
    await connect();
    const blocked = await bambooWrite(
      { employeeId: "101", changes: { payRate: "99" } },
      "k3",
    ).catch((e) => e);
    expect(blocked).toBeInstanceOf(IntegrationError);
    expect(blocked.retryable).toBe(false);
    expect(blocked.message).toMatch(/can never be updated/);
    const unlisted = await bambooWrite(
      {
        operation: "create_employee",
        firstName: "A",
        lastName: "B",
        fields: { hireDate: "2026-12-01", employeeNumber: "7" },
      },
      "k4",
    ).catch((e) => e);
    expect(unlisted.message).toMatch(/isn't on the approved BambooHR write list/);
    expect(apiWrites()).toEqual([]);
  });

  it("refuses unknown operations and keeps new-hire packets manual", async () => {
    await connect();
    const unknown = await bambooWrite({ operation: "terminate_employee" }, "k5").catch((e) => e);
    expect(unknown).toBeInstanceOf(ManualRequired);
    const packet = await bambooWrite(
      {
        operation: "assign_packet",
        employeeId: "101",
        employeeName: "Avery Synthetic",
        documents: ["W-4", "I-9", "Handbook acknowledgement"],
        dueDate: "2026-12-10",
      },
      "k6",
    ).catch((e) => e);
    expect(packet).toBeInstanceOf(ManualRequired);
    expect(packet.instructions).toMatch(/no public API/);
    expect(packet.instructions).toMatch(/1\. W-4\n2\. I-9\n3\. Handbook acknowledgement/);
    expect(apiWrites()).toEqual([]);
  });
});

describe("operations", () => {
  it("update_fields writes, reads back, and returns a verification diff (legacy payload too)", async () => {
    await connect();
    const r = await bambooWrite({ employeeId: "101", changes: { jobTitle: "Estimator" } }, "k7");
    expect(r).toMatchObject({
      operation: "update_fields",
      employeeId: "101",
      verified: true,
      idempotencyKey: "k7",
      verification: [
        {
          field: "jobTitle",
          before: "Project Manager",
          requested: "Estimator",
          after: "Estimator",
        },
      ],
    });
    expect(apiWrites()).toHaveLength(1);
    expect(apiWrites()[0]).toMatchObject({ method: "POST" });
    expect(apiWrites()[0]!.url).toMatch(/\/api\/v1\/employees\/101$/);
  });

  it("create_employee creates with allowlisted fields and verifies", async () => {
    await connect();
    const r = await bambooWrite(
      {
        operation: "create_employee",
        firstName: "Jamie",
        lastName: "Newhire",
        fields: { hireDate: "2026-12-07", jobTitle: "Carpenter", workEmail: "jamie@acme.test" },
      },
      "k8",
    );
    expect(r).toMatchObject({
      operation: "create_employee",
      employeeId: "200",
      created: true,
      verified: true,
    });
    expect(employees["200"]).toEqual({
      hireDate: "2026-12-07",
      jobTitle: "Carpenter",
      workEmail: "jamie@acme.test",
      firstName: "Jamie",
      lastName: "Newhire",
    });
  });

  it("create_employee returns alreadyExists on a work-email or name + hire-date match", async () => {
    await connect();
    const byEmail = await bambooWrite(
      {
        operation: "create_employee",
        firstName: "Someone",
        lastName: "Else",
        fields: { workEmail: "avery@acme.test" },
      },
      "k9",
    );
    expect(byEmail).toMatchObject({ alreadyExists: "101", matchedOn: "workEmail", created: false });
    const byName = await bambooWrite(
      {
        operation: "create_employee",
        firstName: "avery",
        lastName: "Synthetic",
        fields: { hireDate: "2024-03-04" },
      },
      "k10",
    );
    expect(byName).toMatchObject({
      alreadyExists: "101",
      matchedOn: "firstName+lastName+hireDate",
    });
    expect(apiWrites()).toEqual([]);
  });

  it("create_employee never retries an ambiguous 5xx and reports it as retryable", async () => {
    await connect();
    failCreate = 503;
    const err = await bambooWrite(
      {
        operation: "create_employee",
        firstName: "Jamie",
        lastName: "Newhire",
        fields: { hireDate: "2026-12-07" },
      },
      "k11",
    ).catch((e) => e);
    expect(err).toBeInstanceOf(IntegrationError);
    expect(err.retryable).toBe(true);
    expect(apiWrites()).toHaveLength(1);
    failCreate = 409;
    const conflict = await bambooWrite(
      {
        operation: "create_employee",
        firstName: "Jamie",
        lastName: "Newhire",
        fields: { hireDate: "2026-12-07" },
      },
      "k12",
    ).catch((e) => e);
    expect(conflict).toBeInstanceOf(IntegrationError);
    expect(conflict.retryable).toBe(false);
  });

  it("add_training_record resolves the type, records the completion, guards duplicates, and flags renewal drift", async () => {
    await connect();
    const r = await bambooWrite(
      {
        operation: "add_training_record",
        employeeId: "101",
        training: "wvpp",
        completed: "2026-11-20",
        hours: 2,
      },
      "k13",
    );
    expect(r).toMatchObject({
      trainingTypeId: 12,
      completed: "2026-11-20",
      renewsOn: "2027-11-20",
      renewalWarning: null,
      verified: true,
    });
    const post = apiWrites()[0]!;
    expect(post.url).toMatch(/\/api\/v1\/training\/record\/employee\/101$/);
    expect(JSON.parse(String(post.body))).toEqual({ completed: "2026-11-20", type: 12, hours: 2 });

    const again = await bambooWrite(
      {
        operation: "add_training_record",
        employeeId: "101",
        training: "wvpp",
        completed: "2026-11-20",
      },
      "k14",
    );
    expect(again).toMatchObject({ alreadyExists: String(r.trainingRecordId) });
    expect(apiWrites()).toHaveLength(1);

    const harassment = await bambooWrite(
      {
        operation: "add_training_record",
        employeeId: "101",
        training: "harassment_prevention",
        completed: "2026-11-20",
      },
      "k15",
    );
    expect(harassment).toMatchObject({ renewsOn: "2028-11-20" });
    expect(String(harassment.renewalWarning)).toMatch(/every 24 months/);

    const wrongType = await bambooWrite(
      {
        operation: "add_training_record",
        employeeId: "101",
        training: "iipp",
        completed: "2026-11-20",
        trainingTypeId: 13,
      },
      "k16",
    ).catch((e) => e);
    expect(wrongType.message).toMatch(/isn't the "Injury and Illness/);
  });

  it("upload_file uploads a signed document into the named category, unshared, and verifies", async () => {
    await connect();
    const r = await bambooWrite(
      {
        operation: "upload_file",
        employeeId: "101",
        documentId: "doc-1",
        category: "signed documents",
        fileName: "Offer letter",
      },
      "k17",
    );
    expect(r).toMatchObject({
      fileName: "Offer letter.pdf",
      category: { id: 1, name: "Signed Documents" },
      shared: false,
      verified: true,
    });
    expect(apiWrites()[0]!.url).toMatch(/\/api\/v1\/employees\/101\/files$/);
    const again = await bambooWrite(
      {
        operation: "upload_file",
        employeeId: "101",
        documentId: "doc-1",
        category: 1,
        fileName: "Offer letter",
      },
      "k18",
    );
    expect(again).toMatchObject({ alreadyExists: String(r.fileId) });
    expect(apiWrites()).toHaveLength(1);

    docs.row = { ...docs.row!, signed: false };
    const unsigned = await bambooWrite(
      { operation: "upload_file", employeeId: "101", documentId: "doc-1", category: 1 },
      "k19",
    ).catch((e) => e);
    expect(unsigned.message).toMatch(/isn't marked signed/);
  });
});
