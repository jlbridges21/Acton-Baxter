# Slack

Slack is Baxter's second front door (the web app is the first). Employees DM Baxter or @mention it in channels, use slash commands, and leadership approves Sam's actions with buttons.

```mermaid
sequenceDiagram
  autonumber
  participant U as Slack user
  participant S as Slack
  participant E as /api/slack/events
  participant Q as report_jobs queue
  participant B as answerBaxterQuestion()
  participant A as Sam / Dexter (if delegated)
  U->>S: DM or @Baxter message
  S->>E: Event (signed)
  E->>E: verify HMAC + team allowlist
  E->>E: dedupe (slack_event_receipts)
  E->>Q: enqueue slack_baxter_reply
  E-->>S: 200 OK (fast ack)
  Q->>B: processed in after() (cron is backup)
  B->>S: add 👀 reaction
  B->>A: delegate when specialist work
  A-->>B: answer + citations
  B->>S: chat.postMessage (threaded in channels)
  U->>S: 👍 / 👎 reaction
  S->>E: reaction event → baxter_message_feedback
```

## Endpoints

| Route                                                                   | Purpose                                                                                                     |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `POST /api/slack/events`                                                | Messages, mentions, App Home, reactions (feedback + monitoring)                                             |
| `POST /api/slack/interactions`                                          | Buttons and modals: feedback "tell more", `/new-project` modal, **Sam approval buttons** (`sam_approval_*`) |
| `POST /api/slack/commands/{property,pem,recall,new-project,help,clear}` | Slash commands                                                                                              |
| `/api/slack/search/oauth/{start,callback}`                              | Per-user Slack Search tokens (lets Baxter search Slack as that user)                                        |
| `/api/slack/oauth/callback`                                             | **Stub** — v1 setup uses a manually installed bot token                                                     |

All inbound requests are verified with the Slack signing secret (HMAC-SHA256, 5-minute window) in `src/lib/slack/verify.ts`, then checked against `SLACK_ALLOWED_TEAM_IDS`.

## Slash commands

Catalog: `src/lib/slack/slash-command-catalog.ts` (a test keeps it in sync with `docs/slack-app-manifest.yaml`).

| Command                   | What happens                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `/property <address>`     | Geocodes, creates a Property Research report, enqueues `property_research` + `slack_completion_notification` jobs; posts the link when done |
| `/pem`                    | Ephemeral link to the PEM NEAT tool                                                                                                         |
| `/recall <query>`         | Searches Slack history and answers via Baxter                                                                                               |
| `/new-project [customer]` | Opens the New Project Setup modal (team + user allowlists)                                                                                  |
| `/help`                   | Lists Baxter's capabilities                                                                                                                 |
| `/clear`                  | Resets the Baxter conversation                                                                                                              |

## How Baxter reads Slack for answers

Slack is **not indexed**. When a question needs Slack context, Baxter searches live (`assistant.search.context`, `conversations.history`) in `src/lib/baxter-data/slack/orchestrate.ts`, and can follow a GoHighLevel customer to its project channel. Access is limited to what the bot / the user's Slack Search token can see.

## Sam's leadership approvals

Sam's ops actions that need CEO/COO approval are posted to the private channel in `SAM_LEADERSHIP_SLACK_CHANNEL` with Approve / Reject buttons (`src/lib/ops/slack-approvals.ts`). Overriding a QA BLOCK needs a typed reason (≥10 chars).

## Tables

`slack_event_receipts`, `slack_processed_events`, `slack_user_mappings` (Slack user ↔ Baxter user), `slack_user_profiles`, `slack_channel_profiles`, `slack_search_connections`, `slack_search_oauth_states`.

## Config

`ENABLE_SLACK_INTEGRATION` (default **false**), `SLACK_SIGNING_SECRET`, `SLACK_BOT_TOKEN`, `SLACK_ALLOWED_TEAM_IDS` (required), `SLACK_ALLOWED_CHANNEL_IDS`, `SLACK_ALLOWED_USER_IDS`, `SLACK_ENABLE_DMS`, `SLACK_ENABLE_CHANNEL_MENTIONS`, `ENABLE_SLACK_SEARCH`, `SLACK_TOKEN_ENCRYPTION_KEY`, `SAM_LEADERSHIP_SLACK_CHANNEL`.

Setup docs: `docs/slack-setup.md`, `docs/slack-bot.md`, `docs/slack-app-manifest.yaml`.
