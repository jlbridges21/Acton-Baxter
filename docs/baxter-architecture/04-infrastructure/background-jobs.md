# Background jobs — the durable queue

Everything slow (AI generation, syncs, exports, Slack replies) runs as a row in **one table**, `report_jobs`. Work is usually started immediately with Next's `after()`; the cron is the safety net that picks up anything left behind.

```mermaid
flowchart LR
  subgraph Producers
    W["Web action<br/>(e.g. run PEM NEAT)"]
    S["Slack event / command"]
    SCH["Cron schedulers<br/>maybe-enqueue steps"]
  end
  Q[("report_jobs<br/>queued → running → complete | failed")]
  W --> Q
  S --> Q
  SCH --> Q
  W -. "after(): claimJobById → processJob" .-> P["processJob()"]
  S -. "after()" .-> P
  CRON["Vercel cron */2 min<br/>/api/internal/process-jobs<br/>Bearer CRON_SECRET · maxDuration 800s"] --> SCH
  CRON --> PQ["processQueuedJobs(limit 10)"]
  Q --> PQ --> P
  P --> H["Handler per job_type"]
```

## Each cron tick

1. **Maybe-enqueue** (each with its own "is it due?" check): scheduled Google Drive sync · process monitoring sweep · Street View backfill · JobTread sync (+ daily per-dataset) · Sam Operations sweep (~15 min) · Global Search index refresh · weekly financial snapshots & alerts.
2. `processQueuedJobs({ limit: 10 })`.

Claiming is optimistic (`update … where status='queued'`, sets `locked_at`, increments `attempts`, respects `available_at`). Stale running jobs are reclaimed. `JobDeferredError` re-queues. In mock/test mode there's an in-memory queue.

## Job types (18) — `src/lib/jobs/types.ts`

| Job type                               | Module            | What it does                                 |
| -------------------------------------- | ----------------- | -------------------------------------------- |
| `property_research`                    | Property Research | Run provider lookups + narrative             |
| `slack_completion_notification`        | Property Research | Post "report ready" to Slack                 |
| `slack_baxter_reply`                   | Baxter            | Answer a Slack message                       |
| `google_knowledge_sync`                | Knowledge         | Sync Drive sources                           |
| `knowledge_drive_ingest`               | Knowledge         | Employee one-time Drive import               |
| `baxter_monitor_sweep`                 | Monitoring        | Compare GHL to Rulebook                      |
| `baxter_alert_delivery`                | Monitoring        | Deliver findings                             |
| `slack_monitoring_reaction`            | Monitoring        | Handle reactions on findings                 |
| `pem_neat_generate`                    | PEM NEAT          | Multi-stage generation                       |
| `project_setup`                        | Project Setup     | Execute setup steps                          |
| `expense_jobs_sync`                    | Receipts          | Refresh project list from Master Project Log |
| `site_inspection_ai`                   | Inspections       | Transcribe + summarize                       |
| `site_inspection_pdf_export`           | Inspections       | Render PDF                                   |
| `site_inspection_street_view_backfill` | Inspections       | Cover photos                                 |
| `inventory_order_import`               | Inventory         | Parse supplier order PDF                     |
| `ai_agent_task`                        | AI Workforce      | Long-running Sam/Dexter work                 |
| `jobtread_sync`                        | Reports           | Sync JobTread into `jt_*`                    |
| `sam_operations_sweep`                 | Sam Ops           | Reminders, due workflow steps                |

Code: `src/lib/jobs/` (`queue.ts`, `process.ts`, `cron-auth.ts`, `types.ts`); route `src/app/api/internal/process-jobs/route.ts`.

**Caveat:** on Vercel's Hobby plan the cron may only run daily (`docs/production-checklist.md`).
