# Research: what the R&A portal can do

For developers of RaCli. This folder holds what was found out about Reporting and
Analytics before RaCli existed, one folder per area of functionality. It is the
starting point for adding a noun; it is not a description of what RaCli does. For that,
see `docs/`.

## Rules for this folder

- **It is evidence, not a contract.** Most of it is what a browser session showed, or
  what Oracle's page code does. Nothing here has been sent to Oracle through RaCli unless
  the table below says so. A request is built into RaCli only after it has been sent to
  Oracle and judged by the answer.
- **It is not part of the package.** `package.json` does not list `research/`, and the
  package check refuses files it does not expect. Guides and notes for nouns that exist
  stay in `docs/`.
- **No customer data.** The company, location, person, account and check identifiers of
  the original documents are replaced by stand-ins, and the tenant part of every path is
  written `{org}`. Counts, Oracle's own report and scope numbers, and the names of
  Oracle's environments are kept. Do not add raw captures, payloads, account lists or
  tokens here.
- **When an area becomes a noun**, follow "Adding a noun" in `docs/DEVELOPMENT.md`. What
  RaCli verifies goes in the noun's notes file in `docs/`. The research file stays as the
  first record, with a line at the top saying where the current knowledge is, as the
  reports files have now.

## The areas

"In RaCli" is the state of the CLI on 2026-12-05. "Seen" means a browser session showed
the request and its status; "read from code" means it comes from Oracle's page code;
"live" means the answers were read and their shape recorded.

| Area | In RaCli | Research | How far it goes |
| --- | --- | --- | --- |
| Login and the portal's structure | `auth`, `company`: ready | [portal/](portal/) | Background. Hosts, the families of API paths, the portal's own login, and the comparison with the earlier C# CLI. |
| Reports | `reports`: in progress | [reports/](reports/) | The first records, and the page code behind the selections. Overtaken by `docs/REPORTS-NOTES.md`. |
| Subjects (iQuery) | `subjects`: ready | [subjects/](subjects/) | Every request shape Oracle's Excel plugin can build. Covers what RaCli has not implemented: saved queries, `LIKE`, OR, a date-time range, further lookup lists. |
| Guest checks | nothing; planned as `checks` | [guest-checks/](guest-checks/) | Seen, and read from code. Every search criterion and every request of the search form, then check detail, journal and receipt by internal IDs. A plan for the noun is in `plan.md`. |
| Employees (People in the portal) | nothing | [employees/](employees/) | Seen. People search, one person's profile, roles and permissions, and the employee records behind the Point of Sale tab. |
| Locations and hierarchy | nothing | [locations/](locations/) | Seen. The hierarchy and zones requests with their bodies. |
| API accounts | nothing | [api-accounts/](api-accounts/), [enterprise-api/](enterprise-api/) | Live for reading; read from code for creating. Nothing was ever created or changed. |
| API activity | `api-activity`: in progress | [api-activity/](api-activity/), [enterprise-api/](enterprise-api/) | The first records, from a browser and from the page code. Overtaken by `docs/API-ACTIVITY-NOTES.md`, which holds what RaCli itself verified. |

`enterprise-api/` holds the two documents that cover API accounts and API activity
together: what the page code does, and the live evidence with its three JSON files.

## What is missing before each area can be built

One question is open for every area that is not in RaCli yet: **whether RaCli's own ID
token, sent without cookies, is accepted.** RaCli has verified this for `reports/v1`, for
iQuery and, on `enterprise/v1`, for API activity (2026-12-05). It has not been tried on
the rest of `enterprise/v1` (people, API accounts) or on `config/sim/v2` (employee
records, locations). The browser sent cookies and a
session header as well, so its success proves nothing about a token alone. One read on
each family, with the owner's go-ahead, answers it.

| Area | Known | Missing |
| --- | --- | --- |
| Guest checks | All fourteen search criteria with their request fields and operators, the seven lists of choices, and the page's date rules. That the number in the search path is the part ID of the result screen. That detail, journal and receipt are the drill-down reports 119, 118 and 117, run with `additionalParams` of business date, internal location ID and internal guest-check ID. | Every answer: the lists, the search result and how a row carries the three IDs. How Oracle matches text and what it does with an unknown ID or a long date range. `reports run` has no way to pass `additionalParams` today. The live steps are listed in `guest-checks/plan.md`. |
| Employees | Which requests the People screen makes, and that it reads from two families: `enterprise/v1/users` and `config/sim/v2/employees`. One search body. | Every answer. The meaning of the status and federation numbers. Which requests change something: the Update button was never used. Whether any of this may be read with a token alone. |
| Locations and hierarchy | Two requests with their bodies. That the business location reference, the reporting location ID and the hierarchy ID are three different numbers. | The answers. How a location reference is translated to a reporting location ID. `subjects lookup` and `reports options` already list locations with the IDs their own requests take, so decide first what a separate noun would add. |
| API accounts | The list and detail fields with their types, for both account types. The exact client scope values and BI permission IDs. From the page code: the create request, its body for every choice of locations and permissions, and the page's validation. | A token-alone read. Everything the server does on create: the answer, whether an email is sent, whether a secret is made, what happens on a repeat. Creating, changing and deleting need the owner's decision on scope before anything is sent. |
| API activity | Built as the noun `api-activity`. RaCli verified the token-alone read, three categories (not two), the time zone (UTC), the edges of the window, the seven days Oracle keeps, the four filters and the payload routes: see `docs/API-ACTIVITY-NOTES.md`. | Listed under "Not verified" in those notes: a window longer than a day, whether a download is always the whole original, and what a few fields stand for. |

## Where each file came from

Two folders on the owner's machine. `RA-Test` is an earlier working folder whose
investigation notes were never in version control. `SimphonyExport` is the export portal's
repository.

| File here | Origin | Date |
| --- | --- | --- |
| `portal/architecture.md` | RA-Test `references/portal-investigation/docs/portal-architecture.md` | 2026-10-27 |
| `portal/authentication.md` | same folder, `authentication.md` | 2026-10-27 |
| `portal/python-auth-testing.md` | same folder, `python-auth-testing.md` | 2026-10-27 |
| `portal/old-cli-comparison.md` | same folder, `cli-iquery-comparison.md` | 2026-10-27 |
| `portal/open-questions.md` | same folder, `open-questions.md` | 2026-10-27 |
| `reports/reporting-api.md` | same folder, `reporting-api.md` | 2026-10-27 |
| `reports/report-50-tender-media.md` | same folder, `report-50-tender-media.md` | 2026-10-27 |
| `reports/report-125-closed-checks.md` | same folder, `report-125-closed-checks.md` | 2026-10-27 |
| `reports/selections-from-portal-code.md` | RA-Test `.local/oracle-public-source/locations/FINDINGS.md` | 2026-11-05 (file date) |
| `guest-checks/guest-checks.md` | RA-Test portal investigation, `guest-checks.md` | 2026-10-27 |
| `guest-checks/search-from-portal-code.md`, `guest-checks/plan.md` | Written in this repository | 2026-12-05 |
| `employees/people-and-pos.md` | same folder, `people-and-pos.md` | 2026-10-27 |
| `locations/locations-and-hierarchy.md` | same folder, `locations-and-hierarchy.md` | 2026-10-27 |
| `api-accounts/observations.md` | same folder, `api-accounts.md` | 2026-10-27 |
| `api-activity/observations.md` | same folder, `api-activity.md` | 2026-10-27 |
| `api-accounts/handoff.md` | SimphonyExport `docs/API-ACCOUNTS-RA-CLI-HANDOFF.md` | 2026-11-17 |
| `api-activity/handoff.md` | SimphonyExport `docs/API-ACTIVITY-RA-CLI-HANDOFF.md` | 2026-11-17 |
| `enterprise-api/portal-code-followup.md` | SimphonyExport `docs/API-RA-CLI-FOLLOWUP.md` | 2026-11-17 |
| `enterprise-api/live-reference/` | SimphonyExport `references/ra-enterprise-api/` (four files) | 2026-11-17 |
| `subjects/iquery-plugin-protocol.md` | SimphonyExport `docs/IQUERY-PROTOCOL-RESEARCH.md` | 2026-11-06 or earlier |

The text of each file is as it was written, apart from the stand-ins, the links between
the files, and the lines added under each title. Those lines say where the file is from
and what has overtaken it. The originals were left where they are.

## What was not brought

- **The index of the October investigation.** This file replaces it. Its statement of
  boundaries still holds for the October files: no credentials, tokens, cookies or raw
  logs were recorded; nothing was changed or submitted by the assistant; a POST in these
  notes is often a read; and neither the database, the full answers nor Oracle's support
  for these paths was established.
- **The Python login proof** (`ra_auth.py` with its scripts and tests). RaCli's
  TypeScript login replaced it. `portal/python-auth-testing.md` records what it showed.
- **Oracle's own code**: the portal's JavaScript, the excerpts cut from it, and the Excel
  plugin with its decompiled output.
- **Raw browser captures** and the unsanitised observation files beside them.
- **The export portal's own documents** in SimphonyExport: its report API, report runs
  and PDF, datasets, scheduler, deliveries, Azure and the rest. `docs/REPORTS-NOTES.md`
  already carries over what RaCli needed from the report documents.
- **The earlier C# RA CLI** and its documents. `portal/old-cli-comparison.md` describes
  what it did.
