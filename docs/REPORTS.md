# Reports

A **report** is one of the predefined reports of the Reporting and Analytics portal, such
as Daily Operations or Tender Media. `ra` delivers a report as a **PDF** that resembles
the report in the portal. This guide is written for an agent using the `ra` command. How
it works inside is in REPORTS-NOTES.md in the source repository.

Every command and option described here has been run against a live system, on two
companies, and every report those accounts may view was run. A few things are not
supported; see "What is not possible yet".

## A report is not data

Use a report when the user wants the report itself: to read, file, attach or send.

Do not use a report to answer a question about figures. The PDF is a formatted document;
`ra` prints only a receipt and never the report's content. For figures, query a subject:
run `ra docs subjects`.

## The steps

```sh
ra reports list                    # 1. the categories, with the number of reports in each
ra reports list --category <name>  #    the reports in one category
ra reports find <text>             #    or find a report by a word
ra reports show <id>               # 2. what the report contains and which options it takes
ra reports options <id>            #    the choices for those options: IDs, names, date presets
ra reports run <id> --date <date>  # 3. run it and save the PDF
```

A report runs against the active company and needs a saved login: see `ra docs company`
and `ra docs auth`.

## Finding the report

There are several hundred reports, so `ra reports list` prints the categories:

```json
{ "count": 395, "notAllowed": 118,
  "categories": [ { "category": "Summary", "reports": 27 }, { "category": "Inventory", "reports": 65, "notAllowed": 64 } ] }
```

`ra reports list --category Summary` lists that category, one report per line with `id`,
`name` and `description`. More often you search:

```sh
ra reports find tender
```

```json
{
  "text": "tender", "count": 2,
  "reports": [
    { "id": 50, "name": "Tender Media", "description": "Payments by tender type", "category": "Payments" },
    { "id": 51, "name": "Tender Media", "description": "Payments by tender type (Quick Service)", "category": "Payments" }
  ]
}
```

The search looks in the name, the description and the category. Upper and lower case are
treated alike.

**Many reports exist in several variants with the same name.** The description tells
them apart: "(Inclusive Tax)", "(Quick Service)", "Date Comparison", "(CC)" for common
currency. If the user has not said which variant they want and more than one fits, ask.
Do not pick one.

**A report marked `"allowed": false` exists, but the signed-in account may not view
it.** It cannot be run. Tell the user; the account needs the permission in the portal.

Report IDs are the portal's own. They are not subject IDs. **They are not the same for
every company**: the same number can be another report at another customer, so find the
report by name in the company you are working with.

The catalogue is fetched from Oracle once and then saved per company for a week. The
output says where it came from (`"catalogue": { "from": "cache" | "oracle", ... }`). Add
`--refresh` to `list` or `find` to fetch it again.

## What a report takes

```sh
ra reports show 3
```

```json
{
  "report": {
    "id": 3,
    "title": "Daily Operations",
    "parameters": [
      { "name": "Business Dates", "kind": "businessDate", "option": "--date", "required": true },
      { "name": "Locations", "kind": "locations", "option": "--location", "default": "all" },
      { "name": "Revenue Centers", "kind": "revenueCenters", "option": "--revenue-center", "default": "all" },
      { "name": "Day Parts", "kind": "dayParts", "option": "--day-part", "default": "all" }
    ],
    "runnable": true,
    "parts": [ "Sales and Margin", "Costs", "Sales Metrics" ]
  },
  "run": "ra reports run 3 --date <yyyy-MM-dd>"
}
```

Each parameter names the option of `ra reports run` that supplies it.

| Field | Meaning |
| --- | --- |
| `option` | The option that supplies the parameter. A parameter without one cannot be chosen: everything is included. |
| `required` | The option must be given. |
| `default` | What applies when the option is left out: `all`. |
| `selections` | The report compares that many selections. Give the option that many times. |
| `single` | One choice only: one date, one location. |
| `maxDays` | A date selection may cover at most that many days. |
| `maxChoices` | At most that many IDs. |
| `fields` | Fields that belong to this report only, set with `--set name=value`. |
| `runnable` | Whether `ra reports run` can run this report. When `false`, `reasons` says why. |
| `parts` | The titled parts of the report, in order. `partsNotAllowed` names parts the account may not view; they are left out of the run. |
| `run` | The shortest command that runs it, or `null`. |

Run `show` before running a report you have not run before. It costs one request and
runs nothing.

## The choices

```sh
ra reports options 3
```

lists, for each option the report takes, what Oracle offers:

```json
{ "options": [
  { "option": "--date", "name": "Business Dates", "takes": "a date (yyyy-MM-dd), a range ...",
    "presets": [ { "name": "Yesterday", "title": "Yesterday", "from": "2026-01-30" },
                 { "name": "LastMonth", "title": "Last Month", "from": "2025-12-01", "to": "2025-12-31" } ] },
  { "option": "--location", "name": "Locations", "choices": [ { "id": "11", "name": "North" }, { "id": "12", "name": "South" } ] },
  { "option": "--revenue-center", "name": "Revenue Centers", "choices": [ { "id": "21", "name": "Bar" } ] },
  { "option": "--day-part", "name": "Day Parts", "takes": "names, not IDs",
    "choices": [ { "name": "Lunch", "start": "11:00 AM", "end": "2:59 PM", "days": [ "Monday", "Tuesday" ] } ] }
] }
```

You pass the `id`, or for day parts the `name`. The lists are read from Oracle each time and are never saved. Menu
items can be thousands, so they are listed only with `--menu-items`; major groups and
family groups are always listed. Nothing is run.

## Running a report

```sh
ra reports run 3 --date 2026-01-31
ra reports run 3 --date 2026-01-01..2026-01-31 --revenue-center 21
ra reports run 3 --date last-month --location 12 --out north.pdf
```

### Dates

| You write | Meaning |
| --- | --- |
| `--date 2026-01-31` | One business date. |
| `--date 2026-01-01..2026-01-31` | A range, both days included. |
| `--date 2026-01-05,2026-01-12..2026-01-14` | Several dates and ranges together, as one selection. |
| `--date last-month` | One of Oracle's presets, by its `name` or `title` from `ra reports options`. Case, spaces and hyphens do not matter. Oracle decides which days it covers; the receipt and the PDF show them. |

A report marked `single` takes one day. A report with `maxDays` refuses a longer range.

### Choosing locations, revenue centres, order types, order channels, menu items and day parts

| Option | Takes |
| --- | --- |
| `--location <ids>` | Location IDs, separated by commas. |
| `--revenue-center <ids>` | Revenue centre IDs. |
| `--order-type <ids>` | Order type IDs. |
| `--order-channel <ids>` | Order channel IDs. Few reports take this. |
| `--major-group <ids>` | Menu items, by major group. |
| `--family-group <ids>` | Menu items, by family group. |
| `--menu-item <ids>` | Menu items, by their own IDs. |
| `--day-part <names>` | Day parts, by name. |

Left out, each means "all". Give only one of the three menu item options. Revenue
centres and order channels are listed within the locations you chose, so an ID that
belongs to another location is refused. Every ID is
checked against Oracle's list for that report before anything is run, because Oracle
itself answers an unknown ID as if nothing had been chosen. A location has the same ID
in `reports`, `subjects` and `checks` (seen on one company).

**Day parts are each customer's own.** One customer has Breakfast, Lunch and Dinner,
another only "All Day". `ra reports options <id>` shows what this customer has
configured, with the hours and weekdays of each. A day part is given by its name, in
quotes when it has a space (`--day-part "late night"`); upper and lower case do not
matter. With a single day part, choosing it gives the same report as leaving it out.

Some reports require a choice (`required` in `show`). If Oracle offers exactly one, `ra`
chooses it, as the portal does; otherwise it says which option is needed.

### Reports that compare

A report whose parameter has `"selections": 2` compares two selections. Give the option
once per selection, in order:

```sh
ra reports run 150 --date 2026-01-31 --date 2026-01-24           # two dates
ra reports run 160 --date 2026-01-31 --revenue-center 21 --revenue-center 22,23
```

For locations, revenue centres and menu items, leaving the option out compares "all"
with "all", which is rarely what the user wants.

### Fields of one report

Some reports have their own fields, shown under `fields` in `show` and with their
choices in `options`:

```sh
ra reports run 30 --date 2026-01-31 --set discreportid=4711
ra reports run 300 --date 2026-01-31 --set noofitems=10
```

A choice is given by its `value` or its `label`. A field marked `multiple` takes
several, separated by commas. A field with a `default` need not be set. A field marked
`required` must be.

### Where the PDF goes, and how it is written

| Option | Meaning |
| --- | --- |
| `--out <file>` | Where to save the PDF. Without it: `<report name>-<dates>.pdf` in the current folder, for example `daily-operations-2026-01-31.pdf`. |
| `--force` | Replace the file if it exists. Without it an existing file stops the command before anything is run. |
| `--page <size>` | `a4` (default) or `letter`. |
| `--locale <tag>` | How figures and dates are written. Default `invariant`: `1,234.56` and `2026-01-31`. A locale tag such as `da-DK` gives `1.234,56` and `31.01.2026`. |

### The receipt

```json
{
  "report": 3, "title": "Daily Operations",
  "parameters": [ { "name": "Business Dates", "value": "2026-01-31" }, { "name": "Locations", "value": "All" } ],
  "file": "C:\\reports\\daily-operations-2026-01-31.pdf",
  "pages": 7, "bytes": 105153, "parts": 26,
  "partsWithoutData": [ "Total Hours by Job Code" ]
}
```

- `file` is the PDF. Tell the user where it is.
- `parameters` is what was asked for, with names in place of IDs. It is printed on every
  page of the PDF.
- `partsWithoutData` names the parts Oracle had nothing for. They are in the PDF with the
  sentence "No information is available for the selected range". That is normal, for
  example for labour parts at a site that does not record labour. If every part is
  listed, the PDF is empty: say so instead of handing it over as a result.
- `partsWithErrors` names parts where Oracle reported an error of its own, such as
  "Database Query Error". The PDF shows the message in that part. When `hint` is present
  it names report fields that were left unset; setting them with `--set` often is what
  Oracle needed.
- `partsNotAllowed` names parts the account may not view. They were not run.
- `warnings`, when present, names content the PDF shows in a simpler form than the
  portal, such as a chart shown as a table of its values.

### What the PDF looks like

A contents page with the page number of every part; then the parts laid out as on the
portal's screen, with tiles side by side, tables with their headings repeated on every
page, and pie, bar and scatter charts. Wide tables go on landscape pages. Receipts and
journal tapes are set in fixed-width type. Every page carries the report title, the
company, the parameters, "page / total" and the time it was made.

### What running a report does at Oracle

A report is run one part at a time, one request after another: 26 requests for Daily
Operations, a few seconds in all. Choosing by ID adds one request per list that has to be
checked. Nothing is retried. Running a report may be recorded in Oracle's audit log; it
changes nothing.

### The PDF is the customer's data

It holds their figures. Save it where the user wants it, not in a source repository. By
default it lands in the current folder, so check where you are, or give `--out`.

## When something goes wrong

| What you see | Cause | What to do |
| --- | --- | --- |
| `Report N (...) cannot be run: the signed-in account may not view this report` (exit 6) | The account lacks a permission in the portal. Nothing was run. | Tell the user which report and which permission. |
| `Report N (...) cannot be run: ...` (exit 6) | The report needs a kind of choice `ra` does not support yet. Nothing was run. | Tell the user why. Look for another variant, or use a subject for the figures. |
| `it needs --date`, `it needs --location` ... (exit 6) | A required option was left out. | Run `show` for what is required and `options` for the IDs. |
| `it does not take --order-type` ... (exit 6) | The report has no such parameter. | Leave the option out. |
| `--location 99 is not one of the locations this report offers` (exit 6) | The ID, or the day part's name, is not in Oracle's list for this report. | Run `ra reports options <id>`. |
| `it compares 2 date selections: give --date 2 times` (exit 6) | A comparison report. | Give the option once per selection. |
| `it takes one date, not a range or a list` (exit 6) | A `single` report. | Give one day. |
| `<file> exists; nothing was run` (exit 6) | The file is there already. | Give another `--out`, or `--force` if the user wants it replaced. |
| `part 3 of 26 (...) failed; Oracle's answer is printed unchanged. No PDF was saved ...` | Oracle rejected one part outright. | Read Oracle's answer on stdout. Do not run it again blindly: the earlier parts did run. Tell the user. |
| `The report has more than 20,000 rows ...` (exit 11) | The report is too large for a PDF. | Narrow the dates or the choices; for that much detail a subject query is the right tool. |
| `Oracle did not renew the saved login` (exit 9) | The saved login has lapsed. | Ask the user to run `ra auth login --interactive`. See `ra docs auth`. |
| Exit 11 with Oracle's answer on `show` or `run` | The report does not exist. | Check the ID with `ra reports find`. |

Add `--dry-run` to any of the commands to see what would be requested without contacting
Oracle. A dry run cannot check IDs or what a report requires, since those come from
Oracle.

## What is not possible yet

- Choosing a pay period. The one report that takes one is refused.
- Choosing menu items by a menu item hierarchy other than major and family group.
- Charts with two value axes, and charts with too many bars or series to read, are
  shown as a table of their values. The receipt says so under `warnings`.
- A table too wide for a landscape page is cut into several tables, each repeating the
  first column and titled with its columns, for example "(columns 2–13 of 33)". The
  portal scrolls sideways instead. For that much data a subject is usually the better
  source.
- Letters outside Latin, Greek and Cyrillic (Chinese, Japanese, Korean, Arabic, Hebrew,
  Thai) are left blank. The receipt says how many under `warnings`.
- Sorting a table differently, or opening the detail behind a figure, as the portal can.
- Excel or CSV output.

`ra reports show <id>` says for each report whether it can be run.
