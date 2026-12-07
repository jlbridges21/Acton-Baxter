# Baxter Architecture — Handoff Pack

A complete audit of the Baxter platform: what it is, what it does, the AI team (Baxter, Sam, Dexter), every tool, every outside system it connects to, the infrastructure, and the database. Written December 2026 from the code itself.

> **Visual version:** open [`index.html`](index.html) in a browser for an interactive map of everything in this folder (needs internet to draw diagrams).
>
> **Diagrams in these Markdown files** are Mermaid — they render on GitHub, in VS Code (Markdown Preview Mermaid Support extension), Cursor, and Obsidian.

## Start here (30-minute reading path)

1. [00-overview/system-at-a-glance.md](00-overview/system-at-a-glance.md) — one diagram of the whole system, numbers, tech stack, design principles
2. [01-ai-assistants/README.md](01-ai-assistants/README.md) — Baxter, Sam and Dexter and how they relate
3. [02-tools-and-modules/README.md](02-tools-and-modules/README.md) — every employee tool and how they feed each other
4. [03-integrations/README.md](03-integrations/README.md) — every outside system and API
5. [07-status-and-risks/known-gaps-and-risks.md](07-status-and-risks/known-gaps-and-risks.md) — what's fragile or unfinished

## Folder map

```
baxter-architecture/
├── README.md                     ← you are here
├── index.html                    ← interactive visual map
├── 00-overview/
│   ├── system-at-a-glance.md     whole-system diagram, numbers, stack, principles
│   ├── glossary.md               PEM, NEAT, GHL, PP#, Master Project Log…
│   └── existing-docs-index.md    where the deeper docs live in /docs
├── 01-ai-assistants/
│   ├── README.md                 the AI team org chart
│   ├── baxter-answer-pipeline.md how a question becomes an answer (20 steps)
│   ├── knowledge-and-retrieval.md what Baxter knows and how it searches
│   ├── governance.md             rules, capability registry, evals, kill switches
│   ├── routing-and-delegation.md Baxter → Sam / Dexter; the agent execution loop
│   ├── sam.md                    HR/ops agent: tools, lifecycle, kit, BambooHR
│   ├── dexter.md                 reporting agent: tools, JobTread, engine
│   ├── approvals-and-safety.md   permissions, approvals, protected rules, audit
│   └── ai-office.md              AI Workspace pages + animated office
├── 02-tools-and-modules/
│   ├── README.md                 module catalog + how tools connect
│   ├── property-research.md
│   ├── pem-neat.md
│   ├── customer-center.md
│   ├── project-setup.md
│   ├── site-inspections.md
│   ├── receipts-and-inventory.md
│   ├── tours-and-surveys.md
│   ├── configurator.md
│   ├── reports-and-dexter.md
│   ├── knowledge-center.md
│   ├── admin-console.md
│   └── navigation-and-ui.md
├── 03-integrations/
│   ├── README.md                 integration map + summary table + inbound endpoints
│   ├── llm-providers.md          OpenAI vs Anthropic, per feature
│   ├── slack.md
│   ├── google-workspace.md       Drive, Sheets, Gmail, Calendar, Maps
│   ├── gohighlevel.md
│   ├── jobtread.md
│   ├── bamboohr.md
│   ├── property-data-providers.md RentCast, ATTOM, GIS, FEMA, CAL FIRE, hydrants
│   └── environment-variables.md  every env var name (no values)
├── 04-infrastructure/
│   ├── README.md                 hosting, runtime, stack
│   ├── background-jobs.md        the job queue + cron, 18 job types
│   ├── auth-and-roles.md
│   ├── security.md
│   └── deployment-and-testing.md
├── 05-data/
│   ├── README.md                 database domain map
│   ├── tables-by-domain.md       ~210 tables grouped
│   ├── migration-timeline.md     how the system grew (001–088)
│   ├── storage-buckets.md
│   └── database-conventions.md   RLS, functions, triggers, vectors
├── 06-api-and-routes/
│   ├── page-routes.md            all 114 URLs + who can open them
│   └── api-routes.md             all 226 API handlers
└── 07-status-and-risks/
    ├── known-gaps-and-risks.md
    └── pending-migrations.md
```

## Find it fast

| I want to know…                         | Go to                                                                       |
| --------------------------------------- | --------------------------------------------------------------------------- |
| What Baxter is in one picture           | [system-at-a-glance](00-overview/system-at-a-glance.md)                     |
| How Baxter decides what to answer       | [baxter-answer-pipeline](01-ai-assistants/baxter-answer-pipeline.md)        |
| When Sam or Dexter gets involved        | [routing-and-delegation](01-ai-assistants/routing-and-delegation.md)        |
| What the AI is allowed to do on its own | [approvals-and-safety](01-ai-assistants/approvals-and-safety.md)            |
| Which API keys / accounts exist         | [environment-variables](03-integrations/environment-variables.md)           |
| What runs in the background             | [background-jobs](04-infrastructure/background-jobs.md)                     |
| Which table stores X                    | [tables-by-domain](05-data/tables-by-domain.md), or live at `/admin/schema` |
| Which URL does what                     | [page-routes](06-api-and-routes/page-routes.md)                             |
| What's broken or unfinished             | [known-gaps-and-risks](07-status-and-risks/known-gaps-and-risks.md)         |

## Keeping this current

These docs describe the code as of commit `fea0428` (2026-12-04) plus uncommitted work at audit time. Route and API lists can be regenerated with the commands at the bottom of each file. The live database diagram at `/admin/schema` is always current.
