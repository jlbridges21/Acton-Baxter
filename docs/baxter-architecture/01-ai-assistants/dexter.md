# Dexter — AI Reporting & Data Analytics Specialist

**What Dexter does:** builds and edits JobTread reports and dashboards, analyzes across many jobs, explains metrics, and answers live money questions about a single job (budget, margin, costs, unpaid bills, team hours). Sensitivity `internal`; answers are allowed in public Slack channels. **JobTread is read-only for Dexter.**

```mermaid
flowchart TB
  DEX["Dexter · claude-opus-5-5"]
  subgraph Cache["Reads the reporting cache (fast)"]
    R1["Core reports<br/>list_fields · preview · aggregate · list · get<br/>create / update (draft → saved version)"]
    R2["Intelligence<br/>data_catalog · capabilities · suggest · plan · attachment · rules"]
    R3["Groups (8 tools)<br/>create · update · assign · bulk_move · suggest…"]
    R4["Engine<br/>fields · catalog audit · calc check · metrics · relationships"]
    R5["Presentation<br/>field_mappings · format_column · drill · integrity_check"]
    R6["Financial<br/>readiness · invoices · project_financials ·<br/>week_compare · alerts · pm_completeness · pp_milestones"]
    R7["Data sync<br/>sources · overview · dataset · schedule · freshness"]
  end
  subgraph LiveT["Live JobTread (skips cache)"]
    J["jobtread_job_budget · job_costs · what_if ·<br/>vendor_bills · team_workload"]
  end
  subgraph AdminG["Admin-gated"]
    G["reports_sync_request · reports_sync_enable<br/>(admin confirms, else approval)"]
  end
  DEX --> R1 & R2 & R3 & R4 & R5 & R6 & R7
  DEX --> J
  DEX --> G
  R1 & R2 & R3 & R4 & R5 & R6 & R7 --> DB[("jt_* cache + bi_* reporting tables")]
  J --> JT["JobTread Pave API"]
```

## Tool groups

| Group        | File                                            | Notes                                                                                         |
| ------------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Core reports | `src/lib/agents/report-tools.ts`                | Create/update save report **versions** (`bi_report_revisions`)                                |
| Intelligence | `report-intel-tools.ts`                         | Planning sessions (`bi_report_sessions`), chat attachments, commission/business rules         |
| Groups       | `report-group-tools.ts`                         | Organize reports into groups on the Reports home                                              |
| Data sync    | `data-sync-tools.ts`                            | Freshness, dependencies; enabling a dataset is admin-gated                                    |
| Engine       | `report-engine-tools.ts`                        | Field catalog audit & repair, metric library, report relationships                            |
| Presentation | `report-presentation-tools.ts`                  | Column formatting, drill-downs, integrity checks                                              |
| Financial    | `financial-tools.ts`                            | Invoices, payments, PP# milestones, weekly snapshots, alerts                                  |
| Live job     | `job-tools.ts` → `src/lib/jobtread/job-live.ts` | Budget math, QuickBooks bill status as mirrored in JobTread, flags >40 h for 2 weeks in a row |

Every tool checks the caller's data access (`requireReportsAccess` — `financial_data`, `customer_data`, `business_rules`).

## How questions reach Dexter

Through Baxter's normal delegation — "margin", "bills", "timecards", "report", "dashboard"… There is no separate Slack bot for Dexter. In the web app, Dexter also powers **"Create with Dexter"** at `/reports/new` and the chat panel inside each report.

## Key principle

Dexter writes report **definitions** (JSON). Every number shown is computed deterministically by `src/lib/reports/compute.ts` — the model never invents figures.

See [../02-tools-and-modules/reports-and-dexter.md](../02-tools-and-modules/reports-and-dexter.md) and [../03-integrations/jobtread.md](../03-integrations/jobtread.md). Deep docs: `docs/jobtread-reporting/`.
