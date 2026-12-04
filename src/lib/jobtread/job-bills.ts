/**
 * Vendor bill / purchase order status for a job (pure).
 *
 * JobTread ↔ QuickBooks keeps bill status in sync. Verified against Acton's data: every
 * "approved" bill with an amount is fully paid (balance 0) and every "pending" bill carries
 * its full balance. JobTread's Budget page uses the same split (paid = approved,
 * payable = pending; drafts aren't counted).
 */

import { searchTerms, stem } from "./budget-math";

export type VendorDoc = {
  id: string;
  type: "vendorBill" | "vendorOrder";
  number: string | null;
  name: string | null;
  status: string;
  vendor: string | null;
  cost: number | null;
  amountPaid: number | null;
  balance: number | null;
  issueDate: string | null;
  dueDate: string | null;
  lines: { name: string; costCode: string | null; cost: number | null }[];
};

export type PaymentState =
  "paid" | "partially_paid" | "unpaid" | "draft_bill" | "purchase_order" | "other";

export function paymentState(doc: VendorDoc): PaymentState {
  if (doc.type === "vendorOrder") return "purchase_order";
  const paid = doc.amountPaid ?? 0;
  const balance = doc.balance ?? 0;
  if (doc.status === "draft") return "draft_bill";
  if (paid > 0 && balance > 0.005) return "partially_paid";
  if (doc.status === "approved") return "paid";
  if (doc.status === "pending") return "unpaid";
  return "other";
}

export const PAYMENT_STATE_LABEL: Record<PaymentState, string> = {
  paid: "Paid",
  partially_paid: "Partially paid",
  unpaid: "Not paid yet (bill is pending payment)",
  draft_bill: "Draft bill — not yet entered for payment",
  purchase_order: "Purchase order only — no bill yet",
  other: "Unknown status",
};

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9#&]+/)
    .filter(Boolean)
    .map(stem);
}

/** Documents whose vendor, name, number, or line items/cost codes match the search. */
export function matchVendorDocs(docs: VendorDoc[], query: string | undefined): VendorDoc[] {
  if (!query?.trim()) return docs;
  const terms = searchTerms(query);
  if (!terms.length) return docs;
  return docs.filter((d) => {
    const hay = words(
      [
        d.vendor ?? "",
        d.name ?? "",
        d.number ? `#${d.number} ${d.number}` : "",
        ...d.lines.map((l) => `${l.name} ${l.costCode ?? ""}`),
      ].join(" "),
    );
    return terms.some((t) => hay.some((h) => h === t || (t.length >= 4 && h.startsWith(t))));
  });
}

/**
 * With a search, each document also says which of its lines matched and their amount, and
 * whether it is a mixed document (e.g. a cost-migration bill that only partly covers concrete).
 */
function matchDetail(d: VendorDoc, search: string | undefined) {
  if (!search?.trim()) return {};
  const terms = searchTerms(search);
  const vendorHit = terms.some((t) =>
    words(d.vendor ?? "").some((h) => h === t || (t.length >= 4 && h.startsWith(t))),
  );
  const lines = d.lines.filter((l) =>
    terms.some((t) =>
      words(`${l.name} ${l.costCode ?? ""}`).some(
        (h) => h === t || (t.length >= 4 && h.startsWith(t)),
      ),
    ),
  );
  if (vendorHit || !lines.length) return { matchedBy: vendorHit ? "vendor" : "document" };
  return {
    matchedBy: "line items",
    matchedItems: lines.slice(0, 8).map((l) => l.name),
    matchedAmount: Math.round(lines.reduce((s, l) => s + (l.cost ?? 0), 0) * 100) / 100,
    mixedDocument: lines.length < d.lines.length,
  };
}

export function summarizeVendorDocs(docs: VendorDoc[], search?: string) {
  const bills = docs.filter((d) => d.type === "vendorBill");
  const orders = docs.filter((d) => d.type === "vendorOrder");
  const sum = (list: VendorDoc[], f: (d: VendorDoc) => number | null) =>
    Math.round(list.reduce((s, d) => s + (f(d) ?? 0), 0) * 100) / 100;
  return {
    bills: bills.map((d) => ({
      number: d.number,
      vendor: d.vendor,
      amount: d.cost,
      state: paymentState(d),
      status: PAYMENT_STATE_LABEL[paymentState(d)],
      amountPaid: d.amountPaid,
      balance: d.balance,
      issueDate: d.issueDate,
      dueDate: d.dueDate,
      items: d.lines.slice(0, 5).map((l) => l.name),
      ...matchDetail(d, search),
    })),
    purchaseOrders: orders.map((d) => ({
      number: d.number,
      vendor: d.vendor,
      amount: d.cost,
      status: d.status,
      issueDate: d.issueDate,
      items: d.lines.slice(0, 5).map((l) => l.name),
      ...matchDetail(d, search),
    })),
    totals: {
      billed: sum(
        bills.filter((d) => d.status !== "draft"),
        (d) => d.cost,
      ),
      paid: sum(
        bills.filter((d) => paymentState(d) === "paid" || paymentState(d) === "partially_paid"),
        (d) => (paymentState(d) === "paid" ? d.cost : d.amountPaid),
      ),
      unpaid: sum(
        bills.filter((d) => paymentState(d) === "unpaid" || paymentState(d) === "partially_paid"),
        (d) => (paymentState(d) === "unpaid" ? d.cost : d.balance),
      ),
      draftBills: bills.filter((d) => d.status === "draft").length,
      purchaseOrdersCommitted: sum(
        orders.filter((d) => d.status === "pending" || d.status === "approved"),
        (d) => d.cost,
      ),
    },
  };
}
