# Baxter at a glance

**Baxter** is Acton ADU's internal operating platform: a Next.js web app (plus Slack bot) that bundles ~15 employee tools with an AI team — **Baxter** (orchestrator), **Sam** (HR/ops) and **Dexter** (reporting) — on top of a single Supabase database, wired into the company's systems (JobTread, GoHighLevel, Google Workspace, Slack, BambooHR).

## The whole system on one page

```mermaid
flowchart TB
  subgraph Users["Who uses it"]
    EMP["Employees<br/>web · phone PWAs"]
    SLK["Employees in Slack"]
    LEAD["CEO / COO<br/>(approvals)"]
    PUB["Public<br/>design.actonadu.com · tours · surveys"]
  end

  subgraph App["Baxter app — Next.js 16 on Vercel"]
    direction TB
    subgraph Tools["Employee tools"]
      T1["Property Research"]
      T2["PEM NEAT"]
      T3["Customer Center"]
      T4["Project Setup"]
      T5["Site Inspections"]
      T6["Receipts · Inventory"]
      T7["Tours · Surveys · QR"]
      T8["Reports"]
      T9["Knowledge Center"]
      T10["Configurator"]
    end
    subgraph AITeam["AI team"]
      BAX["Baxter<br/>orchestrator"]
      SAM["Sam<br/>HR · admin · legal"]
      DEX["Dexter<br/>reporting · data"]
    end
    ADMIN["Admin console<br/>governance · connectors · users · schema"]
    JOBS["Job queue + 2-min cron"]
  end

  DB[("Supabase<br/>~210 tables · pgvector · 11 storage buckets")]

  subgraph Ext["Outside systems"]
    LLM["OpenAI · Anthropic"]
    JT["JobTread"]
    GHL["GoHighLevel"]
    GW["Google Workspace + Maps"]
    SLAPI["Slack API"]
    BHR["BambooHR"]
    PROP["RentCast · ATTOM · county GIS ·<br/>FEMA · CAL FIRE"]
  end

  EMP --> Tools
  EMP --> BAX
  SLK --> SLAPI --> BAX
  LEAD --> SAM
  PUB --> T10 & T7
  BAX --> SAM & DEX
  Tools & AITeam & ADMIN & JOBS <--> DB
  AITeam --> LLM
  DEX --> JT
  T8 --> JT
  BAX & T2 & T3 & T10 --> GHL
  T9 & T4 & SAM --> GW
  SAM --> BHR
  T1 --> PROP
```

## By the numbers (December 2026)

|                       |                                                      |
| --------------------- | ---------------------------------------------------- |
| First commit          | 2026-07-23 ("Acton Property Research")               |
| Commits               | 236                                                  |
| TypeScript in `src/`  | ~1,540 files · ~330k lines                           |
| Page routes           | 114                                                  |
| API routes            | 226                                                  |
| Database migrations   | 88 (~10.8k lines SQL)                                |
| Database tables       | ~210                                                 |
| Storage buckets       | 11                                                   |
| Background job types  | 18                                                   |
| AI agents             | 3 seeded (Baxter, Sam, Dexter) — admins can add more |
| Agent tools           | ~90 (Sam ~30, Dexter ~60)                            |
| External integrations | 13 live + 2 "coming soon"                            |
| Tests                 | ~273 unit files · 10 Playwright E2E specs            |

## Tech stack

| Layer         | Choice                                                                                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language      | TypeScript                                                                                                                                                                 |
| Framework     | Next.js 16.2 App Router, React 19.2                                                                                                                                        |
| Styling       | Tailwind v4, lucide icons, Acton navy `#0b1f3a` / yellow `#f5c518`                                                                                                         |
| Data          | Supabase (Postgres, Auth, Storage), pgvector, pg_trgm                                                                                                                      |
| Hosting       | Vercel (+ cron)                                                                                                                                                            |
| AI            | OpenAI (chat default, routing, embeddings, vision), Anthropic Claude (Sam, Dexter)                                                                                         |
| Key libraries | zod, react-hook-form, TanStack Table, Recharts, @xyflow/react + dagre, three.js, Photo Sphere Viewer, @react-pdf/renderer, pdf-lib, tus-js-client, archiver, ffmpeg-static |
| Testing       | Vitest, Playwright                                                                                                                                                         |

## Design principles you'll see everywhere

1. **One queue for slow work.** Everything async is a row in `report_jobs`, kicked by `after()` and swept by cron.
2. **Read-mostly integrations.** JobTread is read-only; BambooHR read by default; GHL writes need confirmation.
3. **Humans approve consequential AI actions.** Sam proposes; the CEO/COO approves; approvals are hash-bound to the exact payload.
4. **Deterministic numbers.** Dexter writes report definitions; `compute.ts` calculates. Baxter cites only sources it actually used.
5. **Live health drives claims.** Baxter only advertises capabilities whose connectors are healthy.
6. **Database is the source of truth for AI config** (governance text, agent configs) with versioning and approvals; code holds the guardrails.
