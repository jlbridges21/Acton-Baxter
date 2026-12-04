import { describe, expect, it } from "vitest";
import fixture from "../fixtures/jobtread-budget/acton-internal.json";
import {
  buildBudgetTree,
  costingTotals,
  lineIsInScope,
  margin,
  matchLines,
  treeTotals,
  whatIf,
  type BudgetGroup,
  type BudgetLine,
} from "@/lib/jobtread/budget-math";

// Acton Internal (JobTread test job 22Pft39x6uXY), budget structure captured 2026-12-04.
// Expected values are what JobTread's Budget page showed for that job on the same day.
const groups = fixture.groups as BudgetGroup[];
const items = fixture.items as BudgetLine[];

describe("budget totals match JobTread's Budget page (Acton Internal)", () => {
  const tree = buildBudgetTree(groups, items);
  const t = treeTotals(tree);

  it("reproduces the price, cost, and profit ranges", () => {
    expect(t.price).toEqual({ min: 514972.17, max: 538935.97 });
    expect(t.cost).toEqual({ min: 368837.27, max: 385954.27 });
    expect(t.profit).toEqual({ min: 146134.9, max: 152981.7 });
  });

  it("computes margin as profit / price", () => {
    expect(margin(100, 75)).toBe(0.25);
    expect(margin(0, 10)).toBeNull();
  });

  it("excludes unselected options from scope but keeps base lines", () => {
    const inScope = items.filter((l) => lineIsInScope(tree, l));
    expect(inScope.length).toBeGreaterThan(0);
    expect(inScope.length).toBeLessThan(items.length);
    expect(inScope.some((l) => /Wood Framing/.test(l.name))).toBe(true);
  });

  it("finds permit lines by cost code and stem", () => {
    const hits = matchLines(tree, items, "permit costs");
    expect(hits.some((l) => l.costCode === "Permits")).toBe(true);
    expect(matchLines(tree, items, "framing").some((l) => /Framing/.test(l.name))).toBe(true);
    expect(matchLines(tree, items, "")).toEqual([]);
    // "Build Ready - Permit Coordination" is design work; real permit lines win over group names.
    expect(hits.every((l) => l.costCode === "Permits" || /permit/i.test(l.name))).toBe(true);
  });
});

describe("costing and what-if", () => {
  const line = (over: Partial<BudgetLine>): BudgetLine => ({
    id: Math.random().toString(36),
    name: "Line",
    groupId: null,
    cost: 0,
    price: 0,
    isSelected: false,
    costCode: null,
    costType: null,
    ...over,
  });
  const costing = (c: Partial<NonNullable<BudgetLine["costing"]>>) => ({
    budgetedCost: null,
    contractPrice: null,
    committedCost: null,
    unpaidBills: null,
    paidBills: null,
    timeCost: null,
    timeMinutes: null,
    hasFinalActualCost: false,
    ...c,
  });

  it("uses the estimate before signing", () => {
    const framing = line({ name: "Wood Framing", cost: 20000, price: 28000 });
    const other = line({ name: "Drywall", cost: 50000, price: 72000 });
    const r = whatIf({ inScope: [framing, other], matched: [framing], percent: 10 });
    expect(r.signed).toBeNull();
    expect(r.estimate).toMatchObject({
      price: 100000,
      costBefore: 70000,
      costAfter: 72000,
      marginBefore: 0.3,
      marginAfter: 0.28,
      marginChangePoints: -2,
    });
  });

  it("adds contract price vs budgeted cost once signed", () => {
    const framing = line({
      name: "Wood Framing",
      cost: 19000,
      price: 28000,
      costing: costing({ budgetedCost: 20000, contractPrice: 28000, committedCost: 22000 }),
    });
    const other = line({
      cost: 50000,
      price: 72000,
      costing: costing({
        budgetedCost: 50000,
        contractPrice: 72000,
        paidBills: 51000,
        timeCost: 500,
      }),
    });
    const totals = costingTotals([framing, other]);
    expect(totals).toMatchObject({
      signed: true,
      budgetedCost: 70000,
      committedCost: 22000,
      actualCost: 51500,
    });
    const r = whatIf({ inScope: [framing, other], matched: [framing], percent: 10 });
    expect(r.estimate).toMatchObject({ costBefore: 69000, costIncrease: 1900 });
    expect(r.signed).toMatchObject({
      price: 100000,
      costBefore: 70000,
      costIncrease: 2000,
      marginBefore: 0.3,
      marginAfter: 0.28,
    });
  });
});
