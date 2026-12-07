# Baxter's answer pipeline

Everything — web chat and Slack — goes through one function: `answerBaxterQuestion()` in `src/lib/baxter-ai/answer.ts` (~1,850 lines). It is a long chain of **early returns**: the first step that can answer, does.

```mermaid
flowchart TD
  IN["Question in<br/>web: POST /api/baxter/chat<br/>Slack: slack_baxter_reply job"] --> C1{"1. Command?<br/>/clear · /help"}
  C1 -- yes --> R1["Reset conversation / help text"]
  C1 -- no --> C2["2. Load conversation<br/>last 12 turns · resolve 'try again' / follow-ups"]
  C2 --> C3{"3. Regex classify<br/>classify.ts"}
  C3 -- unsafe --> R3["Canned refusal"]
  C3 --> C4{"4. Governance guards<br/>prompt-extraction? behavior-change?"}
  C4 -- yes --> R4["Refusal / change-control reply"]
  C4 --> C5{"5. Org routing<br/>'who is Sam?', 'what can Dexter do?'"}
  C5 -- yes --> R5["Answer from live agent registry<br/>(no LLM)"]
  C5 --> C6{"6. Delegate?<br/>orchestrator.ts"}
  C6 -- Sam/Dexter --> R6["Specialist agent runs tools<br/>→ answer returned through Baxter"]
  C6 --> C7{"7. Capability help<br/>'how do I use PEM NEAT?'"}
  C7 -- yes --> R7["Capability answer"]
  C7 --> C8{"8. GHL write?<br/>pending confirmation / proposal"}
  C8 -- yes --> R8["Ask user to confirm CRM change"]
  C8 --> C9["9. LLM semantic classification<br/>(OpenAI routing model)"]
  C9 --> C10["10–11. Resource access check · capability help"]
  C10 --> C12["12. Knowledge retrieval<br/>structured + keyword + lexical + semantic (pgvector)<br/>+ jurisdiction rules"]
  C12 --> C13["13. Evidence registry<br/>PEM aggregates → Master Project Log → GHL →<br/>PEM NEATs → Rulebook → Customer dossier"]
  C13 -- confident early answer --> R13["Answer"]
  C13 --> C14["14. Live Slack search<br/>(+ linked project channel)"]
  C14 --> C15{"15. Direct structured answer?<br/>(spreadsheet row etc.)"}
  C15 -- yes --> R15["Answer, no LLM"]
  C15 --> C16{"16. Needs 'which project?'"}
  C16 -- yes --> R16["Clarifying question"]
  C16 --> C17["17. Source-authority hints"]
  C17 --> C18["18. LLM call<br/>system prompt = governance runtime<br/>evidence wrapped as data · JSON output"]
  C18 --> C19["19. Keep only cited sources<br/>→ citations + absolute links"]
  C19 --> C20["20. Save to baxter_messages + baxter_message_sources"]
  C20 --> OUT["Answer + citations<br/>👍/👎 → baxter_message_feedback"]
```

## Step reference

| #     | Step                    | Function / file                                                                                                                                                                                                                                                                     |
| ----- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Commands                | `parseChatCommand` — `commands.ts`                                                                                                                                                                                                                                                  |
| 2     | Conversation & memory   | `getOrCreateConversation`, `getRecentConversationHistory` — `conversations.ts`; `resolveRetryQuestion`, `resolveConceptFollowUp`                                                                                                                                                    |
| 3     | Regex classification    | `classifyBaxterQuestion` — `classify.ts` (identity, company, process, general, conversational, clarification, unsafe)                                                                                                                                                               |
| 4     | Governance guards       | `isPromptExtractionAttempt`, `isStandingBehaviorChangeRequest` — `identity.ts`                                                                                                                                                                                                      |
| 5     | Org routing             | `routeOrganizationRequest` — `src/lib/agents/org-routing.ts`                                                                                                                                                                                                                        |
| 6     | Delegation              | `maybeDelegateBaxterRequest` — `src/lib/agents/orchestrator.ts`                                                                                                                                                                                                                     |
| 7, 11 | Capability help         | `answerCapabilityHelp` — `src/lib/baxter/capability-help.ts`                                                                                                                                                                                                                        |
| 8     | GHL actions             | `handleGhlPendingConfirmation`, `handleGhlWriteProposal` — `ghl-runtime.ts`                                                                                                                                                                                                         |
| 9     | Semantic classification | `classifyQuestionSemantically` (threshold 0.7, regex fallback)                                                                                                                                                                                                                      |
| 10    | Resource check          | `answerResourceAccessCheck` (e.g. "can you open this Doc URL?")                                                                                                                                                                                                                     |
| 12    | Knowledge retrieval     | `retrieveBaxterEvidence` — `context.ts` (top 6, 900-char excerpts)                                                                                                                                                                                                                  |
| 13    | Evidence registry       | `runEvidenceRegistry` — `evidence-registry/orchestrate.ts` (stops at confidence 0.7; handles ambiguous names, multi-part questions)                                                                                                                                                 |
| 14    | Live Slack              | `retrieveSlackForAnswer` — `src/lib/baxter-data/slack/orchestrate.ts`                                                                                                                                                                                                               |
| 15    | Structured answer       | `draftDirectStructuredAnswer` — `knowledge-index`                                                                                                                                                                                                                                   |
| 17    | Source authority        | `classifySourceAuthority` — `source-authority.ts` (hints only; policy in `docs/source-priority.md`)                                                                                                                                                                                 |
| 18    | LLM                     | `getBaxterLlmProvider().generateAnswer` — system prompt from `governance/assemble.ts`, user prompt from `prompts.ts`. Output JSON `{answer, usedSourceNumbers, confidence, insufficientKnowledge, answerMode}`; on insufficient knowledge, expands the cited entry once and retries |
| 19    | Citations               | `mapUsedSourceNumbers`, `dedupeSourceReferences` — `citations.ts`                                                                                                                                                                                                                   |
| 20    | Persist                 | `appendAssistantMessage`                                                                                                                                                                                                                                                            |

## Web vs Slack

|               | Web                                                                                    | Slack                                                               |
| ------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Entry         | `POST /api/baxter/chat` (20 req/min/user, 10-min idempotent replay, `maxDuration` 300) | `/api/slack/events` → `slack_baxter_reply` job                      |
| UI            | `src/components/baxter-chat/*`, on the dashboard `/` and in the AI office              | 👀 reaction while thinking, threaded replies in channels            |
| Feedback      | thumbs buttons → `/api/baxter/feedback`                                                | 👍/👎 reactions + "tell more" modal                                 |
| Agent timeout | 120 s                                                                                  | 40 s (longer work finishes in the background and posts a follow-up) |
