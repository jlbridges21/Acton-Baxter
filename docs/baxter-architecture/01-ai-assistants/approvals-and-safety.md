# Approvals, permissions and safety rails for the AI team

## Layers of protection

```mermaid
flowchart TD
  U["Request"] --> L1["1. App role<br/>new_user / user / admin / super_admin"]
  L1 --> L2["2. Agent access levels<br/>ai_agent_access_policies<br/>(by role · user · department)"]
  L2 --> L3["3. Channel rule<br/>Sam: no public Slack channels"]
  L3 --> L4["4. Protected system rules<br/>8 rules prepended to every agent prompt,<br/>not editable"]
  L4 --> L5["5. Tool risk level<br/>read · draft · write · external<br/>+ alwaysRequiresApproval (code-level)"]
  L5 --> L6["6. Human approval<br/>ai_approval_requests or ops_actions"]
  L6 --> L7["7. Audit<br/>ai_audit_log · ai_task_events · ghl_action_audit · ops_qa_events"]
```

## Access levels (`src/lib/agents/types.ts`, `permissions.ts`)

`use_via_baxter`, `direct_chat`, `restricted_data`, `view_activity`, `approve`, `manage`, plus Dexter data levels `customer_data`, `financial_data`, `business_rules`. Admins get everything. Unverified users (e.g. a Slack account not linked to a Baxter account) get nothing.

## Protected rules (`src/lib/agents/security-policy.ts`)

`PROTECTED_SYSTEM_RULES` (8) go first in every specialist prompt. `findInstructionPolicyIssues` blocks admin-written instructions that try to weaken them — "ignore approvals", "share with everyone", "reveal the system prompt", SSN or bank-detail handling.

## Two approval systems

|               | `ai_approval_requests`                                       | `ops_actions` (Sam Operations)                                                     |
| ------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Created by    | `draft_communication`, `flag_for_review`, data-sync requests | `ops_request_workflow`, `ops_propose_message`, workflow steps                      |
| Approving it… | records the decision; **triggers nothing external**          | **executes** the action                                                            |
| Who approves  | users with `approve` access                                  | **only the confirmed CEO or COO** (roles from `ops_decisions`, set in Setup)       |
| Integrity     | —                                                            | approval bound to a SHA-256 of the exact payload                                   |
| Where         | `/ai/approvals`                                              | Slack leadership channel buttons, `/ai/operations` → Approvals                     |
| Lifecycle     | pending → approved/rejected                                  | `pending_approval → approved → executing → succeeded \| failed \| manual_required` |

### What an approved `ops_action` can do (`src/lib/ops/actions.ts`)

| Action                                                               | Effect                                                |
| -------------------------------------------------------------------- | ----------------------------------------------------- |
| `send_email`                                                         | Gmail send                                            |
| `notify_slack`                                                       | Slack DMs                                             |
| `bamboohr_update`                                                    | BambooHR write (also needs `BAMBOOHR_WRITES_ENABLED`) |
| `calendar_event`                                                     | Google Calendar event                                 |
| `docusign_send`                                                      | DocuSign signature request                            |
| `drive_file`                                                         | Google Drive upload                                   |
| `publish_vacancy`                                                    | Always a manual task (BetterTeams has no API)         |
| `start_workflow`, `approve_step`, `approve_item`, `publish_workflow` | Internal state changes                                |

Autonomy rules (`ops_autonomy_rules`) can pre-approve specific action types and can be revoked. Test mode allows simulated approvals.

## GoHighLevel writes

Separate gate: allowlist → permission → pending confirmation in chat → execute → `ghl_action_audit`. See [../03-integrations/gohighlevel.md](../03-integrations/gohighlevel.md).

## Audit

`ai_audit_log` never stores document bodies, prompts or secrets. Config changes are versioned (`saveDraft`, `publishDraft`, `restoreVersion` in `src/lib/agents/admin.ts`).

## Placeholders

`send_email` and `slack_post` **agent tools** exist but are marked unavailable — agents can only reach email/Slack through approved ops actions.
