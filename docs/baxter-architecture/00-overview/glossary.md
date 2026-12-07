# Glossary

| Term                               | Meaning                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Baxter**                         | Both the whole app and the orchestrator AI ("AI CEO") employees chat with                           |
| **Sam**                            | AI HR, Administration & Legal Operations Coordinator agent                                          |
| **Dexter**                         | AI Reporting & Data Analytics Specialist agent                                                      |
| **ADU**                            | Accessory Dwelling Unit — Acton's product (detached units, garage conversions)                      |
| **PEM**                            | Partnership Evaluation Meeting — the sales meeting with a prospective customer                      |
| **PEM NEAT**                       | Notes · Email · Assessment · Transcript generated from a PEM transcript                             |
| **Feasibility Package**            | Paid early-stage deliverable; signing it in GHL triggers New Project Setup                          |
| **Master Project Log**             | Google Sheet listing every project (number, status Open/Closed); synced into `expense_jobs`         |
| **Project number**                 | e.g. `L01-26017`, assigned by Project Setup                                                         |
| **PP#**                            | Progress-payment / milestone number used in financial reporting                                     |
| **GHL**                            | GoHighLevel (LeadConnector) — the CRM                                                               |
| **JobTread** / **Pave**            | Construction-management system / its query API                                                      |
| **BuilderTrend**                   | Previous project-management tool; PEM NEAT still produces handoff fields; no API integration        |
| **BambooHR**                       | HR information system                                                                               |
| **Knowledge entry / unit**         | An approved document / an indexed chunk of it                                                       |
| **Evidence registry**              | Ordered live sources Baxter checks (PEM aggregates, project log, GHL, PEM NEATs, rulebook, dossier) |
| **Governance**                     | Versioned, approved text that forms Baxter's system prompt                                          |
| **Process Rulebook**               | Versioned company process: stages, steps, RACI, data requirements                                   |
| **Process monitoring**             | Sweeps that compare GHL stages to the Rulebook (UI hidden)                                          |
| **Capability registry**            | List of what Baxter can do, switched by live connector health                                       |
| **Delegation**                     | Baxter handing a request to Sam or Dexter                                                           |
| **Ops action**                     | A Sam-proposed real-world action (email, DocuSign, BambooHR write…) that needs CEO/COO approval     |
| **Approval request**               | A draft/review item in `ai_approval_requests` (approving triggers nothing external)                 |
| **Autonomy rule**                  | Revocable pre-approval for a class of ops actions                                                   |
| **Lifecycle case**                 | A pre-boarding / onboarding / offboarding workflow instance for one person                          |
| **Package kit / QA flags**         | Sam's HR document register and BLOCK/WARN/ASK checks                                                |
| **Sync Manager**                   | Scheduler that copies JobTread entities into `jt_*` cache tables                                    |
| **Semantic field / Field Catalog** | Business-named mapping of JobTread custom fields                                                    |
| **Metric Library**                 | Versioned calculated metrics for reports                                                            |
| **Rule set**                       | Commission / business rules stored in Baxter (`bi_rule_sets`)                                       |
| **Snapshot**                       | Immutable weekly copy of financial figures for week-over-week comparison                            |
| **`report_jobs`**                  | The one durable job queue (name predates its general use)                                           |
| **`after()`**                      | Next.js API to run work after the response is sent                                                  |
| **Service role**                   | Supabase key that bypasses RLS; server-only                                                         |
| **RLS**                            | Row-level security (Postgres)                                                                       |
| **PWA**                            | Installable web app (Site Inspections, Receipts)                                                    |
| **Mock mode**                      | `ENABLE_MOCK_RESEARCH` — fake provider data for dev/tests                                           |
