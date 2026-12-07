# Property data providers (Property Research)

All read-only. Used to turn an address into a PEM-prep property report.

```mermaid
flowchart TB
  ADDR["Address entered<br/>(Google Places autocomplete)"] --> GEO["Google Geocode → lat/lng"]
  GEO --> PAR{{"Run in parallel"}}
  PAR --> RC["RentCast<br/>property facts, owner, value, rent"]
  PAR --> AT["ATTOM (only if ATTOM_API_KEY set)<br/>property facts"]
  GEO --> JUR["Jurisdiction connector<br/>selectJurisdictionConnector()"]
  JUR --> SJ["San José ArcGIS<br/>zoning, general plan"]
  JUR --> SCC["Santa Clara County ArcGIS<br/>parcel polygon, APN"]
  JUR --> FB["Fallback connector<br/>official manual-search links"]
  GEO --> HZ["FEMA NFHL flood zone<br/>CAL FIRE FHSZ (SRA/LRA) + WUI"]
  GEO --> HY["Hydrants: Santa Clara / Campbell GIS<br/>→ OSM Overpass fallback"]
  SCC --> IMG["Google Static Maps parcel overlay<br/>+ Street View"]
  RC & AT & SJ & SCC & HZ & HY --> MERGE["Claims stored → preferred facts chosen<br/>→ conflicts flagged"]
  MERGE --> NARR["AI narrative (OpenAI/Anthropic)<br/>or deterministic text"]
  NARR --> RPT[("reports + child tables")]
```

| Provider                                        | Data                                                                              | Auth    | Code                                            | Env                                            |
| ----------------------------------------------- | --------------------------------------------------------------------------------- | ------- | ----------------------------------------------- | ---------------------------------------------- |
| **RentCast** (primary, licensed)                | Property details, owner, AVM value, rent                                          | API key | `src/lib/providers/rentcast/`                   | `RENTCAST_API_KEY`, `RENTCAST_BASE_URL`        |
| **ATTOM** (optional; unset key = RentCast-only) | Property details                                                                  | API key | `src/lib/providers/attom/`                      | `ATTOM_API_KEY`, `ATTOM_BASE_URL`              |
| **San José GIS**                                | Zoning, general plan layers (`geo.sanjoseca.gov`)                                 | public  | `src/lib/connectors/california/`                | —                                              |
| **Santa Clara County GIS**                      | Parcels FeatureServer (polygon, APN), assessor & planning links                   | public  | `src/lib/connectors/california/`                | —                                              |
| **Fallback connector**                          | Links to official manual-search sites when no automated source exists             | —       | `src/lib/connectors/fallback/connector.ts`      | —                                              |
| **FEMA NFHL**                                   | Flood zone                                                                        | public  | `src/lib/providers/hazards/config.ts`           | —                                              |
| **CAL FIRE**                                    | Fire hazard severity zones (SRA, LRA 2024–25), WUI                                | public  | same                                            | —                                              |
| **Hydrants**                                    | Nearest hydrant distance — Santa Clara & Campbell city GIS, OSM Overpass fallback | public  | `src/lib/providers/hydrants/`                   | —                                              |
| **Google Maps**                                 | Geocode, Places, Static Maps parcel overlay, Street View                          | API key | `src/lib/address/`, `src/lib/providers/google/` | see [google-workspace.md](google-workspace.md) |

Shared settings: `EXTERNAL_API_TIMEOUT_MS`, `EXTERNAL_API_MAX_RETRIES`, `ALLOW_MOCK_FALLBACK`, `ENABLE_MOCK_RESEARCH` (**on by default outside production** — mock data is not clearly labelled).

Provider wiring: `src/lib/providers/provider-registry.ts`. Coverage is strongest in **Santa Clara County / San José**; other jurisdictions fall back to links. Adding one: `docs/adding-jurisdictions.md`.

Structured ADU rules per jurisdiction live in `jurisdiction_rules` (admin: `/admin/jurisdictions`) and render as "ADU code highlights" — preparation material, not a code determination.
