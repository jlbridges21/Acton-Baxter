# LLM providers — OpenAI and Anthropic

Baxter uses **two** model vendors. Which one a feature uses is decided per-feature, not globally.

```mermaid
flowchart TB
  subgraph OpenAI["OpenAI (OPENAI_API_KEY) — hard dependency"]
    O1["Baxter chat answers<br/>(default provider)"]
    O2["Question routing / semantic classification<br/>BAXTER_ROUTING_MODEL (gpt-4o-mini)"]
    O3["Embeddings<br/>text-embedding-3-small · 1536-dim"]
    O4["Vision / OCR<br/>knowledge images, receipts, order PDFs"]
    O5["PEM NEAT generation<br/>(~6 calls per run)"]
    O6["Inspection audio transcription + item summaries"]
    O7["Property Research narrative<br/>(when AI_PROVIDER=openai)"]
  end
  subgraph Anthropic["Anthropic (ANTHROPIC_API_KEY)"]
    A1["Sam — claude-opus-5-5"]
    A2["Dexter — claude-opus-5-5"]
    A3["Baxter chat answers<br/>(if BAXTER_LLM_PROVIDER=anthropic)"]
    A4["Report attachments (Dexter)"]
    A5["Property Research narrative<br/>(when AI_PROVIDER=anthropic)"]
  end
  D["Deterministic provider<br/>(no LLM — AI_PROVIDER=deterministic)"] --> O7
```

## Who uses what

| Feature                                 | Provider                                                                                                       | Model setting                                                                                                                                                             | Code                                                                            |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Baxter's final answer                   | `BAXTER_LLM_PROVIDER` = `openai` (default) or `anthropic`; optional `BAXTER_LLM_FALLBACK_PROVIDER` for outages | OpenAI: `BAXTER_CHAT_MODEL` → `BAXTER_OPENAI_MODEL` → `OPENAI_MODEL` → `gpt-4o-mini`. Anthropic: `BAXTER_ANTHROPIC_MODEL` → `ANTHROPIC_MODEL` → `claude-3-5-haiku-latest` | `src/lib/baxter-ai/providers.ts`, `openai-provider.ts`, `anthropic-provider.ts` |
| Routing / semantic question type        | **OpenAI only**                                                                                                | `BAXTER_ROUTING_MODEL` (default `gpt-4o-mini`), `BAXTER_ROUTING_TIMEOUT_MS` (4000)                                                                                        | `src/lib/baxter-ai/semantic-question-classification.ts`                         |
| Agent delegation tie-breaks (`aiRoute`) | agent model config                                                                                             | —                                                                                                                                                                         | `src/lib/agents/router.ts`                                                      |
| Embeddings                              | **OpenAI only** (`BAXTER_EMBEDDING_PROVIDER` = `openai` \| `mock`)                                             | `BAXTER_EMBEDDING_MODEL` (`text-embedding-3-small`)                                                                                                                       | `src/lib/knowledge-index/embeddings.ts`                                         |
| Vision / OCR                            | **OpenAI only**                                                                                                | `BAXTER_VISION_MODEL`                                                                                                                                                     | `src/lib/baxter-ai/vision.ts`                                                   |
| Sam, Dexter, any custom agent           | Per-agent config row (`ai_agent_config_versions`) — seeded as Anthropic `claude-opus-5-5`                      | Edited in AI Workspace → Agent Studio                                                                                                                                     | `src/lib/agents/models.ts`, `defaults.ts`                                       |
| PEM NEAT                                | OpenAI                                                                                                         | `PEM_NEAT_OPENAI_MODEL`, `PEM_NEAT_OPENAI_FALLBACK_MODEL`, `PEM_NEAT_REASONING_EFFORT`                                                                                    | `src/lib/pem-neat/openai-client.ts`                                             |
| Property Research narrative             | `AI_PROVIDER` / `PROPERTY_RESEARCH_AI_PROVIDER` = `openai` \| `anthropic` \| `deterministic`                   | `OPENAI_MODEL` / `ANTHROPIC_MODEL`                                                                                                                                        | `src/lib/providers/ai/`                                                         |

## Important: OpenAI is required even when Baxter "uses Anthropic"

- `answer.ts` checks `OPENAI_API_KEY` before calling any model. If the key is missing, company-specific questions return "insufficient knowledge" — even with `BAXTER_LLM_PROVIDER=anthropic`.
- Routing, embeddings and vision only have OpenAI implementations.
- If embeddings fail outside mock mode, semantic search throws and the whole question fails (`searchSemanticKnowledge` calls `embedText` outside its try block).

## Agent loop is provider-neutral

The agent executor (`src/lib/agents/executor.ts`) uses a JSON protocol — the model returns `{"action":"tools", ...}` or `{"action":"final", ...}` — so the same loop runs on OpenAI or Anthropic. See [../01-ai-assistants/routing-and-delegation.md](../01-ai-assistants/routing-and-delegation.md).
