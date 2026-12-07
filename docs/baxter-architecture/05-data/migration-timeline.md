# Migration timeline — how Baxter grew

Repository started 2026-07-23 as "Acton Property Research". Each phase below is a group of migrations in `supabase/migrations/`.

```mermaid
timeline
  title Baxter growth by migration
  001–005 : Property Research core : job queue, branding, roles
  006–021 : Knowledge base & Baxter chat : Google Drive sync, Slack, pgvector, GoHighLevel
  022–043 : Process Rulebook & monitoring : PEM NEAT : departments & roles : Project Setup : governance
  044–066 : Field tools : Receipts, Site Inspections, Inventory, Tours, Surveys, schema ERD
  067–070 : AI Workforce (agents) : JobTread cache + Reports (Dexter)
  071–082 : Sam Operations, BambooHR : report groups, Global Search : Sync Manager, metrics, rule sets : HR lifecycle
  083–088 : Field mappings, financial reporting : Configurator : Sam package kit : cost-item documents
```

| #            | Name / what it added                                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 001          | Initial schema: `profiles` (admin/salesperson), Property Research `reports` + children, jurisdiction connectors; `is_admin`, `handle_new_user` |
| 002          | ATTOM/RentCast IDs, FIPS, diagnostics on reports                                                                                               |
| 003          | `branding_settings`, `provider_call_logs`, **`report_jobs` queue**, `slack_user_mappings`                                                      |
| 004          | `branding-assets` bucket                                                                                                                       |
| 005          | `new_user` self-signup role + escalation guard; map metadata                                                                                   |
| 006          | **Knowledge base** (`knowledge_entries`, revisions, sources)                                                                                   |
| 007          | **Baxter conversations** & messages                                                                                                            |
| 008–009      | Google sync folders, Slack event dedupe/receipts                                                                                               |
| 010          | Message feedback                                                                                                                               |
| 011          | Google Drive Knowledge Manager                                                                                                                 |
| 012          | Knowledge uploads + bucket                                                                                                                     |
| 013          | Google OAuth connections                                                                                                                       |
| 014          | `admin_set_profile_role`; super-admin bootstrap                                                                                                |
| 015          | Citation snapshots                                                                                                                             |
| 016–017      | `knowledge_units`; **pgvector** embeddings; eval cases/runs                                                                                    |
| 018–019      | Indexes; Slack profile caches                                                                                                                  |
| 020–021      | **GoHighLevel** connector + pending actions                                                                                                    |
| 022          | **Process Rulebook**                                                                                                                           |
| 023–024      | Baxter monitoring                                                                                                                              |
| 025          | **PEM NEAT**                                                                                                                                   |
| 026          | Departments; roles become new_user/user/admin/super_admin                                                                                      |
| 027–028      | PEM NEAT soft delete, stages, job type                                                                                                         |
| 029–030      | Slack Search OAuth                                                                                                                             |
| 031–032, 039 | **New Project Setup** (+ Slack fields, lease)                                                                                                  |
| 033–035      | Slack-reaction feedback; profile department text                                                                                               |
| 036          | Monitoring sweep interval                                                                                                                      |
| 037          | Employees can draft knowledge                                                                                                                  |
| 038, 043     | **Governance** versioning; PEM NEAT grading surface                                                                                            |
| 040          | Drive ingest job                                                                                                                               |
| 041          | `jurisdiction_rules`                                                                                                                           |
| 042          | PEM NEAT prospect names                                                                                                                        |
| 044–045, 066 | **Receipt Log**, `expense_jobs`                                                                                                                |
| 046–057, 085 | **Site Inspections** (templates, records, media pipeline, AI, PDF, Street View)                                                                |
| 058–059      | **Inventory** + PDF order import; `is_app_access()`                                                                                            |
| 060–063      | **Tours**                                                                                                                                      |
| 064          | `admin_schema_erd()` (live ERD)                                                                                                                |
| 065          | **Surveys**                                                                                                                                    |
| 067          | **AI Workforce** — 17 `ai_*` tables, agent buckets                                                                                             |
| 068          | **JobTread cache + Reports** (`jt_*`, `bi_*`)                                                                                                  |
| 069          | Office animation settings                                                                                                                      |
| 070          | Dexter: documents, sessions, attachments, rule sets, commissions                                                                               |
| 071          | **Sam Operations** (22 `ops_*` tables)                                                                                                         |
| 072          | **BambooHR**                                                                                                                                   |
| 073          | Report groups                                                                                                                                  |
| 074          | **Global Search**                                                                                                                              |
| 075          | JobTread **Sync Manager** + 9 cache entities                                                                                                   |
| 076–080      | Business fields, cost groups, related fields, **Metric Library**, field catalog                                                                |
| 081          | Rule-set lifecycle                                                                                                                             |
| 082          | **HR lifecycle**                                                                                                                               |
| 083          | `jt_field_mappings`                                                                                                                            |
| 084          | **Financial reporting** (PP#, snapshots, alerts)                                                                                               |
| 086          | **Configurator**                                                                                                                               |
| 087          | **Sam package kit** & QA                                                                                                                       |
| 088          | Cost-item document links                                                                                                                       |

Migrations that docs mark as not yet applied to production: see [../07-status-and-risks/pending-migrations.md](../07-status-and-risks/pending-migrations.md).
