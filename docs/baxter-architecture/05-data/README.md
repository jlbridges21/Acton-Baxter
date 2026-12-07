# Data — the Supabase database

One Postgres database holds everything: ~210 tables across ~20 domains, created by 88 hand-applied migrations (`supabase/migrations/001…088`). Extensions: `pgcrypto`, `pgvector` (1536-dim embeddings), `pg_trgm` (fuzzy search).

> **Want to explore visually?** Sign in as admin and open **`/admin/schema`** — a live, interactive ERD generated from the real database, filterable by tool.

## Domain map

```mermaid
flowchart TB
  P[("profiles<br/>departments")]:::hub
  subgraph Sales["Sales & property"]
    R["reports + 7 child tables<br/>(property research)"]
    PEM["pem_neats<br/>pem_neat_generations"]
    CFG["configurator_*"]
    GHL["ghl_* (CRM cache, actions, audit)"]
  end
  subgraph Know["Knowledge & Baxter AI"]
    KE["knowledge_entries · units (vectors)"]
    BC["baxter_conversations · messages ·<br/>sources · feedback · evals"]
    GOV["governance_* · rulebook / process_* ·<br/>monitoring_*"]
    GG["google_* (Drive sync)"]
    SL["slack_*"]
    GS["global_search_*"]
  end
  subgraph AIW["AI workforce"]
    AI["ai_agents · config_versions · access_policies ·<br/>tasks · approvals · audit · knowledge"]
    OPS["ops_* (Sam: workflows, HR records,<br/>lifecycle, kit, QA)"]
    BHR["bamboohr_*"]
  end
  subgraph Rep["Reporting (Dexter)"]
    JT["jt_* (JobTread cache)"]
    BI["bi_* (reports, metrics, rules,<br/>financial, snapshots, alerts)"]
  end
  subgraph Field["Field & ops tools"]
    EJ["expense_jobs (project list)"]
    RC["receipts"]
    INV["inventory_*"]
    INS["inspection_templates_* · site_inspection_*"]
    TR["tours · scenes · hotspots"]
    SV["surveys_*"]
    PS["project_setup_*"]
  end
  Q[("report_jobs<br/>job queue")]:::hub
  P --- Sales & Know & AIW & Rep & Field
  EJ --> RC & INV & INS
  JT --> BI
  AI --> OPS
  Q -.- Sales & Know & AIW & Rep & Field
  classDef hub fill:#0b1f3a,color:#fff,stroke:#f5c518
```

## Files in this folder

- [tables-by-domain.md](tables-by-domain.md) — every table grouped, with purpose and key relationships
- [migration-timeline.md](migration-timeline.md) — how the system grew, migration by migration
- [storage-buckets.md](storage-buckets.md) — file storage
- [database-conventions.md](database-conventions.md) — RLS, helper functions, triggers, vectors, search

## Supabase clients

| Client               | File                             | Use                                                                  |
| -------------------- | -------------------------------- | -------------------------------------------------------------------- |
| Browser (anon key)   | `src/lib/supabase/client.ts`     | Singleton (avoids TUS upload JWT races)                              |
| Server (SSR cookies) | `src/lib/supabase/server.ts`     | Pages & routes acting as the user                                    |
| Middleware           | `src/lib/supabase/middleware.ts` | Session refresh                                                      |
| Service role         | `src/lib/supabase/admin.ts`      | Server-only; bypasses RLS; required for tables from migration 068 on |
