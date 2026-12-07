# Known gaps, risks and half-built pieces

Found during the December 2026 audit. Ordered roughly by impact.

## Architecture risks

| #   | Risk                                                                 | Why it matters                                                                                                                | Where                                                                   |
| --- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 1   | **OpenAI is a hard dependency** even when Baxter is set to Anthropic | Routing, embeddings, vision are OpenAI-only; missing `OPENAI_API_KEY` makes company questions return "insufficient knowledge" | `src/lib/baxter-ai/answer.ts` (~L1444), `knowledge-index/embeddings.ts` |
| 2   | **Embedding failure fails the whole question**                       | `embedText` is outside the try block in semantic search                                                                       | `searchSemanticKnowledge`                                               |
| 3   | **One encryption key for all OAuth tokens**                          | Rotating/removing `GHL_TOKEN_ENCRYPTION_KEY` breaks Google, GHL, Slack and BambooHR connections at once                       | `src/lib/security/secret-box.ts`                                        |
| 4   | **Retrieval loads the whole knowledge base per question**            | Latency and cost grow with content; multi-part questions repeat it                                                            | `listAllKnowledgeEntriesForRetrieval` etc.                              |
| 5   | **Rate limits & idempotency are in-memory**                          | Not shared across Vercel instances; public endpoints rely on them                                                             | `src/lib/rate-limit.ts`, `baxter-ai/idempotency.ts`                     |
| 6   | **No CI**                                                            | Nothing blocks a broken push to `main`                                                                                        | no `.github/workflows`                                                  |
| 7   | **Migrations are manual**                                            | Prod schema can drift from code; several are documented as not applied                                                        | [pending-migrations.md](pending-migrations.md)                          |
| 8   | **Tables from 068 on have RLS with no policies**                     | Safe by default, but every access check lives in API code                                                                     | migrations 068+                                                         |
| 9   | **`answer.ts` is a ~1,850-line monolith**                            | Many early returns, each building sources separately — hard to change safely                                                  | `src/lib/baxter-ai/answer.ts`                                           |
| 10  | `maxDelegationDepth` not enforced                                    | Config field exists; depth hard-coded to 1                                                                                    | `src/lib/agents/orchestrator.ts`                                        |
| 11  | Vercel Hobby plan cron may run only daily                            | Background jobs would stall                                                                                                   | `docs/production-checklist.md`                                          |

## Access / data-protection gaps

- PEM NEAT: every user can read every transcript.
- Site Inspections: any user can complete or delete any inspection; no media retention policy.
- `/ai/knowledge`: nav marks admin-only but the page only checks active user (verify).
- Sam is admin-only until HR staff are granted access — intended, but easy to forget.

## Half-built or flagged

- **Process Monitoring UI** hidden (`PROCESS_MONITORING_UI_ENABLED = false`); backend jobs still run.
- **Configurator** not live on `design.actonadu.com` (DNS not switched), GHL write-back off, Circular Pro fonts missing.
- **Financial reporting** depends on migration 084; payments sync off by default.
- **Reporting limits:** no design hours, 2 of 77 model budgets imported, some business terms unmapped, 1,000-row table cap, commissions projected only, no tiered rates.
- **Property Research** progress bar is a timer, not real progress; **mock mode on by default** outside production and not clearly labelled.
- **PEM NEAT** hard-fail validation declared but not wired.
- Agent tools `send_email` / `slack_post` are placeholders (unavailable).
- `/api/slack/oauth/callback` is a stub.
- Buildertrend and Domo connectors are "coming soon" only.
- Legacy onboarding (`/ai/onboarding`) superseded by Sam's lifecycle workflows.

## Documentation drift

- Root `README.md` lists migrations only up to 021 (there are 88).
- `.env.example` missing `JOBTREAD_*`, `REPORTS_ACTION_SECRET`, `BAMBOOHR_WRITES_ENABLED`; `MAPBOX_ACCESS_TOKEN` declared but unused; `.env.local` defines `INTERNAL_CRON_SECRET` twice.
- A dashboard card says Slack integrations are "not available yet" — they ship.
- Module docs list owners as "GAP — not named".
