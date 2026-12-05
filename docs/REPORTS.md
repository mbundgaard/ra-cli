# Reports

A **report** is one of the predefined reports of the Reporting and Analytics portal, such
as Daily Operations or Tender Media. `ra` delivers a report as a **PDF** that resembles
the report in the portal. This guide is written for an agent using the `ra` command. How
it works inside is in REPORTS-NOTES.md in the source repository.

**This noun is in progress.** What is described here works and has been run against a
live system, but only for reports that take one business date. See "What is not possible
yet".

## A report is not data

Use a report when the user wants the report itself: to read, file, attach or send.

Do not use a report to answer a question about figures. The PDF is a formatted document;
`ra` prints only a receipt and never the report's content. For figures, query a subject:
run `ra docs subjects`.

## The three steps

```sh
ra reports list                    # 1. the categories, with the number of reports in each
ra reports list --category <name>  #    the reports in one category
ra reports find <text>             #    or find a report by a word
ra reports show <id>               # 2. what the report contains and which parameters it takes
ra reports run <id> --date <date>  # 3. run it and save the PDF
```

A report runs against the active company and needs a saved login: see `ra docs company`
and `ra docs auth`.

## Finding the report

There are several hundred reports, so `ra reports list` prints the categories:

```json
{ "count": 395, "categories": [ { "category": "Summary", "reports": 12 }, { "category": "Payments", "reports": 9 } ] }
```

`ra reports list --category Summary` then lists that category, one report per line with
`id`, `name` and `description`. More often you search:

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

Report IDs are the portal's own. They are not subject IDs.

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
      { "name": "Business Dates", "kind": "businessDate", "given": "--date" },
      { "name": "Locations", "kind": "locations", "given": "all" },
      { "name": "Revenue Centers", "kind": "revenueCenters", "given": "all" },
      { "name": "Day Parts", "kind": "dayParts", "given": "all" }
    ],
    "runnable": true,
    "parts": [ "Sales and Margin", "Costs", "Sales Metrics" ]
  },
  "run": "ra reports run 3 --date <yyyy-MM-dd>"
}
```

| Field | Meaning |
| --- | --- |
| `parameters[].given` | How the parameter is supplied. `--date`: you give it as `--date`. `all`: every choice is always included. `unsupported`: `ra` cannot supply it yet, and `reason` says why. |
| `runnable` | Whether `ra reports run` can run this report today. When it is `false`, `reasons` lists what is in the way. |
| `parts` | The titled parts of the report, in order. |
| `run` | The command to run it, or `null` when it is not runnable. |

Run `show` before running a report you have not run before. It costs one request and
runs nothing.

## Running a report

```sh
ra reports run 3 --date 2026-01-31
```

| Option | Meaning |
| --- | --- |
| `--date <yyyy-MM-dd>` | The business date. Required for a report that takes one; refused for a report that does not. |
| `--out <file>` | Where to save the PDF. Without it: `<report name>-<date>.pdf` in the current folder, for example `daily-operations-2026-01-31.pdf`. |
| `--force` | Replace the file if it exists. Without it an existing file stops the command before anything is run. |
| `--page <size>` | `a4` (default) or `letter`. |
| `--locale <tag>` | How figures and dates are written. Default `invariant`: `1,234.56` and `2026-01-31`. A locale tag such as `da-DK` gives `1.234,56` and `31.1.2026`. |

The report runs for that one business date with every location, revenue centre, order
type, menu item and day part included.

The result is a receipt:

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
- `partsWithoutData` names the parts Oracle had nothing for. They are in the PDF with the
  sentence "No information is available for the selected range". That is normal, for
  example for labour parts at a site that does not record labour.
- `warnings`, when present, names content the PDF shows in a simpler form than the
  portal, such as a chart shown as a table of its values.

### What the PDF looks like

A contents page with the page number of every part; then the parts laid out as on the
portal's screen, with tiles side by side, tables with their headings repeated on every
page, and pie and bar charts. Wide tables go on landscape pages. Every page carries the
report title, the company, the parameters, "page / total" and the time it was made.

### What running a report does at Oracle

A report is run one part at a time, one request after another: 26 requests for Daily
Operations, a couple of seconds in all. Nothing is retried. Running a report may be
recorded in Oracle's audit log; it changes nothing.

### The PDF is the customer's data

It holds their figures. Save it where the user wants it, not in a source repository. By
default it lands in the current folder, so check where you are, or give `--out`.

## When something goes wrong

| What you see | Cause | What to do |
| --- | --- | --- |
| `Report N (...) cannot be run by this CLI yet: ...` (exit 6) | The report needs a parameter `ra` cannot supply. Nothing was run. | Tell the user which report and why. Look for a variant that takes only a date, or use a subject for the figures. |
| `Report N (...) needs --date <yyyy-MM-dd>` (exit 6) | The report takes a business date. | Add `--date`. |
| `... takes no business date; leave out --date` (exit 6) | The report has no date parameter. | Leave `--date` out. |
| `<file> exists; nothing was run` (exit 6) | The file is there already. | Give another `--out`, or `--force` if the user wants it replaced. |
| `part 3 of 26 (...) failed; Oracle's answer is printed unchanged. No PDF was saved ...` | Oracle rejected one part. | Read Oracle's answer on stdout. Do not run it again blindly: the earlier parts did run. Tell the user. |
| `The report has more than 20,000 rows ...` (exit 11) | The report is too large for a PDF. | Narrow it; for that much detail a subject query is the right tool. |
| `Oracle did not renew the saved login` (exit 9) | The saved login has lapsed. | Ask the user to run `ra auth login --interactive`. See `ra docs auth`. |
| Exit 11 with Oracle's answer on `show` or `run` | The report does not exist, or the account may not see it. | Check the ID with `ra reports find`. |

Add `--dry-run` to any of the commands to see what would be requested without contacting
Oracle.

## What is not possible yet

- Choosing specific locations, revenue centres, order types, menu items or day parts.
  Everything is always included.
- A date range, a preset such as "last week", or a comparison of two periods or two
  locations. A report that compares is refused.
- Reports with other parameters: pay period, event, order channel and report-specific
  ones.
- Charts with several series, and scatter charts, are shown as a table of their values.
- Excel or CSV output.

`ra reports show <id>` says for each report whether it can be run today.
