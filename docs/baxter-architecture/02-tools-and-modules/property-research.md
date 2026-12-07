# Property Research

**Business purpose:** before a Partnership Evaluation Meeting (PEM), turn a property address into a one-page brief: parcel & APN, property details, owner & value, zoning & general plan, ADU rules, FEMA flood, CAL FIRE fire hazard & WUI, hydrant distance, approximate buildable envelope, source conflicts, source list, and an AI narrative. Baxter's first module — the repo is named after it.

|        |                                                                                                                                                                                                                                                           |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes | `/property-research`, `/new`, `/[reportId]`, `/[reportId]/processing`                                                                                                                                                                                     |
| Slack  | `/property <address>`                                                                                                                                                                                                                                     |
| Code   | `src/lib/research/` (live pipeline: `live/run-live-property-research.ts`), `src/lib/address`, `property`, `jurisdictions`, `providers`, `connectors/california`, `connectors/fallback`; UI `src/components/reports/`                                      |
| APIs   | `/api/property-research/*` (create, run, status, retry, refresh, imagery)                                                                                                                                                                                 |
| Tables | `reports`, `property_facts`, `property_source_claims`, `report_conflicts`, `report_sources`, `parcel_geometry`, `site_observations`, `pem_preparations`, `jurisdiction_connectors`, `connector_health_checks`, `jurisdiction_rules`, `provider_call_logs` |
| Job    | `property_research` (+ `slack_completion_notification`)                                                                                                                                                                                                   |
| Export | Print to PDF (`window.print()`)                                                                                                                                                                                                                           |

```mermaid
sequenceDiagram
  autonumber
  participant U as User (web or /property)
  participant API as /api/property-research
  participant Q as report_jobs
  participant R as runPropertyResearch
  participant P as Providers (RentCast, ATTOM, GIS, hazards, hydrants)
  participant AI as AI narrative
  U->>API: POST address → report (queued)
  API->>Q: enqueue property_research
  API->>R: after() — claimJobById → processJob
  R->>P: parallel lookups (mock or live)
  P-->>R: claims
  R->>R: store claims, pick preferred facts, flag conflicts
  R->>AI: PEM content (OpenAI / Anthropic / deterministic)
  R-->>U: report complete (Slack gets a link)
```

Stale recovery: reports stuck "researching" > 30 min with no live job are marked failed (retryable).

Data sources: [../03-integrations/property-data-providers.md](../03-integrations/property-data-providers.md).

**Known gaps:** progress bar is a 400 ms timer (not real progress); mock mode is on by default outside production; automated coverage is Santa Clara County / San José only.

Deep docs: `docs/architecture.md`, `docs/modules/property-research/`, `docs/adding-jurisdictions.md`.
