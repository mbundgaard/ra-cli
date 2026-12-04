# Subjects: design notes and evidence

For developers of RaCli. How to use the commands is in [SUBJECTS.md](SUBJECTS.md).

## Terms and decisions

| Term | API | What it is |
| --- | --- | --- |
| **Report** | RA portal API, `/{org}/reports/v1/...` | A predefined portal report, delivered as a PDF. Being built; see REPORTS-NOTES.md. |
| **Subject** | iQuery API, `/query-service/v1/...` | A data set described by metadata. You choose columns and filters. |
| **Saved query** | iQuery API, `/query-service/v1/reports` | A stored subject query. Oracle calls these "reports"; RaCli does not. Not implemented. |

Owner decisions, 2026-12-04:

- Subjects live inside RaCli. There is no separate iQuery CLI and no runtime dependency
  on any other project.
- `subjects list` and `subjects show` parse Oracle's metadata and print a curated view for
  an agent. `subjects list --raw` is the verbatim escape hatch.
- `financialQuarter`, `financialPeriod` and `financialYear` are never queried, on any
  subject or environment. `financialWeek` stays.
- Subject metadata, and the locations and revenue centres lookup lists, are saved on
  disk per company and reused for a week. This replaced an earlier decision the same day
  to cache nothing. See "Saved reference data" below.
- RaCli sends the query and delivers Oracle's answer. Whether the figures are right is
  Oracle's responsibility; RaCli has no means of checking them, and reconciling figures
  against Oracle's reports is not part of this project. The same goes for how results
  look for a company with one location or many: it is as Oracle delivers it.
- RaCli does not model the organisation hierarchy (which revenue centre belongs to which
  location). That belongs to Simphony's own APIs. RaCli only needs the IDs the filters
  take.
- A query result carries the column names from the request, in front of Oracle's rows.
  The rows are not parsed or changed.
- Filters are generic: each column gets rules for what it can be filtered on, and the
  agent builds the filters it needs.

## Modules

- `src/subjects.ts`: the five verbs, the curated view, the search, required filters,
  help text.
- `src/metadata.ts`: the saved copies of Oracle's metadata and of the two lookup lists.
- `src/filters.ts`: the filter class of a column, filter syntax, and Oracle's filter objects.
- `src/query.ts`: query syntax, checks against the curated subject, request body.
- `src/responses.ts` `ColumnFrame`: writes the column names around Oracle's rows.

## Saved reference data

`GET /query-service/v1/metadata` returns every subject with all its columns in one
response (about 170 KB for the tested company). It is schema, not business data. The
locations and revenue centres lists are IDs and names, change rarely, and are needed by
most queries. These three responses are saved; nothing else is.

- **Where:** `subjects/<hash>.<kind>.json` in the RaCli state directory, where kind is
  `metadata`, `locations` or `revenuecenters`. The hash is of the company key, which can
  hold characters a file name cannot. Each file records its company key and kind and is
  ignored if they do not match.
- **What:** Oracle's response with the time it was fetched. The metadata is kept as
  parsed JSON, not as the curated view: the curation rules are code and change with the
  CLI. A lookup list is kept as Oracle's exact bytes, because `lookup` delivers it
  unchanged; the saved copy is delivered byte-for-byte the same.
- **One file, not one per subject:** Oracle delivers all subjects together, so one file
  is replaced as a whole and can never hold a mix of old and new. Subjects that copy
  another subject's columns need both anyway.
- **Used when** it is less than seven days old. A missing, damaged, older or
  future-dated file counts as absent and is replaced by the next fetch.
- **Fetched again** after a week, with `--refresh`, and after `ra auth login` (the files
  are removed, since another user may see other subjects and locations).
  `ra company delete` removes them.
- **Saved only** when Oracle answered 2xx with metadata the CLI could read, or with a
  list that is JSON with an `items` array.
- **Not saved:** query results and the other five lookup lists, which change more often.
  `subjects list --raw` always asks Oracle.
- **Stale list:** a location or revenue centre added within the week is missing until
  `--refresh`. An ID that no longer exists gives an empty result, not an error.
- **Consequence:** `list`, `find` and `show` send nothing while the copy is fresh, so
  they also work when the saved login has lapsed. `query` sends one request, not two.
  If Oracle changes a subject within the week, a query may be checked against old
  columns; Oracle then rejects it and the CLI suggests `--refresh`.

Live check: the first command fetched and saved the metadata; `find`, `show` and `query`
afterwards used the saved copy, and `query` sent only the query.

## Oracle's protocol

`GET /query-service/v1/metadata` returns `version`, `iQueryVersion`, `translationPrefix`,
`aggregates` (lowercase), `subjects` and `allSubjectAreaAailable` (Oracle's spelling).
A subject has `id`, `name`, `permissions`, and either `columns` or `copies` (the name of
the subject whose columns it shares). A column has `name`, `type`, `numericNullsAsEmpty`
and optionally `lookup`, `isMeasure`, `aggregates` (uppercase), `format`, `altFieldName`,
`transKey`. Types seen: `string`, `integer`, `decimal2`, `decimal4`, `date`, `date-time`,
`period-start`, `bus-hour`. The metadata declares no filter operators, required filters,
sortability or paging.

`POST /query-service/v1/reports/execute` takes:

```json
{
  "subjectName": "<subject name>",
  "columns": [{ "name": "<column>", "index": 0, "aggregate": "<optional>" }],
  "filters": [
    { "index": 0, "filters": [ { "filterName": "dateRangeFilter", "columnName": "<column>", "start": "2026-01-31", "end": "2026-01-31", "index": 0 } ] },
    { "index": 100, "filters": [ { "filterName": "relationalFilter", "columnName": "<column>", "index": 0, "logic": "AND", "comparison": "GREATER_THAN", "data": "12" } ] }
  ],
  "orders": [{ "name": "<selected column>", "index": 0, "direction": "ASC" }]
}
```

The subject is addressed by name. Column, filter and order indices are separate
zero-based sequences. Range and list filters go in group 0; comparisons go in group 100.
The response is an array of row arrays in column order. An empty result is an empty body,
which `ColumnFrame` turns into `"rows":[]`.

| RaCli operator | Oracle filter | Fields |
| --- | --- | --- |
| `range` on a business date | `dateRangeFilter` | `start`, `end` as `yyyy-MM-dd` |
| `range` on a quarter hour | `fpRangeFilter` | `start`, `end` as text `"1"`..`"96"` |
| `range` on a business hour | `busHrRangeFilter` | `start`, `end` as text `"0"`..`"23"` |
| `id` | `longFilter` | `filterItems`: numbers, written with all their digits |
| `in` on text | `stringFilter` | `filterItems`: texts |
| `in` on integers | `intFilter` | `filterItems`: numbers |
| `eq` `ne` `gt` `gte` `lt` `lte` | `relationalFilter` | `comparison` `EQUAL`, `NOT_EQUAL`, `GREATER_THAN`, `GREATER_THAN_EQ`, `LESS_THAN`, `LESS_THAN_EQ`; `data` always text; `logic` `AND` |
| `empty` `notEmpty` | `relationalFilter` | `comparison` `IS_NULL`, `IS_NOT_NULL`; no `data` |

Lookup lists are `GET /query-service/v1/<list>` and return
`{"items":[{"id":<number>,"name":"..."}],"count":<n>}`.

## The filter rules and where they come from

Sources: static research of Oracle's Excel iQuery plugin and the owner's export backend
(both in the owner's SimphonyExport project), then live tests through RaCli. The backend's
own rule set was marked as not live-verified; several of its rules turned out wrong and
are corrected here.

The deciding input is Oracle's `isMeasure` flag. In the plugin it marks the columns that
get a dedicated filter control. "Flagged" below means `isMeasure` is true.

| Column | Filter class | Live result |
| --- | --- | --- |
| Flagged, lookup `BUS.DATE` or `OPT.BUS.DATE` | `businessDate` | One-day and multi-day ranges returned data. `OPT.BUS.DATE` was not in the metadata. |
| Flagged, lookup `FX.PRD` | `quarterHour` | Both ends inclusive. Works on `period-start` and `integer` columns. Values 26 to 62 appeared with business hours 6 to 15, which fits quarter 1 starting at 00:00. |
| Flagged, lookup `BUS.HR` or `BUS.HOUR` | `businessHour` | Both ends inclusive. The metadata uses `BUS.HR`; the plugin research says `BUS.HOUR`. |
| Flagged, lookup `LOC.NAME`, `RVC.NAME`, `FAM.GRP`, `MAJ.GRP`, `ORDER.NAME`, `ORDER.CHANNEL.NAME` | `id` | Each narrowed the result. An unknown ID gave an empty result. Returned names matched the lookup names. |
| Flagged, lookup `MENU.NAME` | `id` | Not verified: no `MENU.NAME` column was flagged in the tested environment. From the plugin research only. |
| Flagged, anything else | none | A text list on `catGrpName1` failed with `RESOURCE_FETCH_FAILED`. |
| Unflagged `string` | `text` | `in`, `eq`, `ne`, `empty`, `notEmpty` all narrowed correctly, including names with non-ASCII characters and with leading or trailing spaces. |
| Unflagged `integer` | `integer` | All six comparisons, two ANDed comparisons and `in` narrowed correctly. |
| Unflagged `decimal2`, `decimal4` | `decimal` | `gt` with whole and decimal values, `eq`, `ne`, `lt`, `notEmpty` behaved correctly. |
| Unflagged `date` without a lookup key | `date` | See below. |
| Unflagged `date` with a lookup key | none | `locOpenDate` returned the same rows for every filter tried, including impossible ones. |
| Unflagged `date-time` | `dateTime` | `eq`, `ne`, `gt`, `lt`, `lte`, `notEmpty` behaved correctly with `yyyy-MM-dd HH:mm:ss`. A `T` separator failed. |
| Any other type | none | Not tested. |

Findings that shaped the rules:

- **Flagged columns reject text and comparison filters.** `stringFilter` and `EQUAL` on
  `majorGrp`, `EQUAL` on `busDate` and a comparison on `qtrHr` all failed with
  `RESOURCE_FETCH_FAILED`. The export backend offered a text list on every string column;
  that is wrong for flagged ones.
- **An ID list only works on a flagged lookup column.** `longFilter` on the unflagged
  `itemName` (lookup `MENU.NAME`) failed, while text filters on it worked.
- **Text matching is exact and case-sensitive.** A lower-cased value matched nothing. A
  name with a trailing space only matched with the space, so the value is taken verbatim.
- **Plain dates carry a time of day.** `transDate` printed as one date for 57 distinct
  rows. `gt <day>` and `gte <day>` returned all rows, `lt <day>` and `lte <day>` none,
  `EQUAL <day>` none, and a `dateRangeFilter` for that single day none. So only
  `gt`, `gte`, `lt`, `lte` are offered, and a value means 00:00.
- **OR is not offered.** Two `EQUAL` comparisons with `logic: "OR"` on the second
  returned nothing where two rows were expected.
- **Filters apply to records before aggregation.** With `slsNetVatAftDisc gt 50`, the
  `count` total was 16, the number of records over 50, and the sums matched those records.
- **`LIKE` is not offered.** The test data could not tell prefix from substring matching.
- **`dateTimeRangeFilter` works** on a date-time column but is not used; two comparisons
  do the same.

## How rows are formed

- Plain columns only: distinct combinations. Selecting a group number and an amount
  returned 23 rows where `count` showed 30 records; adding the item number returned 30.
  The plain amounts therefore did not add up to the `sum`.
- With aggregates: one row per combination of the plain columns. Only aggregates: one row.
- `sum`, `count`, `avg`, `max` and `min` may be applied to the same column in one query.
- Sorting ascending and descending, on plain and aggregated columns, and on two keys,
  gave correctly ordered rows.
- A query with no filter at all is accepted by Oracle for a daily-total subject. RaCli
  refuses it; requiring a business-date range is RaCli's rule.

## Required filters

Each subject with a business date was queried for one day, first with the date only and,
if that failed, with a location ID added.

- **Date and location needed:** Guest Checks, Tax Guest Checks, Menu Item, Discount,
  Service Charge and Tender/Media Transaction Details. With the date only they failed with
  `RESOURCE_FETCH_FAILED`; with a location they returned data. These names are the
  `LOCATION_REQUIRED` table in `src/subjects.ts`.
- **The first business-date column is the one needed.** Guest Checks with a location and
  only `clsdBusDate` failed; with `busDate` it worked. Tax Guest Checks has `opnBusDate`
  first, and that worked. In the tested metadata the first business-date column of every
  subject is `busDate`, except Tax Guest Checks. The CLI uses the position and no name.
- **Quarter-hour filters are not needed.** The owner's earlier C# CLI added full-range
  quarter-hour filters to these subjects. They made no difference in the tests.
- **Date only was enough** for the daily and fixed-period totals for menu items,
  discounts, operations, tenders, service charges and order channels, for Tax Daily
  Total, Employee Daily Total and the four employee sales subjects, and for Non Sales
  Transaction Details.
- **No data, so nothing learned:** the Common Currency copies, the labour, time-card, job
  code, other-pay and financial-form subjects, and SPI Payment Details returned empty
  results with or without a location.
- **Not probed:** the five subjects without a business date (EMS Menu Items and the
  employee and job-rate subjects).

## Limits of the evidence

All live tests ran on 2026-12-04 against one company in the MTE2 environment, mostly for
one business date, through RaCli. The tests checked that queries are accepted and that
filters, aggregates and sorting behave as documented, by comparing row counts and
ordering. Not tested: other environments or Oracle versions, query results large enough
to be saved to a file, a query that Oracle rejects after RaCli accepted it, and the
subjects listed above as having no data.

When a rule here turns out wrong for another environment, fix `classify` in
`src/filters.ts` or the `LOCATION_REQUIRED` table, and record the new evidence here.

## Not implemented

- Saved queries.
- A date-time or date range operator, `LIKE`, OR, and filters on totals.
- Lookup lists beyond the seven above (category groups and the gift, loyalty and finance
  lookups the plugin also knows).
