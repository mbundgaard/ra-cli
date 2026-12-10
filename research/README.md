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
| Reports | `reports`: ready | [reports/](reports/) | The first records, and the page code behind the selections. Overtaken by `docs/REPORTS-NOTES.md`. |
| Subjects (iQuery) | `subjects`: ready | [subjects/](subjects/) | Every request shape Oracle's Excel plugin can build. Covers what RaCli has not implemented: saved queries, `LIKE`, OR, a date-time range, further lookup lists. |
| Guest checks | `checks`: ready | [guest-checks/](guest-checks/) | Live through RaCli's own login on 2026-12-05: every request, every criterion, the result, and a check's details, journal and receipt. Overtaken by `docs/CHECKS-NOTES.md`. |
| Employees (People in the portal) | nothing; planned next as the noun `people` (owner, 2026-12-06) | [employees/](employees/) | Seen. People search, one person's profile, roles and permissions, and the employee records behind the Point of Sale tab. |
| Locations and hierarchy | `hierarchy` (owner, 2026-12-10) | [locations/](locations/) | Seen in October: the Configuration and Content API's hierarchy and zones requests, which RaCli cannot use. Live through RaCli's own login on 2026-12-10 (`locations/hierarchy-research.md`): Reporting and Analytics' own `enterprise/v1` requests for the hierarchy, the locations and a user's level. Overtaken by `docs/HIERARCHY-NOTES.md`. |
| API accounts | `api-accounts`: ready (reading and writes, verified live; see the notes) | [api-accounts/](api-accounts/), [enterprise-api/](enterprise-api/) | The first records, from a browser and from the page code. For reading, overtaken by `docs/API-ACCOUNTS-NOTES.md`, which holds what RaCli itself verified. For creating and changing: read from code, and for Business Intelligence accounts watched in a browser on 2026-12-05 (`api-accounts/browser-session.md`): send details, three updates and one create, made by the owner in the portal. RaCli itself has sent no write. |
| API activity | `api-activity`: ready | [api-activity/](api-activity/), [enterprise-api/](enterprise-api/) | The first records, from a browser and from the page code. Overtaken by `docs/API-ACTIVITY-NOTES.md`, which holds what RaCli itself verified. |

`enterprise-api/` holds the two documents that cover API accounts and API activity
together: what the page code does, and the live evidence with its three JSON files.

Ruled out for RaCli for now (owner, 2026-12-06): forecasting and budget, and scheduled
exports. Locations and hierarchies were ruled out with them as the Configuration and
Content API's; on 2026-12-10 the owner decided that RaCli reads them through Reporting
and Analytics' own requests, as the noun `hierarchy`. See "What comes next, and what does not" in `docs/DEVELOPMENT.md`.

## What is missing before each area can be built

One question is open for every area that is not in RaCli yet: **whether RaCli's own ID
token, sent without cookies, is accepted.** RaCli has verified this for `reports/v1`, for
iQuery and, on `enterprise/v1`, for API activity (2026-12-05, on two companies in two
environments) and for API accounts (2026-12-05, on one company). It has not been tried on
the rest of `enterprise/v1` (people). The browser sent cookies and a
session header as well, so its success proves nothing about a token alone. One read,
with the owner's go-ahead, answers it.

`config/sim/v2` (employee records, the location hierarchy) is not Reporting and
Analytics: it is Oracle's Configuration and Content API. The hierarchy request was sent
twice to the R&A server with RaCli's login on 2026-12-05 and was not served there. What
lives on it belongs to a tool for that API, not to RaCli.

| Area | Known | Missing |
| --- | --- | --- |
| Guest checks | Everything needed for search, seen live; see `docs/CHECKS-NOTES.md`. | Narrowing by a few criteria that no test check had; discounts and voids on a check; an open check. |
| Employees | Which requests the People screen makes, and that it reads from two families: `enterprise/v1/users` and `config/sim/v2/employees`. One search body. | Every answer. The meaning of the status and federation numbers. Which requests change something: the Update button was never used. Whether any of this may be read with a token alone. |
| Locations and hierarchy | Built as the noun `hierarchy`: the whole organisational hierarchy, every location with status and parent, one location or level with its reporting ID, and a user's level and role, all from `enterprise/v1` with the token alone; see `docs/HIERARCHY-NOTES.md`. The Configuration and Content API's `config/sim/v2/hierarchy/...` is still not served to RaCli's login. | Listed under "Not verified" in those notes: a login below the top level, a company without Business Intelligence API accounts, the reporting hierarchy's levels. |
| API accounts | Reading is built as the noun `api-accounts`. RaCli verified the token-alone read, three account types (`STS`, `BI`, `CNC`) and the flag behind each, the list and account fields of all three, the client scope values and BI permission IDs, the connection values, and the lists of locations, levels, Simphony roles and hierarchy units; that one answer pairs a location's ID, name and location reference; and that no answer holds a secret: see `docs/API-ACCOUNTS-NOTES.md`. From the page code: every write is a POST to the same families; the bodies for create, change, disable and delete; the page's validation. From the browser session, for Business Intelligence accounts: the requests of send details, update and create, that creating mails a link to set a password, and the two calls that set it. | For Business Intelligence: what RaCli's own first write shows; Oracle's answer to create; what send details mails for an account that has a password. For Transaction Services and Configuration and Content accounts, and for disable, enable, delete and redirect URLs: everything, they were not watched. Listed under "What the writes will need" in those notes. |
| API activity | Built as the noun `api-activity`. RaCli verified the token-alone read, the list of categories and that it differs between companies (three on one, one on another, against the two seen in the browser), the time zone (UTC), the edges of the window, the seven days Oracle answers for, the four filters and the payload routes: see `docs/API-ACTIVITY-NOTES.md`. | Listed under "Not verified" in those notes: a window longer than a day, whether a download is always the whole original, most of it on a second company, and what a few fields stand for. |

## Where each file came from

Two sources, named in the table by what they are: the *working folder*, an earlier
working folder whose investigation notes were never in version control, and the *export
portal*, the repository of the owner's export portal.

| File here | Origin | Date |
| --- | --- | --- |
| `portal/architecture.md` | working folder `references/portal-investigation/docs/portal-architecture.md` | 2026-10-27 |
| `portal/authentication.md` | same folder, `authentication.md` | 2026-10-27 |
| `portal/python-auth-testing.md` | same folder, `python-auth-testing.md` | 2026-10-27 |
| `portal/old-cli-comparison.md` | same folder, `cli-iquery-comparison.md` | 2026-10-27 |
| `portal/open-questions.md` | same folder, `open-questions.md` | 2026-10-27 |
| `reports/reporting-api.md` | same folder, `reporting-api.md` | 2026-10-27 |
| `reports/report-50-tender-media.md` | same folder, `report-50-tender-media.md` | 2026-10-27 |
| `reports/report-125-closed-checks.md` | same folder, `report-125-closed-checks.md` | 2026-10-27 |
| `reports/selections-from-portal-code.md` | working folder `.local/oracle-public-source/locations/FINDINGS.md` | 2026-11-05 (file date) |
| `guest-checks/guest-checks.md` | working folder portal investigation, `guest-checks.md` | 2026-10-27 |
| `guest-checks/search-from-portal-code.md`, `guest-checks/plan.md` | Written in this repository | 2026-12-05 |
| `employees/people-and-pos.md` | same folder, `people-and-pos.md` | 2026-10-27 |
| `locations/locations-and-hierarchy.md` | same folder, `locations-and-hierarchy.md` | 2026-10-27 |
| `api-accounts/observations.md` | same folder, `api-accounts.md` | 2026-10-27 |
| `api-activity/observations.md` | same folder, `api-activity.md` | 2026-10-27 |
| `api-accounts/handoff.md` | export portal `docs/API-ACCOUNTS-RA-CLI-HANDOFF.md` | 2026-11-17 |
| `api-accounts/browser-session.md` | The coordinator's record of a browser session with the owner, from the workspace's `briefs/` folder | 2026-12-05 |
| `api-activity/handoff.md` | export portal `docs/API-ACTIVITY-RA-CLI-HANDOFF.md` | 2026-11-17 |
| `enterprise-api/portal-code-followup.md` | export portal `docs/API-RA-CLI-FOLLOWUP.md` | 2026-11-17 |
| `enterprise-api/live-reference/` | export portal `references/ra-enterprise-api/` (four files) | 2026-11-17 |
| `subjects/iquery-plugin-protocol.md` | export portal `docs/IQUERY-PROTOCOL-RESEARCH.md` | 2026-11-06 or earlier |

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
- **The export portal's own documents** in its repository: its report API, report runs
  and PDF, datasets, scheduler, deliveries, Azure and the rest. `docs/REPORTS-NOTES.md`
  already carries over what RaCli needed from the report documents.
- **The earlier C# RA CLI** and its documents. `portal/old-cli-comparison.md` describes
  what it did.
