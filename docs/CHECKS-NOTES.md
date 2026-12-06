# Checks: design notes and what is known

For developers of RaCli. The guide for the agent using the CLI is `docs/CHECKS.md`
(`ra docs checks`). Part 1 (`options`, `find`) and part 2 (`show`, `journal`,
`receipt`) are built; the noun stays in progress. The research behind this file is in `research/guest-checks/`.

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

Coordinator decisions for part 2, 2026-12-05:

- Three verbs, `show`, `journal`, `receipt`. A check is named by the three values
  `find` prints, as `--location`, `--date` and `--check`, all required; no composite ID.
- The result is data in the usual envelope, not a PDF: `show` gives the header as
  fields and each table as rows under Oracle's labels; `journal` its entries with type
  and lines; `receipt` its lines. Fixed-width text is kept exactly.
- The reports are Oracle's own; their part IDs are read from the definitions at run
  time. Nothing is saved or cached.
- A check that does not exist, or values that do not belong together, is refused,
  never answered with an empty success.

Decisions made here, with the reason:

- Part 2 has its own reader (`check-detail.ts`) rather than `report-model.ts`. The
  report reader formats for a PDF: it drops the seconds from times and leaves whole
  numbers as decimals. For troubleshooting the seconds matter. The new reader keeps
  Oracle's values and only tidies them; it borrows `formatValue` for durations.
  `report-model.ts` is unchanged.
- `%` is allowed in the two name options, and only there. It is Oracle's documented
  wildcard for names and was seen to work (see "A third company"). `_` also works there
  as a one-letter wildcard but stays refused, as the coordinator asked: one wildcard is
  enough, and `_` in a reference or table text would change its meaning unnoticed.
- The search result is read by Oracle's column headings, not by position, and any
  further column is kept under its heading in `more`. Oracle's guide says a check or
  table reference criterion adds a column; that was not seen, so the reader does not
  depend on where it would go. The check's IDs are taken from whichever cell carries
  the drill-down.
- Content of a kind the reader does not know is kept as `lines`, not dropped: the
  guide's "Check Information" (check notes) is such a kind and has not been seen.
- `show` answers "no information" on its first part with "No check …", exit 6 (usage):
  the check header exists for every check seen, so the values given do not name one.
- `journal` and `receipt` cannot say that. A check can be without a stored receipt (see
  "A second company"), and Oracle answers that exactly as it answers a check that does
  not exist. They print `"found": false` and a message saying both are possible and
  that `show` with the same values tells which, with exit 0: as `find` and `subjects
  query`, finding nothing is not an error, and exit 6 would send the agent looking for a
  mistake in its IDs. No second request is made to find out.
- `find`, `show`, `journal` and `receipt` wait up to 120 seconds per request unless
  `--timeout` is given, because a busy location took longer than the usual 30.

## How RaCli does it

| Module | What it does |
| --- | --- |
| `src/check-search.ts` | The criteria: checking each one offline (`%` allowed in names only), the portal's date rules, and the request body built field by field as the page builds it. Reading Oracle's lists and the search result. Pure functions, no network. |
| `src/check-detail.ts` | Part 2: reading a check report's definition, and each part's answer into fields (a grid), rows under Oracle's headings (a table, nested rows flattened in order), and lines (fixed-width text, split at its line ends, nothing trimmed). Grid rows that are links to another screen are left out. The journal's entries and the receipt's lines. Pure functions. |
| `src/checks.ts` | The verbs, the help, and the order of requests. For `show`, `journal` and `receipt`: the definition, then each part in order with the three values; if the first part answers "no information", stop with "no such check". For `options` and `find`: the locations list first (to check the location and get the retention limit), then the list of each ID given (to check the ID), then the search. One request at a time, no retry. Nothing is saved. |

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
| first name, first three letters | "no information" | without `%` the whole name must match; with `%` part of a name does (see "A third company") |
| last name, whole | all 13 | |
| discount, check reference, table reference (both operators), card digits | "no information" | accepted; no check here had them, so narrowing is not shown |
| opened date and time, 23:45 to 00:15 across midnight | the 3 checks opened in that window | the times are the location's local time, as in the result |
| business dates over 10 days | answered | **Oracle does not enforce the page's limit** (eight business dates; see "A third company") |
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

### Many checks

On the MTE4 test company's busiest location on one recent business day (the location
with the most checks begun that day), the search for one business date with no other criterion returned about 1,600 checks in one answer (about
350 KB as `ra` prints it), every guest check ID different. Oracle's own daily total for
that location and day (`chksCnt`, checks begun, in the subject Operations Daily Total)
was about 2% lower. The result is above the daily count and not a round number, and the answer
has no paging fields: **Oracle does not cap or page the search**, at least up to this
size. Why the search finds a few dozen more than "checks begun" is not known; checks transferred
in from another day or location are a likely reason.

Check numbers repeat within one day at a busy location (about 1,500 distinct numbers
among those checks): the guest check ID, not the number, names a check.

The first such search ran longer than 30 seconds and was stopped; the second took 15
seconds. Hence the 120-second default.

## One check (part 2)

The row's three values open three reports. Each is read with `GET reports/{name}` and
run part by part with `POST reports/generate/{reportId}/{partId}`, body
`{"additionalParams": {"busdate": …, "locid": …, "guestcheckid": …}}` exactly as the row
gives them (`busdate` as `yyyy-MM-dd 00:00:00.0`; a plain `yyyy-MM-dd` was also
accepted). None of the three is in the report catalogue.

A check that does not exist (an unknown guest check ID), the right check with another
business date, and the right check with another location all answer every part with
the message QE020, HTTP 200. Oracle checks that the three values belong together.
QE020 on the receipt or the journal can also mean that the check has none stored.

| Report | ID | Parts and what they hold |
| --- | --- | --- |
| `CheckDetail_RPTGRP`, Check Detail | 119 | Check Header (a grid of label and value: check number, table number, opened time, duration, number of guests, reference info, location, order type, order channel, check employee); Check Line Items (a table: adjustment type, reason, transaction date and time, count, name, amount, revenue centre, transaction employee; one row per item, modifier and payment; discounts and voids not yet seen); Check Subtotals (grid); Tax Total Breakdown (table); one untitled part that answered no content. |
| `CheckJournalReport_RPTGRP`, Check Journal | 118 | Journal Details (a title and a grid: check employee, opened time); Journal Entries (a table of journal type and entry; each entry is one cell of fixed-width text with CR LF line ends, such as "Customer Receipt Image" and "Transaction"). |
| `CheckCustomerView_RPTGRP`, Check View | 117 | One part: a title and one cell of fixed-width text, the receipt as printed. |

The part IDs seen were 23663 to 23670; they are read from the definitions, not assumed.
Numbers in the header are written as decimals (`4021.0`), and check duration in hours
(`0.00333…` is 12 seconds). An empty cell is sometimes a single space.

A busy location's check took 108 seconds for its six requests, about 20 seconds a part.

## Verified through `ra checks`, 2026-12-05

The built commands, on one test location of the MTE4 test company, with RaCli's saved
login (a second company follows below). 35 read-only requests in all, one at a time, at least a second apart.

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

Part 2 and the large search, the same day, 39 further read-only requests:

| Command | Result |
| --- | --- |
| `checks show` on the test check | Header (10 fields), 8 line items, subtotals and taxes; times with seconds, whole numbers, duration as 0:00:12. |
| `checks journal` | Its 2 entries; every line equal to Oracle's text, spaces kept. |
| `checks receipt` | 25 lines, equal to Oracle's text. |
| `show` with an unknown check ID, `receipt` with the wrong business date | Exit 6, "No check …", nothing printed. (`receipt` now gives `"found": false`, exit 0; see below.) |
| `find` on a busy location's day | About 1,600 checks; see "Many checks". The first try timed out at 30 seconds. |
| `show` on the largest check that day | 18 line items; 108 seconds. The first try timed out at 30 seconds. |

Also sent directly (scratch, RaCli's login): the header part with an unknown check, a
wrong date and a wrong location; the journal and receipt with an unknown check; the
header with a plain date; and one iQuery query to find the busiest location.

### A second company, in another environment, 2026-12-05

Run by the coordinator through the built commands: a company with one location and a
retention of 3 months.

| Command | Result |
| --- | --- |
| `checks options` | 1 location. |
| `checks find` on one business date | 56 checks, with the same fields. |
| `checks show` on a check with items | 3 sections: 10 header fields, 5 line rows, 4 subtotal fields; about a second. |
| `checks journal` on the same check | 5 entries, 52 lines. |
| `checks receipt` on the same check | "No information" (QE020), which `receipt` then reported as "No check …", exit 6. **Wrong: the check exists.** Of three checks with items, two had no receipt this way and one gave its receipt. |

So a check can be without a stored receipt, and Oracle's answer for it is the same as
for a check that does not exist. `receipt` and `journal` were changed to say so (see
"Decisions"); the change is tested offline and was not run again live. Whether a
journal can be missing the same way has not been seen.

### A third company, and Oracle's guide, 2026-12-05

The owner's own enterprise on MTE2: two locations, a retention of about two years, few
checks (one location had 11 checks in an eight-day window, none at the other in
the windows tried). 38 read-only requests through RaCli's login: the searches mostly
through `ra checks find`, the name and reference tests sent directly because `ra`
refused `%` at the time.

Names, on one day with nine checks, all by one employee:

| First or last name sent | Result |
| --- | --- |
| the whole first name | 9 checks |
| its first two letters and `%` | 9 |
| `%` and its last three letters | 9 |
| its first letter, `%`, its last letter | 9 |
| the name with its second letter replaced by `_` | 9 |
| two letters that start no name, and `%` | no information |
| the last name's first two letters and `%` | 9 |
| through `ra checks find --employee-first-name` with two letters and `%`, after the change | 9 |

So `%` is a wildcard for any letters anywhere in the name, as Oracle's guide says
(`rause/t_guest_checks.htm`), and `_` one for a single letter, as in a database `LIKE`.

Dates: the page's end-date picker is capped at the start date plus seven days (or
today), the same for business dates and for opened times. A business-date search can
therefore cover eight business dates, start included; the guide's "maximum of 7 days"
counts the days after the start. Through `ra`, seven business dates and eight both
answered with the same 11 checks. RaCli's rule was right; nothing was changed.

References: a check reference of `%` and a table reference containing `%`, over the same
eight days, both answered "no information": this company's checks carry no reference,
or the check reference is matched exactly. The extra column the guide describes could
not be seen.

Check Detail on this company has the same five parts under other part IDs, which
confirms reading them from the definition. The untitled fifth part (the guide's "Check
Information") was empty here too, and there is no "Payments Breakdown" part.

### From Oracle's guide, not seen by RaCli

- Check details are kept three months as standard, at most 36 (Reports Reference Guide,
  `rarrg/c_data_retention_limits.htm`). `calendarLimit` is the company's own figure;
  the three companies tried had between 3 and 36 months.
- Card digits match only where the location uses Simphony Payment Interface or Payment
  Cloud Service (`rause/t_guest_checks.htm`).
- Check Detail has "Check Information" (check notes) and, with Payment Cloud Service,
  "Payments Breakdown", which also needs the Payment Processing data permission
  (`rarrg/c_check_detail_add.htm`).
- The Guest Checks screen needs the Sales and Operations data permission
  (`rause/t_guest_checks.htm`).
- A check or table reference criterion adds a column of its own to the result
  (`rause/t_guest_checks.htm`).

## Not verified

- Narrowing by order type, order channel, discount, check reference, table reference
  and card digits: accepted, but no test location had a check that would differ. Card
  digits need Oracle's payment interface or payment service at the location.
- How check reference and table reference match (case, partial for `=`).
- What characters in text criteria do. The page doubles apostrophes in names only,
  which suggests the text reaches a database query; RaCli does not test this and
  restricts text instead: quotes, `_`, `;`, backslashes and control characters are
  refused everywhere, and apostrophes and `%` in reference and table text. `%` and `_`
  in names were tried, as wildcards.
- The extra result column for a check or table reference, and check notes.
- What Oracle answers an account without the Sales and Operations data permission.
- Through `ra checks`: `--number-below`, `--total`, `--total-below`, the last name,
  `--order-type`, `--order-channel`, `--discount`, `--reference`, `--table`,
  `--table-contains` and `--card-last4`. Their request fields were sent directly on
  the same day (see "What each criterion did"), and the offline tests check that the
  commands send exactly those fields.
- A result larger than about 1,600 checks. A check that is still open.
- A check with discounts, voids, service charges or several payments: how they appear
  among the line items has not been seen.
- A part of a check report that the account may not view (`notAllowed` in the output).
- Environments and companies other than the three above; most criteria were tried on
  one test location and day only.
- Why some checks have no stored receipt.
