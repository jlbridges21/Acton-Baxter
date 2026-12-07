# Page routes — every URL in the app

114 `page.tsx` routes. **P** = public (no login) · **A** = any approved user · **AD** = admin only · **R** = needs Reports access.

## Platform

| URL                      | Access    | What                                       |
| ------------------------ | --------- | ------------------------------------------ |
| `/`                      | A         | Dashboard: tool cards + Ask Baxter chat    |
| `/login`                 | P         | Email/password login & sign-up             |
| `/pending-access`        | signed in | Waiting for admin approval                 |
| `/dashboard`             | A         | Legacy → redirects to `/property-research` |
| `/settings`              | A         | Account info                               |
| `/settings/integrations` | A         | Connect your own Slack Search              |
| `/tools/qr`              | A         | QR code generator                          |

## Sales & pre-construction

| URL                                                                                                                                  | Access | What                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------ | ------------------------------------------------------------ |
| `/property-research`, `/new`, `/[reportId]`, `/[reportId]/processing`                                                                | A      | Property Research                                            |
| `/pem-neats`, `/new`, `/[id]`, `/[id]/edit`                                                                                          | A      | PEM NEAT                                                     |
| `/customers/lookup`                                                                                                                  | A      | Customer Center (admins also see monitoring findings)        |
| `/configurator`, `/models`, `/models/new`, `/models/[modelId]`, `/styles`, `/pricing`, `/regions`, `/media`, `/publish`, `/settings` | AD     | Configurator admin                                           |
| `/design`                                                                                                                            | P      | Public configurator (served at `/` on `design.actonadu.com`) |

## Projects & field

| URL                                                         | Access           | What                                             |
| ----------------------------------------------------------- | ---------------- | ------------------------------------------------ |
| `/projects/setup`, `/projects/setup/[runId]`                | A                | New Project Setup                                |
| `/inspections`, `/inspections/[id]`                         | A                | Site Inspections (PWA)                           |
| `/inspections/templates`, `/inspections/templates/[id]`     | A (admin extras) | Inspection templates                             |
| `/receipts`, `/receipts/mine`                               | A                | Receipt Log (PWA)                                |
| `/receipts/log`                                             | AD               | All receipts                                     |
| `/inventory`                                                | A                | Inventory                                        |
| `/tours`, `/tours/[tourId]`, `/tours/[tourId]/preview`      | A                | Tour editor                                      |
| `/tour/[slug]`                                              | P                | Public tour viewer                               |
| `/embed/[slug]`                                             | P                | Embeddable tour (iframe)                         |
| `/surveys`, `/surveys/[id]/edit`, `/surveys/[id]/responses` | A                | Surveys (`/surveys/[id]` redirects to responses) |
| `/s/[token]`                                                | P                | Fill in a survey                                 |

## Reporting

| URL                                                                                      | Access        | What                 |
| ---------------------------------------------------------------------------------------- | ------------- | -------------------- |
| `/reports`                                                                               | R             | Reports home         |
| `/reports/new`                                                                           | R             | Create with Dexter   |
| `/reports/[reportId]`                                                                    | R             | Report + Dexter chat |
| `/reports/catalog`                                                                       | R             | Data Catalog         |
| `/reports/metrics`                                                                       | R             | Metric Library       |
| `/reports/settings`, `/cost-items`, `/fields`, `/financial`, `/health`, `/relationships` | Reports admin | Reporting settings   |

## Knowledge & AI

| URL                                                 | Access          | What                                                                               |
| --------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------- |
| `/knowledge`, `/knowledge/new`, `/knowledge/[id]`   | A               | Knowledge Center (admins → `/admin/knowledge`)                                     |
| `/ai`                                               | A               | AI Office                                                                          |
| `/ai/agents`, `/ai/agents/new`, `/ai/agents/[slug]` | A (perm checks) | Agent directory / wizard / Studio                                                  |
| `/ai/tasks`, `/ai/tasks/[id]`                       | A               | Agent tasks                                                                        |
| `/ai/approvals`                                     | A               | Approvals                                                                          |
| `/ai/mission-control`                               | A               | Live agent status                                                                  |
| `/ai/knowledge`                                     | A*              | Agent knowledge (*registry says admin-only; page only checks active user — verify) |
| `/ai/operations`                                    | A (ops access)  | Sam Operations Studio                                                              |
| `/ai/workspace`                                     | workspace admin | Workspace settings                                                                 |
| `/ai/onboarding/*`                                  | A               | Legacy onboarding                                                                  |

## Admin

See [../02-tools-and-modules/admin-console.md](../02-tools-and-modules/admin-console.md) for the full `/admin/*` list.

## Regenerate

```bash
find src/app -name page.tsx | grep -v /api/ | sed 's|src/app||; s|/page.tsx||' | sort
```
