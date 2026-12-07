# Routing and delegation — how Baxter picks who answers

```mermaid
flowchart TD
  Q["Question reaches Baxter"] --> ORG{"Org stage<br/>interpretOrgRequest()"}
  ORG -- "agent_info · agent_status ·<br/>org_roster · capability_inventory" --> REG["Answer from live registry<br/>(no model call)"]
  ORG -- "clarify ('Sam the agent or Sam Johnson?')" --> CL["One clarifying question"]
  ORG -- "CRM/employee name collision" --> SKIP["skipDelegation"]
  ORG -- "agent_task / none" --> DEL{"Delegation stage<br/>routeRequest()"}
  DEL -- "explicit: 'ask Sam…'" --> T["Target agent"]
  DEL --> SC["Rules score:<br/>keywords (0.35 each, cap 0.7)<br/>+ similarity to ± examples"]
  SC -- "≥ 0.6" --> T
  SC -- "< 0.15" --> BAX["Baxter answers itself"]
  SC -- "borderline" --> AIR["aiRoute() — LLM tie-break<br/>can split mixed request"]
  AIR --> T
  AIR --> BAX
  T --> CHK{"Access checks<br/>verified user? use_via_baxter?<br/>public channel allowed?"}
  CHK -- no --> DENY["Polite denial"]
  CHK -- yes --> EXE["Executor loop"]
```

## Stage 1 — organization routing

`src/lib/agents/org-routing.ts` (`routeOrganizationRequest`) and `intent.ts` (`interpretOrgRequest`). Intents: `agent_info`, `agent_can_help`, `agent_status`, `org_roster`, `capability_inventory`, `agent_task`, `clarify`, `none`. Resolves pronouns ("ask her" → Sam). 1.5 s timeout per lookup, 60 s back-off on failure. Kill switch: `BAXTER_ORG_ROUTING=off`.

## Stage 2 — delegation

`orchestrator.ts` (`maybeDelegateBaxterRequest`) → `router.ts` (`routeRequest`). Baxter's `routerMode` is `hybrid` (rules + AI tie-break) or `rules`. The text that tells Sam and Dexter apart is `BAXTER_DELEGATION_GUIDELINES` in `defaults.ts`; Dexter's job keywords are `DEXTER_JOB_KEYWORDS` (bare "budget" deliberately excluded — it usually means a customer's budget).

Only **active** specialists with a valid published config are targets. Delegation depth is hard-coded to 1 (`maxDelegationDepth` exists in config but is not enforced).

## The executor loop (how an agent actually works)

```mermaid
sequenceDiagram
  participant B as Baxter
  participant X as Executor (executor.ts)
  participant M as Agent model (Claude)
  participant T as Tools (TOOL_REGISTRY)
  participant AP as Approvals
  B->>X: task (ai_tasks row, lease held)
  loop until final or limits hit
    X->>M: prompt = protected rules + agent instructions + history
    M-->>X: {"action":"tools", calls:[…≤5]}
    X->>T: run read/draft tools
    T-->>X: results (+ citable documents)
    X->>AP: write/external tools → create approval row instead
  end
  M-->>X: {"action":"final", answer, citations}
  X->>X: drop citations to docs tools didn't return
  X-->>B: answer → user
```

- Provider-neutral JSON protocol (works on OpenAI or Anthropic).
- ≤5 tool calls per turn, bounded by the agent's iteration / token / cost / time limits; loop detection and cancellation.
- Tasks: `ai_tasks` + `ai_task_events`; statuses `queued → running → awaiting_approval → completed | failed | cancelled`. Idempotency key `baxter:{channel}:{messageId}`.
- Long work becomes an `ai_agent_task` job on the shared queue (retries 20 s → 60 s, stale-lease recovery) and can post a Slack follow-up when done.
- Live status for the office animation: `ai_agent_runtime_status`.
