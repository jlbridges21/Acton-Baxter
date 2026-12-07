# What Baxter knows — knowledge sources and retrieval

```mermaid
flowchart LR
  subgraph Indexed["Indexed (stored in Supabase)"]
    D1["Google Drive (admin-selected)<br/>auto-approved"]
    D2["Employee Drive import<br/>draft → admin approves"]
    D3["Uploads: PDF, DOCX, XLSX, CSV, text"]
    D4["Manual Knowledge Center entries"]
    KE[("knowledge_entries<br/>+ revisions")]
    KU[("knowledge_units<br/>chunks · pages · slides · OCR · sheet rows<br/>+ 1536-dim embeddings")]
    JR[("jurisdiction_rules")]
    RB[("Process Rulebook<br/>stages · steps · RACI")]
  end
  subgraph Live["Live (queried at answer time, not indexed)"]
    L1["GoHighLevel CRM"]
    L2["PEM NEATs"]
    L3["Master Project Log"]
    L4["Customer dossier"]
    L5["Slack search"]
  end
  D1 & D2 & D3 & D4 --> KE --> KU
  Q["Question"] --> RET["retrieveBaxterEvidence<br/>structured + keyword + lexical + semantic"]
  KU --> RET
  JR --> RET
  Q --> REG["Evidence registry"]
  RB & L1 & L2 & L3 & L4 --> REG
  Q --> L5
  RET & REG & L5 --> LLM["LLM answer with citations"]
```

## Indexed knowledge

| Source                           | How it gets in                                                                 | Status on arrival                          | Code                                     |
| -------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------ | ---------------------------------------- |
| Google Drive (admin)             | `google_knowledge_sync` job every 180 min; skipped if content hash unchanged   | **approved**                               | `src/lib/connectors/google/sync.ts`      |
| Employee "import from my Drive"  | `knowledge_drive_ingest` job, one-time snapshot                                | **draft** (not retrievable until approved) | `src/lib/knowledge/user-drive-ingest.ts` |
| File upload                      | `src/lib/knowledge-import/*` (pdf, docx, xlsx, csv, text), content-hash dedupe | admin choice                               | bucket `knowledge-uploads`               |
| Manual entries                   | Knowledge Center (`/knowledge`, `/admin/knowledge`)                            | draft/approved                             | `src/lib/knowledge/`                     |
| Jurisdiction building-code rules | `/admin/jurisdictions`                                                         | —                                          | `src/lib/jurisdictions/rules-store.ts`   |
| Process Rulebook                 | `/admin/baxter/rulebook` (versioned)                                           | —                                          | `src/lib/rulebook/`                      |

Only `approved` + `internal`-visibility entries are retrievable. Only admins manage entries.

**Indexing:** `indexKnowledgeEntry` (`src/lib/knowledge-index/reindex.ts`) splits entries into `knowledge_units` (sections, PDF pages, slides, OCR text, spreadsheet rows) and embeds them with OpenAI `text-embedding-3-small`. Vector search: `match_knowledge_units` RPC (pgvector, ivfflat), with in-memory cosine fallback.

## Retrieval modes (combined, then ranked & deduped)

1. **Structured** — `searchStructuredKnowledge` (spreadsheet rows, aliases, normalized values)
2. **Keyword** — `searchApprovedKnowledge` (scores all approved entries in JS)
3. **Lexical** — `searchLexicalKnowledge`
4. **Semantic** — `searchSemanticKnowledge` (embeddings)
5. **Jurisdiction rules** — only for building-code questions

Then `rankAndDedupeEvidence` + `detectHighConfidenceConflicts`. Planner: `src/lib/knowledge-index/query-planner.ts`.

## Two separate knowledge systems (don't confuse them)

|         | Baxter Knowledge                       | AI Workforce knowledge                          |
| ------- | -------------------------------------- | ----------------------------------------------- |
| Used by | Baxter answers                         | Sam / Dexter `knowledge_search` tool            |
| Tables  | `knowledge_entries`, `knowledge_units` | `ai_knowledge_documents`, `ai_knowledge_chunks` |
| UI      | `/knowledge`, `/admin/knowledge`       | `/ai/knowledge`                                 |
| Bucket  | `knowledge-uploads`                    | `ai-agent-knowledge`                            |

## Known limits

- Every question loads **all** approved entries and embeddable units into memory — cost grows with the knowledge base.
- Embedding failure (no OpenAI key outside mock mode) throws and fails the question.
- Slack is searched live, so answers depend on token visibility.

Deep docs: `docs/baxter-retrieval.md`, `docs/baxter-knowledge-base.md`, `docs/structured-knowledge.md`, `docs/knowledge-imports.md`, `docs/source-priority.md`.

## Global Search (⌘K) — related but separate

No LLM. `GET /api/search` streams NDJSON from `runSearch` (`src/lib/search/engine.ts`) across providers (tools, settings, agents, reports, GHL contacts/opportunities, JobTread jobs/documents, BambooHR employees, knowledge, inventory, inspections, tasks), each with its own timeout and permission check. Indexed providers read `global_search_index` (Postgres FTS + trigram, migration 074). Has an "Ask Baxter" hand-off. Admin: `/admin/search`. Docs: `docs/global-search/`.
