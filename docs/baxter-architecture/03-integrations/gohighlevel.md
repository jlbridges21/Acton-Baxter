# GoHighLevel (LeadConnector) — the CRM

GoHighLevel (GHL) holds leads, contacts, opportunities, pipelines and conversations. Baxter reads it to answer customer questions and can propose writes that a human must confirm.

```mermaid
flowchart LR
  subgraph Baxter
    ANS["Baxter answers<br/>(evidence registry: ghl source)"]
    WP["Write proposal<br/>handleGhlWriteProposal"]
    PEND[("ghl_pending_actions")]
    AUD[("ghl_action_audit")]
    DOS["Customer Center dossier"]
    PEM["PEM NEAT 'Sync to GHL'"]
    CFG["Configurator quote → cfg_* fields"]
  end
  GHL["GoHighLevel API<br/>services.leadconnectorhq.com"]
  ANS -->|read| GHL
  DOS -->|read| GHL
  WP --> PEND -->|user confirms| GHL
  PEND --> AUD
  PEM -->|POST inbound workflow webhook<br/>PEM_NEAT_GHL_SYNC| GHL
  CFG -->|custom fields on contact<br/>CONFIGURATOR_GHL_SYNC| GHL
```

| Item                | Detail                                                                                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Auth                | `GHL_AUTH_MODE`: Private Integration Token (default) or OAuth. OAuth tokens encrypted. Location ID injected automatically.                                                     |
| Resources           | ~15 modules: contacts, opportunities, conversations, calendars, pipelines, voice-ai, … (`src/lib/connectors/ghl/`) with per-resource API `Version` headers (`api-versions.ts`) |
| Reads               | Baxter answers ("what stage is the Smith project in?"), Customer Center (`/customers/lookup`), admin CRM browser (`/admin/connectors/ghl`)                                     |
| Writes              | Allowlist → permission check → **pending confirmation** → execute → audit (`actions/`). `/clear` cancels pending writes. Sales writes need `ENABLE_GHL_WRITES_FOR_SALES`.      |
| PEM NEAT sync       | "Sync to GHL" button posts `jt_*`-keyed fields to a GHL inbound workflow webhook (`src/lib/pem-neat/ghl-sync.ts`)                                                              |
| Configurator sync   | Writes `cfg_*` custom fields to the contact who requested a quote (`src/lib/configurator/ghl-sync.ts`); off by default                                                         |
| Rulebook link       | `ghl_rulebook_mappings` maps GHL pipeline stages to Process Rulebook stages (used by process monitoring)                                                                       |
| Tables              | `ghl_connections`, `ghl_oauth_states`, `ghl_reference_cache`, `ghl_action_audit`, `ghl_pending_actions`                                                                        |
| Kill switch         | `ENABLE_GHL_INTEGRATION` (default **false**)                                                                                                                                   |
| No inbound webhooks | GHL never calls Baxter                                                                                                                                                         |

Docs: `docs/gohighlevel-connector.md`, `docs/gohighlevel-actions.md`.
