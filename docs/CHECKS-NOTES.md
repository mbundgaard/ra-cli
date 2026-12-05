# Checks: design notes and what is known

For developers of RaCli. The guide for the agent using the CLI is `docs/CHECKS.md`
(`ra docs checks`). Part 1 (`options`, `find`) is built; part 2 is not. The research behind this file is in `research/guest-checks/`.

## Decisions

Owner decisions, 2026-12-05:

- The noun is `checks`. It is a troubleshooting tool: find a guest check from what is
  known about it, then look at it in full.
- **Search comes first** and is built first: `checks options` and `checks find`.
  Looking at a found check (details, journal, the check as the guest saw it) is part 2.
- **A check is data for the agent.** Unlike `reports`, where Oracle's answer becomes a
  PDF and is never handed over, `checks` prints what Oracle answers about a check: the
  found checks as rows, and later a check's header, lines, subtotals, taxes and journal.
  The agent needs the full detail to troubleshoot.
- The work goes in this order: document, make sure the documentation is right, then
  implement and verify live.

Decisions made in this file, with the reason:

- Every criterion of Oracle's search form is offered, and nothing else.
- The form's seven-day limit is applied although Oracle does not enforce it (see
  "Dates"). `reports` follows the page's rules in the same way.
- IDs are checked against Oracle's lists before a search is sent. Oracle answers an
  unknown ID with "no information"; checking first tells the user the ID is wrong
  instead of that nothing was found.

## How RaCli does it

| Module | What it does |
| --- | --- |
| `src/check-search.ts` | The criteria: checking each one offline, the portal's date rules, and the request body built field by field as the page builds it. Reading Oracle's lists and the search result. Pure functions, no network. |
| `src/checks.ts` | The verbs `options` and `find`, the help, and the order of requests: the locations list first (to check the location and get the retention limit), then the list of each ID given (to check the ID), then the search. One request at a time, no retry. Nothing is saved. |

A dry run prints the requests and the search body and sends nothing; it cannot check IDs
or dates, which need Oracle's lists.

The search part `11130` is written into `checks.ts`. Oracle's page code names it, the
definition (`GET checkSearch`) gave it on MTE4, and the October browser session saw it
on MTE5, so the definition is not read on every search. If a company answers the search
with an unknown part, read the definition first.

## The API

All paths are under `/{org}/reports/v1/`, the family `reports` already uses. The bearer
is RaCli's ID token alone: verified 2026-12-05, every request below answered HTTP 200
without cookies.

| Request | Answer |
| --- | --- |
| `GET checkSearch/locations` | `{ locationSelection: { "<id>": "<name>", … }, calendarLimit: <months> }` |
| `GET checkSearch/{locationId}/tendertypes` | `{ tenderTypeSelection: { "<id>": "<name>" } }` |
| `GET checkSearch/{locationId}/revenuecenters` | `{ rvcNameSelection: { … } }` |
| `GET checkSearch/{locationId}/menuitems` | `{ miNameSelection: { … } }` |
| `GET checkSearch/{locationId}/ordertypes` | `{ orderTypeNameSelection: { … } }` |
| `GET checkSearch/{locationId}/orderchannels` | `{ orderChannelNameSelection: { … } }` |
| `GET checkSearch/{locationId}/discounts` | `{ discountNameSelection: { … } }` |
| `GET checkSearch` | The result screen's definition: `report.reportId` `11130`, one part `11130`. |
| `POST checkSearch/{partId}` | The search. Body below; answer under "The result". |
| `POST checkSearch/generateCSV/{partId}` | Refused with HTTP 406 `REQUEST_MEDIA_NOT_ACCEPTABLE` when sent as JSON like the search. Not needed. |
| `GET reports/filters/checksearch/11130` | `{ locationFilter: [], rvcFilter: [] }`. The page reads it; it carries nothing. |

Every list is an object of ID to name. IDs are decimal digits written as text; names are
not unique (a list can hold disabled copies of a name). The lists are not paged: the
test location answered each in one piece, from one entry to several hundred, the largest
about 14 KB.

The page sends `performanceMetricParams` in the body and `audituuid` in the address.
RaCli sends neither, and Oracle answers without them.

## The search

### The request body

Location and dates are always sent; each other field only when the criterion is used.
All values are text.

| Field | Value | Page's rule |
| --- | --- | --- |
| `searchLocationId` | location ID | required, one location |
| `startBusinessDate`, `endBusinessDate` | `yyyy-MM-dd` | or the two below, never both |
| `startBusinessDateTime`, `endBusinessDateTime` | `yyyy-MM-dd HH:mm:ss` | |
| `empFirstName`, `empLastName` | text | 40 characters; an apostrophe is sent doubled |
| `checkTotalOperator` with `checkTotal` | `<`, `=` or `>`; a number | numbers only |
| `checkNumberOperator` with `checkNumber` | `<`, `=` or `>`; a number | numbers only |
| `tenderTypeId`, `rvcId`, `miId`, `ordertypeId`, `orderchannelId`, `discountId` | one ID from the location's list | |
| `checkReference` | text | 40 characters |
| `tableReferenceOperator` with `tableReference` | `%` (contains) or `=`; text | 128 characters |
| `ccNumber` | four digits | exactly four digits |

The page binds these rules to the fields in its HTML view (read 2026-12-05).

### What each criterion did

One location, business date 2026-12-04, 13 checks found without other criteria. Each
line added one criterion to that search, through RaCli's login.

| Criterion | Result | Learned |
| --- | --- | --- |
| check number `=` | the one check | |
| check number `<` | the two checks below it | strictly below |
| check total `>` 10 | the two checks over 10 | strictly above; the total is the check total shown in the result |
| menu item | the one check that had it | |
| tender type | the 8 checks paid with it | the 5 checks with total 0 had no tender |
| revenue centre | all 13 for the one they were in; "no information" for another | |
| order type, order channel | all 13 (all checks had the same) | accepted; narrowing not shown |
| unknown ID (menu item, revenue centre) | "no information" | not answered as "all" |
| first name, whole | all 13 | |
| first name, lower case | all 13 | case is ignored |
| first name, first three letters | "no information" | whole names only, no partial match |
| last name, whole | all 13 | |
| discount, check reference, table reference (both operators), card digits | "no information" | accepted; no check here had them, so narrowing is not shown |
| opened date and time, 23:45 to 00:15 across midnight | the 3 checks opened in that window | the times are the location's local time, as in the result |
| business dates over 10 days | answered | **Oracle does not enforce the page's 7-day limit** |
| business dates in 2024 | "no information" | |

`calendarLimit` is a number of months; the test company had a few years.

### The result

The answer has the form of a report answer with one table:

```
{ reportId, reportName, searchParams, topicReport: [ { type: 3, typeProperty: "table",
  data: { tableHeader: { col-0 … col-4, formatting }, rawData: [ { attr: { … } } ] } } ] }
```

| Column | Heading | Data type | Written as |
| --- | --- | --- | --- |
| `col-0` | Check Number | integer | `4021` |
| `col-1` | Check Opened Date and Time | date-time | `2026-12-04 12:00:15.0` |
| `col-2` | Check Total | currency | `12.5`, `0` |
| `col-3` | Item Count | integer | `7` |
| `col-4` | Check Employee Name | text | first and last name |

Each row's `attr.drilldown["col-0"]` holds what opens the check:

```json
{ "reportId": "CheckDetail_RPTGRP", "rptRoot": "11130",
  "params": { "busdate": "2026-12-04 00:00:00.0", "locid": "<location ID>", "guestcheckid": "<guest check ID>" } }
```

All three are text. The guest check ID is a large internal number, unrelated to the
check number.

No checks: `{"reportMsg":"No information is available for the selected range","code":"QE020"}`
with HTTP 200, as for reports.

`searchParams` in the answer echoes defaults, as for reports; it is not shown.

The business date and the opened time differ for a check opened after midnight: a check
opened at 00:00:08 on the 5th belonged to business date the 4th.

Not seen: a search with many checks. Whether Oracle caps the rows, and whether a result
ever pages, is not known.

## One check (part 2)

The row's three values open three reports. Each is read with `GET reports/{name}` and
run part by part with `POST reports/generate/{reportId}/{partId}`, body
`{"additionalParams": {"busdate": …, "locid": …, "guestcheckid": …}}` exactly as the row
gives them. None of the three is in the report catalogue.

| Report | ID | Parts and what they hold |
| --- | --- | --- |
| `CheckDetail_RPTGRP`, Check Detail | 119 | Check Header (a grid of label and value: check number, table number, opened time, duration, number of guests, reference info, location, order type, order channel, check employee); Check Line Items (a table: adjustment type, reason, transaction date and time, count, name, amount, revenue centre, transaction employee; one row per item, modifier, discount and payment); Check Subtotals (grid); Tax Total Breakdown (table); one untitled part that answered no content. |
| `CheckJournalReport_RPTGRP`, Check Journal | 118 | Journal Details (a title and a grid: check employee, opened time); Journal Entries (a table of journal type and entry; each entry is one cell of fixed-width text with CR LF line ends, such as "Customer Receipt Image" and "Transaction"). |
| `CheckCustomerView_RPTGRP`, Check View | 117 | One part: a title and one cell of fixed-width text, the receipt as printed. |

The part IDs seen were 23663 to 23670; they are read from the definitions, not assumed.
Numbers in the header are written as decimals (`4021.0`), and check duration as a
fraction of a day.

## Verified through `ra checks`, 2026-12-05

The built commands, on one test location of the MTE4 test company, with RaCli's saved
login. 35 read-only requests in all, one at a time, at least a second apart.

| Command | Result |
| --- | --- |
| `checks options` | All locations of the company, with the retention limit. |
| `checks options --location` | All six lists, of the sizes seen in the browser session. |
| `checks find --date`, no criteria | The same 13 checks as the portal, each with the three values that open it. |
| `--number`, `--total-above` | One check and two checks, as in the direct tests above. |
| `--tender-type`, `--menu-item` | 8 checks and 1 check, the IDs checked against the lists first. |
| `--revenue-center` with no checks | `count: 0`, exit 0. |
| `--employee-first-name` in lower case | All 13. |
| `--opened` across midnight | The 3 checks opened in that window. |
| An ID not in the list, a range over 8 days, a date before the limit | Refused with the reason, exit 6, no search sent. |

## Not verified

- Narrowing by order type, order channel, discount, check reference, table reference
  and card digits: accepted, but the test location had no check that would differ.
- How check reference and table reference match (case, partial for `=`).
- What characters in text criteria do. The page doubles apostrophes in names only,
  which suggests the text reaches a database query; RaCli does not test this and
  restricts text instead: quotes, `%`, `_`, `;`, backslashes and control characters
  are refused, and apostrophes too in reference and table text.
- Through `ra checks`: `--number-below`, `--total`, `--total-below`, the last name,
  `--order-type`, `--order-channel`, `--discount`, `--reference`, `--table`,
  `--table-contains` and `--card-last4`. Their request fields were sent directly on
  the same day (see "What each criterion did"), and the offline tests check that the
  commands send exactly those fields.
- A result with many checks: whether Oracle caps or pages it. An open check.
- Other environments than MTE4, other companies, and other locations and dates than
  the one test location and day.
