# Baxter governance, capabilities and evaluations

## Governance prompt (what Baxter is allowed to be)

```mermaid
flowchart LR
  subgraph Fixed["Fixed in code"]
    ORD["Section order + 0–5 instruction hierarchy"]
  end
  subgraph Editable["Editable by admins (/admin/baxter/governance)"]
    S["identity · confidentiality · evidence · scope ·<br/>change_control · culture · brand ·<br/>value_proposition · style"]
  end
  OWN["Domain owners<br/>governance_domain_owners"] --> APP["Per-section approvals<br/>governance_section_approvals"]
  S --> APP --> GATE{"getActivationGate"}
  GATE -- all approved --> ACT["Active version<br/>governance_versions"]
  ORD --> RUN["assembleBaxterRuntime()<br/>= Baxter system prompt"]
  ACT --> RUN
  CAP["Capability registry<br/>(live health)"] --> RUN
```

- Code: `src/lib/baxter-ai/governance/*`. Falls back to compiled defaults if the DB has nothing.
- Two **surfaces**: `baxter_runtime` (chat) and `pem_neat_grading` (PEM NEAT grading standard).
- Source documents: `docs/baxter/baxter-governance-v1-1.md`, `baxter-runtime-prompt-v1-1.md`, `Acton-ADU-Brand-Guide.md`, `Acton-ADU-Culture-Guide-2026.md`, `Value-Proposition-Playbook.md`.

## Capability registry (what Baxter says it can do)

`src/lib/baxter/capability-registry.ts` — ~20 capabilities (web/Slack chat, Slack search, Knowledge Center, PEM NEAT, Property Research, JobTread reports, Project Setup, Customer Center, GoHighLevel, Process Rulebook, process monitoring, admin consoles, general writing). Each is switched on from **live health** (is GHL configured? Slack Search connected? tool enabled?), so Baxter never claims a capability that's down. `getClaimedCapabilitiesAndLimitations` adds a fixed baseline of limitations (e.g. "not a decision-maker", "no BuilderTrend API").

## Evaluations

| What                                                                                        | Where                                                                                                              |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Golden answer evals (17 categories: identity, structured lookups, citations, Slack recall…) | `src/lib/baxter-ai/evaluations.ts`, tables `baxter_eval_cases`, `baxter_eval_runs`; UI `/admin/baxter/evaluations` |
| Org-routing evals (does "ask Sam…" go to Sam?)                                              | `src/lib/agents/org-eval.ts`, `tests/unit/baxter-org-eval.test.ts`                                                 |
| Router regression (replay every specialist's examples)                                      | `POST /api/ai/routing/regression`                                                                                  |
| Diagnostics, retrieval inspector, launch readiness                                          | `/admin/baxter/diagnostics`, `/admin/baxter/launch-readiness`                                                      |
| User feedback                                                                               | `/admin/baxter/feedback` (from `baxter_message_feedback`)                                                          |

## Kill switches

| Switch                                                                 | Effect                                               |
| ---------------------------------------------------------------------- | ---------------------------------------------------- |
| `BAXTER_CHAT_ENABLED=false`                                            | Web chat returns 503                                 |
| `ENABLE_SLACK_INTEGRATION=false`                                       | Slack ignored (default)                              |
| `ENABLE_SLACK_SEARCH=false`                                            | No live Slack search                                 |
| `SLACK_ALLOWED_*`, `SLACK_ENABLE_DMS`, `SLACK_ENABLE_CHANNEL_MENTIONS` | Narrow who/where in Slack                            |
| `BAXTER_ORG_ROUTING=off`                                               | No agent-roster answers                              |
| `AI_WORKFORCE_DELEGATION_ENABLED=false`                                | Baxter stops delegating                              |
| Pause an agent in Agent Studio                                         | Agent no longer a delegation target                  |
| `PROCESS_MONITORING_UI_ENABLED=false` (hard-coded)                     | Process Monitoring UI hidden; backend jobs still run |

## Process monitoring (hidden)

Monitoring sweeps (`baxter_monitor_sweep` job) compare GHL pipeline stages to the Process Rulebook and record findings (`monitoring_findings`); alerts can be delivered to Slack (`baxter_alert_delivery`). UI is behind the flag above. Docs: `docs/baxter/baxter-monitoring.md`.
