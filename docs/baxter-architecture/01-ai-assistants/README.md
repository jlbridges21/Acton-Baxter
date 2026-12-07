# The AI team — Baxter, Sam and Dexter

Baxter is not one chatbot. It is an **orchestrator** ("AI CEO") with two specialist agents reporting to it. Employees only ever talk to Baxter (web chat or Slack); Baxter decides whether to answer itself or hand the work to a specialist.

```mermaid
flowchart TB
  EMP["Employee<br/>web chat · Slack DM · @Baxter · /commands"]
  subgraph Exec["Executive Office"]
    BAX["🐱 BAXTER — orchestrator / 'AI CEO'<br/>Model: env-driven (OpenAI default)<br/>Answers from Knowledge, Rulebook, GHL, PEM NEATs,<br/>Master Project Log, Slack. No tools of its own."]
  end
  subgraph HR["HR, Administration & Legal"]
    SAM["🐈‍⬛ SAM — HR / Admin / Legal Ops Coordinator<br/>Claude claude-opus-5-5 · sensitivity: confidential<br/>~30 tools · DMs only (no public channels)"]
  end
  subgraph BI["Business Intelligence & Analytics"]
    DEX["🐶 DEXTER — Reporting & Data Analytics<br/>Claude claude-opus-5-5 · sensitivity: internal<br/>~60 tools · public channels allowed"]
  end
  EMP --> BAX
  BAX -- "delegates HR / onboarding /<br/>contracts / insurance" --> SAM
  BAX -- "delegates reports / JobTread /<br/>job money questions" --> DEX
  SAM --> S1["BambooHR (read)"]
  SAM --> S2["Sam Operations workflows<br/>(ops_* tables)"]
  SAM --> S3["HR lifecycle checklist<br/>+ package kit / QA"]
  SAM -. "approved actions only" .-> S4["Gmail · Calendar · Drive<br/>DocuSign · Slack DMs · BambooHR writes"]
  DEX --> D1["JobTread cache (jt_*)"]
  DEX --> D2["Reporting engine (bi_*)"]
  DEX --> D3["Live JobTread job API"]
  LEAD["CEO / COO"] -- "approve in Slack or /ai/operations" --> S4
```

|                     | Baxter                                                        | Sam                                                | Dexter                                                       |
| ------------------- | ------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| Role                | Orchestrator, company Q&A                                     | HR, admin & legal operations                       | Reporting & data analytics                                   |
| Avatar in AI Office | voxel cat                                                     | tuxedo cat                                         | voxel dog                                                    |
| Model               | `BAXTER_LLM_PROVIDER` (OpenAI `gpt-4o-mini` default)          | Anthropic `claude-opus-5-5`, effort low, 4k tokens | Anthropic `claude-opus-5-5`, effort medium, 16k tokens       |
| Budget per request  | —                                                             | 4 iterations · 6 tool calls · 90 s · $1            | 14 iterations · 24 tool calls · 260 s · 600k tokens · $4     |
| Tools               | none (answer pipeline)                                        | Knowledge, ops workflows, BambooHR, lifecycle, kit | Reports, catalog, groups, sync, metrics, financial, live job |
| Never does          | —                                                             | Payroll, finance, subcontractor ops                | Writes to JobTread                                           |
| Who can use         | All approved users                                            | **Admins only until HR staff are granted access**  | All approved users                                           |
| Defined in          | `src/lib/agents/defaults.ts` (`BAXTER_DELEGATION_GUIDELINES`) | `defaults.ts`, `seed.ts`                           | `defaults.ts` (`DEXTER_TOOLS`)                               |

After first seed the **database is the source of truth** for each agent's config (`ai_agent_config_versions`, versioned draft → publish → restore). Admins can create additional agents at `/ai/agents/new`, but can only enable tools that exist in code.

## Files in this folder

| File                                                     | Read it to understand                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------ |
| [baxter-answer-pipeline.md](baxter-answer-pipeline.md)   | Step by step: how a question becomes an answer                     |
| [knowledge-and-retrieval.md](knowledge-and-retrieval.md) | What Baxter knows and how it searches it                           |
| [governance.md](governance.md)                           | Baxter's rules, capability registry, evaluations, kill switches    |
| [routing-and-delegation.md](routing-and-delegation.md)   | How Baxter picks Sam vs Dexter vs itself; the agent execution loop |
| [sam.md](sam.md)                                         | Sam's tools, HR lifecycle, package kit, BambooHR                   |
| [dexter.md](dexter.md)                                   | Dexter's tools, JobTread, reporting engine                         |
| [approvals-and-safety.md](approvals-and-safety.md)       | Permissions, approvals, protected rules, audit                     |
| [ai-office.md](ai-office.md)                             | The animated `/ai` office and AI Workspace pages                   |
