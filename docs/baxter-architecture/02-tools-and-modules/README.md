# Tools and modules — what employees actually use

Baxter grew from one tool (Property Research, July 2026) into an internal platform of ~15 tools. All tools share login, the header nav, the job queue, Supabase, and Baxter chat.

```mermaid
mindmap
  root((Baxter))
    Sales & pre-construction
      Property Research
      PEM NEAT
      Customer Center
      Configurator / design.actonadu.com
      Floor Plan Library ↗
    Project kickoff & field
      New Project Setup
      Site Inspections
      Receipt Log
      Inventory
      Tours 360°
    Reporting & finance
      Reports with Dexter
      Metric Library
      Financial reporting
    People & ops
      Sam Operations Studio
      Surveys
    Knowledge & AI
      Ask Baxter chat
      Knowledge Center
      AI Workspace / Office
      Global Search ⌘K
    Utilities
      QR Code generator
      Integrations / Settings
    Admin console
      Governance · Rulebook · Evals
      Connectors · Slack
      Users · Schema · Branding
```

## Module catalog

| Module                     | Route                                       | Who                     | What it does                                                                                       | AI?                      | Detail                                                               |
| -------------------------- | ------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------- | ------------------------ | -------------------------------------------------------------------- |
| **Dashboard + Ask Baxter** | `/`                                         | all                     | Tool cards + chat                                                                                  | Baxter                   | [../01-ai-assistants/](../01-ai-assistants/README.md)                |
| **Property Research**      | `/property-research`                        | all                     | Address → PEM-prep property report (parcel, zoning, ADU rules, hazards, hydrants, imagery)         | narrative                | [property-research.md](property-research.md)                         |
| **PEM NEAT**               | `/pem-neats`                                | all                     | Sales-meeting transcript → Notes, Email, Assessment (graded), Transcript, handoff fields           | OpenAI multi-stage       | [pem-neat.md](pem-neat.md)                                           |
| **Customer Center**        | `/customers/lookup`                         | all                     | One-page customer dossier from GHL + PEM NEATs + project setup                                     | —                        | [customer-center.md](customer-center.md)                             |
| **New Project Setup**      | `/projects/setup`                           | all                     | Signed feasibility → project #, Master Project Log row, Drive folder, Slack channel, kickoff       | —                        | [project-setup.md](project-setup.md)                                 |
| **Site Inspections**       | `/inspections`                              | all                     | Field checklists with photo/video, AI summaries, PDF/ZIP export (installable PWA)                  | transcription, summaries | [site-inspections.md](site-inspections.md)                           |
| **Receipt Log**            | `/receipts`                                 | all (log: admin)        | Phone photo of a receipt → job; AI extraction; CSV (installable PWA)                               | vision                   | [receipts-and-inventory.md](receipts-and-inventory.md)               |
| **Inventory**              | `/inventory`                                | all                     | Track ordered items & storage; import build.com/Ferguson order PDFs                                | vision fallback          | [receipts-and-inventory.md](receipts-and-inventory.md)               |
| **Tours**                  | `/tours`                                    | all; viewers public     | 360° panorama virtual tours with hotspots; public + embed links                                    | —                        | [tours-and-surveys.md](tours-and-surveys.md)                         |
| **Surveys**                | `/surveys`                                  | all; respondents public | Link-shared surveys; PDF/XLSX export; share to Slack                                               | —                        | [tours-and-surveys.md](tours-and-surveys.md)                         |
| **Configurator**           | `/configurator` (admin), `/design` (public) | admin / public          | Rebuild of design.actonadu.com: models, styles, regions, pricing, published releases, quotes → GHL | —                        | [configurator.md](configurator.md)                                   |
| **Reports (Dexter)**       | `/reports`                                  | Reports access          | JobTread reporting: saved reports, groups, metrics, financials, drill-downs                        | Dexter                   | [reports-and-dexter.md](reports-and-dexter.md)                       |
| **Knowledge Center**       | `/knowledge`                                | all (admin manage)      | Approved company knowledge Baxter answers from                                                     | indexing                 | [knowledge-center.md](knowledge-center.md)                           |
| **AI Workspace**           | `/ai`                                       | all (varies)            | AI Office, Agent Studio, tasks, approvals, Sam Operations                                          | Sam, Dexter              | [../01-ai-assistants/ai-office.md](../01-ai-assistants/ai-office.md) |
| **QR Code**                | `/tools/qr`                                 | all                     | QR code generator                                                                                  | —                        | —                                                                    |
| **Floor Plan Library**     | external `acton-adu.vercel.app`             | all                     | Separate app, linked from nav                                                                      | —                        | —                                                                    |
| **Admin console**          | `/admin/*`                                  | admin                   | Governance, connectors, users, schema, branding…                                                   | —                        | [admin-console.md](admin-console.md)                                 |

Navigation & UI system: [navigation-and-ui.md](navigation-and-ui.md). Full URL list: [../06-api-and-routes/page-routes.md](../06-api-and-routes/page-routes.md).

## How the tools connect to each other

```mermaid
flowchart LR
  PR["Property Research"] -->|"prep for"| PEM["PEM NEAT"]
  PEM -->|"Sync to GHL"| GHL[("GoHighLevel")]
  GHL --> CC["Customer Center"]
  PEM --> CC
  GHL -->|"Feasibility signed"| PS["New Project Setup"]
  PS --> MPL[("Master Project Log<br/>Google Sheet")]
  PS --> SL["Slack project channel"]
  PS --> CC
  MPL -->|"expense_jobs<br/>(Open projects)"| RC["Receipts"]
  MPL --> INS["Site Inspections"]
  MPL --> INV["Inventory"]
  CFG["Configurator quote"] --> GHL
  JT[("JobTread")] --> REP["Reports / Dexter"]
  ALL["All of the above"] -.-> BAX["Baxter answers questions about them"]
```
