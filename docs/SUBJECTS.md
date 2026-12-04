# Subjects

RaCli reads two different things with one login:

| Term | API | What it is |
| --- | --- | --- |
| **Report** | RA portal API, `/{org}/reports/v1/...` | A predefined portal report, run one section at a time. |
| **Subject** | iQuery API, `/query-service/v1/...` | A data set described by metadata. You choose columns and filters. |
| **Saved query** | iQuery API, `/query-service/v1/reports` | A stored subject query. Oracle calls these "reports"; RaCli does not, to avoid confusion with RA reports. |

Subject IDs, saved-query IDs and RA report IDs are separate namespaces.

Owner decision, 2026-12-04: subjects live inside RaCli. There is no separate iQuery CLI,
and RaCli has no runtime dependency on any other project. The notes below record what was
learned from the owner's other projects; nothing is imported from them.

## Implemented

```sh
ra subjects list            # id, name, usable column count, copyOf
ra subjects show <id>       # one subject: one line per column, curated
ra subjects query <id> --columns <list> [--date <column=range>]... [--sort <list>]
ra subjects list --raw      # Oracle's complete metadata, verbatim
ra subjects list --dry-run  # offline: method and URL only (also for show and query)
```

`list` and `show` call `GET /query-service/v1/metadata` once per run; nothing is cached
(owner decision: no metadata cache). Owner decision, 2026-12-04: they parse Oracle's response and print a curated view for an
agent to build queries from, not Oracle's bytes. `list --raw` remains the verbatim escape
hatch. Non-2xx bodies are written verbatim. Seeing a subject is not proof that the
account may query it.

`show` prints the subject's `id`, `name`, `copyOf` when it is a copy, the `aggregates`
names, and `columns` in metadata order. Each column has:

| Field | Meaning |
| --- | --- |
| `name`, `type` | As Oracle gives them. |
| `role` | How the column is filtered, derived from Oracle's `lookup` key. Absent for ordinary columns. |
| `format` | Oracle's display hint, such as `hour-min-sec`, `temperature` or `percent`. |
| `aggregatable` | `true` when every name in `aggregates` may be applied. |
| `aggregates` | Shown instead of `aggregatable` when only some may be applied. |

| `role` | Oracle `lookup` | Filtered by |
| --- | --- | --- |
| `businessDate` | `BUS.DATE`, `OPT.BUS.DATE` | Date range |
| `businessTime` | `BUS.TIME` | Date-time range |
| `quarterHour` | `FX.PRD` | Quarter-hour range, 1 to 96 |
| `businessHour` | `BUS.HR`, `BUS.HOUR` | Hour range, 0 to 23 |
| `location` | `LOC.NAME` | Location IDs |
| `revenueCenter` | `RVC.NAME` | Revenue-centre IDs |
| `menuItem` | `MENU.NAME` | Menu-item IDs |
| `familyGroup` | `FAM.GRP` | Family-group IDs |
| `majorGroup` | `MAJ.GRP` | Major-group IDs |
| `orderType` | `ORDER.NAME` | Order-type IDs |
| `orderChannel` | `ORDER.CHANNEL.NAME` | Order-channel IDs |

`show` also prints a short `guidance` list next to the subject, so an agent reads it at
the point where it chooses what to query: select only the columns needed, starting with a
few, and keep results small with a narrow business-date range and other filters. The text
is `QUERY_GUIDANCE` in `src/subjects.ts`. Add a line only if it holds for every subject.

### Query

```sh
ra subjects query 1 --columns majorGroupNum,majorGrp,slsNetVatAftDisc:sum --date busDate=2026-01-31 --sort majorGroupNum
```

- `--columns`: output order, comma-separated, `name` or `name:aggregate`. A column may
  be named once.
- `--date`: inclusive range on a date column, `column=yyyy-MM-dd` for one day or
  `column=from..to`. Repeatable, once per column.
- `--sort`: selected columns, `name`, `name:asc` or `name:desc`.

One run makes two reads: the metadata, to turn the subject ID into the name Oracle
expects and to check the request, then `POST /query-service/v1/reports/execute`. Syntax
is checked offline. Unknown or omitted columns, an aggregate the column does not offer,
a `--date` on a non-date column and a `--sort` on an unselected column stop after the
metadata read, before any query is sent. Nothing is retried.

Application rule, not an Oracle rule: a subject that has `businessDate` columns must be
given a `--date` range on one of them, so a result is always bounded in time.

Result (owner decision, 2026-12-04): the column names are taken from the request in the
same run and written in front of Oracle's rows, which are not parsed or changed.

```json
{"columns":["majorGroupNum","majorGrp","slsNetVatAftDisc:sum"],"rows":[[1,"Food",12.50]]}
```

An aggregated column is labelled `name:aggregate` in the subject's spelling of the
aggregate. Only a 2xx body that begins with a JSON array is wrapped. An empty 2xx body or
HTTP 204 gives `"rows":[]`. Any other body, and every error, is printed as Oracle sent
it. The usual delivery rule applies to the whole result (the same rule as BiCli): up to
16 KiB and 500 lines inline, anything larger saved to a private file with a short receipt
telling the agent to filter or read parts of the file instead of loading it all.

Not supported yet: every filter other than a date range, so no location, revenue-centre
or quarter-hour filters. Transaction-level subjects are expected to be rejected by Oracle
until those exist.

Dropped from the curated view: `isMeasure`, `numericNullsAsEmpty`, `transKey`,
`altFieldName`, `permissions`, every other `lookup` key, and per-column aggregate lists
that merely repeat the full set.

Omitted columns: `financialQuarter`, `financialPeriod` and `financialYear` are never
queried, on any subject or environment (owner policy, same as the export backend).
`show` leaves them out of `columns` and names them under `omitted`; `list` does not count
them. `financialWeek` stays.

Copies: a subject declared as a copy of another (`copies: "<subject name>"`) has no column
list of its own. Its columns come from the named subject only when exactly one subject
with its own columns matches that name, case-insensitively. Copies of copies are not
followed. Otherwise `list` reports `null` and `show` fails rather than guessing.

Metadata that does not have the expected shape fails the command instead of being
partly shown. An unknown subject ID exits 6 after the read.

Live status, one MTE2 company, 2026-12-04: `subjects list` and the curated `subjects show`
returned HTTP 200. One `subjects query` returned HTTP 200: subject 1, two plain columns
and one `sum`, a single business date, ascending sort on one column. It gave one row per
value of the plain columns, in the requested order, which is consistent with grouping by
the plain columns and with the sort being applied. No other combination, no multi-day
range and no other subject has been run live, and the figures were not reconciled.

## Observed metadata shape

Root: `version`, `iQueryVersion`, `translationPrefix`, `aggregates` (lowercase names such
as `sum`), `subjects`, `allSubjectAreaAailable` (Oracle's spelling).

Subject: `id`, `name`, `permissions`, and either `columns` or `copies`.

Column: `name`, `type`, `numericNullsAsEmpty`, and optionally `lookup`, `isMeasure`,
`aggregates` (uppercase names such as `SUM`), `format`, `altFieldName`, `transKey`.
Observed types: `string`, `integer`, `decimal2`, `decimal4`, `date`, `date-time`,
`period-start`, `bus-hour`.

The metadata declares no filter operators, required filters, sortability or paging.

## Notes for building queries

Sources: static research of Oracle's Excel iQuery plugin, the owner's earlier C# RA CLI,
and the owner's export backend. Evidence levels are stated because most of this is what a
client sends, not what the server is proven to do.

### Request

`POST /query-service/v1/reports/execute`, bearer ID token, JSON body. The response is an
array of row arrays in selected-column order, with no column names, paging or total count.

```json
{
  "subjectName": "<subject name from metadata>",
  "columns": [{ "name": "<column>", "index": 0, "aggregate": "<optional>" }],
  "filters": [
    { "index": 0, "filters": [ { "filterName": "dateRangeFilter", "columnName": "<date column>", "start": "2026-01-31", "end": "2026-01-31", "index": 0 } ] },
    { "index": 100, "filters": [ { "filterName": "relationalFilter", "columnName": "<column>", "index": 0, "logic": "AND", "comparison": "GREATER_THAN", "data": "12" } ] }
  ],
  "orders": [{ "name": "<selected column>", "index": 0, "direction": "ASC" }]
}
```

The subject is addressed by **name**, not ID. Column, filter and order indices are
separate zero-based sequences.

### Columns and aggregates

- A selection is `name`, `index` and an optional `aggregate`. There are no aliases,
  expressions or computed columns.
- An aggregate must be offered by both the root list and the column's own list, compared
  case-insensitively. The plugin sends the root spelling.
- There is no GROUP BY or HAVING. Mixing plain columns with aggregated ones appears to
  group by the plain columns. The export backend's notes record live runs of two plain
  columns, one `sum`, one business date and one sort that returned a few rows, which is
  consistent with that. The grouping rule itself is not proven.
- Never add an aggregate the caller did not ask for.
- The export backend never queries `financialQuarter`, `financialPeriod` or
  `financialYear`, on any subject or environment. Its reason code is
  `known_source_query_incompatibility`; its notes do not record what Oracle does when
  they are queried. "All columns" leaves them out, and naming one in a selection, filter
  or sort is rejected before any request. `financialWeek` stays allowed. RaCli applies
  the same omission in `subjects list` and `show`; a query command must also reject them.

### Filters

| `filterName` | Extra fields | Used for |
| --- | --- | --- |
| `dateRangeFilter` | `start`, `end` as `yyyy-MM-dd` | Date columns, lookups `BUS.DATE` and `OPT.BUS.DATE`. Treated as inclusive; only single-day runs are recorded live. |
| `dateTimeRangeFilter` | `start`, `end` as `yyyy-MM-dd HH:mm:ss`, no zone | Plugin lookup `BUS.TIME`, which was not in the observed metadata. Zone and end-bound behaviour unknown. |
| `fpRangeFilter` | `start`, `end` as strings `"1"`..`"96"` | Quarter-hour columns, lookup `FX.PRD`. Not a decimal range. |
| `busHrRangeFilter` | `start`, `end` as strings `"0"`..`"23"` | Business hour. The plugin keys on lookup `BUS.HOUR` and column `busHour`; the observed metadata uses lookup `BUS.HR`. |
| `stringFilter` | `filterItems`: strings | Exact match on any listed value. |
| `longFilter` | `filterItems`: integers | Lookup IDs, see below. Not a general integer filter. |
| `relationalFilter` | `comparison`, `logic`, optional `data` (always a string) | `EQUAL`, `NOT_EQUAL`, `GREATER_THAN`, `GREATER_THAN_EQ`, `LESS_THAN`, `LESS_THAN_EQ`, `LIKE`, `IS_NULL`, `IS_NOT_NULL`. |

- Ordinary filters go in group index 0. Relational filters go in group index 100 with
  `logic` `AND` or `OR`. How mixed AND/OR and the two groups combine is unknown, so only
  plain AND is safe to offer.
- `LIKE` is labelled "starts with" in the plugin, but no wildcard is added. Semantics unknown.
- `IS_NULL` and `IS_NOT_NULL` omit `data`.

### Lookups

A `longFilter` takes numeric IDs from a lookup endpoint chosen by the column's `lookup`
value. Each endpoint returns an `items` list with an ID and a name per entry.

| `lookup` | Endpoint |
| --- | --- |
| `LOC.NAME` | `/query-service/v1/locations` |
| `RVC.NAME` | `/query-service/v1/revenuecenters` |
| `MENU.NAME` | `/query-service/v1/menuitems` |
| `FAM.GRP` | `/query-service/v1/familygroups` |
| `MAJ.GRP` | `/query-service/v1/majorgroups` |
| `ORDER.NAME` | `/query-service/v1/ordertypes` |
| `ORDER.CHANNEL.NAME` | `/query-service/v1/orderchannels` |

So a location is filtered with its numeric lookup ID on the `locName` column. That ID is
not the location's display name and not its `locNum` code. The C# CLI's export path
filtered the string column `locNum` with `stringFilter` instead.

### Transactional subjects

The C# CLI records that these subjects fail with `RESOURCE_FETCH_FAILED` unless extra
filters are sent, and that the Excel plugin always sends them:

- Check grain (Guest Checks, Tax Guest Checks): a second date range on `clsdBusDate`, plus
  `fpRangeFilter` `"1"`..`"96"` on `clsdQtrHr` and `opnQtrHr`. Tax Guest Checks has no
  `busDate`; its primary date column is `opnBusDate`.
- Line grain (Menu Item, Discount, Service Charge, Tender/Media and Non Sales Transaction
  Details, SPI Payment Details): `fpRangeFilter` `"1"`..`"96"` on `qtrHr`.
- The C# CLI also required a location for these subjects.

This is a hardcoded recipe by subject name, not something the metadata declares. Treat it
as a hint to verify per subject, and make any such filter visible to the caller.

### Unknown or absent

- No paging, limit, offset, DISTINCT or total count. HTTP 200 does not prove the result
  is complete.
- No joins across subjects.
- Sort order of nulls and ties is unknown.
- Which filters a subject requires is not discoverable from metadata.

## Suggested next steps

1. Add lookup-ID filters (location first), then quarter-hour ranges and comparisons, one
   at a time, each verified live.
2. Confirm grouping with a matching run without the aggregate, then add a guidance line
   recommending aggregates.
