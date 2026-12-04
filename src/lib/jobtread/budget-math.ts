/**
 * Job budget math that mirrors JobTread's Budget page (pure; no I/O).
 *
 * JobTread definitions (taken from the Budget page's own query, verified against live jobs):
 * - Budget lines are the job's cost items that are not on a document (`document.id = null`).
 * - Estimating: extended price / cost per line; option groups (`minSelectionsRequired` /
 *   `maxSelectionsAllowed` set) turn totals into a min–max range until an option is selected.
 * - Costing, per budget line, from the document lines linked to it (`jobCostItem`):
 *     budgeted cost = approved customer orders (included in budget, selected lines)
 *     committed     = vendor orders that are pending or approved
 *     unpaid bills  = vendor bills with status "pending"
 *     paid bills    = vendor bills with status "approved"
 *     actual cost   = time-entry cost + unpaid bills + paid bills
 * Bills in "draft" are not counted anywhere (they haven't been entered for payment).
 */

export type BudgetGroup = {
  id: string;
  name: string;
  parentId: string | null;
  isSelected: boolean | null;
  minSelectionsRequired: number | null;
  maxSelectionsAllowed: number | null;
};

export type LineCosting = {
  /** Approved customer orders (null until the agreement is signed/approved). */
  budgetedCost: number | null;
  contractPrice: number | null;
  committedCost: number | null;
  unpaidBills: number | null;
  paidBills: number | null;
  timeCost: number | null;
  timeMinutes: number | null;
  hasFinalActualCost: boolean;
};

export type BudgetLine = {
  id: string;
  name: string;
  groupId: string | null;
  cost: number | null;
  price: number | null;
  isSelected: boolean | null;
  costCode: string | null;
  costType: string | null;
  costing?: LineCosting;
};

export type Range = { min: number; max: number };

export type NodeTotals = {
  price: Range;
  cost: Range;
  profit: Range;
};

type TreeGroup = BudgetGroup & { groups: TreeGroup[]; lines: BudgetLine[] };

export type BudgetTree = {
  roots: TreeGroup[];
  /** Lines with no group (or whose group isn't a budget group). */
  looseLines: BudgetLine[];
  groupsById: Map<string, TreeGroup>;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildBudgetTree(groups: BudgetGroup[], lines: BudgetLine[]): BudgetTree {
  const groupsById = new Map<string, TreeGroup>(
    groups.map((g) => [g.id, { ...g, groups: [], lines: [] }]),
  );
  const roots: TreeGroup[] = [];
  for (const g of groupsById.values()) {
    const parent = g.parentId ? groupsById.get(g.parentId) : undefined;
    if (parent) parent.groups.push(g);
    else roots.push(g);
  }
  const looseLines: BudgetLine[] = [];
  for (const line of lines) {
    const g = line.groupId ? groupsById.get(line.groupId) : undefined;
    if (g) g.lines.push(line);
    else looseLines.push(line);
  }
  return { roots, looseLines, groupsById };
}

export function isOptionGroup(
  g: Pick<BudgetGroup, "minSelectionsRequired" | "maxSelectionsAllowed">,
) {
  return (g.minSelectionsRequired ?? g.maxSelectionsAllowed) != null;
}

const ZERO: NodeTotals = {
  price: { min: 0, max: 0 },
  cost: { min: 0, max: 0 },
  profit: { min: 0, max: 0 },
};

function add(a: NodeTotals, b: NodeTotals): NodeTotals {
  return {
    price: { min: a.price.min + b.price.min, max: a.price.max + b.price.max },
    cost: { min: a.cost.min + b.cost.min, max: a.cost.max + b.cost.max },
    profit: { min: a.profit.min + b.profit.min, max: a.profit.max + b.profit.max },
  };
}

function lineTotals(line: BudgetLine): NodeTotals {
  const price = line.price ?? 0;
  const cost = line.cost ?? 0;
  return {
    price: { min: price, max: price },
    cost: { min: cost, max: cost },
    profit: { min: price - cost, max: price - cost },
  };
}

/**
 * Totals for a group. In an option group, selected children always count; when fewer than
 * the required number are selected, each measure independently takes the cheapest required
 * options for its minimum and the most expensive allowed options for its maximum.
 */
export function groupTotals(group: TreeGroup): NodeTotals {
  const children: { selected: boolean; totals: NodeTotals }[] = [
    ...group.groups.map((g) => ({ selected: g.isSelected === true, totals: groupTotals(g) })),
    ...group.lines.map((l) => ({ selected: l.isSelected === true, totals: lineTotals(l) })),
  ];
  if (!isOptionGroup(group)) return children.reduce((acc, c) => add(acc, c.totals), ZERO);

  const selected = children.filter((c) => c.selected);
  const selectable = children.filter((c) => !c.selected);
  const total = children.length;
  const required = Math.max(selected.length, Math.min(group.minSelectionsRequired ?? 0, total));
  const allowed = Math.min(Math.max(group.maxSelectionsAllowed ?? Infinity, 1), total);
  let out = selected.reduce((acc, c) => add(acc, c.totals), ZERO);
  if (selected.length < required) {
    const pick = (measure: keyof NodeTotals, bound: keyof Range, count: number, desc: boolean) =>
      [...selectable]
        .map((c) => c.totals[measure][bound])
        .sort((a, b) => (desc ? b - a : a - b))
        .slice(0, Math.max(0, count))
        .reduce((s, v) => s + v, 0);
    const minCount = required - selected.length;
    const maxCount = allowed - selected.length;
    out = {
      price: {
        min: out.price.min + pick("price", "min", minCount, false),
        max: out.price.max + pick("price", "max", maxCount, true),
      },
      cost: {
        min: out.cost.min + pick("cost", "min", minCount, false),
        max: out.cost.max + pick("cost", "max", maxCount, true),
      },
      profit: {
        min: out.profit.min + pick("profit", "min", minCount, false),
        max: out.profit.max + pick("profit", "max", maxCount, true),
      },
    };
  }
  return out;
}

export function treeTotals(tree: BudgetTree): NodeTotals {
  let t = tree.looseLines.reduce((acc, l) => add(acc, lineTotals(l)), ZERO);
  for (const g of tree.roots) t = add(t, groupTotals(g));
  return {
    price: { min: round2(t.price.min), max: round2(t.price.max) },
    cost: { min: round2(t.cost.min), max: round2(t.cost.max) },
    profit: { min: round2(t.profit.min), max: round2(t.profit.max) },
  };
}

/** Margin = profit / price (JobTread's definition). Null when there is no price. */
export function margin(price: number, cost: number): number | null {
  if (!price) return null;
  return round4((price - cost) / price);
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Whether a line counts in the budget (not an unselected option inside an option group). */
export function lineIsInScope(tree: BudgetTree, line: BudgetLine): boolean {
  let child: { isSelected: boolean | null } = line;
  let g = line.groupId ? tree.groupsById.get(line.groupId) : undefined;
  while (g) {
    if (isOptionGroup(g) && child.isSelected !== true) return false;
    child = g;
    g = g.parentId ? tree.groupsById.get(g.parentId) : undefined;
  }
  return true;
}

/** "Root › Parent › Group" for a line, for display and matching. */
export function groupPath(tree: BudgetTree, groupId: string | null): string[] {
  const out: string[] = [];
  let g = groupId ? tree.groupsById.get(groupId) : undefined;
  while (g) {
    out.unshift(g.name);
    g = g.parentId ? tree.groupsById.get(g.parentId) : undefined;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Matching lines to a plain-language search ("permits", "framing", "concrete foundation")
// ---------------------------------------------------------------------------

const STOP = new Set([
  "the",
  "a",
  "an",
  "of",
  "for",
  "and",
  "on",
  "in",
  "job",
  "project",
  "costs",
  "cost",
  "price",
  "bill",
  "bills",
]);

/** Simple stems so "permits"/"permit"/"permitting" and "framing"/"frame" match. */
export function stem(word: string): string {
  let w = word.toLowerCase();
  for (const suffix of ["ings", "ing", "es", "s"]) {
    if (w.length > suffix.length + 3 && w.endsWith(suffix)) {
      w = w.slice(0, -suffix.length);
      break;
    }
  }
  return w.replace(/e$/, "");
}

export function searchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9#]+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

function hits(terms: string[], text: string): boolean {
  const hay = text
    .toLowerCase()
    .split(/[^a-z0-9#]+/)
    .map(stem);
  return terms.some((t) => hay.some((h) => h === t || (t.length >= 4 && h.startsWith(t))));
}

/**
 * Lines whose name or cost code/type contain any search term (stemmed); "concrete/foundation"
 * matches either word. Group names are only a fallback: a group called "Permit Coordination"
 * holds design work, so it must not turn "permit costs" into design costs when real permit
 * lines exist. Returns [] for an empty query.
 */
export function matchLines(tree: BudgetTree, lines: BudgetLine[], query: string): BudgetLine[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  const direct = lines.filter((l) =>
    hits(terms, [l.name, l.costCode ?? "", l.costType ?? ""].join(" ")),
  );
  if (direct.length) return direct;
  return lines.filter((l) => hits(terms, groupPath(tree, l.groupId).join(" ")));
}

// ---------------------------------------------------------------------------
// Costing summaries
// ---------------------------------------------------------------------------

export type CostingTotals = {
  budgetedCost: number;
  contractPrice: number;
  committedCost: number;
  unpaidBills: number;
  paidBills: number;
  timeCost: number;
  /** Time cost + unpaid bills + paid bills (matches JobTread's job actualCost). */
  actualCost: number;
  signed: boolean;
};

export function costingTotals(lines: BudgetLine[]): CostingTotals {
  const t: CostingTotals = {
    budgetedCost: 0,
    contractPrice: 0,
    committedCost: 0,
    unpaidBills: 0,
    paidBills: 0,
    timeCost: 0,
    actualCost: 0,
    signed: false,
  };
  for (const l of lines) {
    const c = l.costing;
    if (!c) continue;
    if (c.budgetedCost != null || c.contractPrice != null) t.signed = true;
    t.budgetedCost += c.budgetedCost ?? 0;
    t.contractPrice += c.contractPrice ?? 0;
    t.committedCost += c.committedCost ?? 0;
    t.unpaidBills += c.unpaidBills ?? 0;
    t.paidBills += c.paidBills ?? 0;
    t.timeCost += c.timeCost ?? 0;
    t.actualCost += (c.timeCost ?? 0) + (c.unpaidBills ?? 0) + (c.paidBills ?? 0);
  }
  for (const k of Object.keys(t) as (keyof CostingTotals)[])
    if (typeof t[k] === "number") (t as Record<string, unknown>)[k] = round2(t[k] as number);
  return t;
}

// ---------------------------------------------------------------------------
// What-if: raise (or lower) the cost of matching lines by a percentage
// ---------------------------------------------------------------------------

export type Scenario = {
  price: number;
  matchedCostBefore: number;
  costIncrease: number;
  costBefore: number;
  costAfter: number;
  profitBefore: number;
  profitAfter: number;
  marginBefore: number | null;
  marginAfter: number | null;
  marginChangePoints: number | null;
};

export type WhatIfResult = {
  matchedLines: number;
  /** Budget page: estimate price vs estimated cost. */
  estimate: Scenario;
  /** Signed jobs: contract price vs budgeted cost (approved customer orders). */
  signed: Scenario | null;
};

function scenario(
  price: number,
  costBefore: number,
  matchedCost: number,
  factor: number,
): Scenario {
  const costIncrease = matchedCost * factor;
  const costAfter = costBefore + costIncrease;
  const mb = margin(price, costBefore);
  const ma = margin(price, costAfter);
  return {
    price: round2(price),
    matchedCostBefore: round2(matchedCost),
    costIncrease: round2(costIncrease),
    costBefore: round2(costBefore),
    costAfter: round2(costAfter),
    profitBefore: round2(price - costBefore),
    profitAfter: round2(price - costAfter),
    marginBefore: mb,
    marginAfter: ma,
    marginChangePoints: mb != null && ma != null ? Math.round((ma - mb) * 10000) / 100 : null,
  };
}

/**
 * The customer's price doesn't change (fixed-price contract); only cost moves. Always runs on
 * the Budget page estimate; on a signed job also on contract price vs budgeted cost.
 */
export function whatIf(input: {
  inScope: BudgetLine[];
  matched: BudgetLine[];
  percent: number;
  /**
   * Estimate totals from treeTotals (minimum of the range) so required-but-unselected options
   * count the way the Budget page counts them.
   */
  estimate?: { price: number; cost: number };
}): WhatIfResult {
  const factor = input.percent / 100;
  const sum = (list: BudgetLine[], f: (l: BudgetLine) => number | null | undefined) =>
    list.reduce((s, l) => s + (f(l) ?? 0), 0);
  const estimate = scenario(
    input.estimate?.price ?? sum(input.inScope, (l) => l.price),
    input.estimate?.cost ?? sum(input.inScope, (l) => l.cost),
    sum(input.matched, (l) => l.cost),
    factor,
  );
  const c = costingTotals(input.inScope);
  return {
    matchedLines: input.matched.length,
    estimate,
    signed: c.signed
      ? scenario(
          c.contractPrice,
          c.budgetedCost,
          sum(input.matched, (l) => l.costing?.budgetedCost),
          factor,
        )
      : null,
  };
}
