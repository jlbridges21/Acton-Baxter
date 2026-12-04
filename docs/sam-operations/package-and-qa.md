# Sam package: register, compliance QA, and task tables

Source: the Sam package issued 6 November 2026 (`Sam HR Bot/`): Sam Operating Brief, Sam Agent Build Roadmap, and the four build files. Copies of the build files live in `reference-docs/hr/sam-package-2026/`.

Where: **Sam Operations → Workflows → Package & QA** (`/ai/operations?tab=kit`). Only HR administrators and leadership can open it.

Migration: `supabase/migrations/087_sam_kit.sql` (**not applied**). Until it is applied, the tab shows the bundled 6 November package and its QA, but nothing is saved.

## What the package asks for, and where it is built

| Brief requirement                                                                                         | Built in                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The CSV/JSON files drive Sam; the COO edits a spreadsheet, not code                                       | `ops_kit_versions`. Each upload is a draft and becomes active only after a CEO/COO approval (`approve_item`). The task table generates the `kit-onboarding` / `kit-offboarding` workflows (`src/lib/hr-kit/template.ts`). |
| Document register: edition, source, recipient rule, re-verify date, status                                | `src/lib/hr-kit/model.ts` (`parseRegister`, `recipientApplies`) and the Register view. Package files are held in `ops_kit_files`.                                                                                         |
| 14 QA rules with BLOCK, WARN and ASK                                                                      | `src/lib/hr-kit/qa.ts`. Flag state is kept in `ops_qa_flags` and history in `ops_qa_events`.                                                                                                                              |
| BLOCK: CEO/COO override only, logged with their name                                                      | `handleOpsApprovalDecision` refuses to approve a blocking request unless an override reason is given. `recordQaOverride` writes the event, an audit entry, and a QA register report.                                      |
| WARN: rides on the request; 3 in 90 days escalate                                                         | Flags are carried on every approval request (`proposeAction({ qa })`). `recordQaUse` counts WARN uses and escalates to the COO.                                                                                           |
| ASK: a one-line question to the COO; silence is not an answer                                             | Shown on the QA view. `answerFlag` (CEO/COO only) records the answer and sets the matching fact (headcount, work cities, entity relationship, retired systems).                                                           |
| Day 7: reproduce every open backlog flag from the package                                                 | `tests/unit/hr-kit-day7.test.ts`. It scans the real package when it is present and checks it against `src/lib/hr-kit/seed-scan.json`.                                                                                     |
| Execution map: Sam does / human does / approval                                                           | Case actions (`proposeCaseAction`): see the table below.                                                                                                                                                                  |
| Deadlines: I-9 Day 2/3, DE 34 Day 10/15, harassment month 4/6, benefits at 50%, ACA 14 days, final pay    | `evaluateCase` (deadline arithmetic plus escalation points from the `sam_role` column). Writes in-app reminders and BLOCKs the step; field roles are blocked from outdoor work until D10 is done.                         |
| Reports: onboarding Day 1/3/20/90, offboarding last day + Day 7, QA register on 1 January and every BLOCK | `ops_kit_reports`. Posted to `SAM_LEADERSHIP_SLACK_CHANNEL` when it is set.                                                                                                                                               |
| 1 January re-verify; 1 February Know Your Rights; 1 July city notices                                     | `annualTasks` in `sweepKit`, plus `checkAgencySources`, which reads the agency PDF's edition line.                                                                                                                        |
| Approve in Slack                                                                                          | `src/lib/ops/slack-approvals.ts`. See integrations.md.                                                                                                                                                                    |
| BambooHR writes only through the API, only on approval, only to approved fields                           | `bambooWrite` in `src/lib/ops/integrations.ts`. See bamboohr.md. The switch is `BAMBOOHR_WRITES_ENABLED=true`, and the write scopes must be granted.                                                                      |
| Wage Theft notice and Equipment Loan filled per hire                                                      | `src/lib/hr-kit/forms.ts` (pdf-lib overlay on the DLSE-NTE rev 11/2023; the DOCX inventory table)                                                                                                                         |
| Pay scale in job listings (SB 1162)                                                                       | `requestVacancyPublication` runs the `pay_scale` rule. A listing with no pay range is a BLOCK at 15+ employees.                                                                                                           |
| Never read the Violent Incident Log                                                                       | C05 and C06 are never imported (`scripts/import-sam-package.ts`), never put in a packet, and named in Sam's rules.                                                                                                        |

## Case actions (each one needs a CEO/COO approval)

| Task               | What Sam prepares                                                                        | Action                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| P04                | BambooHR record from the employee record and the case                                    | `bamboohr_update` `create_employee`                                                           |
| P05                | New Hire Packet list from the register, with QA on each document                         | `assign_packet`. There is no public API, so this is always a manual task with the exact list. |
| P06                | Welcome email: time, address, parking, dress code, I-9 lists, voided check               | `send_email`                                                                                  |
| P07 / P09          | The filled Wage Theft notice or Equipment Loan Agreement                                 | `upload_file`                                                                                 |
| D02–D05            | A chase message through Baxter (only the employee's own items)                           | `notify_slack`                                                                                |
| D08, D09, D10, M04 | The training record HR confirmed (WVPP renews yearly, harassment training every 2 years) | `add_training_record`                                                                         |
| M07                | Day 90 survey (no API): HR launches it                                                   | `approve_item`                                                                                |
| O13                | Separation record in BambooHR                                                            | manual task                                                                                   |

Every other task is tracked: Sam opens it, reminds, and escalates, and a person completes it with evidence.

## Rollout

1. Apply migrations 071, 072, 082, and 087, in that order (needs authorization).
2. Import the package files:
   `node_modules/.bin/jiti scripts/import-sam-package.ts --root="Sam HR Bot"`.
   The Wage Theft and Equipment Loan fills need the G04 and A06 files.
3. Leadership publishes the onboarding workflow (Task tables → Publish workflow).
4. The COO reviews the **draft** offboarding table. Sam built it, because the package has no offboarding CSV. The COO requests activation under Versions.
5. The COO answers the open ASKs: headcount, work cities, legal entity relationship, and BuilderTrend.
6. HR enters the workers' comp carrier details (Leadership facts).
7. Optional:
   - Set `SAM_LEADERSHIP_SLACK_CHANNEL` (a private channel) to post approval requests and reports.
   - Set `BAMBOOHR_WRITES_ENABLED=true` once the write scopes are granted.

## Known limits

- The edition check compares edition lines of the same kind: revision number, month-year, or full date. A notice with no machine-readable edition line can only be checked by its re-verify date.
- Business-day arithmetic skips weekends, not holidays.
- The offboarding table is Sam's draft until the COO approves it.
- The Brief says the COO regenerates the task CSV from the Manual. Sam doesn't parse the Manual into tasks. It reads the Manual only to find documents the register doesn't hold (`unknown_document`).
