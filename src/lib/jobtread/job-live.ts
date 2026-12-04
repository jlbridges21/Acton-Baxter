/**
 * Live, read-only JobTread reads for answering questions about one job (budget, costing,
 * bills) or the team's recent time entries. These deliberately bypass the nightly cache so
 * answers match what people see in JobTread right now. Only job lookup uses the cache
 * (names change rarely), with a live fallback when the cache has no match.
 */

import "server-only";

import { agentDb } from "@/lib/agents/store";
import type { BudgetGroup, BudgetLine } from "./budget-math";
import { getJobTreadConfig, JobTreadError, pave } from "./client";
import type { VendorDoc } from "./job-bills";
import { matchJob, type JobCandidate, type JobMatch } from "./job-lookup";

type Page<N> = { nextPage: string | null; nodes: N[] };

const PAGE = 25; // costing aggregates make budget pages heavy; 100 returns 413
const MAX_PAGES = 80;

async function pageJob<N>(
  jobId: string,
  connection: string,
  args: Record<string, unknown>,
  nodes: Record<string, unknown>,
  pageSize = PAGE,
): Promise<N[]> {
  const out: N[] = [];
  let page: string | null = null;
  let size = pageSize;
  for (let i = 0; i < MAX_PAGES; i++) {
    try {
      const res: { job: Record<string, Page<N>> | null } = await pave(
        {
          job: {
            $: { id: jobId },
            [connection]: { $: { ...args, size, ...(page ? { page } : {}) }, nextPage: {}, nodes },
          },
        },
        { timeoutMs: 20_000 },
      );
      if (!res.job) throw new JobTreadError("JobTread didn't return that job.", "BAD_QUERY");
      const block = res.job[connection]!;
      out.push(...block.nodes);
      page = block.nextPage;
      if (!page) return out;
    } catch (error) {
      if (error instanceof JobTreadError && error.code === "TOO_LARGE" && size > 5) {
        size = Math.max(5, Math.floor(size / 2));
        i--;
        continue;
      }
      throw error;
    }
  }
  throw new JobTreadError(`Stopped after ${MAX_PAGES} pages of ${connection}.`, "TOO_LARGE");
}

// ---------------------------------------------------------------------------
// Job lookup
// ---------------------------------------------------------------------------

async function cachedJobs(): Promise<JobCandidate[]> {
  try {
    const rows = await agentDb().select<{
      id: string;
      name: string;
      number: string | null;
      closed_on: string | null;
      address: string | null;
    }>("jt_jobs", {
      filters: [{ col: "removed_at", op: "is_null" }],
      columns: "id, name, number, closed_on, address",
      limit: 20_000,
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      number: r.number,
      closedOn: r.closed_on,
      address: r.address,
    }));
  } catch {
    return [];
  }
}

async function liveJobs(): Promise<JobCandidate[]> {
  const config = getJobTreadConfig();
  if (!config) return [];
  const out: JobCandidate[] = [];
  let page: string | null = null;
  for (let i = 0; i < 40; i++) {
    const res: {
      organization: {
        jobs: Page<{
          id: string;
          name: string;
          number: string | null;
          closedOn: string | null;
          location: { address: string | null } | null;
        }>;
      } | null;
    } = await pave({
      organization: {
        $: { id: config.organizationId },
        jobs: {
          $: { size: 100, ...(page ? { page } : {}) },
          nextPage: {},
          nodes: { id: {}, name: {}, number: {}, closedOn: {}, location: { address: {} } },
        },
      },
    });
    const block = res.organization?.jobs;
    if (!block) break;
    out.push(
      ...block.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        number: n.number,
        closedOn: n.closedOn,
        address: n.location?.address ?? null,
      })),
    );
    page = block.nextPage;
    if (!page) break;
  }
  return out;
}

/** Cache first; when the cache has no match (new job, stale cache), ask JobTread directly. */
export async function resolveJob(query: string): Promise<JobMatch> {
  const cached = await cachedJobs();
  const fromCache = cached.length ? matchJob(query, cached) : ({ status: "not_found" } as const);
  if (fromCache.status !== "not_found") return fromCache;
  return matchJob(query, await liveJobs());
}

// ---------------------------------------------------------------------------
// Budget + costing (mirrors the Budget page query)
// ---------------------------------------------------------------------------

export type JobHeader = {
  id: string;
  name: string;
  number: string | null;
  priceType: string | null;
  closedOn: string | null;
  address: string | null;
  /** JobTread's own job-level projection and actual cost (Budget page totals). */
  projectedPrice: number | null;
  projectedCost: number | null;
  actualCost: number | null;
};

export type LiveBudget = {
  job: JobHeader;
  groups: BudgetGroup[];
  lines: BudgetLine[];
  fetchedAt: string;
};

const docItems = (
  type: string,
  statuses: string[],
  extra: { where?: unknown[]; fields?: Record<string, unknown> } = {},
) => ({
  _: "documentCostItems",
  $: {
    where: {
      and: [
        [["document", "type"], type],
        [["document", "status"], "in", statuses],
        ...(extra.where ?? []),
      ],
    },
  },
  count: {},
  ...(extra.fields ?? { sum: { $: "cost" } }),
});

const BUDGET_LINE_NODES = {
  id: {},
  name: {},
  cost: {},
  price: {},
  isSelected: {},
  hasFinalActualCost: {},
  costCode: { name: {} },
  costType: { name: {} },
  costGroup: { id: {} },
  approvedCustomerOrders: docItems("customerOrder", ["approved"], {
    where: [
      [["document", "includeInBudget"], true],
      ["isSelected", true],
    ],
    fields: { cost: { _: "sum", $: "cost" }, price: { _: "sum", $: "price" } },
  }),
  committedCost: docItems("vendorOrder", ["pending", "approved"]),
  payableVendorBills: docItems("vendorBill", ["pending"]),
  paidVendorBills: docItems("vendorBill", ["approved"]),
  timeEntries: { cost: { _: "sum", $: "cost" }, count: {}, minutes: { _: "sum", $: "minutes" } },
};

type RawLine = {
  id: string;
  name: string;
  cost: number | null;
  price: number | null;
  isSelected: boolean | null;
  hasFinalActualCost: boolean | null;
  costCode: { name: string } | null;
  costType: { name: string } | null;
  costGroup: { id: string } | null;
  approvedCustomerOrders: { count: number; cost: number | null; price: number | null };
  committedCost: { count: number; sum: number | null };
  payableVendorBills: { count: number; sum: number | null };
  paidVendorBills: { count: number; sum: number | null };
  timeEntries: { count: number; cost: number | null; minutes: number | null };
};

type RawGroup = {
  id: string;
  name: string;
  isSelected: boolean | null;
  minSelectionsRequired: number | null;
  maxSelectionsAllowed: number | null;
  parentCostGroup: { id: string } | null;
};

export async function loadJobHeader(jobId: string): Promise<JobHeader> {
  const res = await pave<{
    job: {
      id: string;
      name: string;
      number: string | null;
      priceType: string | null;
      closedOn: string | null;
      location: { address: string | null } | null;
      projectedPrice: number | null;
      projectedCost: number | null;
      actualCost: number | null;
    } | null;
  }>({
    job: {
      $: { id: jobId },
      id: {},
      name: {},
      number: {},
      priceType: {},
      closedOn: {},
      location: { address: {} },
      projectedPrice: {},
      projectedCost: {},
      actualCost: {},
    },
  });
  if (!res.job) throw new JobTreadError("JobTread didn't return that job.", "BAD_QUERY");
  const j = res.job;
  return {
    id: j.id,
    name: j.name,
    number: j.number,
    priceType: j.priceType,
    closedOn: j.closedOn,
    address: j.location?.address ?? null,
    projectedPrice: j.projectedPrice,
    projectedCost: j.projectedCost,
    actualCost: j.actualCost,
  };
}

export async function loadJobBudget(jobId: string): Promise<LiveBudget> {
  const budgetOnly = { where: [["document", "id"], null] };
  const [job, rawGroups, rawLines] = await Promise.all([
    loadJobHeader(jobId),
    pageJob<RawGroup>(
      jobId,
      "costGroups",
      budgetOnly,
      {
        id: {},
        name: {},
        isSelected: {},
        minSelectionsRequired: {},
        maxSelectionsAllowed: {},
        parentCostGroup: { id: {} },
      },
      100,
    ),
    pageJob<RawLine>(jobId, "costItems", budgetOnly, BUDGET_LINE_NODES),
  ]);
  const groups: BudgetGroup[] = rawGroups.map((g) => ({
    id: g.id,
    name: g.name,
    parentId: g.parentCostGroup?.id ?? null,
    isSelected: g.isSelected,
    minSelectionsRequired: g.minSelectionsRequired,
    maxSelectionsAllowed: g.maxSelectionsAllowed,
  }));
  const lines: BudgetLine[] = rawLines.map((l) => ({
    id: l.id,
    name: l.name,
    groupId: l.costGroup?.id ?? null,
    cost: l.cost,
    price: l.price,
    isSelected: l.isSelected,
    costCode: l.costCode?.name ?? null,
    costType: l.costType?.name ?? null,
    costing: {
      budgetedCost: l.approvedCustomerOrders.count ? (l.approvedCustomerOrders.cost ?? 0) : null,
      contractPrice: l.approvedCustomerOrders.count ? (l.approvedCustomerOrders.price ?? 0) : null,
      committedCost: l.committedCost.count ? (l.committedCost.sum ?? 0) : null,
      unpaidBills: l.payableVendorBills.count ? (l.payableVendorBills.sum ?? 0) : null,
      paidBills: l.paidVendorBills.count ? (l.paidVendorBills.sum ?? 0) : null,
      timeCost: l.timeEntries.count ? (l.timeEntries.cost ?? 0) : null,
      timeMinutes: l.timeEntries.count ? (l.timeEntries.minutes ?? 0) : null,
      hasFinalActualCost: l.hasFinalActualCost === true,
    },
  }));
  return { job, groups, lines, fetchedAt: new Date().toISOString() };
}

// ---------------------------------------------------------------------------
// Vendor bills and purchase orders
// ---------------------------------------------------------------------------

export type VendorDocument = VendorDoc;

type RawDoc = {
  id: string;
  type: string;
  number: string | null;
  name: string | null;
  status: string;
  cost: number | null;
  amountPaid: number | null;
  balance: number | null;
  issueDate: string | null;
  dueDate: string | null;
  account: { name: string } | null;
  costItems: { nodes: { name: string; cost: number | null; costCode: { name: string } | null }[] };
};

export async function loadVendorDocuments(jobId: string): Promise<VendorDocument[]> {
  const raw = await pageJob<RawDoc>(
    jobId,
    "documents",
    { where: ["type", "in", ["vendorBill", "vendorOrder"]] },
    {
      id: {},
      type: {},
      number: {},
      name: {},
      status: {},
      cost: {},
      amountPaid: {},
      balance: {},
      issueDate: {},
      dueDate: {},
      account: { name: {} },
      costItems: { $: { size: 50 }, nodes: { name: {}, cost: {}, costCode: { name: {} } } },
    },
    10,
  );
  return raw.map((d) => ({
    id: d.id,
    type: d.type as VendorDocument["type"],
    number: d.number,
    name: d.name,
    status: d.status,
    vendor: d.account?.name ?? null,
    cost: d.cost,
    amountPaid: d.amountPaid,
    balance: d.balance,
    issueDate: d.issueDate,
    dueDate: d.dueDate,
    lines: d.costItems.nodes.map((l) => ({
      name: l.name,
      costCode: l.costCode?.name ?? null,
      cost: l.cost,
    })),
  }));
}

// ---------------------------------------------------------------------------
// Time entries (whole team, recent window)
// ---------------------------------------------------------------------------

export type LiveTimeEntry = {
  id: string;
  minutes: number;
  startedAt: string;
  endedAt: string | null;
  isApproved: boolean | null;
  type: string | null;
  userId: string | null;
  userName: string | null;
  jobId: string | null;
  jobName: string | null;
};

export async function loadTimeEntriesSince(sinceIso: string): Promise<LiveTimeEntry[]> {
  const config = getJobTreadConfig();
  if (!config) throw new JobTreadError("JobTread isn't connected.", "NOT_CONFIGURED");
  const out: LiveTimeEntry[] = [];
  let page: string | null = null;
  for (let i = 0; i < 100; i++) {
    const res: {
      organization: {
        timeEntries: Page<{
          id: string;
          minutes: number | null;
          startedAt: string;
          endedAt: string | null;
          isApproved: boolean | null;
          type: string | null;
          user: { id: string; name: string } | null;
          job: { id: string; name: string } | null;
        }>;
      } | null;
    } = await pave({
      organization: {
        $: { id: config.organizationId },
        timeEntries: {
          $: { where: ["startedAt", ">=", sinceIso], size: 100, ...(page ? { page } : {}) },
          nextPage: {},
          nodes: {
            id: {},
            minutes: {},
            startedAt: {},
            endedAt: {},
            isApproved: {},
            type: {},
            user: { id: {}, name: {} },
            job: { id: {}, name: {} },
          },
        },
      },
    });
    const block = res.organization?.timeEntries;
    if (!block) break;
    out.push(
      ...block.nodes.map((n) => ({
        id: n.id,
        minutes: n.minutes ?? 0,
        startedAt: n.startedAt,
        endedAt: n.endedAt,
        isApproved: n.isApproved,
        type: n.type,
        userId: n.user?.id ?? null,
        userName: n.user?.name ?? null,
        jobId: n.job?.id ?? null,
        jobName: n.job?.name ?? null,
      })),
    );
    page = block.nextPage;
    if (!page) break;
  }
  return out;
}
