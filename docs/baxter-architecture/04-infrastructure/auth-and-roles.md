# Authentication, roles and access

## Login flow

```mermaid
flowchart TD
  REQ["Request"] --> PUB{"Public path?<br/>/login · /design* · /tour/* · /embed/* · /s/*<br/>/api/public/* · /api/tours/* · /api/health ·<br/>/api/slack/* · /api/internal/*"}
  PUB -- yes --> OK["Serve"]
  PUB -- no --> SES{"Signed in?<br/>(Supabase session)"}
  SES -- no --> LOGIN["Redirect /login?next=…"]
  SES -- yes --> ROLE{"Role"}
  ROLE -- new_user --> PEND["/pending-access<br/>(admin must approve in /admin/users)"]
  ROLE -- "user · admin · super_admin" --> PAGE["Page runs requireActiveUser()<br/>+ isAdminRole() / feature checks"]
```

- Login: Supabase email + password (`src/app/login/login-form.tsx`). Sign-up creates a `profiles` row with role `new_user`.
- Middleware: `src/middleware.ts` (refresh session, redirects, `design.actonadu.com` → `/design`). `E2E_TEST_AUTH_BYPASS` skips auth outside production.
- Public paths: `src/lib/public-paths.ts`, `src/lib/tours/public-paths.ts`.
- Server guards: `requireUser`, `requireActiveUser`, `requireAdmin` (`src/lib/auth/session.ts`).

## Roles (`src/lib/auth/roles.ts`, migration 026)

| Role          | Access                                                                |
| ------------- | --------------------------------------------------------------------- |
| `new_user`    | Nothing — waiting for approval                                        |
| `user`        | All employee tools (legacy `salesperson` maps here)                   |
| `admin`       | + admin console, all agent access                                     |
| `super_admin` | + can grant admin. `baxter@actonadu.com` is the bootstrap super admin |

Role changes go through `admin_set_profile_role()`; a trigger (`prevent_profile_role_escalation`) blocks self-promotion.

## Finer-grained access (layered on top of roles)

| Mechanism                                              | Controls                                            |
| ------------------------------------------------------ | --------------------------------------------------- |
| `departments` / `profiles.department_id`               | Department grouping; agent access by department     |
| `ai_agent_access_policies`                             | Who can use Sam / Dexter and with which data levels |
| `ops_decisions` (CEO, COO, HR admins, head of finance) | Who can approve Sam's actions; BambooHR visibility  |
| Reports access (`loadReportsPageContext`)              | `/reports`, Reports admin settings                  |
| `bi_report_shares`                                     | Per-report sharing                                  |
| `process_roles` / `process_role_assignments`           | Rulebook RACI                                       |
| GHL action allowlist                                   | Which CRM writes are allowed                        |
| `ops_access_grants`                                    | Software access register (HR lifecycle)             |
