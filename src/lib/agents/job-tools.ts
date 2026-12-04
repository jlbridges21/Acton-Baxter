/**
 * Dexter's live job-question tools: budget/margin, costs for a trade or category, what-if
 * cost changes, vendor bill status, and team workload from time entries.
 *
 * Everything is read live from JobTread (the source of truth) using the same definitions as
 * JobTread's Budget page; all math happens here, never in the model. Any employee who can
 * use Reports may ask (owner decision 2026-12-04: job financials are open to everyone for
 * now, including public channels).
 */

import "server-only";

import { z } from "zod";
import { requireReportsAccess } from "@/lib/reports/access";
import {
  buildBudgetTree,
  costingTotals,
  groupPath,
  groupTotals,
  isOptionGroup,
  lineIsInScope,
  margin,
  matchLines,
  treeTotals,
  whatIf,
  type BudgetLine,
} from "@/lib/jobtread/budget-math";
import { jobTreadJobUrl } from "@/lib/jobtread/client";
import { matchVendorDocs, summarizeVendorDocs } from "@/lib/jobtread/job-bills";
import type { JobMatch } from "@/lib/jobtread/job-lookup";
import { analyzeWorkload, windowStart, workloadPolicy } from "@/lib/jobtread/workload";
import type { AgentTool, ToolContext, ToolResult, ToolSource } from "./tools";

const ANSWER_STYLE =
  "Answer in 2–4 short lines: the figure(s) first, one line of meaning, then the source line from `source` (job, number, live time) and `link`. Use only numbers the tool returned; never add or subtract them yourself.";

async function guarded(ctx: ToolContext, run: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    await requireReportsAccess(ctx.requester);
    return await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : "That didn't work.";
    return {
      data: { ok: false, problem: message },
      logSummary: `Refused: ${message.slice(0, 80)}`,
    };
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (m: number | null) => (m == null ? null : `${(m * 100).toFixed(2)}%`);
const range = (r: { min: number; max: number }) =>
  r.min === r.max ? round2(r.min) : { min: round2(r.min), max: round2(r.max) };

function liveTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Resolve a job or return a result asking the user which one. */
async function withJob(
  query: string,
  run: (job: { id: string; name: string; number: string | null }) => Promise<ToolResult>,
): Promise<ToolResult> {
  const { resolveJob } = await import("@/lib/jobtread/job-live");
  const match: JobMatch = await resolveJob(query);
  if (match.status === "not_found")
    return {
      data: {
        status: "not_found",
        message: `No JobTread job matches "${query}". Ask for the customer's last name or the job number (e.g. L01-25036).`,
      },
      logSummary: `Job "${query}" not found`,
    };
  if (match.status === "ambiguous")
    return {
      data: {
        status: "ambiguous",
        message: "Several jobs match — ask which one before answering.",
        matches: match.matches.map((j) => ({
          name: j.name,
          number: j.number,
          address: j.address ?? null,
          closed: Boolean(j.closedOn),
        })),
      },
      logSummary: `Job "${query}": ${match.matches.length} matches`,
    };
  return run(match.job);
}

function sourceFor(
  job: { id: string; name: string; number: string | null },
  page: "budget" | "documents" | "",
  fetchedAt: string,
): { source: string; link: string; sources: ToolSource[] } {
  const label = `${job.name}${job.number ? ` (${job.number})` : ""}`;
  const link = `${jobTreadJobUrl(job.id)}${page ? `/${page}` : ""}`;
  const source = `JobTread ${page || "job"} — ${label}, live ${liveTime(fetchedAt)} PT`;
  return { source, link, sources: [{ documentId: null, title: source, excerpt: link }] };
}

function lineView(tree: ReturnType<typeof buildBudgetTree>, l: BudgetLine, inScope: boolean) {
  const c = l.costing;
  return {
    name: l.name,
    group: groupPath(tree, l.groupId).join(" › ") || null,
    costCode: l.costCode,
    costType: l.costType,
    price: l.price,
    estimatedCost: l.cost,
    ...(c
      ? {
          budgetedCost: c.budgetedCost,
          committedCost: c.committedCost,
          paidBills: c.paidBills,
          unpaidBills: c.unpaidBills,
          laborTimeCost: c.timeCost,
        }
      : {}),
    ...(inScope ? {} : { unselectedOption: true }),
  };
}

// ---------------------------------------------------------------------------

const jobArg = z
  .string()
  .min(1)
  .max(120)
  .describe("Job name as the user said it (customer last name), or the job number.");

const budgetArgs = z.object({ job: jobArg });
const budgetTool: AgentTool = {
  key: "jobtread_job_budget",
  label: "Job budget, price, and margin",
  description:
    "A job's price, cost, profit, and margin exactly as JobTread's Budget page shows them, plus costing (budgeted, committed, billed) once the agreement is signed. Live from JobTread.",
  modelUsage: `jobtread_job_budget {"job"} — profit margin / price / cost / "how is X job doing" for ONE job. \`estimate\` is the Budget page (price, cost, profit, margin; a {min,max} range means unselected options) — lead with this margin. \`signed\` (null until the customer's agreement is approved) adds contract price, budgeted cost and the margin on it, committed (POs), paid and unpaid bills, and actual cost to date. \`jobTreadProjection\` is JobTread's own projected price/cost — mention it only when asked about projected or forecast margin, and call it JobTread's projection. If status is "ambiguous", list the matches and ask which. ${ANSWER_STYLE}`,
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  source: "jobtread",
  args: budgetArgs,
  async execute(ctx, raw) {
    return guarded(ctx, async () => {
      const a = budgetArgs.parse(raw ?? {});
      return withJob(a.job, async (j) => {
        const { loadJobBudget } = await import("@/lib/jobtread/job-live");
        const b = await loadJobBudget(j.id);
        const tree = buildBudgetTree(b.groups, b.lines);
        const t = treeTotals(tree);
        const inScope = b.lines.filter((l) => lineIsInScope(tree, l));
        const costing = costingTotals(inScope);
        const { source, link, sources } = sourceFor(b.job, "budget", b.fetchedAt);
        const hasOptions = b.groups.some(isOptionGroup);
        return {
          data: {
            status: "ok",
            job: {
              name: b.job.name,
              number: b.job.number,
              address: b.job.address,
              closed: Boolean(b.job.closedOn),
            },
            estimate: {
              price: range(t.price),
              cost: range(t.cost),
              profit: range(t.profit),
              margin: pct(margin(t.price.min, t.cost.min)),
              ...(t.price.min !== t.price.max
                ? { marginAtMaxOptions: pct(margin(t.price.max, t.cost.max)) }
                : {}),
              note:
                hasOptions && t.price.min !== t.price.max
                  ? "Range: the customer hasn't selected every option yet."
                  : undefined,
            },
            signed: costing.signed
              ? {
                  contractPrice: costing.contractPrice,
                  budgetedCost: costing.budgetedCost,
                  marginOnBudgetedCost: pct(margin(costing.contractPrice, costing.budgetedCost)),
                  committedCost: costing.committedCost,
                  paidBills: costing.paidBills,
                  unpaidBills: costing.unpaidBills,
                  laborTimeCost: costing.timeCost,
                  actualCostToDate: costing.actualCost,
                }
              : null,
            jobTreadProjection:
              b.job.projectedPrice != null && b.job.projectedCost != null
                ? {
                    projectedPrice: b.job.projectedPrice,
                    projectedCost: b.job.projectedCost,
                    projectedMargin: pct(margin(b.job.projectedPrice, b.job.projectedCost)),
                  }
                : null,
            ...(costing.signed
              ? {}
              : {
                  signedNote:
                    "No approved customer agreement yet, so there's no budgeted cost or costing — only the estimate.",
                }),
            groups: tree.roots.slice(0, 25).map((g) => {
              const gt = groupTotals(g);
              return { name: g.name, price: range(gt.price), cost: range(gt.cost) };
            }),
            source,
            link,
          },
          logSummary: `Budget for ${b.job.name}`,
          sources,
        };
      });
    });
  },
};

const costsArgs = z.object({
  job: jobArg,
  search: z
    .string()
    .min(2)
    .max(80)
    .describe(
      'What to look for: a trade, cost code, or category ("permits", "framing", "concrete").',
    ),
});
const costsTool: AgentTool = {
  key: "jobtread_job_costs",
  label: "Costs for a trade or category on a job",
  description:
    "Budget lines on one job that match a trade, cost code, or category (e.g. permits, framing), with price, estimated cost, and costing. Live from JobTread.",
  modelUsage: `jobtread_job_costs {"job", "search"} — "what are the permit costs for Kelley", "how much is framing on X". Matches line names, cost codes, cost types, and group names. \`totals\` covers counted lines only; \`unselectedOptions\` are options the customer hasn't chosen (not counted). If nothing matches, say so and offer the job's groups from jobtread_job_budget. ${ANSWER_STYLE}`,
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  source: "jobtread",
  args: costsArgs,
  async execute(ctx, raw) {
    return guarded(ctx, async () => {
      const a = costsArgs.parse(raw ?? {});
      return withJob(a.job, async (j) => {
        const { loadJobBudget } = await import("@/lib/jobtread/job-live");
        const b = await loadJobBudget(j.id);
        const tree = buildBudgetTree(b.groups, b.lines);
        const hits = matchLines(tree, b.lines, a.search);
        const counted = hits.filter((l) => lineIsInScope(tree, l));
        const options = hits.filter((l) => !lineIsInScope(tree, l));
        const costing = costingTotals(counted);
        const { source, link, sources } = sourceFor(b.job, "budget", b.fetchedAt);
        const sum = (f: (l: BudgetLine) => number | null) =>
          round2(counted.reduce((s, l) => s + (f(l) ?? 0), 0));
        return {
          data: {
            status: hits.length ? "ok" : "no_match",
            job: { name: b.job.name, number: b.job.number },
            search: a.search,
            totals: {
              lines: counted.length,
              price: sum((l) => l.price),
              estimatedCost: sum((l) => l.cost),
              ...(costing.signed
                ? {
                    budgetedCost: costing.budgetedCost,
                    committedCost: costing.committedCost,
                    paidBills: costing.paidBills,
                    unpaidBills: costing.unpaidBills,
                    laborTimeCost: costing.timeCost,
                  }
                : {}),
            },
            lines: counted.slice(0, 40).map((l) => lineView(tree, l, true)),
            unselectedOptions: options.slice(0, 15).map((l) => lineView(tree, l, false)),
            source,
            link,
          },
          logSummary: `Costs "${a.search}" on ${b.job.name}: ${counted.length} lines`,
          sources,
        };
      });
    });
  },
};

const whatIfArgs = z.object({
  job: jobArg,
  search: z.string().min(2).max(80).describe('Which costs change ("framing", "concrete").'),
  percent: z
    .number()
    .min(-90)
    .max(500)
    .describe("Percent change in those costs, e.g. 10 for +10%, -5 for -5%."),
});
const whatIfTool: AgentTool = {
  key: "jobtread_what_if",
  label: "What-if: cost change → margin",
  description:
    "Recalculates a job's profit and margin if the cost of a trade or category changes by a percentage. The customer's price stays the same.",
  modelUsage: `jobtread_what_if {"job", "search", "percent"} — "what happens to the margin on Kelley if framing goes up 10%". Price is held constant (fixed-price contract). \`estimate\` runs on the Budget page numbers; \`signed\` (when the agreement is approved) runs on contract price vs budgeted cost — lead with \`signed\` when present, otherwise \`estimate\`, and say which. Report margin before → after, the change in points, and the dollar increase. If matchedLines is 0, ask what to look for instead. ${ANSWER_STYLE}`,
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  source: "jobtread",
  args: whatIfArgs,
  async execute(ctx, raw) {
    return guarded(ctx, async () => {
      const a = whatIfArgs.parse(raw ?? {});
      return withJob(a.job, async (j) => {
        const { loadJobBudget } = await import("@/lib/jobtread/job-live");
        const b = await loadJobBudget(j.id);
        const tree = buildBudgetTree(b.groups, b.lines);
        const inScope = b.lines.filter((l) => lineIsInScope(tree, l));
        const matched = matchLines(tree, inScope, a.search);
        const t = treeTotals(tree);
        const r = whatIf({
          inScope,
          matched,
          percent: a.percent,
          estimate: { price: t.price.min, cost: t.cost.min },
        });
        const { source, link, sources } = sourceFor(b.job, "budget", b.fetchedAt);
        return {
          data: {
            status: matched.length ? "ok" : "no_match",
            job: { name: b.job.name, number: b.job.number },
            change: `${a.percent > 0 ? "+" : ""}${a.percent}% on "${a.search}"`,
            matchedLines: r.matchedLines,
            estimate: {
              ...r.estimate,
              marginBefore: pct(r.estimate.marginBefore),
              marginAfter: pct(r.estimate.marginAfter),
            },
            signed: r.signed
              ? {
                  ...r.signed,
                  marginBefore: pct(r.signed.marginBefore),
                  marginAfter: pct(r.signed.marginAfter),
                }
              : null,
            matched: matched.slice(0, 20).map((l) => ({ name: l.name, costCode: l.costCode })),
            source,
            link,
          },
          logSummary: `What-if ${a.percent}% "${a.search}" on ${b.job.name}`,
          sources,
        };
      });
    });
  },
};

const billsArgs = z.object({
  job: jobArg,
  search: z
    .string()
    .max(80)
    .optional()
    .describe('Vendor or trade to look for ("concrete", "Amaya", "plumbing"). Omit for all.'),
});
const billsTool: AgentTool = {
  key: "jobtread_vendor_bills",
  label: "Vendor bills and payment status",
  description:
    "Whether a job's vendor bills are paid, unpaid, or still drafts, plus purchase orders that don't have a bill yet. JobTread mirrors QuickBooks payment status.",
  modelUsage: `jobtread_vendor_bills {"job", "search"?} — "has the concrete bill for Kelley been paid?". Each bill has a plain status (Paid / Not paid yet / Partially paid / Draft). If no bill matches but a purchase order does, say there's no bill yet — only a PO for $X (draft POs aren't commitments). A bill with mixedDocument true (e.g. "Historical Cost Migration") only partly covers the search — mention it after the trade's own bills, with its matchedAmount. If nothing matches, say no bill or PO was found for that search. JobTread bill status mirrors QuickBooks. ${ANSWER_STYLE}`,
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  source: "jobtread",
  args: billsArgs,
  async execute(ctx, raw) {
    return guarded(ctx, async () => {
      const a = billsArgs.parse(raw ?? {});
      return withJob(a.job, async (j) => {
        const { loadVendorDocuments } = await import("@/lib/jobtread/job-live");
        const docs = await loadVendorDocuments(j.id);
        const fetchedAt = new Date().toISOString();
        const hits = matchVendorDocs(docs, a.search);
        const summary = summarizeVendorDocs(hits, a.search);
        const { source, link, sources } = sourceFor(j, "documents", fetchedAt);
        return {
          data: {
            status: hits.length ? "ok" : "no_match",
            job: { name: j.name, number: j.number },
            search: a.search ?? null,
            ...summary,
            bills: summary.bills.slice(0, 25),
            purchaseOrders: summary.purchaseOrders.slice(0, 25),
            source,
            link,
          },
          logSummary: `Bills${a.search ? ` "${a.search}"` : ""} on ${j.name}: ${summary.bills.length}`,
          sources,
        };
      });
    });
  },
};

const workloadArgs = z.object({
  fullWeeks: z.number().int().min(1).max(12).default(4),
  weeklyHoursLimit: z.number().min(10).max(80).optional(),
  consecutiveWeeks: z.number().int().min(1).max(8).optional(),
  person: z.string().max(80).optional(),
});
const workloadTool: AgentTool = {
  key: "jobtread_team_workload",
  label: "Team workload from timecards",
  description:
    "Hours per person per week from JobTread time entries, flagging anyone over the overwork rule (default: more than 40 hours for 2 weeks in a row).",
  modelUsage: `jobtread_team_workload {"fullWeeks"?: 1-12 (default 4), "weeklyHoursLimit"?, "consecutiveWeeks"?, "person"?} — "who is overworked?", "who's the bottleneck?", "how many hours did Rebecca log?". \`overworked\` applies policy (state the rule you used). For "bottleneck", name the people at the top of \`people\` (sorted by over-limit streak, then hours) and the jobs taking their time — say it's based on logged hours only. Only people who clock in through JobTread appear; the current week is partial. Only pass weeklyHoursLimit/consecutiveWeeks when the user gives a different rule. Keep it short: names, hours, why.`,
  risk: "read",
  alwaysRequiresApproval: false,
  available: true,
  source: "jobtread",
  args: workloadArgs,
  async execute(ctx, raw) {
    return guarded(ctx, async () => {
      const a = workloadArgs.parse(raw ?? {});
      const policy = workloadPolicy(process.env, {
        weeklyHoursLimit: a.weeklyHoursLimit,
        consecutiveWeeks: a.consecutiveWeeks,
      });
      const now = new Date();
      const { loadTimeEntriesSince } = await import("@/lib/jobtread/job-live");
      const entries = await loadTimeEntriesSince(windowStart(now, a.fullWeeks, policy.timeZone));
      const report = analyzeWorkload({ entries, now, fullWeeks: a.fullWeeks, policy });
      const person = a.person?.trim().toLowerCase();
      const people = person
        ? report.people.filter((p) => p.name.toLowerCase().includes(person))
        : report.people;
      return {
        data: {
          status: "ok",
          rule: `Overworked = more than ${policy.weeklyHoursLimit} hours a week for ${policy.consecutiveWeeks} weeks in a row (weeks run Mon–Sun, Pacific).`,
          weeks: report.weeks,
          overworked: report.overworked,
          peopleCount: report.people.length,
          people: people.slice(0, 30),
          source: `JobTread time entries, live ${liveTime(now.toISOString())} PT`,
        },
        logSummary: `Workload: ${report.people.length} people, ${report.overworked.length} overworked`,
        sources: [
          {
            documentId: null,
            title: "JobTread time entries",
            excerpt: "https://app.jobtread.com/time",
          },
        ],
      };
    });
  },
};

export const JOB_TOOLS: AgentTool[] = [budgetTool, costsTool, whatIfTool, billsTool, workloadTool];
