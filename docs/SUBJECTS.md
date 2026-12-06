# Querying subjects

A **subject** is a data set in Oracle Reporting and Analytics that you query by column:
daily sales totals, tenders, guest checks and so on. You choose the columns, add filters,
and optionally total the number columns. This guide is written for an agent using the
`ra` command. The evidence behind each rule is in SUBJECTS-NOTES.md in the source
repository.

A query runs against the active company and needs a saved login: see `ra docs company`
and `ra docs auth`.

Subjects are not RA portal reports. Subject IDs and report IDs are unrelated.

## The four steps

```sh
ra subjects list                      # 1. find the subject and its ID
ra subjects find <text>               #    or find it by a word in a column name or display name
ra subjects show <id>                 # 2. its columns, their filters, what a query needs
ra subjects lookup <list>             # 3. IDs for columns whose filter is "id"
ra subjects query <id> --columns ...  # 4. run the query
```

Do step 2 before every new kind of query. Column names differ between subjects, and
`show` is the only place that says which filters a column takes and which filters the
subject requires. Step 3 is only needed when you filter on a location, revenue centre or
another lookup column.

## Finding the right subject

`ra subjects list` gives every subject's ID and name. When you know what you are looking
for but not where it is, search:

```sh
ra subjects find tip
```

```json
{
  "text": "tip",
  "count": 2,
  "subjects": [
    {
      "id": 10,
      "name": "Employee Daily Total",
      "columns": [
        { "name": "tipAmt", "displayName": "Tips Amount", "matched": "both" },
        { "name": "tipPaidAmt", "displayName": "Tips Paid Amount", "matched": "both" }
      ]
    },
    {
      "id": 12,
      "name": "Guest Checks",
      "columns": [ { "name": "tipAmt", "displayName": "Tips Amount", "matched": "both" } ]
    }
  ]
}
```

(The values here are invented for the example.)

It lists each subject whose name or display name, or one of whose columns' name or
display name, contains the text, with the matching columns. Upper and lower case are
treated alike. `matched` says where the text was found: `"name"` (Oracle's name),
`"displayName"`, or `"both"`. A subject has `matched` only when its own name matched,
and a subject that matches only by its name has an empty `columns` list.

Column names are Oracle's abbreviations: search them with short fragments such as `tip`,
`disc` (discount), `srvc` (service charge), `tndr` (tender), `chk` (check), `sls` (sales).
Display names are words, so a phrase such as `service charge` or `net sales` finds
columns by their display name. Both kinds of search work at once.

The same figure often exists in several subjects at different levels of detail. Prefer a
"Daily Total" subject for totals per day, a "Fixed Period Total" subject for time of day,
and Guest Checks or a "Transaction Details" subject only when you need single checks or
lines.

## What is saved and reused

Four things are fetched from Oracle once and then saved for a week, per company:

- **The subject metadata**: the subjects and their columns. `list`, `find` and `show`
  therefore normally answer without contacting Oracle, and `query` sends only the query
  itself.
- **The display names**, read by `find` and `show` only (see "Display names" below).
- **The `locations` lookup list.**
- **The `revenuecenters` lookup list.**

How to tell, and how to get a fresh copy:

- The output of `list`, `find` and `show` says where the metadata came from:
  `"metadata": { "from": "cache", "fetchedAt": "2026-01-31T08:00:00.000Z" }`, or
  `"from": "oracle"` when it was just fetched. `find` and `show` say the same about the
  display names under `"names"`, or `"names": { "missing": "<reason>" }`.
- `lookup` prints Oracle's list unchanged, so it says so on stderr instead:
  `[ra subjects lookup] locations from cache, fetched ...`.
- Everything saved is fetched again after a week and after `ra auth login`.
- Add `--refresh` to `list`, `find`, `show`, `lookup` or `query` to fetch it now
  (`find` and `show` then fetch the display names too). Do that
  when a subject, column, location or revenue centre you expect is missing, or when
  Oracle rejects a query that the CLI accepted.

Query results are never saved or reused: every query asks Oracle. So do the other lookup
lists (`menuitems`, `familygroups`, `majorgroups`, `ordertypes`, `orderchannels`).

## Reading `ra subjects show`

```json
{
  "id": 12,
  "name": "Guest Checks",
  "requires": [ "busDate range", "locName id" ],
  "aggregates": [ "sum", "count", "avg", "max", "min" ],
  "columns": [
    { "name": "locName", "displayName": "Location Name", "type": "string", "filter": "id", "lookup": "locations" },
    { "name": "busDate", "type": "date", "filter": "businessDate" },
    { "name": "chkNum", "displayName": "Check Number", "type": "integer", "filter": "integer" },
    { "name": "opnTime", "displayName": "Opened At", "type": "date-time", "filter": "dateTime" },
    { "name": "chkTtl", "displayName": "Check Total", "type": "decimal2", "filter": "decimal", "aggregatable": true }
  ],
  "filters": { "businessDate": "range <yyyy-MM-dd> | range <from>..<to>. Both days are included." }
}
```

| Field | Meaning |
| --- | --- |
| `requires` | Filters every query on this subject must include, as `<column> <operator>`. The CLI refuses a query without them. |
| `aggregates` | The aggregate names you may put on a column. |
| `displayName` | The subject's display name, shown only when it differs from `name`. |
| `columns[].name` | The name to use in `--columns`, `--filter` and `--sort`. |
| `columns[].displayName` | Oracle's display name for the column, when Oracle gives one. Never used in a query. |
| `columns[].filter` | The column's filter class. Look the class up under `filters` for the exact syntax. No `filter` means the column cannot be filtered. |
| `columns[].lookup` | For filter class `id`: the list to fetch IDs from with `ra subjects lookup`. |
| `columns[].format` | Oracle's display hint, for example `hour-min-sec`. |
| `columns[].aggregatable` | `true` when every aggregate may be applied. If only some may, `aggregates` lists them instead. |
| `omitted` | Columns that exist but are never queried (`financialQuarter`, `financialPeriod`, `financialYear`). |
| `filters` | The syntax for each filter class this subject uses. |
| `guidance` | The same short rules as in "How Oracle answers" below. |

(The display names in this example are invented.)

### Display names

`displayName` is the name Oracle's own report builder shows for a column, such as
"Check Total" for `chkTtl`. `ra` reads it from Oracle at run time, from the same company,
and adds it beside Oracle's column name. What it is and is not:

- It is a label, not a description. It says what a column is called, not how Oracle
  computes it. Two columns can have similar display names; judge them by a small query.
- It is in the language Oracle answers in. So far that has been English; whether it
  follows a user's language setting has not been seen.
- A query never uses it. `--columns`, `--filter`, `--sort` and the query result use
  Oracle's column names (`name`) only.
- Some columns have none, and then `displayName` is left out. When the names cannot be
  read at all (for example when Oracle refuses the request), `find`
  and `show` work as without them, print a line on stderr, and say
  `"names": { "missing": "<reason>" }`. A missing name never stops a query.
- `list` does not show display names: the subject names Oracle's builder shows have been
  the same as the subject names in `list`.

## Columns and aggregates

`--columns` lists the columns in output order, separated by commas.

- `name` selects the column as it is.
- `name:aggregate` applies `sum`, `count`, `avg`, `max` or `min`. Only columns marked
  `aggregatable` accept one.
- A column may be listed once plain and once per aggregate:
  `chkTtl:count,chkTtl:sum,chkTtl:avg`.

### How Oracle answers

1. **Plain columns give distinct rows.** A query with only plain columns returns one row
   per distinct combination of their values. Identical rows are merged. Do not add up a
   plain number column yourself: two records with the same amount appear once.
2. **Aggregates give one row per group.** When any column has an aggregate, the plain
   columns define the groups and each row is one group. `majorGrp,slsNetVatAftDisc:sum`
   gives one row per major group.
3. **Only aggregates gives one grand-total row.**
4. **`count` counts the underlying records** in each group.
5. **Filters apply before aggregates.** A filter selects records; totals are calculated
   from what is left. `--filter "chkTtl gte 100"` with `chkTtl:sum` totals only the checks
   of 100 or more. There is no filter on a total.

So for totals, always aggregate. For a list of records, select enough plain columns to
tell the records apart, such as a check number.

## Filters

```sh
--filter "<column> <operator> [value]"
```

Give one filter per `--filter` and repeat the option for more. **All filters must match.**
There is no OR between filters; within one column, `in` and `id` take several values.

Use only the operators that `show` lists for the column's filter class.

| Filter class | Operators and values | Example |
| --- | --- | --- |
| `businessDate` | `range <yyyy-MM-dd>` or `range <from>..<to>`, both days included | `"busDate range 2026-01-01..2026-01-31"` |
| `quarterHour` | `range <n>` or `range <from>..<to>`, quarter hours 1–96 counted from 00:00, both ends included | `"qtrHr range 45..56"` (11:00 to 13:59) |
| `businessHour` | `range <n>` or `range <from>..<to>`, hours 0–23, both ends included | `"busHour range 11..13"` |
| `id` | `id <n>[,<n>...]`, IDs from `ra subjects lookup` | `"locName id 12,15"` |
| `text` | `in <value>`, `eq <value>`, `ne <value>`, `empty`, `notEmpty` | `"tndrName in Cash"` |
| `integer` | `in <n>[,<n>...]`, `eq`, `ne`, `gt`, `gte`, `lt`, `lte <n>`, `empty`, `notEmpty` | `"itemNum in 101,102"` |
| `decimal` | `eq`, `ne`, `gt`, `gte`, `lt`, `lte <number>`, `empty`, `notEmpty` | `"chkTtl gte 100"` |
| `date` | `gt`, `gte`, `lt`, `lte <yyyy-MM-dd>`, `empty`, `notEmpty` | `"transDate gte 2026-01-31"` |
| `dateTime` | `eq`, `ne`, `gt`, `gte`, `lt`, `lte <yyyy-MM-dd HH:mm:ss>`, `empty`, `notEmpty` | `"opnTime gte 2026-01-31 12:00:00"` |

Rules that matter:

- **Quote the whole filter.** Everything after the one space that follows the operator is
  the value, exactly as written: `--filter "itemName eq Coffee, large"`.
- **Text is exact and case-sensitive.** Copy the value from a query result. Some names
  carry leading or trailing spaces and only match with them; the value you write keeps
  its spaces.
- **`in` for text takes one value per `--filter`.** Repeat it to add values:
  `--filter "tndrName in Cash" --filter "tndrName in Visa"`. Whole numbers and IDs may be
  comma-separated in one filter.
- **`id` takes IDs from a lookup list, not the column's values.** `locName` is filtered
  with a location ID from `ra subjects lookup locations`, never with the location's name.
  A major group's ID is not its `majorGroupNum`.
- **A lookup column accepts only `id`.** To filter by the visible number or name instead,
  use the neighbouring plain column, such as `majorGroupNum`, `rvcNum` or `locNum`.
- **A `date` column can hold a time of day.** A date value means 00:00 on that day. For
  one day use two filters: `"transDate gte 2026-01-31"` and `"transDate lt 2026-02-01"`.
- **A range is given once per column.**
- **You may filter on a column you do not select.**

### Required filters

`show` lists them under `requires`.

- **Business date.** Every subject that has a business date needs a `range` on its first
  business-date column, normally `busDate`. This is a rule of this CLI, so that a result
  is always bounded in time. A range on a different business-date column, such as
  `clsdBusDate`, does not replace it.
- **Location.** Guest Checks, Tax Guest Checks and the Menu Item, Discount, Service
  Charge and Tender/Media Transaction Details subjects need `locName id <id>`. Oracle
  rejects them otherwise.

### Lookup lists

```sh
ra subjects lookup locations
```

Lists: `locations`, `revenuecenters`, `menuitems`, `familygroups`, `majorgroups`,
`ordertypes`, `orderchannels`. The response is Oracle's, unchanged:

```json
{"items":[{"id":12,"name":"Example location"}],"count":1}
```

A location has the same ID in `reports`, `subjects` and `checks` (seen on one company).

The lists are flat: a revenue centre does not say which location it belongs to. To see
the pairs, query a subject that has both, for example
`--columns locName,rvc,rvcNum` on Operations Daily Total.

`locations` and `revenuecenters` are saved for a week (see "What is saved and reused").
If one you expect is missing, run the lookup again with `--refresh`.

## Sorting

`--sort` takes selected columns, comma-separated: `name`, `name:asc` or `name:desc`.
Sorting on an aggregated column works: `--sort slsNetVatAftDisc:desc`. Without `--sort`
the row order is not defined.

## The result

```json
{"columns":["majorGrp","slsNetVatAftDisc:sum"],"rows":[["Food",1234.5],["Wine",18]]}
```

- `columns` repeats what you asked for. An aggregated column is labelled
  `name:aggregate`.
- `rows` are Oracle's rows, unchanged: one array per row, values in column order.
  Missing values are `null`. Dates are text such as `"2026-01-31"`, date-times
  `"2026-01-31 12:34:56"`.
- No matching records gives `"rows":[]` and exit code 0.
- A result over 16 KiB or 500 lines is saved to a private file. The command then prints
  a short receipt with the file's path instead. Read or filter that file; do not load all
  of it.
- If Oracle rejects the query, its error is printed unchanged and the exit code is 11.
  `RESOURCE_FETCH_FAILED` usually means a required filter is missing or a filter does
  not fit its column.

Add `--dry-run` to check a query without contacting Oracle. With saved metadata it checks
everything the real run would: column names, aggregates, filters and required filters.

## Examples

The dates and IDs are placeholders. Each query shape below was run against a live
company. Get real IDs from `ra subjects lookup` and real column names from
`ra subjects show`, because subjects differ.

### Menu Item Daily Total (subject 1): what was sold

Net sales per major group for one day:

```sh
ra subjects query 1 --columns majorGrp,slsNetVatAftDisc:sum --filter "busDate range 2026-01-31" --sort majorGrp
```

One total for the day:

```sh
ra subjects query 1 --columns slsNetVatAftDisc:sum,slsCnt:sum --filter "busDate range 2026-01-31"
```

Best-selling items in two major groups over a month (IDs from
`ra subjects lookup majorgroups`):

```sh
ra subjects query 1 --columns itemName,slsCnt:sum,slsNetVatAftDisc:sum --filter "busDate range 2026-01-01..2026-01-31" --filter "majorGrp id 501,502" --sort slsCnt:desc
```

Sales per family group in one revenue centre:

```sh
ra subjects query 1 --columns rvc,familyGrp,slsNetVatAftDisc:sum --filter "busDate range 2026-01-31" --filter "rvc id 4321" --sort familyGrp
```

### Operations Daily Total (subject 6): the day's key figures

Net sales, guests and checks per day:

```sh
ra subjects query 6 --columns busDate,netSls:sum,guestCnt:sum,chksCnt:sum --filter "busDate range 2026-01-01..2026-01-31" --sort busDate
```

The same per revenue centre for one day:

```sh
ra subjects query 6 --columns rvc,netSls:sum,chksCnt:sum --filter "busDate range 2026-01-31" --sort rvc
```

### Tender Daily Total (subject 16): how guests paid

```sh
ra subjects query 16 --columns tndrName,tndrTtl:sum,tndrCnt:sum --filter "busDate range 2026-01-01..2026-01-31" --sort tndrTtl:desc
```

Two tenders by number, per day:

```sh
ra subjects query 16 --columns busDate,tndrName,tndrTtl:sum --filter "busDate range 2026-01-01..2026-01-31" --filter "tndrNum in 1,2" --sort busDate
```

### Discount Daily Total (subject 4)

```sh
ra subjects query 4 --columns discName,discCnt:sum,discAmt:sum --filter "busDate range 2026-01-01..2026-01-31" --sort discName
```

### Menu Item Fixed Period Total (subject 3): sales by time of day

Sales per hour:

```sh
ra subjects query 3 --columns busHour,slsNetVatAftDisc:sum --filter "busDate range 2026-01-31" --sort busHour
```

Lunch, per quarter hour:

```sh
ra subjects query 3 --columns qtrHr,slsNetVatAftDisc:sum,slsCnt:sum --filter "busDate range 2026-01-31" --filter "busHour range 11..13" --sort qtrHr
```

### Guest Checks (subject 12): individual checks

This subject requires a location (ID from `ra subjects lookup locations`).

Checks of 100 or more, largest first:

```sh
ra subjects query 12 --columns chkNum,opnTime,clsdTime,chkTtl --filter "busDate range 2026-01-31" --filter "locName id 12" --filter "chkTtl gte 100" --sort chkTtl:desc
```

Number of checks, total and average:

```sh
ra subjects query 12 --columns chkTtl:count,chkTtl:sum,chkTtl:avg --filter "busDate range 2026-01-31" --filter "locName id 12"
```

Checks opened between 12:00 and 15:00:

```sh
ra subjects query 12 --columns chkNum,opnTime,chkTtl --filter "busDate range 2026-01-31" --filter "locName id 12" --filter "opnTime gte 2026-01-31 12:00:00" --filter "opnTime lt 2026-01-31 15:00:00" --sort opnTime
```

Checks and total per employee:

```sh
ra subjects query 12 --columns employeeName,chkTtl:count,chkTtl:sum --filter "busDate range 2026-01-31" --filter "locName id 12" --sort employeeName
```

### Menu Item Transaction Details (subject 41): lines on checks

This subject also requires a location. Items sold between 11:00 and 13:59:

```sh
ra subjects query 41 --columns itemName,chkLineCnt:sum,chkLineTtl:sum --filter "busDate range 2026-01-31" --filter "locName id 12" --filter "qtrHr range 45..56" --sort itemName
```

The lines of one check:

```sh
ra subjects query 41 --columns chkNum,itemName,chkLineCnt,chkLineTtl --filter "busDate range 2026-01-31" --filter "locName id 12" --filter "chkNum eq 1234"
```

## When something goes wrong

| What you see | Likely cause | What to do |
| --- | --- | --- |
| `Subject N needs --filter "busDate range ..."` | A required filter is missing. | Add it. See `requires` in `show`. |
| `column X does not accept eq; it accepts id` | The operator does not fit the column. | Use an operator the message lists, or filter the neighbouring number column. |
| `column X cannot be filtered` | The column has no `filter` in `show`. | Filter another column, or filter the result yourself. |
| `subject N has no column X` | Wrong name for this subject. | Run `ra subjects show N`, or `ra subjects find X` to see which subjects have it. If it should exist, add `--refresh`. |
| `"rows":[]` when you expected data | A text value is not exact, an ID is from the wrong list or no longer exists, or there is no data. | Run the query without that filter and copy the value from the result. For an ID, run the lookup with `--refresh`. |
| `RESOURCE_FETCH_FAILED` from Oracle | A filter Oracle needs is missing, or it cannot apply one. | Add a location filter, remove filters one at a time, or retry once with `--refresh`. |
| `Oracle did not renew the saved login` | The saved login has lapsed. | Ask the user to run `ra auth login --interactive`. See `ra docs auth`. |

## What is not possible

- OR between filters, or filtering on a total.
- "Starts with" or "contains" on text.
- Filtering a lookup column by its name, or a column without a `filter`.
- Joining subjects, or paging through a result. Narrow the query instead.
- Counting records without naming an aggregatable column.

A result is what Oracle returned for the query. The CLI passes it on and does not check
the figures.
