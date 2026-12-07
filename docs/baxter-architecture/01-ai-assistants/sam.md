# Sam — HR, Administration & Legal Operations Coordinator

**What Sam does:** onboarding/offboarding, staff records, recruitment scheduling, surveys, timecard follow-ups, contracts and insurance registers, HR document QA. **Never** payroll, finance or subcontractor operations. Sensitivity `confidential` — answers never go to public Slack channels.

**Who can use Sam:** seeded access policies are empty, so **only admins** until HR staff are granted access in Agent Studio (`/ai/agents/sam`).

```mermaid
flowchart LR
  SAM["Sam<br/>claude-opus-5-5"]
  subgraph Read["Read tools"]
    K["knowledge_search<br/>onboarding_templates / progress"]
    O["ops_status · ops_workflow_detail · ops_contracts"]
    B["bamboohr_* (6 tools)"]
    L["lifecycle_checklist · plan_preview · cases"]
    KT["kit_register · kit_qa_flags · kit_tasks ·<br/>kit_packet_preview · kit_cases"]
  end
  subgraph Gated["Creates approval — never acts directly"]
    D["draft_communication · flag_for_review<br/>→ ai_approval_requests"]
    W["ops_request_workflow · ops_propose_message<br/>→ ops_actions (CEO/COO)"]
  end
  SAM --> K & O & B & L & KT
  SAM --> D & W
  W --> LEAD["CEO / COO approve<br/>Slack buttons or /ai/operations"]
  LEAD --> EFF["Effects: Gmail · Slack DM · Calendar ·<br/>Drive upload · DocuSign · BambooHR write ·<br/>start/advance workflow"]
```

## Tools

| Group      | Tool                                                                                                                     | Does                           | Touches                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | ----------------------------------------- |
| General    | `knowledge_search`                                                                                                       | Search agent knowledge         | `ai_knowledge_*`                          |
|            | `onboarding_templates`, `onboarding_progress`                                                                            | Legacy onboarding              | `ai_onboarding_*`                         |
|            | `draft_communication`, `flag_for_review`                                                                                 | Draft for human review         | `ai_approval_requests`                    |
| Operations | `ops_status`, `ops_workflow_detail`                                                                                      | Workflow status & steps        | `ops_workflow_*`                          |
|            | `ops_contracts`                                                                                                          | Contract & insurance registers | `ops_contracts`, `ops_insurance_policies` |
|            | `ops_request_workflow`, `ops_propose_message`                                                                            | **Always need approval**       | `ops_actions`                             |
| BambooHR   | `bamboohr_capabilities`, `_find_employee`, `_employee_profile`, `_onboarding_status`, `_documents` (metadata), `_fields` | Read HR records                | BambooHR API                              |
| Lifecycle  | `lifecycle_checklist`, `lifecycle_plan_preview`, `lifecycle_cases`                                                       | Staff lifecycle plans          | `src/lib/hr-lifecycle/`                   |
| Kit        | `kit_register`, `kit_qa_flags`, `kit_tasks`, `kit_packet_preview`, `kit_cases`                                           | HR package & document QA       | `ops_kit_*`, `ops_qa_*`                   |

Code: `src/lib/agents/tools.ts`, `ops-tools.ts`, `bamboohr-tools.ts`, `lifecycle-tools.ts`, `kit-tools.ts`.

## Sam Operations Studio — `/ai/operations`

The human UI around Sam (`src/components/ops/studio.tsx`). Tabs: Overview · My tasks · Approvals · Active workflows · Staff lifecycle · Package & QA · Onboarding · Offboarding · Library & editor · Employees (BambooHR) · Documents · Recruitment & interviews · Surveys · Timecards · Contracts · Insurance · Integrations · Setup · Sam configuration · Activity.

Workflow engine: `src/lib/ops/engine.ts`. A `sam_operations_sweep` job runs about every 15 min (reminders, due steps).

## HR lifecycle (`src/lib/hr-lifecycle/`)

- Leadership's **Staff Lifecycle Checklist** (Oct 28 2026) is encoded verbatim in `catalog.ts`; mapping documented in `docs/hr-lifecycle/mapping.md` (a unit test regenerates it).
- `templates.ts` turns it into three versioned workflows: **pre-boarding, onboarding, offboarding**. A case = an ops workflow instance; starting one needs CEO/COO approval.
- `rules.ts` — California final-pay rule. `reminders.ts` — reminders & compliance calendar (no LLM). `platforms.ts` — software access register. `source-document.ts` — reconcile a new .docx version of the checklist.

## Package kit & QA (`src/lib/hr-kit/`)

- COO-owned CSV/JSON in `reference-docs/hr/sam-package-2026/` → compiled into `seed.generated.ts`.
- `qa.ts` raises **BLOCK / WARN / ASK** flags on HR documents; 3 WARNs on one document within 90 days escalate to the COO. Overriding a BLOCK needs a typed reason.
- `scan.ts`, `extract.ts` read PDF/DOCX/XLSX. `forms.ts` fills the Wage Theft notice (DLSE-NTE) and Equipment Loan Agreement.

## BambooHR

Read-only by default; see [../03-integrations/bamboohr.md](../03-integrations/bamboohr.md).

## Tables

`ops_*` (migrations 071, 082, 087): workflow templates/versions/instances/steps/actions, autonomy rules, decisions (who is CEO/COO), entities, people, documents, contracts, insurance, surveys, vacancies, interviews, timecard checks, reminders, comm templates, access grants, lifecycle events/sources, software platforms, compliance calendar, kit versions/files/facts/cases/reports, QA flags/events. Bucket `ops-documents`.

Deep docs: `docs/sam-operations/` (README, architecture, handover-checklist, user-guides…), `docs/hr-lifecycle/`.
