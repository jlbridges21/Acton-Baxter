# Integrations — every outside system Baxter talks to

Baxter is the hub. It pulls data in from the company's operating systems (JobTread, GoHighLevel, Google, Slack, BambooHR), from public property/GIS sources, and calls LLM providers to reason over it. Very little is written back out, and every write path is gated.

```mermaid
flowchart LR
  subgraph People["People"]
    WEB["Web app users<br/>(acton-baxter.vercel.app)"]
    SLK["Slack users"]
    PUB["Public visitors<br/>(design.actonadu.com, /tour, /s)"]
  end

  subgraph Baxter["Baxter (Next.js on Vercel)"]
    APP["App + API routes"]
    Q["Job queue<br/>(report_jobs)"]
    AI["Baxter AI + agents<br/>(Sam, Dexter)"]
  end

  DB[("Supabase<br/>Postgres · Auth · Storage · pgvector")]

  subgraph LLM["LLM providers"]
    OAI["OpenAI<br/>chat · routing · embeddings · vision · transcription"]
    ANT["Anthropic<br/>Sam + Dexter (claude-opus-5-5)<br/>optional Baxter chat"]
  end

  subgraph Ops["Company systems"]
    JT["JobTread<br/>(read-only)"]
    GHL["GoHighLevel CRM<br/>(read + gated writes)"]
    GW["Google Workspace<br/>Drive · Docs · Sheets · Gmail · Calendar"]
    BHR["BambooHR<br/>(read; writes behind flag)"]
    SLAPI["Slack API"]
    DS["DocuSign<br/>(Sam approved actions)"]
  end

  subgraph Prop["Property data (read-only)"]
    RC["RentCast"]
    AT["ATTOM (optional)"]
    GIS["ArcGIS — San José,<br/>Santa Clara County"]
    HZ["FEMA flood · CAL FIRE"]
    HY["Hydrants — city GIS + OSM"]
    GM["Google Maps<br/>Places · Static · Street View"]
  end

  WEB --> APP
  SLK <--> SLAPI <--> APP
  PUB --> APP
  APP <--> DB
  Q <--> DB
  APP --> AI
  AI --> OAI
  AI --> ANT
  APP --> JT
  APP <--> GHL
  APP <--> GW
  APP <--> BHR
  AI -. approved action .-> DS
  APP --> RC & AT & GIS & HZ & HY & GM
```

## Summary table

| System                                       | What Baxter uses it for                                                                                                 | Auth                                                        | Direction                                                      | Code                                                                      | Detail                                                                                     |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Supabase**                                 | System of record: Postgres, login, file storage, vector search                                                          | anon key + service-role key                                 | read/write                                                     | `src/lib/supabase/`                                                       | [../05-data/](../05-data/README.md)                                                        |
| **Vercel**                                   | Hosting + the single 2‑minute cron                                                                                      | `CRON_SECRET` bearer                                        | inbound cron                                                   | `vercel.json`                                                             | [../04-infrastructure/](../04-infrastructure/README.md)                                    |
| **OpenAI**                                   | Baxter chat (default), question routing, embeddings, OCR/vision, PEM NEAT, receipt extraction, inspection transcription | API key                                                     | outbound                                                       | `src/lib/baxter-ai/`, `src/lib/openai/`                                   | [llm-providers.md](llm-providers.md)                                                       |
| **Anthropic**                                | Sam & Dexter (Claude), optional Baxter chat provider, report attachments                                                | API key                                                     | outbound                                                       | `src/lib/agents/models.ts`                                                | [llm-providers.md](llm-providers.md)                                                       |
| **Slack**                                    | Chat with Baxter, slash commands, approvals buttons, live Slack search for answers                                      | bot token + HMAC signing secret; optional user OAuth        | both                                                           | `src/lib/slack/`, `src/lib/baxter-data/slack/`                            | [slack.md](slack.md)                                                                       |
| **Google Workspace**                         | Knowledge sync from Drive, Sheets sync (Master Project Log), Gmail send & Calendar for Sam, Drive uploads               | OAuth as `baxter@actonadu.com` (default) or service account | both                                                           | `src/lib/connectors/google/`                                              | [google-workspace.md](google-workspace.md)                                                 |
| **Google Maps Platform**                     | Address autocomplete, geocode, satellite/parcel imagery, Street View                                                    | API key                                                     | outbound                                                       | `src/lib/address/`, `src/lib/providers/google/`                           | [property-data-providers.md](property-data-providers.md)                                   |
| **GoHighLevel (LeadConnector)**              | CRM lookups for Baxter answers, gated write actions, PEM NEAT + Configurator sync                                       | Private Integration Token or OAuth                          | read + gated writes                                            | `src/lib/connectors/ghl/`                                                 | [gohighlevel.md](gohighlevel.md)                                                           |
| **JobTread**                                 | Jobs, budgets, cost items, invoices, time entries → reporting cache for Dexter                                          | Grant key                                                   | **read-only** (enforced)                                       | `src/lib/jobtread/`                                                       | [jobtread.md](jobtread.md)                                                                 |
| **BambooHR**                                 | Employee profiles, onboarding status for Sam                                                                            | per-user OAuth                                              | read; writes only if `BAMBOOHR_WRITES_ENABLED=true` + approval | `src/lib/bamboohr/`                                                       | [bamboohr.md](bamboohr.md)                                                                 |
| **RentCast / ATTOM**                         | Property facts for Property Research                                                                                    | API keys                                                    | outbound                                                       | `src/lib/providers/{rentcast,attom}/`                                     | [property-data-providers.md](property-data-providers.md)                                   |
| **ArcGIS / county GIS, FEMA, CAL FIRE, OSM** | Parcels, zoning, flood/fire hazard, hydrants                                                                            | none (public)                                               | outbound                                                       | `src/lib/connectors/california/`, `src/lib/providers/{hazards,hydrants}/` | [property-data-providers.md](property-data-providers.md)                                   |
| **DocuSign**                                 | Send signature requests — only as an approved Sam ops action                                                            | —                                                           | outbound                                                       | `src/lib/ops/actions.ts`                                                  | [../01-ai-assistants/approvals-and-safety.md](../01-ai-assistants/approvals-and-safety.md) |
| **Public configurator embeds**               | GHL forms, Cloudflare Turnstile (in GHL forms), "Can I Build" widget, optional GTM                                      | —                                                           | browser-side                                                   | `src/lib/configurator/`                                                   | [../02-tools-and-modules/configurator.md](../02-tools-and-modules/configurator.md)         |
| _Buildertrend, Domo_                         | Shown as "Coming soon" on the connector health page — **not implemented**                                               | —                                                           | —                                                              | `src/lib/connectors/registry.ts`                                          | —                                                                                          |

## Inbound endpoints (things that call Baxter)

| Endpoint                                                                | Caller                    | Verification                                                                                                   |
| ----------------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `/api/slack/events`, `/api/slack/interactions`, `/api/slack/commands/*` | Slack                     | HMAC‑SHA256 `v0` signature, 5‑min window, timing-safe compare, then team allowlist (`src/lib/slack/verify.ts`) |
| `/api/internal/process-jobs`                                            | Vercel cron (every 2 min) | `Authorization: Bearer <CRON_SECRET>`                                                                          |
| `/api/admin/connectors/google/oauth/callback`                           | Google OAuth              | DB-stored state (CSRF)                                                                                         |
| `/api/admin/connectors/ghl/oauth/callback`                              | GHL OAuth                 | DB-stored state                                                                                                |
| `/api/integrations/bamboohr/oauth/callback`                             | BambooHR OAuth            | DB-stored state                                                                                                |
| `/api/slack/search/oauth/callback`                                      | Slack user OAuth          | DB-stored state                                                                                                |
| `/api/public/configurator/*`, `/api/public/surveys/*`                   | Anonymous browsers        | zod validation + in-memory rate limit only                                                                     |

**There are no inbound webhooks from GoHighLevel or JobTread.** Both are polled (JobTread sync) or pushed to (GHL).

## Files in this folder

- [llm-providers.md](llm-providers.md) — OpenAI vs Anthropic, which feature uses which model
- [slack.md](slack.md) — bot, slash commands, events, approvals
- [google-workspace.md](google-workspace.md) — Drive knowledge sync, Sheets, Gmail, Calendar
- [gohighlevel.md](gohighlevel.md) — CRM reads, gated writes, PEM/Configurator sync
- [jobtread.md](jobtread.md) — read-only Pave API, sync cache, live job tools
- [bamboohr.md](bamboohr.md) — HR data for Sam
- [property-data-providers.md](property-data-providers.md) — RentCast, ATTOM, GIS, hazards, Maps
- [environment-variables.md](environment-variables.md) — every env var name, grouped
