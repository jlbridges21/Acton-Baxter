# AI Workspace and the animated AI Office

## AI Workspace pages

| Route                         | What it is                                                                                                                  |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `/ai`                         | **The AI Office** — animated scene of Baxter, Sam and Dexter at work, plus the Ask Baxter chat                              |
| `/ai/agents`                  | Agent directory                                                                                                             |
| `/ai/agents/new`              | New-agent wizard                                                                                                            |
| `/ai/agents/[slug]`           | **Agent Studio** — instructions, model, tools, access policies, versions (draft/publish/restore), sandbox test chat, avatar |
| `/ai/tasks`, `/ai/tasks/[id]` | Every delegated task with its event timeline                                                                                |
| `/ai/approvals`               | Pending approval requests                                                                                                   |
| `/ai/mission-control`         | Live overview of agent status and activity                                                                                  |
| `/ai/knowledge`               | Agent knowledge library (`ai_knowledge_*`)                                                                                  |
| `/ai/operations`              | Sam Operations Studio (see [sam.md](sam.md))                                                                                |
| `/ai/workspace`               | Workspace settings incl. animation (needs `canAdministerWorkspace`)                                                         |
| `/ai/onboarding/*`            | Legacy placeholder onboarding (superseded by Sam's lifecycle workflows)                                                     |

APIs: `src/app/api/ai/**` (34 routes).

## The office animation

```mermaid
flowchart LR
  subgraph Client["Browser only — no DB or LLM calls"]
    AMB["Ambient idle behaviour<br/>wander · desk · coffee"]
    NAV["A* navigation · camera · depth sorting"]
  end
  subgraph Server["Task-driven"]
    RS[("ai_agent_runtime_status")]
    DEL[("delegation / ai_tasks rows")]
  end
  RS & DEL -->|"ids + statuses only"| DIR["Office director<br/>src/components/ai/office/*"]
  AMB & NAV --> DIR
  DIR --> SCN["Baxter (voxel cat) hands task<br/>to Sam (tuxedo cat) or Dexter (voxel dog)"]
```

- Code: `src/components/ai/office.tsx` + `office/*`; engine in `src/lib/office/*` (character state machine, A* pathing, camera, decor, sprite packs, task coordinator); layouts in `src/lib/agents/office-layout.ts`; hand-off events in `office-activity.ts`.
- Sprites: `public/animations/{baxter,sam,dexter}/`, normalized by `scripts/normalize-sprite-packs.mjs`.
- Settings: `ai_workspace_settings.animation_settings` (migration 069).
- Docs: `docs/ai-office-animation.md`.
