# API route inventory

226 `route.ts` handlers under `src/app/api/`. Generated from the file tree on 2026-12-07 — regenerate with the command at the bottom.

Guards: `requireUser` / `requireActiveUser` / `requireAdmin` (`src/lib/auth/session.ts`) plus area-specific checks. Unguarded by design: `/api/public/*`, `/api/tours/*`, `/api/health`, Slack (signature-verified), `/api/internal/*` (cron secret).

| Group                    | Count | Purpose                                                                                                                                                                            |
| ------------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/reports`           | 44    | JobTread BI reporting: report CRUD, execute, drill, export, shares, revisions, rules, metrics, Dexter chat; `admin/*` field catalog, mappings, sync, health                        |
| `/api/admin`             | 43    | Baxter governance/evals/monitoring/rulebook, branding, configurator publish, connectors (Google, GHL OAuth), users & roles, knowledge, Slack, jurisdictions, project setup, search |
| `/api/ai`                | 34    | AI workforce: agents, chat, drafts/publish/versions, sandbox, access, avatar, tasks, approvals, audit, knowledge, routing tests, mission control                                   |
| `/api/inspections`       | 15    | Site inspections, resumable media upload, templates, summaries, PDF/ZIP export                                                                                                     |
| `/api/slack`             | 11    | Events, interactions, slash commands, OAuth                                                                                                                                        |
| `/api/ops`               | 10    | Sam Operations: documents, lifecycle cases, templates, instances, kit                                                                                                              |
| `/api/surveys`           | 9     | Survey builder, responses, PDF/XLSX export, share to Slack                                                                                                                         |
| `/api/inventory`         | 8     | Inventory CRUD, bulk, order import, order PDFs                                                                                                                                     |
| `/api/public`            | 7     | Anonymous: configurator catalog/assets/location/quote/ghl-sync, survey token & responses                                                                                           |
| `/api/property-research` | 7     | Create, run, status, retry, refresh, imagery                                                                                                                                       |
| `/api/receipts`          | 6     | Photos, AI extraction, duplicates, jobs                                                                                                                                            |
| `/api/projects`          | 6     | Project Setup runner                                                                                                                                                               |
| `/api/pem-neats`         | 6     | Generate, status, GHL sync, salespeople                                                                                                                                            |
| `/api/integrations`      | 5     | BambooHR OAuth & status                                                                                                                                                            |
| `/api/knowledge`         | 4     | Employee Drive browse & ingest                                                                                                                                                     |
| `/api/search`            | 3     | Global search stream, home, tracking                                                                                                                                               |
| `/api/address`           | 3     | Google Places autocomplete/resolve                                                                                                                                                 |
| `/api/baxter`            | 2     | Chat, feedback                                                                                                                                                                     |
| `/api/tours`             | 1     | Public panorama images                                                                                                                                                             |
| `/api/internal`          | 1     | Cron job processor                                                                                                                                                                 |
| `/api/health`            | 1     | Health check                                                                                                                                                                       |

## Full list

### /api/address

- `/api/address/autocomplete`
- `/api/address/place/[placeId]`
- `/api/address/resolve`

### /api/admin

- `/api/admin/baxter/diagnostics`
- `/api/admin/baxter/evaluations`
- `/api/admin/baxter/governance`
- `/api/admin/baxter/monitoring`
- `/api/admin/baxter/rulebook`
- `/api/admin/branding`
- `/api/admin/branding/logo`
- `/api/admin/configurator/assets`
- `/api/admin/configurator/assets/[id]`
- `/api/admin/configurator/draft`
- `/api/admin/configurator/publish`
- `/api/admin/configurator/rollback`
- `/api/admin/connectors`
- `/api/admin/connectors/ghl`
- `/api/admin/connectors/ghl/disconnect`
- `/api/admin/connectors/ghl/oauth/callback`
- `/api/admin/connectors/ghl/oauth/start`
- `/api/admin/connectors/ghl/reconnect`
- `/api/admin/connectors/google`
- `/api/admin/connectors/google/disconnect`
- `/api/admin/connectors/google/oauth/callback`
- `/api/admin/connectors/google/oauth/start`
- `/api/admin/connectors/google/reconnect`
- `/api/admin/connectors/google/sync`
- `/api/admin/departments`
- `/api/admin/departments/[id]`
- `/api/admin/deployment-info`
- `/api/admin/expense-jobs`
- `/api/admin/inventory-vocab`
- `/api/admin/inventory-vocab/[kind]/[id]`
- `/api/admin/jurisdictions`
- `/api/admin/knowledge`
- `/api/admin/knowledge/[id]`
- `/api/admin/knowledge/[id]/source-file`
- `/api/admin/knowledge/reindex`
- `/api/admin/knowledge/sources`
- `/api/admin/knowledge/upload`
- `/api/admin/project-setup`
- `/api/admin/provider-test`
- `/api/admin/search`
- `/api/admin/slack`
- `/api/admin/source-health`
- `/api/admin/users/[userId]`

### /api/ai

- `/api/ai/agents`
- `/api/ai/agents/[slug]`
- `/api/ai/agents/[slug]/access`
- `/api/ai/agents/[slug]/avatar`
- `/api/ai/agents/[slug]/chat`
- `/api/ai/agents/[slug]/draft`
- `/api/ai/agents/[slug]/publish`
- `/api/ai/agents/[slug]/restore`
- `/api/ai/agents/[slug]/sandbox`
- `/api/ai/agents/[slug]/versions`
- `/api/ai/approvals`
- `/api/ai/approvals/[id]`
- `/api/ai/audit`
- `/api/ai/departments`
- `/api/ai/knowledge`
- `/api/ai/knowledge/[id]`
- `/api/ai/knowledge/[id]/download`
- `/api/ai/knowledge/search`
- `/api/ai/mission-control`
- `/api/ai/onboarding/instances`
- `/api/ai/onboarding/instances/[id]`
- `/api/ai/onboarding/steps/[id]`
- `/api/ai/onboarding/templates`
- `/api/ai/onboarding/templates/[id]`
- `/api/ai/people`
- `/api/ai/providers`
- `/api/ai/routing/regression`
- `/api/ai/routing/test`
- `/api/ai/status`
- `/api/ai/tasks`
- `/api/ai/tasks/[id]`
- `/api/ai/tasks/[id]/cancel`
- `/api/ai/tasks/[id]/retry`
- `/api/ai/workspace`

### /api/baxter

- `/api/baxter/chat`
- `/api/baxter/feedback`

### /api/health

- `/api/health`

### /api/inspections

- `/api/inspections`
- `/api/inspections/[id]`
- `/api/inspections/[id]/export`
- `/api/inspections/[id]/export-pdf`
- `/api/inspections/[id]/media`
- `/api/inspections/[id]/media/[mediaId]/file`
- `/api/inspections/[id]/media/bytes`
- `/api/inspections/[id]/media/complete`
- `/api/inspections/[id]/media/prepare`
- `/api/inspections/[id]/media/rotate`
- `/api/inspections/[id]/media/signed-urls`
- `/api/inspections/[id]/media/status`
- `/api/inspections/[id]/summaries/regenerate`
- `/api/inspections/templates`
- `/api/inspections/templates/[id]`

### /api/integrations

- `/api/integrations/bamboohr`
- `/api/integrations/bamboohr/employees`
- `/api/integrations/bamboohr/employees/[id]`
- `/api/integrations/bamboohr/oauth/callback`
- `/api/integrations/bamboohr/oauth/start`

### /api/internal

- `/api/internal/process-jobs`

### /api/inventory

- `/api/inventory`
- `/api/inventory/[id]`
- `/api/inventory/bulk`
- `/api/inventory/delete`
- `/api/inventory/import`
- `/api/inventory/import/commit`
- `/api/inventory/import/status`
- `/api/inventory/orders/[id]/pdf`

### /api/knowledge

- `/api/knowledge`
- `/api/knowledge/drive/browse`
- `/api/knowledge/drive/ingest`
- `/api/knowledge/drive/ingest/[jobId]`

### /api/ops

- `/api/ops`
- `/api/ops/documents`
- `/api/ops/documents/[id]`
- `/api/ops/instances/[id]`
- `/api/ops/kit`
- `/api/ops/kit/files`
- `/api/ops/lifecycle`
- `/api/ops/lifecycle/cases/[id]`
- `/api/ops/lifecycle/source`
- `/api/ops/templates/[id]`

### /api/pem-neats

- `/api/pem-neats`
- `/api/pem-neats/[id]`
- `/api/pem-neats/[id]/generate`
- `/api/pem-neats/[id]/ghl-sync`
- `/api/pem-neats/[id]/status`
- `/api/pem-neats/salespeople`

### /api/projects

- `/api/projects/setup`
- `/api/projects/setup/[runId]`
- `/api/projects/setup/[runId]/resolve-step`
- `/api/projects/setup/[runId]/run`
- `/api/projects/setup/contacts`
- `/api/projects/setup/preview`

### /api/property-research

- `/api/property-research`
- `/api/property-research/[reportId]`
- `/api/property-research/[reportId]/imagery`
- `/api/property-research/[reportId]/refresh`
- `/api/property-research/[reportId]/retry`
- `/api/property-research/[reportId]/run`
- `/api/property-research/[reportId]/status`

### /api/public

- `/api/public/configurator/assets/[...path]`
- `/api/public/configurator/catalog`
- `/api/public/configurator/ghl-sync`
- `/api/public/configurator/location`
- `/api/public/configurator/quote`
- `/api/public/surveys/[token]`
- `/api/public/surveys/[token]/responses`

### /api/receipts

- `/api/receipts`
- `/api/receipts/[id]`
- `/api/receipts/duplicates`
- `/api/receipts/extract`
- `/api/receipts/jobs`
- `/api/receipts/photo`

### /api/reports

- `/api/reports`
- `/api/reports/[reportId]`
- `/api/reports/[reportId]/drill`
- `/api/reports/[reportId]/drilldown`
- `/api/reports/[reportId]/execute`
- `/api/reports/[reportId]/export`
- `/api/reports/[reportId]/integrity`
- `/api/reports/[reportId]/revisions`
- `/api/reports/[reportId]/rules`
- `/api/reports/[reportId]/shares`
- `/api/reports/[reportId]/views`
- `/api/reports/admin/business-fields`
- `/api/reports/admin/cost-items`
- `/api/reports/admin/field-audit`
- `/api/reports/admin/field-catalog`
- `/api/reports/admin/field-mappings`
- `/api/reports/admin/fields`
- `/api/reports/admin/financial`
- `/api/reports/admin/health`
- `/api/reports/admin/jobtread`
- `/api/reports/admin/mappings`
- `/api/reports/admin/related-fields`
- `/api/reports/admin/relationships`
- `/api/reports/admin/semantic`
- `/api/reports/admin/sync`
- `/api/reports/alerts`
- `/api/reports/catalog`
- `/api/reports/chat`
- `/api/reports/chat/attachments`
- `/api/reports/chat/attachments/[attachmentId]`
- `/api/reports/chat/progress`
- `/api/reports/fields`
- `/api/reports/financial/drill`
- `/api/reports/groups`
- `/api/reports/metrics`
- `/api/reports/metrics/[key]`
- `/api/reports/metrics/preview`
- `/api/reports/prefs`
- `/api/reports/principals`
- `/api/reports/rules`
- `/api/reports/rules/[key]`
- `/api/reports/rules/audit`
- `/api/reports/session`
- `/api/reports/suggestions`

### /api/search

- `/api/search`
- `/api/search/home`
- `/api/search/track`

### /api/slack

- `/api/slack/commands/clear`
- `/api/slack/commands/help`
- `/api/slack/commands/new-project`
- `/api/slack/commands/pem`
- `/api/slack/commands/property`
- `/api/slack/commands/recall`
- `/api/slack/events`
- `/api/slack/interactions`
- `/api/slack/oauth/callback`
- `/api/slack/search/oauth/callback`
- `/api/slack/search/oauth/start`

### /api/surveys

- `/api/surveys`
- `/api/surveys/[id]`
- `/api/surveys/[id]/duplicate`
- `/api/surveys/[id]/export-pdf`
- `/api/surveys/[id]/export-xlsx`
- `/api/surveys/[id]/responses`
- `/api/surveys/[id]/responses/[responseId]`
- `/api/surveys/[id]/share-slack`
- `/api/surveys/slack/channels`

### /api/tours

- `/api/tours/[slug]/image/[sceneId]`

## Regenerate

```bash
find src/app/api -name route.ts | sed 's|src/app||; s|/route.ts||' | sort
```
