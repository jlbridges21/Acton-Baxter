# Admin console (`/admin/*`)

Every admin page checks `isAdminRole` (admin or super_admin) and redirects others to `/`.

| Area              | Route                            | Manages                                                                                |
| ----------------- | -------------------------------- | -------------------------------------------------------------------------------------- |
| **AI governance** | `/admin/baxter/governance`       | Baxter governance sections + PEM NEAT grading standard (owners, approvals, activation) |
|                   | `/admin/baxter/rulebook`         | Process Rulebook (stages, steps, RACI, data requirements)                              |
|                   | `/admin/baxter/monitoring`       | Process monitoring findings (**hidden** by flag)                                       |
|                   | `/admin/baxter/projects`         | Master Project Log view, Open/Closed, refresh from sheet                               |
|                   | `/admin/baxter/evaluations`      | Answer evals + org-routing quality                                                     |
|                   | `/admin/baxter/feedback`         | 👍/👎 feedback on answers                                                              |
|                   | `/admin/baxter/launch-readiness` | Launch checks                                                                          |
|                   | `/admin/baxter/diagnostics`      | Retrieval inspector, knowledge health, deployment info                                 |
| **Connectors**    | `/admin/connectors`              | Health of Google, Slack, GHL, JobTread, BambooHR (+ "coming soon" Buildertrend, Domo)  |
|                   | `/admin/connectors/ghl`          | CRM browser: contacts, conversations, opportunities                                    |
|                   | `/admin/connectors/google`       | Drive browser, OAuth connect, sync source selection                                    |
|                   | `/admin/slack`                   | Channels, users, conversations                                                         |
| **Knowledge**     | `/admin/knowledge/*`             | Entries, upload, sources, settings, history                                            |
| **Data & ops**    | `/admin/jurisdictions`           | Jurisdiction connectors + structured ADU/building-code rules                           |
|                   | `/admin/expense-jobs`            | Project list used by Receipts/Inspections/Inventory; sheet refresh                     |
|                   | `/admin/inventory-settings`      | Inventory statuses & storage locations                                                 |
|                   | `/admin/project-setup`           | Project Setup members, test mode, Google IDs, sheet tab names                          |
|                   | `/admin/search`                  | Global Search providers, index, synonyms                                               |
| **People & org**  | `/admin/users`                   | Users and roles (approve `new_user`s)                                                  |
|                   | `/admin/settings`                | Departments                                                                            |
|                   | `/admin/branding`                | Logo & company name                                                                    |
|                   | `/admin/schema`                  | **Live database diagram** (ERD) — see below                                            |

Removed pages that redirect to `/`: `/admin/provider-test`, `/admin/sources`.

## Live schema diagram — `/admin/schema`

A built-in, always-current ERD. `admin_schema_erd()` RPC (migration 064) reads `pg_catalog`; `src/lib/schema-erd/` groups tables by name prefix and by tool (`TOOL_SEED_TABLES` → each Baxter tool's tables + one FK hop), lays them out with dagre and renders with `@xyflow/react`. **Point new teammates here** to explore the real database visually.
