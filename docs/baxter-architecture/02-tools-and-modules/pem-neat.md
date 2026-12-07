# PEM NEAT — Notes · Email · Assessment · Transcript

**Business purpose:** after a Partnership Evaluation Meeting (sales meeting), paste the transcript and get meeting notes, a customer follow-up email, a **graded** sales assessment, sales & project intelligence, and BuilderTrend handoff fields — then push key fields into GoHighLevel.

|                  |                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------- |
| Routes           | `/pem-neats`, `/new`, `/[id]`, `/[id]/edit`                                                    |
| Slack            | `/pem` (link to the tool)                                                                      |
| Code             | `src/lib/pem-neat/`; chat-side data in `src/lib/baxter-data/pem-neats`                         |
| APIs             | `/api/pem-neats/*` (generate, status, GHL sync, salespeople)                                   |
| Tables           | `pem_neats` (soft delete, `prospect_names[]`), `pem_neat_generations` (stages, traces)         |
| Job              | `pem_neat_generate` (runs via `after()`; cron is backup)                                       |
| AI               | OpenAI, ~6 calls per run (`PEM_NEAT_OPENAI_MODEL`)                                             |
| Grading standard | Versioned in Governance (surface `pem_neat_grading`), fallback `pem-neat-grading-meta.ts`      |
| GHL              | "Sync to GHL" → inbound workflow webhook with `jt_*` keys (`ghl-sync.ts`, `PEM_NEAT_GHL_SYNC`) |
| Export           | Print to PDF, copy buttons                                                                     |

```mermaid
flowchart LR
  T["Transcript + salesperson + prospect"] --> J["pem_neat_generate job"]
  J --> S1["Notes"] & S2["Follow-up email"] & S3["Assessment<br/>(graded vs governance standard)"] & S4["Sales / project intelligence"] & S5["BuilderTrend handoff fields"]
  S1 & S2 & S3 & S4 & S5 --> G[("pem_neat_generations")]
  G --> UI["/pem-neats/[id]"]
  UI -->|"Sync to GHL"| GHL["GoHighLevel workflow webhook"]
  G --> BAX["Baxter can answer<br/>'how did the Smith PEM go?'<br/>and PEM aggregates"]
```

**Known gaps:** hard-fail validation path declared but not wired; every user can read every transcript.

Deep docs: `docs/modules/partnership-evaluation-meeting-neat/`, `docs/pem-neat/`.
