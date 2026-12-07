# Reports — JobTread reporting engine (with Dexter)

**Business purpose:** self-serve reporting on JobTread data — job pipeline, budgets vs actuals, margins, commissions, invoices/payments, PM completeness, weekly comparisons — built by asking Dexter in plain English.

```mermaid
flowchart TB
  JT["JobTread"] -->|"jobtread_sync job<br/>(Sync Manager)"| CACHE[("jt_* cache")]
  CACHE --> SEM["Semantic layer<br/>field catalog · mappings · value mappings · related fields"]
  SEM --> ENG["compute.ts<br/>deterministic engine"]
  RULES[("bi_rule_sets · commission rates ·<br/>project assignments")] --> ENG
  MET[("bi_metrics<br/>Metric Library")] --> ENG
  DEF[("bi_reports + revisions<br/>JSON definitions")] --> ENG
  ENG --> UI["/reports/[id]<br/>Recharts · TanStack Table · drill-downs"]
  DEX["Dexter"] -->|"writes/edits definitions"| DEF
  UI -->|"chat panel"| DEX
  ENG --> SNAP["Weekly snapshots (immutable)<br/>bi_snapshots"]
  SNAP --> ALR["Alerts<br/>bi_alert_rules → events → deliveries"]
```

## Pages

| Route                                                                                  | What                                                                                         |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `/reports`                                                                             | Reports home with groups, pins, suggestions                                                  |
| `/reports/new`                                                                         | "Create with Dexter"                                                                         |
| `/reports/[reportId]`                                                                  | Report view + Dexter chat, CSV export per widget                                             |
| `/reports/catalog`                                                                     | Data Catalog (what fields exist)                                                             |
| `/reports/metrics`                                                                     | Metric Library (versioned calculated metrics)                                                |
| `/reports/settings` (+ `cost-items`, `fields`, `financial`, `health`, `relationships`) | Reports admins: sync, field catalog review, financial settings, health, report relationships |

APIs: `/api/reports/*` (44, incl. ~15 under `admin/`).

## Tables

`jt_*` (cache) — migrations 068, 070, 075, 077, 080, 083, 088.
`bi_*` (reporting) — reports, revisions, shares, views, pins, chat messages, executions, sessions, attachments, groups & items, suggestion states, user prefs, value mappings, related fields, metrics & versions, relationships, saved views, rule sets & bindings & operations, financial settings, PP# config/links, snapshots, alert rules/events/deliveries/audit — migrations 068–084.

## Access

Reports pages need Reports access (`loadReportsPageContext`); settings pages need Reports admin. Dexter's tools check `financial_data` / `customer_data` / `business_rules` access levels.

## Known limits (from `docs/jobtread-reporting/limitations-and-roadmap.md`)

No design hours; only 2 of 77 model budgets imported; some business terms not yet mapped; tables cap at 1,000 rows; commissions are projected, not realized; no tiered commission rates. Payments sync is off by default; financial reporting depends on migration 084.

See [../01-ai-assistants/dexter.md](../01-ai-assistants/dexter.md), [../03-integrations/jobtread.md](../03-integrations/jobtread.md). Deep docs: `docs/jobtread-reporting/`, `docs/report-limitations.md`.
