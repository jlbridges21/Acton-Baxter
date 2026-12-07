# BambooHR — HR records for Sam

| Item             | Detail                                                                                                                                                                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Purpose          | Employee directory, profiles, onboarding status, document metadata for Sam (HR agent) and the Employees tab in Sam Operations                                                                                                     |
| Auth             | Per-user OAuth to `https://{BAMBOOHR_COMPANY_DOMAIN}.bamboohr.com`; tokens encrypted in `bamboohr_connections`                                                                                                                    |
| Default access   | **Read-only scopes.** Field allowlist in `src/lib/bamboohr/fields.ts`                                                                                                                                                             |
| Who sees what    | CEO, COO and HR admins see everyone; other employees only their own record (`access.ts`)                                                                                                                                          |
| Identity linking | Baxter account ↔ BambooHR employee matched **only** on exact work email, and must be confirmed (`identity.ts`, `bamboohr_identity_links`)                                                                                         |
| Writes           | Exist but are off: `writes.ts` (`create_employee`, `update_fields`, `add_training_record`, `upload_file`) require `BAMBOOHR_WRITES_ENABLED=true`, write scopes, **and** an approved ops action. `assign_packet` is always manual. |
| Sam's tools      | `bamboohr_capabilities`, `bamboohr_find_employee`, `bamboohr_employee_profile`, `bamboohr_onboarding_status`, `bamboohr_documents` (metadata only), `bamboohr_fields` — all read                                                  |
| Routes           | `/api/integrations/bamboohr/*` (OAuth start/callback, status, disconnect…)                                                                                                                                                        |
| Tables           | `bamboohr_connections`, `bamboohr_oauth_states`, `bamboohr_identity_links` (migration 072)                                                                                                                                        |
| Env              | `BAMBOOHR_CLIENT_ID`, `BAMBOOHR_CLIENT_SECRET`, `BAMBOOHR_COMPANY_DOMAIN`, `BAMBOOHR_REDIRECT_URI`, `BAMBOOHR_WRITES_ENABLED`                                                                                                     |

Docs: `docs/sam-operations/bamboohr.md`.
