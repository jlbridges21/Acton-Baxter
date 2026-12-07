# Navigation and UI system

## Single source of navigation

`src/lib/navigation/registry.ts` feeds three things at once: the **header menu**, the **dashboard tool cards** (copy in `src/lib/baxter/tools.ts` → `BAXTER_TOOLS`) and **Global Search**. Add a tool there and it shows up everywhere.

There is no left sidebar — a top header (`src/components/layout/app-nav.tsx`) with logo, first few links, a menu button, Global Search (⌘K), user info and Logout.

```mermaid
flowchart TB
  subgraph Employee["Employee menu (EMPLOYEE_NAV)"]
    E1["Dashboard · Knowledge Center · AI Workspace · Reports ·<br/>PEM NEAT · New Project Setup · Receipt Log · Site Inspections ·<br/>Inventory · Property Research · Customer Center ·<br/>Floor Plan Library ↗ · QR Code · Tours · Surveys ·<br/>Integrations · Settings"]
  end
  subgraph Admin["Admin menu (ADMIN_NAV)"]
    A1["Tools: all employee tools + Jurisdictions, Expense Jobs, Configurator"]
    A2["Connectors: Connectors, Slack"]
    A3["AI Governance: AI Workspace, Governance, Rulebook,<br/>Monitoring (hidden), Master Project Log, Evaluations,<br/>Feedback, Launch Ready, Diagnostics"]
    A4["People & Org: Users, Schema, Branding,<br/>Project Setup Settings, Inventory settings, Settings"]
  end
```

Entries can be restricted by `audience: "admin"` or `requires: reports | reports_admin | ops_full | ops_view_all`.

## UI building blocks

| Piece                                                                                               | Where                                                                                                        |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| UI kit (button, card, badge, dialog, input, action-menu, async-run-progress, avatar, layout toggle) | `src/components/ui/`                                                                                         |
| Styling                                                                                             | Tailwind v4; brand tokens in `src/app/globals.css` (`--acton-navy #0b1f3a`, `--acton-yellow #f5c518`)        |
| App shell                                                                                           | `src/components/layout/app-shell.tsx` (contained / full-width), nav progress bar, loading fallback           |
| Branding                                                                                            | `src/components/branding/company-logo.tsx` reads `branding_settings`                                         |
| Forms                                                                                               | react-hook-form + zod                                                                                        |
| Tables & charts                                                                                     | TanStack Table, Recharts                                                                                     |
| Drag & drop                                                                                         | `@dnd-kit`                                                                                                   |
| Diagrams                                                                                            | `@xyflow/react` + dagre (schema ERD)                                                                         |
| 3D / panoramas                                                                                      | three.js, `@photo-sphere-viewer`                                                                             |
| PDFs                                                                                                | `@react-pdf/renderer`, `pdf-lib`                                                                             |
| Icons                                                                                               | lucide-react                                                                                                 |
| Separate shells                                                                                     | Configurator admin (`components/configurator/admin/admin-shell.tsx`), AI Workspace (`components/ai/ai-page`) |
| PWAs                                                                                                | Site Inspections and Receipt Log have their own manifests                                                    |
