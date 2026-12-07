# Migrations that may not be applied to production

Baxter migrations are pasted into the Supabase SQL editor by hand, so the code can be ahead of the database. The docs below say these were **not applied** at the time they were written. **Check the production database before assuming either way** (e.g. look for the tables in `/admin/schema`).

| Migration               | Adds                         | Where it's flagged                                     | What breaks without it                                        |
| ----------------------- | ---------------------------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| 067 AI workforce        | `ai_*` tables, agent buckets | `docs/ai-workforce/README.md`                          | AI Workspace, Sam, Dexter delegation (orchestrator backs off) |
| 071 Sam Operations      | `ops_*` core                 | `docs/sam-operations/handover-checklist.md`            | Sam Operations Studio                                         |
| 072 BambooHR            | `bamboohr_*`                 | `docs/sam-operations/bamboohr.md`                      | Employees tab, Sam BambooHR tools                             |
| 074 Global Search       | `global_search_*`            | `docs/global-search/limitations.md`                    | Falls back to per-source search                               |
| 082 HR lifecycle        | lifecycle `ops_*`            | `docs/hr-lifecycle/README.md`                          | Lifecycle tab & sweep fail; reminders no-op                   |
| 083 Field mappings      | `jt_field_mappings`          | `docs/jobtread-reporting/mappings-formatting-drill.md` | Mapping/format/drill features                                 |
| 084 Financial reporting | `bi_pp_*`, snapshots, alerts | `docs/jobtread-reporting/financial-reporting.md`       | Financial tools; sync strips unknown columns                  |
| 086 Configurator        | `configurator_*`             | `docs/configurator/README.md`                          | "Configurator is not set up yet"                              |
| 087 Sam kit             | `ops_kit_*`, `ops_qa_*`      | `docs/sam-operations/package-and-qa.md`                | Package & QA tab, kit tools                                   |
| 088 Cost-item docs      | columns on `jt_cost_items`   | migration header                                       | Sync skips the new columns                                    |

Documented apply order for Sam: **071 → 072 → 082 → 087**.

Several migration headers (060, 063, 064, 065) warn: run by hand in the **Baxter** SQL editor — not via the Cursor Supabase connector, which points at a different project.
