/**
 * Dexter's live job tools end to end against a fake JobTread (no network): job lookup with
 * live fallback, budget/margin, costs, what-if, vendor bills, workload, plus the Dexter
 * config upgrade and Baxter → Dexter routing for the questions the team asked for.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEXTER_JOB_TOOLS } from "@/lib/agents/defaults";
import { getResolvedAgent } from "@/lib/agents/registry";
import { RULES_DELEGATE_THRESHOLD, scoreSpecialist } from "@/lib/agents/router";
import { getTool } from "@/lib/agents/tools";
import type { Requester } from "@/lib/agents/types";
import { setJobTreadFetcherForTests } from "@/lib/jobtread/client";
import { ADMIN_ID, EMPLOYEE_ID, requester, setupAgentTestEnv } from "./agents-test-helpers";

vi.setConfig({ testTimeout: 30_000 });

const employee = requester(EMPLOYEE_ID, "user", "Eli Employee");
const admin = requester(ADMIN_ID, "admin", "Avery Admin");
const ctx = (r: Requester) => ({
  task: { id: "00000000-0000-4000-8000-0000000000f7", allowed_context: {} } as never,
  agent: { row: { id: "00000000-0000-4000-8000-00000000d0d0" } } as never,
  requester: r,
  access: new Set<never>(),
});
const run = async (key: string, args: unknown, who = employee) =>
  (await getTool(key)!.execute(ctx(who), args)).data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const agg = (count: number, fields: Record<string, number | null>) => ({ count, ...fields });
const line = (
  id: string,
  name: string,
  group: string,
  cost: number,
  price: number,
  costCode: string,
  costing: { budgeted?: number; committed?: number; paid?: number; unpaid?: number } = {},
) => ({
  id,
  name,
  cost,
  price,
  isSelected: false,
  hasFinalActualCost: false,
  costCode: { name: costCode },
  costType: { name: "Subcontractor" },
  costGroup: { id: group },
  approvedCustomerOrders:
    costing.budgeted != null
      ? agg(1, { cost: costing.budgeted, price })
      : agg(0, { cost: null, price: null }),
  committedCost:
    costing.committed != null ? agg(1, { sum: costing.committed }) : agg(0, { sum: null }),
  payableVendorBills:
    costing.unpaid != null ? agg(1, { sum: costing.unpaid }) : agg(0, { sum: null }),
  paidVendorBills: costing.paid != null ? agg(1, { sum: costing.paid }) : agg(0, { sum: null }),
  timeEntries: { count: 0, cost: null, minutes: null },
});

const KELLEY = {
  header: {
    id: "jobKelley",
    name: "Kelley",
    number: "L01-25036",
    priceType: "fixed",
    closedOn: null,
    location: { address: "1 Spruce St" },
    projectedPrice: 80000,
    projectedCost: 60000,
    actualCost: 12000,
  },
  groups: [
    {
      id: "gPre",
      name: "Preconstruction",
      isSelected: false,
      minSelectionsRequired: null,
      maxSelectionsAllowed: null,
      parentCostGroup: null,
    },
    {
      id: "gBuild",
      name: "Build",
      isSelected: false,
      minSelectionsRequired: null,
      maxSelectionsAllowed: null,
      parentCostGroup: null,
    },
  ],
  lines: [
    line("l1", "Newark - Materials", "gPre", 12000, 12000, "Permits", {
      budgeted: 12000,
      paid: 12000,
    }),
    line("l2", "Wood Framing - Materials", "gBuild", 11950, 16849.5, "Wood Framing - M", {
      budgeted: 11950,
      committed: 12500,
    }),
    line("l3", "Wood Framing Labor", "gBuild", 14340, 20219.4, "Wood Framing - L", {
      budgeted: 14340,
    }),
    line("l4", "Foundation - Slab", "gBuild", 17925, 25274.25, "Concrete - S", {
      budgeted: 17925,
      committed: 23180.7,
    }),
  ],
  documents: [
    {
      id: "d1",
      type: "vendorOrder",
      number: "21",
      name: "Purchase Order",
      status: "draft",
      cost: 21265,
      amountPaid: 0,
      balance: 0,
      issueDate: null,
      dueDate: null,
      account: { name: "Amaya's Concrete" },
      costItems: {
        nodes: [{ name: "Foundation - Slab", cost: 21265, costCode: { name: "Concrete - S" } }],
      },
    },
    {
      id: "d2",
      type: "vendorBill",
      number: "23",
      name: "Bill",
      status: "pending",
      cost: 20000,
      amountPaid: 0,
      balance: 20000,
      issueDate: "2026-11-20",
      dueDate: "2026-12-20",
      account: { name: "CMS Plumbing" },
      costItems: {
        nodes: [{ name: "Rough plumbing", cost: 20000, costCode: { name: "Plumbing - S" } }],
      },
    },
  ],
};

function respond(body: string): unknown {
  const q = JSON.parse(body).query as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (q.organization?.jobs)
    return {
      organization: {
        jobs: {
          nextPage: null,
          nodes: [
            {
              id: "jobKelley",
              name: "Kelley",
              number: "L01-25036",
              closedOn: null,
              location: { address: "1 Spruce St" },
            },
            {
              id: "jobSmith1",
              name: "Smith Garage",
              number: "L01-1",
              closedOn: null,
              location: null,
            },
            { id: "jobSmith2", name: "Smith ADU", number: "L01-2", closedOn: null, location: null },
          ],
        },
      },
    };
  if (q.organization?.timeEntries) {
    const e = (id: string, who: string, start: string, minutes: number) => ({
      id,
      minutes,
      startedAt: start,
      endedAt: start,
      isApproved: true,
      type: null,
      user: { id: who, name: who },
      job: { id: "jobKelley", name: "Kelley" },
    });
    const entries = [];
    for (const monday of ["2026-11-16", "2026-11-23"])
      for (let i = 0; i < 5; i++) {
        const d = new Date(`${monday}T17:00:00Z`);
        d.setUTCDate(d.getUTCDate() + i);
        entries.push(e(`a${monday}${i}`, "Rebecca Ralston", d.toISOString(), 9 * 60));
        entries.push(e(`b${monday}${i}`, "Kevin Lee", d.toISOString(), 8 * 60));
      }
    return { organization: { timeEntries: { nextPage: null, nodes: entries } } };
  }
  if (q.job) {
    if (q.job.$.id !== "jobKelley") return { job: null };
    if (q.job.costGroups) return { job: { costGroups: { nextPage: null, nodes: KELLEY.groups } } };
    if (q.job.costItems) return { job: { costItems: { nextPage: null, nodes: KELLEY.lines } } };
    if (q.job.documents) return { job: { documents: { nextPage: null, nodes: KELLEY.documents } } };
    return { job: KELLEY.header };
  }
  return {};
}

describe("Dexter live job tools", () => {
  beforeEach(async () => {
    await setupAgentTestEnv();
    process.env.JOBTREAD_GRANT_KEY = "test-grant";
    process.env.JOBTREAD_ORGANIZATION_ID = "orgTest0001";
    setJobTreadFetcherForTests(async (body) => ({
      status: 200,
      text: JSON.stringify(respond(body)),
    }));
  });
  afterEach(() => {
    setJobTreadFetcherForTests(null);
    delete process.env.JOBTREAD_GRANT_KEY;
    delete process.env.JOBTREAD_ORGANIZATION_ID;
  });

  it("answers margin like the Budget page, with signed costing and a source link", async () => {
    const r = await run("jobtread_job_budget", { job: "the Kelly job" });
    expect(r.status).toBe("ok");
    expect(r.job).toMatchObject({ name: "Kelley", number: "L01-25036" });
    expect(r.estimate).toMatchObject({
      price: 74343.15,
      cost: 56215,
      profit: 18128.15,
      margin: "24.38%",
    });
    expect(r.signed).toMatchObject({
      contractPrice: 74343.15,
      budgetedCost: 56215,
      marginOnBudgetedCost: "24.38%",
      committedCost: 35680.7,
      paidBills: 12000,
      actualCostToDate: 12000,
    });
    // JobTread's own projection is passed through, not recomputed.
    expect(r.jobTreadProjection).toEqual({
      projectedPrice: 80000,
      projectedCost: 60000,
      projectedMargin: "25.00%",
    });
    expect(r.link).toBe("https://app.jobtread.com/jobs/jobKelley/budget");
    expect(r.source).toMatch(/Kelley \(L01-25036\), live/);
  });

  it("finds permit costs", async () => {
    const r = await run("jobtread_job_costs", { job: "Kelley", search: "permit costs" });
    expect(r.totals).toMatchObject({
      lines: 1,
      price: 12000,
      estimatedCost: 12000,
      paidBills: 12000,
    });
  });

  it("runs a framing what-if with the price held", async () => {
    const r = await run("jobtread_what_if", { job: "Kelley", search: "framing", percent: 10 });
    expect(r.matchedLines).toBe(2);
    expect(r.estimate).toMatchObject({
      costIncrease: 2629,
      costAfter: 58844,
      marginBefore: "24.38%",
      marginAfter: "20.85%",
    });
    expect(r.signed).toMatchObject({
      price: 74343.15,
      costBefore: 56215,
      costIncrease: 2629,
      marginAfter: "20.85%",
    });
  });

  it("says there's no concrete bill yet — only a draft PO", async () => {
    const r = await run("jobtread_vendor_bills", { job: "Kelley", search: "concrete" });
    expect(r.bills).toEqual([]);
    expect(r.purchaseOrders).toEqual([
      expect.objectContaining({ vendor: "Amaya's Concrete", amount: 21265, status: "draft" }),
    ]);
    const all = await run("jobtread_vendor_bills", { job: "Kelley" });
    expect(all.bills[0]).toMatchObject({ vendor: "CMS Plumbing", state: "unpaid" });
  });

  it("asks which job when the name is ambiguous, and never guesses a missing job", async () => {
    expect(await run("jobtread_job_budget", { job: "Smith" })).toMatchObject({
      status: "ambiguous",
    });
    expect(await run("jobtread_job_budget", { job: "Nobody" })).toMatchObject({
      status: "not_found",
    });
  });

  it("flags overwork with the default rule and states it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T20:00:00Z"));
    try {
      const r = await run("jobtread_team_workload", {});
      expect(r.rule).toMatch(/more than 40 hours a week for 2 weeks in a row/);
      expect(r.overworked).toEqual(["Rebecca Ralston"]);
      const stricter = await run("jobtread_team_workload", { weeklyHoursLimit: 35 });
      expect(stricter.overworked).toEqual(["Rebecca Ralston", "Kevin Lee"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is open to every employee who can use Reports (no financial grant needed)", async () => {
    expect((await run("jobtread_job_budget", { job: "Kelley" }, employee)).status).toBe("ok");
    expect((await run("jobtread_job_budget", { job: "Kelley" }, admin)).status).toBe("ok");
  });
});

describe("Dexter config and routing for job questions", () => {
  beforeEach(async () => {
    await setupAgentTestEnv();
  });

  it("enables the job tools and public-channel answers", async () => {
    const dexter = (await getResolvedAgent("dexter", { fresh: true }))!;
    expect(dexter.config.tools.enabled).toEqual(expect.arrayContaining(DEXTER_JOB_TOOLS));
    expect(dexter.config.delegation.allowPublicChannelResults).toBe(true);
    for (const key of DEXTER_JOB_TOOLS) expect(getTool(key)?.available).toBe(true);
  });

  it("routes the team's job questions to Dexter by rules alone", async () => {
    const dexter = (await getResolvedAgent("dexter", { fresh: true }))!;
    for (const q of [
      "What are the permit costs for the Kelley job?",
      "What's the profit margin of the Otlans project?",
      "What does it do to the profit margin of the Kelley job if the price of framing goes up by 8%?",
      "Of the people on the team right now, who is overworked?",
      "Which person is the bottleneck according to timecards?",
      "Has the Concrete/foundation bill for the Kelley project been paid?",
      "has the plumbing bill been paid on Dou",
    ])
      expect(scoreSpecialist(q, dexter).score, q).toBeGreaterThanOrEqual(RULES_DELEGATE_THRESHOLD);
    // A customer's PEM NEAT budget stays with Baxter.
    for (const q of ["What is his budget?", "Use Test 2. What was his budget?"])
      expect(scoreSpecialist(q, dexter).score, q).toBeLessThan(RULES_DELEGATE_THRESHOLD);
  });
});
