# Guest check search: what Oracle's page code does

> Research of 5 December 2026 into Oracle's public portal JavaScript, for the planned
> `checks` noun. Everything here is read from code. Nothing was sent to a company's API:
> no login, no search, no check. The October browser session is in
> [guest-checks.md](guest-checks.md); the plan built on both is in [plan.md](plan.md).
> See the [research index](../README.md).

## Sources

Fetched once without credentials, cookies or redirects from
`https://simphony-home.mte2.oraclerestaurants.com/portal/js/`:

| File | What it is |
| --- | --- |
| `application/modules/reports/guestChecks/guestChecks.js` (38 KB) | The view model of the Guest Checks screen: the search form, its lists and the request it builds. |
| `translations/guestChecks/resources/nls/checksearch-strings.js` (2 KB) | The form's English labels. |
| `application/modules/reports/reports.js` (4 KB) | How the Reports area loads the screen. |

Read from copies saved in November (MTE5): `jet-composites/oj-rna/6.2.0/min/bundle.js`,
the shared report component that shows the result and opens a check, and
`ra-modules/.../reportUtils.js`. Oracle's files are kept outside this repository.

Not read: the screen's HTML view. It is not served without a company in the path, and
none was tried. It would show which length rule is bound to which field.

## The criteria

The screen is titled "Guest Checks", with the form heading "Search Criteria" and the
hint "Find a Guest Check". Location and dates are always sent. Every other criterion has
a tick box and is sent only when ticked and filled in.

| On screen | In the request body | Value | Page's own rule |
| --- | --- | --- | --- |
| Location | `searchLocationId` | One ID, as text. Required. | Chosen from the list of locations; nothing else can be filled in before it. |
| Date Selection: Business Date | `startBusinessDate`, `endBusinessDate` | `yyyy-MM-dd` | Default choice. Starts at yesterday. |
| Date Selection: Check Opened Date and Time | `startBusinessDateTime`, `endBusinessDateTime` | `yyyy-MM-dd HH:mm:ss`, no time zone | Instead of the business dates, never together. The time picker steps by 15 minutes. |
| Check Employee First Name | `empFirstName` | Text | 40 characters at most. An apostrophe is sent doubled. |
| Check Employee Last Name | `empLastName` | Text | As first name. |
| Check total | `checkTotal` with `checkTotalOperator` | Text; operator `<`, `=` or `>` | Below, Equal, Above; Below is preselected. Must start with a digit. |
| Check number | `checkNumber` with `checkNumberOperator` | Text; operator `<`, `=` or `>` | As check total. |
| Tender type | `tenderTypeId` | One ID from the location's list | |
| Revenue center name | `rvcId` | One ID from the location's list | |
| Menu item name | `miId` | One ID from the location's list | |
| Order type name | `ordertypeId` | One ID from the location's list | |
| Order channel name | `orderchannelId` | One ID from the location's list | |
| Discount name | `discountId` | One ID from the location's list | |
| Check reference | `checkReference` | Text | Sent as typed. |
| Table reference | `tableReference` with `tableReferenceOperator` | Text; operator `%` or `=` | Contains, Equal; Contains is preselected. Sent as typed. |
| Credit card number (Last 4 digits) | `ccNumber` | Four digits | Exactly four digits. |

Fourteen criteria in all, beside location and dates. There are no others in this
version of the page. Each list criterion takes one value, not several. The form has no
"all locations" choice.

The rules in the last column are defined in the code under names that say what they are
for (a name rule of 40 characters, a numbers-only rule with the hint "numbers, commas,
and periods", a rule for four card digits). The binding of each rule to its field is in
the HTML view, which was not read, so the column is the likely reading. A further length
rule of 128 characters exists; check reference and table reference are the candidates.

A ticked criterion with its box left empty sends the operator without a value. What
Oracle does with that is not known.

## The date rules of the page

- The end date can be at most seven days after the start date, and not after today.
  Picking a start date moves the end date to fit. With date and time, the end can be up
  to the start of tomorrow.
- The start date cannot be earlier than a number of **months** back from today. The
  number comes from Oracle with the list of locations (`calendarLimit`); zero means 240.
  The page keeps 90 until the list has arrived.
- These are rules of the date pickers. Whether Oracle refuses a longer range or an older
  date is not known.

## The requests

Paths are under `/{org}/reports/v1/`, the same family as the reports RaCli already runs.

| Request | What the code does with the answer |
| --- | --- |
| `GET checkSearch/locations` | Reads `locationSelection`, an object of ID to name, and `calendarLimit`, a number. The names are sorted for the list. |
| `GET checkSearch/{locationId}/tendertypes` | Reads `tenderTypeSelection`, ID to name. |
| `GET checkSearch/{locationId}/revenuecenters` | Reads `rvcNameSelection`. |
| `GET checkSearch/{locationId}/menuitems` | Reads `miNameSelection`. |
| `GET checkSearch/{locationId}/ordertypes` | Reads `orderTypeNameSelection`. |
| `GET checkSearch/{locationId}/orderchannels` | Reads `orderChannelNameSelection`. |
| `GET checkSearch/{locationId}/discounts` | Reads `discountNameSelection`. |
| `GET checkSearch?` | The definition of the result screen (`AllChecksOpsDetail_RPTGRP`): its parts, as for a report. |
| `POST checkSearch/{partId}?audituuid=…` | The search. The body is the object in the table above. The answer is shown by the report component, so it has the form of a report answer. |
| `POST checkSearch/generateExcel/{reportId}?audituuid=…` | The same body; the result as an Excel file. |
| `POST checkSearch/generateCSV/{reportId}?audituuid=…` | The same body; the result as CSV. |

All six lists are fetched when a location is chosen, and the six choices are cleared.
The lists are not paged in this code: a location's whole menu comes in one answer.

The page writes the part ID 11130 into its own code when it names a downloaded file,
and the October session saw the same number on MTE5. It probably does not differ
between companies, but the definition is where it should be read from.

The page adds `performanceMetricParams` to the body and `audituuid` to the address.
RaCli runs reports without either.

## From a result to one check

A row of the result opens the check. The code takes three values from the row's
drill-down, `busdate`, `locid` and `guestcheckid`, and sends them as `additionalParams`
to the parts of the next report:

| Screen | Definition | Run with |
| --- | --- | --- |
| Check Details | `GET reports/CheckDetail_RPTGRP` | `POST reports/generate/{reportId}/{partId}`, body `{"additionalParams": {…}}` |
| Journal | `GET reports/CheckJournalReport_RPTGRP` | the same form |
| Check, as the guest saw it | `GET reports/CheckCustomerView_RPTGRP` | the same form |

In October these were reports 119, 118 and 117 with five, two and one parts. None of
them is in the report catalogue, so `ra reports` cannot find them today. Excel and CSV
for these go through `reports/generateExcel/` and `reports/generateCSV/`.

How a result row holds the three values (their names in the row, text or number) is
not visible in the code read here. It needs one real answer.

## What the code cannot tell

- The answer of a search: its columns, how many rows Oracle returns at most, whether
  there is paging, and what an empty result looks like.
- How Oracle matches: names (whole, part, upper and lower case), check reference, the
  operators on total and number, and which total "check total" is.
- Whether open checks are found, or only closed ones.
- The time zone of "Check Opened Date and Time".
- Whether an unknown ID in a list criterion is refused, finds nothing, or is ignored.
  Reports answer an unknown ID as "all".
- Whether the account needs a permission of its own for this screen. The result's
  toolbar has a button for parts the account may not view.
- Whether RaCli's token alone is accepted on `checkSearch/`. It is for `reports/` in
  the same family, so it is likely, but it has not been tried.

## A caution about text criteria

The page doubles apostrophes in the two name fields before sending them. That is what
a program does when its text ends up inside a database query. Check reference and
table reference are sent as typed, without that step. RaCli should not be the tool
that finds out what odd characters do there: see the plan for the rule proposed.
