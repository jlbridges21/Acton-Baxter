# Receipt Log and Inventory

Both use `expense_jobs` — the project list synced from the **Master Project Log** Google Sheet (job `expense_jobs_sync`; admin refresh at `/admin/expense-jobs`) — as their project picker.

## Receipt Log

**Business purpose:** snap a receipt on a phone and attach it to a job. Installable PWA ("Baxter Receipts").

|        |                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------- |
| Routes | `/receipts` (log one), `/receipts/mine`, `/receipts/log` (admin: everything)                            |
| Code   | `src/lib/receipts/`                                                                                     |
| APIs   | `/api/receipts/*` (photos, AI extraction, duplicates, jobs list)                                        |
| Tables | `receipts` (amounts in cents; job **or** custom label), `expense_jobs`                                  |
| Bucket | `receipt-photos`                                                                                        |
| AI     | Vision extraction (vendor, total, date) with orientation correction (`extract.ts`); duplicate detection |
| Export | CSV from admin log                                                                                      |

## Inventory

**Business purpose:** track materials that were ordered and where they're stored.

|        |                                                                                                                                               |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Route  | `/inventory`; settings `/admin/inventory-settings` (statuses, storage locations)                                                              |
| Code   | `src/lib/inventory/`                                                                                                                          |
| APIs   | `/api/inventory/*` (CRUD, bulk actions, order import, order PDF)                                                                              |
| Tables | `inventory_orders`, `inventory_items`, `inventory_statuses`, `inventory_storage_states`                                                       |
| Bucket | `inventory-order-files`                                                                                                                       |
| Import | build.com / Ferguson order PDFs — text layer first, vision fallback as `inventory_order_import` job (`build-com-parse.ts`, `import-order.ts`) |
| Export | CSV; original order PDF download                                                                                                              |

```mermaid
flowchart LR
  MPL["Master Project Log<br/>(Google Sheet)"] -->|expense_jobs_sync| EJ[("expense_jobs")]
  EJ --> R["Receipt Log"]
  EJ --> INV["Inventory"]
  EJ --> INS["Site Inspections"]
  PDF["Supplier order PDF"] --> IMP["inventory_order_import"] --> INV
  PHOTO["Receipt photo"] --> VIS["Vision extraction"] --> R
```
