# Environment variables

Names only — **no values are recorded here.** Values live in Vercel project settings and in each developer's `.env.local`. Validation schemas: `src/lib/env.ts` (server) and `src/lib/env.public.ts` (browser). If server env validation fails, middleware redirects to `/login`.

Legend: ⚑ = feature/kill switch, 🔑 = secret.

## Core platform

| Variable                                                     | Purpose                                       |
| ------------------------------------------------------------ | --------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`  | Supabase project (browser-safe)               |
| `SUPABASE_SERVICE_ROLE_KEY` 🔑                               | Server-only, bypasses RLS                     |
| `CRON_SECRET` 🔑 (`INTERNAL_CRON_SECRET` legacy alias)       | Bearer token for `/api/internal/process-jobs` |
| `APP_BASE_URL`, `NEXT_PUBLIC_APP_URL`                        | Absolute links in Slack messages, emails      |
| `NEXT_PUBLIC_APP_VERSION`, `NEXT_PUBLIC_GIT_SHA`, `VERCEL_*` | Build/deployment info shown in diagnostics    |
| `REPORTS_ACTION_SECRET` 🔑                                   | Signs Reports actions                         |

## AI / LLM

| Variable                                                                                                                                    | Purpose                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `OPENAI_API_KEY` 🔑, `OPENAI_MODEL`                                                                                                         | OpenAI (required — see [llm-providers.md](llm-providers.md))                |
| `ANTHROPIC_API_KEY` 🔑, `ANTHROPIC_MODEL`                                                                                                   | Anthropic                                                                   |
| `BAXTER_CHAT_ENABLED` ⚑                                                                                                                     | Turns web chat on/off (503 when off)                                        |
| `BAXTER_LLM_PROVIDER`, `BAXTER_LLM_FALLBACK_PROVIDER`                                                                                       | Baxter answer provider + outage fallback                                    |
| `BAXTER_CHAT_MODEL`, `BAXTER_OPENAI_MODEL`, `BAXTER_OPENAI_FALLBACK_MODEL`, `BAXTER_ANTHROPIC_MODEL`, `BAXTER_REASONING_EFFORT`             | Baxter answer model                                                         |
| `BAXTER_ROUTING_MODEL`, `BAXTER_ROUTING_TIMEOUT_MS`                                                                                         | Question classification                                                     |
| `BAXTER_EMBEDDING_PROVIDER`, `BAXTER_EMBEDDING_MODEL`                                                                                       | Embeddings                                                                  |
| `BAXTER_VISION_PROVIDER`, `BAXTER_VISION_MODEL`                                                                                             | OCR / vision                                                                |
| `BAXTER_ORG_ROUTING` ⚑                                                                                                                      | `off` disables agent-roster routing                                         |
| `AI_WORKFORCE_DELEGATION_ENABLED` ⚑                                                                                                         | `false` stops Baxter delegating to Sam/Dexter                               |
| `BAXTER_ALERTS` ⚑, `BAXTER_SNAPSHOTS` ⚑                                                                                                     | Financial alerts / weekly snapshots                                         |
| `AI_PROVIDER`, `PROPERTY_RESEARCH_AI_PROVIDER`                                                                                              | Property Research narrative provider (`openai`/`anthropic`/`deterministic`) |
| `PEM_NEAT_OPENAI_MODEL`, `PEM_NEAT_OPENAI_FALLBACK_MODEL`, `PEM_NEAT_REASONING_EFFORT`, `PEM_NEAT_TIMEOUT_MS`, `PEM_NEAT_MAX_OUTPUT_TOKENS` | PEM NEAT generation                                                         |

## Slack

`ENABLE_SLACK_INTEGRATION` ⚑ (default false), `SLACK_SIGNING_SECRET` 🔑, `SLACK_BOT_TOKEN` 🔑, `SLACK_APP_TOKEN` 🔑, `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` 🔑, `SLACK_COMMAND_NAME`, `SLACK_ALLOWED_TEAM_IDS` (required), `SLACK_ALLOWED_CHANNEL_IDS`, `SLACK_ALLOWED_USER_IDS`, `SLACK_ENABLE_DMS` ⚑, `SLACK_ENABLE_CHANNEL_MENTIONS` ⚑, `SLACK_REPORT_USER_ID`, `ENABLE_SLACK_SEARCH` ⚑, `SLACK_SEARCH_USER_TOKEN` 🔑, `SLACK_SEARCH_OAUTH_REDIRECT_URI`, `SLACK_TOKEN_ENCRYPTION_KEY` 🔑, `SAM_LEADERSHIP_SLACK_CHANNEL`.

## Google

`GOOGLE_AUTH_MODE`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` 🔑, `GOOGLE_OAUTH_REDIRECT_URI`, `GOOGLE_OAUTH_ALLOWED_DOMAINS`, `GOOGLE_OAUTH_ALLOWED_EMAILS`, `GOOGLE_TOKEN_ENCRYPTION_KEY` 🔑, `GOOGLE_PROJECT_ID`, `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY` 🔑, `GOOGLE_IMPERSONATED_USER`, `GOOGLE_DRIVE_ROOT_FOLDER`, `GOOGLE_SYNC_ENABLED` ⚑, `GOOGLE_SYNC_INTERVAL_MINUTES`, `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `GOOGLE_MAPS_SERVER_API_KEY` 🔑, `GOOGLE_MAPS_API_KEY` 🔑, `SITE_INSPECTION_STREET_VIEW_FETCH` ⚑.

Knowledge import limits: `KNOWLEDGE_UPLOAD_MAX_MB`, `KNOWLEDGE_IMPORT_MAX_CHARACTERS`, `KNOWLEDGE_IMPORT_MAX_ROWS`, `KNOWLEDGE_IMPORT_MAX_SHEETS`, `KNOWLEDGE_PDF_MAX_PAGES`, `KNOWLEDGE_PDF_EXTRACTION_TIMEOUT_MS`.

## GoHighLevel

`ENABLE_GHL_INTEGRATION` ⚑ (default false), `GHL_AUTH_MODE`, `GHL_PRIVATE_INTEGRATION_TOKEN` 🔑, `GHL_LOCATION_ID`, `GHL_API_BASE_URL`, `GHL_CLIENT_ID`, `GHL_CLIENT_SECRET` 🔑, `GHL_REDIRECT_URI`, `GHL_TOKEN_ENCRYPTION_KEY` 🔑, `GHL_EXPECTED_SCOPES`, `ENABLE_GHL_WRITES_FOR_SALES` ⚑, `PEM_NEAT_GHL_SYNC` ⚑, `PEM_NEAT_GHL_WEBHOOK_URL`, `CONFIGURATOR_GHL_SYNC` ⚑.

## JobTread

`JOBTREAD_GRANT_KEY` 🔑, `JOBTREAD_ORGANIZATION_ID`, `JOBTREAD_SYNC_ENABLED` ⚑, `JOBTREAD_DAILY_SYNC` ⚑, `JOBTREAD_E2E_FIXTURE` (tests).

## BambooHR

`BAMBOOHR_CLIENT_ID`, `BAMBOOHR_CLIENT_SECRET` 🔑, `BAMBOOHR_COMPANY_DOMAIN`, `BAMBOOHR_REDIRECT_URI`, `BAMBOOHR_WRITES_ENABLED` ⚑.

## Property data

`RENTCAST_API_KEY` 🔑, `RENTCAST_BASE_URL`, `ATTOM_API_KEY` 🔑 (unset = RentCast-only), `ATTOM_BASE_URL`, `EXTERNAL_API_TIMEOUT_MS`, `EXTERNAL_API_MAX_RETRIES`, `ALLOW_MOCK_FALLBACK` ⚑, `ENABLE_MOCK_RESEARCH` ⚑.

## Configurator (public site)

`CONFIGURATOR_PUBLIC_HOST` (default `design.actonadu.com`), `CONFIGURATOR_LOCATION_SECRET` 🔑, `CONFIGURATOR_LOCAL_MODE`, `CONFIGURATOR_DISABLE_SEED`, `CONFIGURATOR_GTM_ID`.

## Testing only

`E2E_TEST_AUTH_BYPASS` (ignored in production), `E2E_TEST_USER_EMAIL`, `E2E_TEST_USER_ID`, `E2E_TEST_USER_NAME`, `E2E_TEST_USER_ROLE`, `RUN_LIVE_INTEGRATION_TESTS`.

## Gotchas

- **Missing from `.env.example`:** all `JOBTREAD_*`, `REPORTS_ACTION_SECRET`, `BAMBOOHR_WRITES_ENABLED`.
- **Unused:** `MAPBOX_ACCESS_TOKEN` is declared in `env.ts` but nothing reads it.
- **One encryption key wins for everything.** `src/lib/security/secret-box.ts` (AES-256-GCM) uses the first set of `GHL_TOKEN_ENCRYPTION_KEY` → `GOOGLE_TOKEN_ENCRYPTION_KEY` → `SLACK_TOKEN_ENCRYPTION_KEY` for **all** stored OAuth tokens (Google, GHL, Slack, BambooHR). Changing or removing that key breaks every stored connection.
