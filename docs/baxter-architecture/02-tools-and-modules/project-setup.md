# New Project Setup

**Business purpose:** when a customer signs the Feasibility Package in GoHighLevel, spin up everything a new project needs in one run.

|        |                                                                                     |
| ------ | ----------------------------------------------------------------------------------- |
| Routes | `/projects/setup`, `/projects/setup/[runId]`; admin settings `/admin/project-setup` |
| Slack  | `/new-project [customer]` opens a modal                                             |
| Code   | `src/lib/project-setup/`                                                            |
| APIs   | `/api/projects/setup/*` (preview, contacts, step resolution, run)                   |
| Tables | `project_setup_runs`, `project_setup_steps`, `project_setup_settings`               |
| Job    | `project_setup` (with execution lease so a run can't double-execute)                |
| Safety | Test mode + dry run                                                                 |

```mermaid
flowchart TD
  START["Pick GHL customer<br/>(web or /new-project)"] --> PREV["Preview plan"]
  PREV --> N["1. Assign project number<br/>e.g. L01-26017"]
  N --> M["2. Add Master Project Log row<br/>(column J = Open)"]
  M --> D["3. Copy Drive template folder + charter"]
  D --> C["4. Add Charter List row"]
  C --> S["5. Create Slack channel + invite members"]
  S --> K["6. Post kickoff message"]
  K --> DONE["Run complete — links shown in Customer Center"]
```

Each step is recorded in `project_setup_steps` and can be resolved/retried individually.

Deep docs: `docs/project-setup.md`.
