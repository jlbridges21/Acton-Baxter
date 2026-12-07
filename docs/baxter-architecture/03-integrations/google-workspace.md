# Google Workspace and Google Maps

## Workspace (Drive, Docs, Sheets, Gmail, Calendar)

```mermaid
flowchart LR
  ADM["Admin connects as<br/>baxter@actonadu.com<br/>(OAuth, token encrypted)"] --> GC[("google_connections")]
  GC --> SYNC["Drive knowledge sync<br/>job: google_knowledge_sync<br/>every GOOGLE_SYNC_INTERVAL_MINUTES (180)"]
  SYNC --> KE[("knowledge_entries<br/>status = approved")]
  KE --> IDX["indexKnowledgeEntry<br/>→ knowledge_units + embeddings"]
  USR["Employee 'import from my Drive'"] --> ING["job: knowledge_drive_ingest<br/>one-time snapshot"] --> DR[("knowledge_entries<br/>status = draft")]
  GC --> MPL["Master Project Log sheet<br/>→ expense_jobs (project list)"]
  GC --> PS["New Project Setup<br/>copy Drive template, Charter List row"]
  GC --> OPS["Sam approved actions<br/>Gmail send · Calendar event · Drive upload"]
```

| Use                                                                                                     | Direction | Code                                        |
| ------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------- |
| Knowledge sync from admin-selected folders/files (auto-approved, skipped if content hash unchanged)     | read      | `src/lib/connectors/google/sync.ts`         |
| Employee one-time Drive import (saved as **draft**, needs admin approval)                               | read      | `src/lib/knowledge/user-drive-ingest.ts`    |
| Master Project Log sheet → project picker for Receipts, Inspections, Inventory                          | read      | `src/lib/receipts/sync-jobs.ts`             |
| New Project Setup: copy template folder + charter, append rows to Master Project Log and Charter List   | write     | `src/lib/project-setup/`                    |
| Sam ops actions: `send_email` (Gmail), `calendar_event`, `drive_file` — **only after CEO/COO approval** | write     | `src/lib/ops/integrations.ts`, `actions.ts` |

**Credential modes** (`GOOGLE_AUTH_MODE`): `workspace_oauth` (default, recommended), `service_account`, `domain_wide_delegation`.

**Scopes requested:** `drive`, `drive.readonly`, `documents.readonly`, `spreadsheets`, `spreadsheets.readonly`, `gmail.send`, `calendar`, `calendar.events`.

**Tables:** `google_connections`, `google_oauth_states`, `google_source_selections`, `google_sync_folders`, `google_synced_files`, `google_sync_runs`.

**Admin UI:** `/admin/connectors/google` (browse Drive, connect/reconnect, pick sync sources).

Setup docs: `docs/google-workspace-oauth-setup.md`, `docs/google-connector.md`, `docs/google-drive-knowledge-manager.md`.

## Google Maps Platform

| API                                     | Used for                                                              | Code                                                       |
| --------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| Places Autocomplete / Details / Geocode | Address entry everywhere (`/api/address/*`)                           | `src/lib/address/google-places-client.ts`                  |
| Static Maps                             | Satellite + parcel-outline image on Property Research reports         | `src/lib/providers/google/imagery.ts`, `parcel-overlay.ts` |
| Street View                             | Report imagery; cover photos for Site Inspections (backfilled by job) | same + `site_inspection_street_view_backfill` job          |

Env: `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (browser), `GOOGLE_MAPS_SERVER_API_KEY` / `GOOGLE_MAPS_API_KEY` (server).
