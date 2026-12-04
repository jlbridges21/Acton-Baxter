import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { matchJob, type JobCandidate } from "@/lib/jobtread/job-lookup";
import {
  matchVendorDocs,
  paymentState,
  summarizeVendorDocs,
  type VendorDoc,
} from "@/lib/jobtread/job-bills";
import {
  analyzeWorkload,
  localDate,
  weekStart,
  windowStart,
  workloadPolicy,
  type TimeEntryInput,
} from "@/lib/jobtread/workload";
import { evaluateJobTreadSync } from "@/lib/monitoring/checks/jobtread-sync-health";

const jobs: JobCandidate[] = [
  { id: "j1", name: "Kelley", number: "L01-25036", closedOn: null },
  { id: "j2", name: "Acton Internal", number: "T-1", closedOn: null },
  { id: "j3", name: "Johnson", number: "L01-1", closedOn: "2025-01-01" },
  { id: "j4", name: "Johnson", number: "L01-2", closedOn: null },
  { id: "j5", name: "Smith Garage", number: "L01-3", closedOn: null },
  { id: "j6", name: "Smith ADU", number: "L01-4", closedOn: null },
];

describe("job lookup", () => {
  it("matches how people say a job in Slack", () => {
    expect(matchJob("the Kelley job", jobs)).toMatchObject({ status: "found", job: { id: "j1" } });
    expect(matchJob("Kelley's project", jobs)).toMatchObject({ job: { id: "j1" } });
    expect(matchJob("L01-25036", jobs)).toMatchObject({ job: { id: "j1" } });
    expect(matchJob("acton internal", jobs)).toMatchObject({ job: { id: "j2" } });
  });

  it("forgives a one-letter misspelling", () => {
    expect(matchJob("Kelly", jobs)).toMatchObject({ status: "found", job: { id: "j1" } });
  });

  it("asks when a loose match competes with a near-exact name (Kelly vs Kelley)", () => {
    const withKelly = [
      ...jobs,
      { id: "j7", name: "Kelly, Dana and Greg", number: "CL-0275", closedOn: null },
    ];
    const r = matchJob("Kelly", withKelly);
    expect(r.status).toBe("ambiguous");
    expect(r.status === "ambiguous" && r.matches.map((j) => j.id).sort()).toEqual(["j1", "j7"]);
    expect(matchJob("Kelley", withKelly)).toMatchObject({ status: "found", job: { id: "j1" } });
  });

  it("prefers the open job when a closed one shares the name", () => {
    expect(matchJob("Johnson", jobs)).toMatchObject({ job: { id: "j4" } });
  });

  it("asks when several open jobs match", () => {
    const r = matchJob("Smith", jobs);
    expect(r.status).toBe("ambiguous");
  });

  it("says not found instead of guessing", () => {
    expect(matchJob("Zebra", jobs).status).toBe("not_found");
    expect(matchJob("the job", jobs).status).toBe("not_found");
  });
});

const doc = (over: Partial<VendorDoc>): VendorDoc => ({
  id: Math.random().toString(36),
  type: "vendorBill",
  number: "1",
  name: "Bill",
  status: "pending",
  vendor: "Vendor",
  cost: 1000,
  amountPaid: 0,
  balance: 1000,
  issueDate: null,
  dueDate: null,
  lines: [],
  ...over,
});

describe("vendor bills", () => {
  it("maps JobTread bill status to paid / unpaid / draft", () => {
    expect(paymentState(doc({ status: "approved", amountPaid: 1000, balance: 0 }))).toBe("paid");
    expect(paymentState(doc({ status: "pending" }))).toBe("unpaid");
    expect(paymentState(doc({ status: "draft", balance: 0 }))).toBe("draft_bill");
    expect(paymentState(doc({ status: "pending", amountPaid: 400, balance: 600 }))).toBe(
      "partially_paid",
    );
    expect(paymentState(doc({ type: "vendorOrder", status: "approved" }))).toBe("purchase_order");
  });

  it("answers 'has the concrete bill been paid' when only a PO exists", () => {
    const docs = [
      doc({ type: "vendorOrder", status: "draft", vendor: "Amaya's Concrete", cost: 21265 }),
      doc({
        vendor: "CMS Plumbing",
        cost: 20000,
        lines: [{ name: "Rough plumbing", costCode: "Plumbing", cost: 20000 }],
      }),
    ];
    const hits = matchVendorDocs(docs, "concrete / foundation");
    const s = summarizeVendorDocs(hits);
    expect(s.bills).toHaveLength(0);
    expect(s.purchaseOrders).toEqual([
      expect.objectContaining({ vendor: "Amaya's Concrete", status: "draft" }),
    ]);
    // Draft POs are not commitments.
    expect(s.totals.purchaseOrdersCommitted).toBe(0);
  });

  it("flags a mixed migration bill that only partly covers the search", () => {
    const migration = doc({
      status: "approved",
      amountPaid: 9000,
      balance: 0,
      cost: 9000,
      vendor: "Historical Cost Migration",
      lines: [
        { name: "03 00 00-L Concrete", costCode: "Concrete - L", cost: 1500 },
        { name: "00 90 02-L Design", costCode: "Design - L", cost: 7500 },
      ],
    });
    const [b] = summarizeVendorDocs(matchVendorDocs([migration], "concrete"), "concrete").bills;
    expect(b).toMatchObject({ state: "paid", matchedAmount: 1500, mixedDocument: true });
  });

  it("matches bills by line item and cost code, and totals paid vs unpaid", () => {
    const docs = [
      doc({
        status: "approved",
        amountPaid: 5000,
        balance: 0,
        cost: 5000,
        vendor: "Slab Co",
        lines: [{ name: "Foundation - Slab", costCode: "Concrete - S", cost: 5000 }],
      }),
      doc({
        status: "pending",
        cost: 2000,
        balance: 2000,
        vendor: "Slab Co",
        lines: [{ name: "Concrete landing", costCode: "Concrete - S", cost: 2000 }],
      }),
      doc({ status: "draft", cost: 300, balance: 0, vendor: "Other" }),
    ];
    const s = summarizeVendorDocs(matchVendorDocs(docs, "concrete"), "concrete");
    expect(s.bills.map((b) => b.state)).toEqual(["paid", "unpaid"]);
    expect(s.bills[0]).toMatchObject({
      matchedBy: "line items",
      matchedAmount: 5000,
      mixedDocument: false,
    });
    expect(s.totals).toMatchObject({ billed: 7000, paid: 5000, unpaid: 2000, draftBills: 0 });
  });
});

describe("workload", () => {
  const tz = "America/Los_Angeles";

  it("buckets by Monday-start weeks in Pacific time", () => {
    // Monday 00:30 Pacific is still Sunday night UTC-wise? No — it's Monday 08:30 UTC.
    expect(localDate("2026-11-30T08:30:00Z", tz)).toBe("2026-11-30");
    // Sunday 11pm Pacific = Monday 07:00 UTC, but belongs to the previous week.
    expect(weekStart(localDate("2026-11-30T07:00:00Z", tz))).toBe("2026-11-23");
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
  });

  it("uses the configured rule with env and per-question overrides", () => {
    expect(workloadPolicy({})).toMatchObject({ weeklyHoursLimit: 40, consecutiveWeeks: 2 });
    expect(workloadPolicy({ BAXTER_OVERWORK_WEEKLY_HOURS: "45" }).weeklyHoursLimit).toBe(45);
    expect(workloadPolicy({}, { consecutiveWeeks: 3 }).consecutiveWeeks).toBe(3);
  });

  const now = new Date("2026-12-03T20:00:00Z"); // Thursday; current week starts Mon Nov 30
  const day = (date: string, hours: number, who: string, job = "Kelley"): TimeEntryInput => ({
    minutes: hours * 60,
    startedAt: `${date}T16:00:00Z`,
    endedAt: `${date}T23:00:00Z`,
    userId: who,
    userName: who,
    jobName: job,
  });
  const week = (monday: string, perDay: number, who: string) =>
    [0, 1, 2, 3, 4].map((i) => {
      const d = new Date(`${monday}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i);
      return day(d.toISOString().slice(0, 10), perDay, who);
    });

  it("flags more than 40 hours for 2 weeks in a row, not one week", () => {
    const entries = [
      ...week("2026-11-16", 9, "Ana"), // 45
      ...week("2026-11-23", 9, "Ana"), // 45
      ...week("2026-11-16", 7, "Ben"), // 35
      ...week("2026-11-23", 10, "Ben"), // 50 (only one week)
      ...week("2026-11-23", 8, "Cy"), // exactly 40 is not "more than"
      ...week("2026-11-16", 8, "Cy"),
    ];
    const r = analyzeWorkload({ entries, now, fullWeeks: 4, policy: workloadPolicy({}) });
    expect(r.overworked).toEqual(["Ana"]);
    expect(r.people[0]).toMatchObject({ name: "Ana", currentOverLimitStreak: 2 });
    const ben = r.people.find((p) => p.name === "Ben")!;
    expect(ben.overworked).toBe(false);
    expect(ben.currentOverLimitStreak).toBe(1);
    expect(r.people.find((p) => p.name === "Cy")!.overworked).toBe(false);
    expect(r.weeks.at(-1)).toEqual({ weekStart: "2026-11-30", partial: true });
  });

  it("ignores entries outside the window and notes open clocks", () => {
    const entries = [
      day("2026-10-01", 12, "Old"),
      { ...day("2026-12-02", 0, "Dee"), endedAt: null },
    ];
    const r = analyzeWorkload({ entries, now, fullWeeks: 2, policy: workloadPolicy({}) });
    expect(r.people.map((p) => p.name)).toEqual(["Dee"]);
    expect(r.people[0]!.clockedInNow).toBe(true);
    expect(new Date(windowStart(now, 2, tz)) < new Date("2026-11-16T08:00:00Z")).toBe(true);
  });
});

describe("JobTread sync health alert", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  it("stays quiet when enabled datasets synced recently", () => {
    expect(
      evaluateJobTreadSync(
        [
          {
            entity: "jobs",
            enabled: true,
            status: "ready",
            last_success_at: "2026-12-04T10:00:00Z",
            last_error: null,
          },
          {
            entity: "files",
            enabled: false,
            status: "ready",
            last_success_at: null,
            last_error: null,
          },
        ],
        now,
      ),
    ).toBeNull();
  });

  it("raises a critical finding pointing at the grant key when access was lost", () => {
    const f = evaluateJobTreadSync(
      [
        {
          entity: "jobs",
          enabled: true,
          status: "failed",
          last_success_at: "2026-11-23T10:00:00Z",
          last_error: "Cannot read properties of null (reading 'jobs')",
        },
        {
          entity: "users",
          enabled: true,
          status: "failed",
          last_success_at: "2026-11-23T10:00:00Z",
          last_error: "JobTread returned no memberships.",
        },
      ],
      now,
    )!;
    expect(f.severity).toBe("critical");
    expect(f.title).toMatch(/2 datasets.*11 days/);
    expect(f.recommendation).toMatch(/grant/);
  });
});
