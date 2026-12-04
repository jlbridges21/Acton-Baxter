# BambooHR integration

BambooHR is the authoritative source of employee records. Baxter reads it through the BambooHR developer application named **Baxter** using OAuth 2.0. Sam and the **Sam Operations → Employees (BambooHR)** tab use this connection.

- Every value that comes from BambooHR is labelled with its source and freshness.
- Baxter stores no employee records. It stores only the connection, encrypted tokens, and links between Baxter accounts and BambooHR employees.
- Writes to BambooHR are limited to the approved operations below. Each one needs a CEO or COO approval, and all of them stay off unless `BAMBOOHR_WRITES_ENABLED=true` and the write scopes are granted.

## Connect the developer application

1. In the **BambooHR Developer Portal**, open the **Baxter** app. Register this redirect URI exactly (same scheme, no trailing slash):

   ```
   https://acton-baxter.vercel.app/api/integrations/bamboohr/oauth/callback
   ```

   The app derives it from `APP_BASE_URL`. If you set `BAMBOOHR_REDIRECT_URI` instead, it must match the portal entry exactly. **Sam Operations → Integrations → BambooHR** shows the value the app is using.

2. Allow these scopes on the app:
   - **Always requested:** `openid` `email` `company_id` `offline_access` `company:info` `employee:name` `employee:job` `employee:contact` `employee_directory` `field`
   - **Only if wanted:** `employee:custom_fields`, `employee:file`, `onboarding`
3. In Vercel, set these server-side environment variables, then redeploy:

   | Variable                  | Value                               |
   | ------------------------- | ----------------------------------- |
   | `BAMBOOHR_CLIENT_ID`      | OAuth client ID from the portal     |
   | `BAMBOOHR_CLIENT_SECRET`  | OAuth client secret from the portal |
   | `BAMBOOHR_COMPANY_DOMAIN` | The part before `.bamboohr.com`     |
   | `BAMBOOHR_REDIRECT_URI`   | Optional; see step 1                |

   Tokens are encrypted with the existing `GOOGLE_TOKEN_ENCRYPTION_KEY`, so no new key is needed. The application key and personal API keys are **not** used.

4. Apply migration `072_bamboohr_integration.sql` (with authorization).
5. The **COO** signs in to Baxter and opens **Sam Operations → Integrations → BambooHR**. Tick any optional permissions, select **Connect BambooHR**, and approve in BambooHR.
   - Only the COO can connect, change permissions, refresh, or disconnect, because the COO controls system access.
   - If no COO is confirmed yet, the CEO can do it.
6. Select **Test & diagnose**. Each capability is marked _Working_ only if a safe read request actually succeeds.
7. Under **Identity links**, select **Suggest from work emails**, then confirm each suggestion (or link someone manually by employee id).

## What was verified in BambooHR's documentation

| Purpose                  | Endpoint                                                                                                                  | Scope(s)                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Authorize                | `https://{domain}.bamboohr.com/authorize.php?request=authorize&state&response_type=code&scope=a+b&client_id&redirect_uri` | —                                                       |
| Token, and refresh token | `POST https://{domain}.bamboohr.com/token.php?request=token`                                                              | `offline_access` is required to receive a refresh token |
| Who connected            | `https://{domain}.bamboohr.com/token.php?request=userInfo` (`sub`, `email`, `company_id`)                                 | `openid email company_id`                               |
| Company                  | `GET /api/v1/company_information`                                                                                         | `company:info`                                          |
| Employees (cursor pages) | `GET /api/v1/employees?fields&filter[..]&page[limit\|after]`                                                              | `employee:name`, `employee:job`, …                      |
| One employee             | `GET /api/v1/employees/{id}?fields=…`                                                                                     | `employee:job`, `employee:contact`, …                   |
| Directory                | `GET /api/v1/employees/directory`                                                                                         | `employee_directory`                                    |
| Field list               | `GET /api/v1/meta/fields`                                                                                                 | `field`                                                 |
| File list (metadata)     | `GET /api/v1/employees/{id}/files/view`                                                                                   | `employee:file`                                         |
| Onboarding status        | `GET /api/v1/employees/{id}/onboarding-experiences`                                                                       | `onboarding`                                            |

Behaviour documented by BambooHR that Baxter handles:

- `GET /employees/{id}` silently drops fields that are unknown or unauthorized. Baxter therefore reports "_N_ fields weren't returned (empty or restricted)" and never guesses which.
- A `403` there means the whole record is restricted.
- `list-employees` returns restricted values as `null` and lists them in `_restrictedFields`.
- Access tokens last one hour (`expires_in: 3600`).
- BambooHR documents no token-revocation endpoint. **Disconnect** deletes Baxter's tokens; remove the app in BambooHR as well if you want to revoke it there.
- **Surveys:** no public API exists to create, send, or read surveys or eNPS results. This was checked against the API reference; surveys stay manual.
- **Deep links:** BambooHR documents no deep link to an employee page, so Baxter links to its own employee view instead of guessing a URL.

Pagination, rate limits, and the absence of a revocation endpoint are not fully documented. Baxter retries `429` and `5xx` responses with backoff, honouring `Retry-After`.

## Fields Baxter reads

| Group        | Fields                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Name         | `displayName`, `firstName`, `lastName`, `preferredName`                                                                          |
| Job          | `jobTitle`, `department`, `division`, `location`, `supervisor`, `supervisorEId`, `hireDate`, `status`, `employmentHistoryStatus` |
| Work contact | `workEmail`, `workPhone`, `workPhoneExtension`                                                                                   |
| Custom       | Only fields the COO allow-lists, and never anything that looks sensitive                                                         |

Never read: pay and compensation, SSN, SIN and other IDs, birth date, age, gender and demographics, home or mobile contact details, address, dependents, emergency contacts, medical or vaccination data, and termination details. These fields are never requested. If BambooHR returns one anyway, Baxter drops it. Run **Test & diagnose** after connecting to see which fields your BambooHR permissions actually return.

## Who sees what

| Person                       | BambooHR access through Baxter                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| CEO, COO, HR administrators  | Search employees. Read the fields above for anyone. Read onboarding status and file names (when those scopes are granted) |
| Any other employee           | Their **own** record only, once HR has confirmed their identity link. Standard fields only                                |
| Unlinked or unverified users | Nothing                                                                                                                   |
| Connection management        | COO (or the CEO if no COO is confirmed; an app admin only before leadership is confirmed)                                 |

- Baxter delegation keeps the original employee's identity. Asking through Baxter never grants CEO or COO access.
- Every read is written to the audit log (who, which employee, which sections). The data itself is never logged.

## How Sam uses BambooHR

Sam has six read-only tools:

- `bamboohr_capabilities`
- `bamboohr_find_employee`
- `bamboohr_employee_profile`
- `bamboohr_onboarding_status`
- `bamboohr_documents`
- `bamboohr_fields`

Each tool:

- checks the requester's access on the server;
- asks only for the sections a question needs;
- marks the returned values as untrusted data;
- returns a plain "restricted" or "not linked" message instead of guessing.

Sam's instructions say BambooHR is authoritative, that Sam should ask which employee is meant when several match, and that Sam can't change records. Baxter's delegation guidance and Sam's keywords send employee-record questions to Sam, for example "Who is my manager?" or "What is Jordan's start date?".

## Source attribution

Attribution happens in the data layer, not in model text:

- **Provenance on every value.** Each value from BambooHR is wrapped with: provider, record type, record id, field ids, retrieval time, the connection's last confirmation, `live`/`cached`/`unavailable` status, and an access classification.
- **Attached by the platform, not the model.** When a tool returns BambooHR data, the platform (`finalizeResult`) attaches a BambooHR source to Sam's answer, even if the model didn't cite it. Sources from other systems are never labelled as BambooHR.
- **One badge everywhere.** The shared `SourceBadge` and `SourceFootnote` components (`src/components/sources/`) show "BambooHR · Employee profile · Retrieved live · 2 min ago". They appear:
  - in Sam's chat;
  - in Baxter chat source lists;
  - in task records;
  - on the Employees tab (per section: profile, onboarding, files).
  - Missing sections show as **Currently unavailable** with the reason.

## Approved writes (Sam Operating Brief, 6 Nov 2026)

> "Sam writes to BambooHR only through the API, only on approval, and only to fields and documents on the approved list."

Every write is a Sam Operations action of type `bamboohr_update`. It runs only after a CEO or COO approves the exact payload: the approval is bound to the payload hash, and `ops_actions` runs it exactly once. The executor is `bambooWrite` in `src/lib/ops/integrations.ts`. The policy lives in `src/lib/bamboohr/writes.ts`: operations, field allowlists, scopes, and the switch.

### Runtime gate

A write runs only when **all** of these hold:

1. The env var `BAMBOOHR_WRITES_ENABLED` is exactly `"true"` (`bambooWritesEnabled()`). It is off by default.
2. BambooHR is connected and the token is still valid.
3. The connection was granted every write scope the operation and its fields need.
4. The operation is on the approved list.
5. Every field is on that operation's allowlist.

Fields are checked first: a blocked or unlisted field fails the action and is never retried. Any other missing condition turns the action into a **manual task** with exact steps in BambooHR. Nothing silently succeeds.

### Operations

| Operation               | Endpoint                                                                                                                                          | Scopes                                                                                           | Verified by                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| `create_employee` (P04) | `POST /api/v1/employees` (JSON; new id in body `id` or the `Location` header)                                                                     | `employee:name.write`, plus `employee:job.write` / `employee:contact.write` for those fields     | reading the fields back                       |
| `update_fields`         | `POST /api/v1/employees/{id}` (JSON)                                                                                                              | `employee:job.write` and/or `employee:contact.write` (`employee:name.write` for `preferredName`) | reading back a before/requested/after diff    |
| `add_training_record`   | `GET /api/v1/training/type`, `GET` and `POST /api/v1/training/record/employee/{id}` (JSON `{ completed, type, hours?, instructor?, notes? }`)     | `training`, `training.write`                                                                     | re-listing the records                        |
| `upload_file`           | `GET /api/v1/employees/{id}/files/view`, `POST /api/v1/employees/{id}/files` (multipart: `file`, `fileName`, `category` = section id, `share=no`) | `employee:file`, `employee:file.write`                                                           | re-listing the category                       |
| `assign_packet`         | none — BambooHR has no public API for new-hire packets                                                                                            | —                                                                                                | always a manual task that lists the documents |

**Allowlists.** `create_employee` may set:

- `firstName` and `lastName` (required);
- `middleName`, `preferredName`, `hireDate`, `jobTitle`, `department`, `division`, `location`;
- `workEmail`, `workPhone`, `workPhoneExtension`.

`update_fields` may set the same list without the names and `hireDate`.

Every field must also pass both blocklists:

- `BAMBOOHR_BLOCKED_FIELDS`: pay, SSN/tax/bank, date of birth, gender, ethnicity/race, marital, veteran, disability, citizenship/visa, employment type or status, and termination fields;
- the read-side `SENSITIVE_FIELD` check: home address, personal or mobile contact, emergency contacts, medical, and so on.

`employmentHistoryStatus` is never written.

**Trainings.** These four can be recorded:

| Key                     | Training                              | Renews          |
| ----------------------- | ------------------------------------- | --------------- |
| `iipp`                  | Injury and Illness Prevention Program | —               |
| `wvpp`                  | Workplace Violence Prevention Plan    | every 12 months |
| `heat_illness`          | Heat Illness Prevention               | —               |
| `harassment_prevention` | Sexual Harassment Prevention          | every 24 months |

The BambooHR training type is matched by name, or taken from `trainingTypeId`, which must still match that name. The result includes `renewsOn`. If BambooHR's type isn't set to the right renewal period, the record is still saved and the result includes a `renewalWarning`.

**Duplicate guards.** Retries are safe: a retry after an ambiguous failure finds what landed.

- `create_employee` first searches for the same work email, or the same first name + last name + hire date. A match returns `{ alreadyExists: id }`. Each create needs a work email or a hire date.
- `add_training_record` returns `alreadyExists` when a record of the same type with the same completion date exists.
- `upload_file` returns `alreadyExists` when a file with the same name is already in the category.

Creates and uploads are never retried automatically after a network error or 5xx. They are reported as retryable, and the next attempt goes through the duplicate guard first.

**Uploads** need an `ops_documents` row that is marked signed, isn't rejected or archived, and is no larger than 20 MB.

**Errors.**

- 4xx: non-retryable `IntegrationError`.
- 429 and 5xx: retryable.
- Read-back mismatch: non-retryable failure that names the fields, so someone can check by hand.

**Back-compat.** A payload of `{ employeeId, changes }` with no `operation` is `update_fields`. `bambooUpdateEmployee(employeeId, changes)` still works and goes through the same gate.

### Turning writes on

1. The COO reconnects BambooHR and requests the write groups: `/api/integrations/bamboohr/oauth/start?groups=write_name,write_job,write_contact,write_files,write_training`. Add any optional read groups already in use, such as `files`, `custom`, or `onboarding`, because the request replaces the stored scope list. The default connect flow never asks for write scopes. The admin panel does not yet have buttons for the write groups.
2. Set `BAMBOOHR_WRITES_ENABLED=true` in the deployment env.
3. Day 1 checks against the live account:
   - the training type names match the four trainings;
   - WVPP and harassment-prevention renewal periods are set in BambooHR;
   - the employee-file category ids are correct;
   - the connected BambooHR user's access level allows each write.

To turn writes off at any time, unset `BAMBOOHR_WRITES_ENABLED`. Every approved write then becomes a manual task.

### Still to verify on Day 1

These were checked against BambooHR's public API reference on 2 Dec 2026 but haven't run against the live account:

- **Training record body:** whether `type` and `hours` must be numbers or strings. The reference's example and its schema disagree.
- **Training type renewal:** that `frequency` is in months.
- **New employee id:** that the create response returns the new id in the body (the `Location` header is the fallback).
- **Duplicate search:** that `GET /v1/employees` accepts `filter[firstName]` together with `filter[lastName]` and returns `hireDate` when asked for it.
- **Scope names:** the exact write scope names in the token's granted scope list. If a name differs, the gate fails closed: the write becomes a manual task and the message names the missing scope.

## Tests

`tests/unit/bamboohr-writes.test.ts` covers the approved writes:

- the switch and the scopes;
- field allowlists and blocklists;
- manual tasks when writes are off, the connection is missing, or a scope is missing;
- each operation, including read-back verification;
- the duplicate guards;
- no automatic retry of a create.

`tests/unit/bamboohr.test.ts` (20 tests, synthetic company) covers:

- **OAuth:**
  - the authorize URL;
  - the state check (forged, reused, or started by a different user);
  - token exchange and encryption;
  - refusing the wrong company;
  - missing scopes.
- **Tokens:**
  - refresh on expiry and on a 401;
  - a failed refresh asks the COO to reconnect;
  - keep-alive refresh;
  - disconnect.
- **Failures:** 429 and 5xx retries.
- **Data access:**
  - pagination;
  - requesting only explicit fields;
  - stripping sensitive fields;
  - restricted and missing records;
  - GET-only requests.
- **Identity links:**
  - exact-email suggestions;
  - ambiguous duplicates;
  - confirmation required before access;
  - no double links;
  - unlinking.
- **Access control:**
  - own record only;
  - HR access;
  - unverified users get nothing;
  - COO-only connection control.
- **Diagnostics:** only verified capabilities are reported as working.
- **Sam:**
  - tools enforce the requester's access;
  - an employee asking through Baxter stays restricted;
  - attribution is attached even when the model doesn't cite;
  - other sources aren't mislabelled.
