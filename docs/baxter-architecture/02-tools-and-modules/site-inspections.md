# Site Inspections

**Business purpose:** field checklists per project with photos and video — the company's replacement for Company Cam. Installable as a phone app (PWA: `/inspections/manifest.webmanifest`).

|                |                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes         | `/inspections`, `/inspections/[id]`, `/inspections/templates`, `/inspections/templates/[id]`                                                                                                             |
| Code           | `src/lib/inspections/` (+ `ai/`); seed templates `detached-adu-seed.ts`, `garage-conversion-seed.ts`                                                                                                     |
| APIs           | `/api/inspections/*` (15) — resumable media upload (tus: prepare, bytes, complete, signed URLs, rotate), templates, summaries, exports                                                                   |
| Tables         | `inspection_templates` → `_sections` → `_items` → `_sub_questions` → `_sub_question_options`; `site_inspections`, `site_inspection_responses`, `site_inspection_media`, `site_inspection_item_summaries` |
| Bucket         | `site-inspection-media` (no size cap; video allowed)                                                                                                                                                     |
| Jobs           | `site_inspection_ai`, `site_inspection_pdf_export`, `site_inspection_street_view_backfill`                                                                                                               |
| Project picker | Only **Open** projects from `expense_jobs` (Master Project Log)                                                                                                                                          |

```mermaid
flowchart LR
  T["Template<br/>(Detached ADU, Garage Conversion…)"] --> I["Inspection on a project"]
  I --> R["Responses per item"]
  I --> M["Photos / video<br/>(tus resumable upload, ffmpeg posters)"]
  M --> AI["site_inspection_ai job<br/>Whisper transcription + per-item summaries"]
  I --> SV["Street View cover photo"]
  R & AI --> PDF["PDF export job (@react-pdf)"]
  M --> ZIP["Streaming ZIP of media<br/>(≤200 MB, else photos only)"]
```

**Known gaps:** any user can complete or delete any inspection; no media retention policy.

Deep docs: `docs/modules/site-inspection-checklist/`.
