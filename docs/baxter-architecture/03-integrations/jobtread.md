# JobTread — project, budget and cost data (read-only)

JobTread is the construction-management system of record (jobs, budgets, cost items, invoices, bills, time entries). Baxter **never writes** to it: `assertReadOnlyQuery` in `src/lib/jobtread/client.ts` rejects mutation-style queries.

```mermaid
flowchart LR
  JT["JobTread Pave API<br/>POST api.jobtread.com/pave<br/>(JOBTREAD_GRANT_KEY)"]
  subgraph Sync["Sync Manager (cron-driven)"]
    S1["jobtread_sync job<br/>daily + per-dataset schedules"]
  end
  CACHE[("jt_* cache tables<br/>jobs · cost_items · cost_groups · documents<br/>payments · tasks · time_entries · contacts …")]
  SEM[("jt_semantic_fields<br/>jt_field_mappings<br/>business field catalog")]
  ENG["Reporting engine<br/>src/lib/reports/compute.ts"]
  BI[("bi_* tables<br/>reports · metrics · groups · rules<br/>snapshots · alerts")]
  DEX["Dexter (agent)"]
  LIVE["Live job tools<br/>src/lib/jobtread/job-live.ts"]
  UI["/reports UI"]
  JT --> S1 --> CACHE --> ENG
  SEM --> ENG
  ENG <--> BI
  UI --> ENG
  DEX --> ENG
  DEX --> LIVE --> JT
```

## Two ways data is read

1. **Nightly / scheduled cache** — the Sync Manager copies JobTread entities into `jt_*` tables (settings in `jt_sync_settings`, per-entity runs in `jt_sync_entity_runs`). Reports and most of Dexter's tools read the cache, so they're fast and don't hit JobTread limits.
2. **Live** — for "what is the budget / margin / unpaid bills on job X right now?", Dexter's `jobtread_*` tools go straight to the API (`job-live.ts`, `budget-math.ts`, `job-bills.ts`, `workload.ts`).

## What's in the cache

Jobs (with custom fields), custom-field definitions + history, catalog models, cost items + cost groups, documents (estimates/invoices/bills), payments, tasks, accounts, contacts, users, daily logs, files, time entries.

## Semantic layer

JobTread custom fields are mapped to business names (e.g. "contract value", "PM", "PP#") in `jt_semantic_fields` / `jt_field_mappings`, with a reviewed **Field Catalog** (`/reports/settings/fields`). Value mappings live in `bi_value_mappings`.

## Commission & business rules live in Baxter, not JobTread

`bi_rule_sets`, `bi_commission_rates`, `bi_project_assignments` (rule-set lifecycle in migration 081).

## Config

`JOBTREAD_GRANT_KEY`, `JOBTREAD_ORGANIZATION_ID`, `JOBTREAD_SYNC_ENABLED`, `JOBTREAD_DAILY_SYNC`, `JOBTREAD_E2E_FIXTURE` (tests). **These are missing from `.env.example`.**

See [../02-tools-and-modules/reports-and-dexter.md](../02-tools-and-modules/reports-and-dexter.md) and [../01-ai-assistants/dexter.md](../01-ai-assistants/dexter.md). Deep docs: `docs/jobtread-reporting/`.
