# Knowledge Center

**Business purpose:** the approved company knowledge (SOPs, policies, guides, playbooks) that Baxter answers from. Employees browse and submit drafts; admins approve and manage.

|                 |                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| Employee routes | `/knowledge`, `/knowledge/new`, `/knowledge/[id]` (admins are redirected to the admin view)                   |
| Admin routes    | `/admin/knowledge`, `/new`, `/upload`, `/sources`, `/settings`, `/[id]`, `/[id]/edit`, `/[id]/history`        |
| Code            | `src/lib/knowledge/`, `src/lib/knowledge-import/`, `src/lib/knowledge-index/`                                 |
| Tables          | `knowledge_entries`, `knowledge_entry_revisions`, `knowledge_sources`, `knowledge_uploads`, `knowledge_units` |
| Bucket          | `knowledge-uploads`                                                                                           |
| Sources         | Google Drive sync, uploads (PDF/DOCX/XLSX/CSV/text), manual entries, employee Drive import                    |

```mermaid
stateDiagram-v2
  [*] --> Draft: employee submits / Drive import
  [*] --> Approved: admin Drive sync / admin creates
  Draft --> Approved: admin approves
  Approved --> Indexed: indexKnowledgeEntry
  Indexed --> Approved: edit → re-index (revision saved)
  Approved --> Removed: removed_from_active_at
  Indexed --> [*]: retrievable by Baxter
```

How retrieval works: [../01-ai-assistants/knowledge-and-retrieval.md](../01-ai-assistants/knowledge-and-retrieval.md). Deep docs: `docs/knowledge-center.md`, `docs/knowledge-imports.md`.
