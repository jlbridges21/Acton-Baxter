# Database conventions — RLS, functions, triggers, search

## Row-level security

| Era                   | Pattern                                                                                                                                                                                                                                                                                   |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 001–066               | Real per-role policies (~310). Team reads, admins write, queue-processed data written via service role. Shared team records (inspections, inventory, tours) gated by `is_app_access()`. Employees can create/read their own knowledge drafts (037). Surveys revoke all anon access (065). |
| 067                   | 17 `ai_*` tables with RLS, only 6 policies                                                                                                                                                                                                                                                |
| **068+** (except 086) | **RLS enabled, no policies** — only service-role server code can read/write. Authorization happens in the API route.                                                                                                                                                                      |

## Helper functions

| Function                             | Purpose                                                |
| ------------------------------------ | ------------------------------------------------------ |
| `is_admin()` [001, 026]              | admin or super_admin (used ~106×)                      |
| `is_app_access()` [058]              | user, admin or super_admin                             |
| `handle_new_user`                    | Trigger on `auth.users` insert → creates profile       |
| `prevent_profile_role_escalation`    | Trigger blocking self-promotion                        |
| `admin_set_profile_role(uuid, text)` | Only super-admin / service role can grant admin        |
| `set_updated_at()`                   | `<table>_set_updated_at` trigger on nearly every table |

## RPCs

| RPC                                                  | Migration | Use                                        |
| ---------------------------------------------------- | --------- | ------------------------------------------ |
| `match_knowledge_units(vector(1536), count, filter)` | 017       | Baxter semantic search                     |
| `match_ai_knowledge_chunks`                          | 067       | Agent knowledge search (service role only) |
| `publish_ai_agent_config`                            | 067       | Atomic agent config publish                |
| `admin_schema_erd()`                                 | 064       | Live ERD                                   |
| `global_search_query(...)`                           | 074       | ⌘K search                                  |

## Guard triggers

`ai_agents_prevent_reporting_cycle` (067); `bi_commission_rates_reject_overlap`, `bi_report_rule_bindings_guard`, `bi_rule_sets_guard_archive` (081); `bi_snapshots_immutable` (084).

## Vectors and search

- pgvector 1536-dim: `knowledge_units.embedding` (ivfflat cosine), `ai_knowledge_chunks.embedding`.
- Full-text (`english`): `reports` addresses, `knowledge_entries`, `ai_knowledge_chunks`.
- Global search: `global_search_index.fts` (`simple` config, `websearch_to_tsquery`) + pg_trgm on title/address.

## Queue `job_type` constraint

The `report_jobs.job_type` CHECK has been widened 14 times. Adding a job type = new migration that re-creates the constraint + entry in `src/lib/jobs/types.ts`.
