# Reports: design notes and what is known

For developers of RaCli. The guide for the agent using the CLI is [REPORTS.md](REPORTS.md).

## Decisions

Owner decisions, 2026-12-04:

- A report's result is a **PDF**. The JSON that Oracle returns for a report is not
  structured data: it is the content of a formatted report (tiles, tables, charts), and
  it is not given to the agent as data. For data, the agent uses subjects.
- The work is two separate tracks, in this order:
  1. **Parameters**: which parameters each report takes, and how the caller supplies them.
  2. **Rendering**: turning Oracle's answer into a PDF.
- The knowledge comes from the owner's export portal project, which has a working
  solution in .NET. RaCli is TypeScript and takes no code or runtime dependency from it,
  so the rendering needs its own implementation here. This document carries the
  knowledge over, so that RaCli does not depend on that project's documents either.

Owner decisions, 2026-12-05:

- The PDF is made with **pdfmake**, chosen after building the same renderer with pdfmake,
  @react-pdf/renderer and Typst on a pulled report (see "Choosing the PDF tool").
- The old raw verbs (`filters`, and `run --section --parameters`) are gone. The noun has
  `list`, `find`, `show` and `run`, like subjects.
- The PDF is saved in the current folder unless `--out` is given.
- Figures are written invariant (`1,234.56`) by default; `--locale` takes a locale tag.
- Tests use small invented inputs. Checks by eye use a pulled report kept outside the
  repository; no data is made up for those.
- The aim is that every parameter and every kind of content of every report can be
  produced. The owner authorized reading every definition and running every report on the
  test company to get there (see "The survey of every report"). `ra reports options` was
  added so that the caller can see the choices.

Everything below marked **(SE)** was established in the export portal, partly from Oracle's
public portal JavaScript and partly from live runs on its own service account. What RaCli
itself has verified is listed under "Verified through RaCli".

## How RaCli does it

| Module | What it does |
| --- | --- |
| `src/reports.ts` | The five verbs. Loads the catalogue (saved a week per company), reads a definition, reads Oracle's lists of choices when a run needs them, runs the parts one after another without retries, writes the PDF, prints a receipt. |
| `src/report-params.ts` | What a report takes, and the request body. Every form it builds has been sent to Oracle and seen to work; see "What was verified, form by form". What has not is refused with the reason before anything is run. IDs are checked against Oracle's lists, because Oracle answers an unknown ID as if nothing were chosen. |
| `src/report-model.ts` | The reader: Oracle's answers to a plain description of the document (`ReportDoc`), every value already display text. Knows nothing about PDF. |
| `src/report-pdf.ts`, `src/report-charts.ts` | The renderer: draws a `ReportDoc` with pdfmake. Knows nothing about Oracle. Loaded only by `reports run`, because pdfmake is slow to import. |

The split between reader and renderer is the point of the design. The several hundred
different reports are the reader's problem; the renderer only knows tiles, tables, charts
and messages, and could be replaced without touching the reader.

Oracle's JSON is never printed. `reports show --raw` prints a definition verbatim, for
development; a definition is metadata, not report content.

The reader takes the report's title and its list of parts from `report-params.ts`, not
the raw definition, so the two modules agree on which parts exist, which are blocked and
how wide each is.

Runtime dependencies added for this: `pdfmake` and `fontkit`, both pinned to an exact
version, and Roboto and Roboto Mono (SIL Open Font License 1.1) in `assets/fonts` with
their licence texts. pdfmake's network access is switched off and its file access limited to
the font folder. Fixed-width text (receipts, journals) uses Roboto Mono, embedded like
the rest. It replaced Courier, the font every PDF reader has built in, on 2026-12-05:
Courier printed a letter outside Western European as a wrong character, without
warning. Roboto Mono is as wide per character (0.6 em) and is set smaller with closer
lines, since its letters are larger; a journal that took one column takes two.

## The portal's report API

All paths are under `/{enterprise short name}/reports/v1/`.

| Call | What it gives | Status |
| --- | --- | --- |
| `GET reports/browseReports` | The report catalogue: `{items:[...], count}`. | (SE) live: 395 items for one account |
| `GET reports/{reportId}` | One report's definition. | (SE) live. Read by `reports show` and `reports run` |
| `GET reports/filters/myreports/{reportId}` | Options for the report's filters. | (SE) live once. Not used by RaCli yet |
| `POST reports/locOrgHierarchy/{reportId}` | Location hierarchies and their locations for this report. Sent with an empty body. | (SE) offline only |
| `POST reports/rvcHierarchy/{reportId}` | Revenue centres for chosen locations. Body `{"locationIdList":[...]}`. | (SE) offline only |
| `POST reports/generate/{reportId}/{componentId}` | Runs one component of a report. Body: the parameter object. | (SE) live for reports 20 and 3, all-selected |

Seen in Oracle's page code but not explored: `reports/generateExcel/`, `reports/generateCSV/`
(finished files), `reports/generateLegacy/`, `reports/rvcFilter/`, `reports/locfilter/`,
`reports/orderChannel/`, `reports/payperiod/`, `reports/categoryGrpHierarchy/`,
`reports/reportCategory`, `reports/reportTags`, `reports/favoriteReports/`,
`reports/managedReports`, and the check search under `checkSearch/`. There is no PDF
output: the portal's Print is the browser's own print.

The bearer is the **ID token**, the same one RaCli uses for subjects. Verified through
RaCli on 2026-12-04: the catalogue, a definition and all 26 component runs of one report
answered HTTP 200 with it. (The export portal sends the access token; both work.)

### Verified through RaCli, 2026-12-04

One company in MTE2, with the owner's go-ahead, using a temporary script on RaCli's own
login and transport:

- `browseReports`: HTTP 200, 395 items, 276 KB, `count` 395.
- Definition of report 3, Daily Operations (Inclusive Tax): HTTP 200. Top level is
  `{ report }`. `report` has `reportId`, `reportPath`, `reportTitle`, `isTopLevel`,
  `isLegacy`, `isFavorite`, `isAutoRunEnabled`, `isMyReport`, `isSelfService`,
  `searchParams`, `reportComponents`. One component group with `components` and an empty
  `supplements`. A component has `componentId`, `componentTitle`, `componentReportPath`,
  `layout`, `isBlocked`, `invalidPermissions`.
- Its four parameters are declared like this (Locations, Revenue Centers and Day Parts
  are the same apart from the name and ID; Business Dates defaults to
  `MostRecentOperations`):
  `{"searchId":"2","searchParamsName":"Locations","defaultParams":["All"],"isCompareEnabled":"0","paramSelectionType":2,"isPreSelect":"false"}`
- Run for one business date with all locations, revenue centres and day parts, using the
  request body shown under Parameters: 26 of 26 components answered HTTP 200, 191 KB in
  all, 2.2 seconds, one call after another.
- **A component without data answers HTTP 200 with a message, not an empty report:**
  `{"reportMsg":"No information is available for the selected range","code":"QE020"}`.
  It has no `topicReport`. The renderer must expect this shape.
- Content types seen in that run: tile (`primary`), `titleLink`, `grid`, `table`, `pie`,
  `bar`. The largest component was 73 KB.

The saved answers are tenant data and are kept outside the repository.

### Verified through RaCli, 2026-12-05

The same company, through the real commands:

- `ra reports list`: 395 reports in the catalogue; a second command used the saved copy.
- `ra reports find` and `ra reports show 3`: as documented in the guide.
- `ra reports run 3 --date <one date>`: 26 of 26 parts, a 7-page PDF of 105 KB with four
  embedded fonts. The pages were looked at next to the experiment's pages. Run a second
  time with `--locale da-DK` and `--force`.

### The survey of every report, 2026-12-05

On the owner's instruction, every report in the catalogue of the same company was read
and, where the account may view it, run. Definitions, answers and PDFs are customer data
and were kept outside the repository; only counts are recorded here.

**The catalogue.** 395 reports in 19 categories. Each item carries `isBlocked` and
`invalidPermissions`; 118 are blocked for this account (inventory, card activity,
customer activity, forecast, table requests, payment processing). `isAsIsReport` is "1"
for 235 and matches `isLegacy` in the definition.

**Definitions.** All 395 were read (`GET reports/{id}`).

- 160 are modern and 235 legacy (`isLegacy`). A legacy report has one part and no
  `layout`. Both kinds are run with `generate` and answer with the same JSON; the
  `generateLegacy` path in the page code answered 406 and is not needed.
- 109 have a part with `isBlocked: "1"`, `blockedReason` and `invalidPermissions`. 9
  (payment processing) have no parts at all. Together these are the catalogue's 118.
- 3 have `supplements`: further parts with a layout and no title. They are run like
  parts. The portal shows them below the report.
- Parameter kinds declared: business dates 343, locations 337, revenue centres 231,
  report-specific 87, day parts 69, order types 59, menu items 30, pay period 1. No
  report declares events (8 to 10) or order channels (13). 41 declare none.

**Runs.** Of the 277 reports the account may view, 1 needs a pay period and is refused.
The other 276 were run through `ra reports run`, each once with one business date and
once more over a wider range:

- 275 produced a PDF: 828 pages in all for the wider range, about 30 seconds of
  rendering in total, the slowest report under a second.
- 1 was rejected by Oracle with "User does not have permission to view
  reportComponentId" although nothing marks it blocked. The run stops and prints
  Oracle's answer, as designed.
- 174 had content. 101 had none for this company in either range (labour, cash
  management, common currency, fiscal reports of other countries and others), so their
  content has not been seen.
- 4 answered "Database Query Error" (QE019) in a part. Two of them needed a
  report-specific field set and then worked; the receipt now says so. Two are Oracle's
  own failures for this company.
- No answer made the reader or the renderer fail, and no style name or content type is
  left unrecognised.

### What was verified, form by form

Each line was sent to Oracle directly and judged by the answer, then run again through
the real command. "Adds up" means the figure of a tile was compared with the sum of the
same tile for the single days or single choices; figures were compared by the test
script and never printed.

| Form | Result |
| --- | --- |
| One date | Different dates give different answers. Oracle's echo of the parameters is the report's default, not what was sent; never show it. |
| Range `start*end` | Adds up to the days in between. |
| Several values in one selection | Add up. A date and a range may be mixed. Dates joined by commas in one string do not work. |
| A preset (`selectionValueTypes` 3, its name in `selectionSystemTypes`) | Oracle resolves the name itself and ignores `selectionValues`. Five presets gave the same answer as the range `filters/myreports` lists for them. An unknown name gives QE019. |
| `selectionLabels` | Printed by comparison reports as column headings. `selectionDisplay` appeared nowhere. Leaving the label, type and display arrays empty gives HTTP 500. |
| A comparison of dates | Two or three selections, as many as `defaultParams` has. Columns follow the order given. Fewer selections give QE019. A preset and explicit dates can be mixed. |
| A location by ID | Sent as a number with the hierarchy ID from `locOrgHierarchy`; works with an empty hierarchy too. **An unknown ID is answered as "all".** |
| A comparison of locations | Two ID lists. Verified with two different locations on the second company. |
| Revenue centres by ID | The four revenue centres add up to the total; two together work; names and hierarchy ID do not matter to the answer. |
| A comparison of revenue centres | Swapping the two selections swaps the answer. |
| Order types by ID | One of 33 has all the data, the others none: consistent. |
| Menu items by group | A group is sent as `*<id>` with `menuitemFilterType` `majorGroupID` or `familyGroupID` and `hierarchyValue` `-1` or `-2`. All groups together equal "all". A bare group ID gives no data. |
| Menu items by ID | `menuitemFilterType` and `hierarchyValue` empty. The items of a group equal the group; two halves add up to "all". |
| Report-specific fields | `customizedParamSelection` is the declared `postData` with values filled in. Several choices are one string with commas; an array is rejected. Leaving the object empty equals the defaults. A required text field left empty gives QE019. |
| A report with one choice only (`paramSelectionType` 1) on dates | A range or a list gives QE019; one date works. |
| `maximumSelection` on dates | The page compares it with the days between first and last, so 7 allows 8 days. Oracle itself does not enforce it. |
| Day parts by name | The page sends the day part's label in lower case in all three lists of `dayPartSelection`, never the `value` from `dayPartFilter`: that number is different on every call and gives no data when sent. "all day" and "All Day" both equal "all"; an unknown name gives QE020; a known and an unknown name together equal the known one. The page hides the filter when a customer has two day parts or fewer. |
| A part the account may not view | HTTP 500 "User does not have permission". Such parts are skipped. |

The option calls, as RaCli uses them:

| Call | Returns |
| --- | --- |
| `GET reports/filters/myreports/{id}` | `businessDateFilter` (22 presets with `start`, `end`, `title`, dates as `MM/dd/yyyy`), `orderTypeFilter` (`id`, `title`) when the report takes order types, `dayPartFilter` (`label`, `value`, `fixedStart`, `fixedEnd`, `applicableDays`): the customer's own day parts. |
| `GET reports/locOrgHierarchy/{id}` | Hierarchies with `rawData` of `id`, `locationName`. POST is refused here. |
| `POST reports/rvcHierarchy/{id}` with `{"locationIdList":[...]}` | Hierarchies; the one whose items have an `id` is the flat list. |
| `GET reports/majorGroups/{id}`, `familyGroups`, `menuItems` | `items` of `id`, `label`; paged, and `limit` and `offset` are required. |
| `GET reports/payperiod/{id}?locationId=` | `payPeriodFilter`, empty for this company. |

Not verified, and why:

- **A day part that narrows a report.** The company has only "All Day", so what could be
  shown is that choosing it by name equals "all" and that an unknown name gives no data.
- **Pay period.** The list is empty for this company.
- **An order channel that narrows a report.** The location used has one channel; see
  the second company below.
- **Events.** No report declares them.
- **Menu item hierarchy** (`categoryGroupID`). The company has none.
- A customer with more than one location hierarchy, and a revenue centre hierarchy other
  than the flat one.
- **A limit on how many locations may be chosen.** Five labour reports allow one
  location only. They ran with the company's single location chosen for them and had no
  data. No report declares a limit above one.
- The content of most reports without data; see "Every report on the second company".
- Other environments than MTE2 and MTE4.

### A second company with many locations, 2026-12-05

On the owner's instruction a second company was used, on another environment (MTE4),
with 182 locations, 12 revenue centres and one day part. About 40 read-only requests.

- Two of the locations chosen together give the sum of each alone, and differ from
  "all". Location IDs are sent as numbers with the hierarchy ID.
- A comparison of two different locations: the columns follow the order given, and
  swapping the selections swaps them.
- The revenue centre list narrows to the chosen locations: 12 for all, 5 within one.
- A report that demands one location is refused without `--location` ("it needs
  --location"), refused with two, and runs with one (a journal of 149 pages).
- **Report IDs are not the same in every company.** The low IDs (3, 155) are the same
  reports in both; an ID above 100000 was a different report in each. The catalogue has
  447 reports here against 395, and 33 date presets against 22.
- The login service of an environment can be read from the portal without credentials:
  any API path answers 401 with a `redirectUri` whose origin is the login service. That
  is how MTE4's was found; the same call on MTE2 gives the address already known.

### Every report on the second company, 2026-12-05

With the owner's agreement every report the account may view was run there once, for one
business date and one location where the report lets one be chosen. Counts only:

- 447 definitions read; 60 reports not viewable, 1 needs a pay period, 4 took order
  channels (see below), 382 run. Every part answered: 874 part requests, none rejected.
- All 382 became PDFs, 1,754 pages, without the reader or the renderer failing. 234 had
  content, 148 none. The largest answer was 4 MB; the longest table 4,435 rows.
- 8 parts carried a message of Oracle's own: "Database Query Error" (QE019) and, new,
  "Too much information requested" (LBL002) on a notes part.
- New here: order channels, a table of 33 columns, a `combo` chart of `area` series, the
  style name `note_7_italic`, and the `date` type in large numbers.
- **Missed in the first survey and found here:** `stackValue: "on"`. 15 reports of the
  first company have it too. Looking at counts of topic types had not shown it; looking
  at the keys of chart data did.

**Order channels** (search ID 13, declared by four of this customer's own reports).
`POST reports/orderChannel/{id}` with `{"locationIdList":[...]}` returns `label` and
`value` (a number); one value may be listed under two labels. The selection is built
like order types: IDs, and the labels twice. Leaving the object out equals "all". The
location's one channel gives the same rows as "all", in another order; an unknown ID
gives no rows, so RaCli refuses it.

**How much content is still unseen.** Reports are matched between the companies by name
and description, since IDs differ.

| Reports of the first company | Count | Content seen on the second |
| --- | --- | --- |
| Had no data there | 101 | 7 |
| Not viewable there | 118 | 15 (50 more ran without data) |

So 93 reports have no data on either company: regional 24, labour 23, common currency
18, cash management 10, others 18. Neither customer uses those functions. The second
company also has 48 reports of its own, 42 with content. What these reports would show
is unseen; an unknown style is ignored with a warning and unknown content shown plainly,
so the risk is in looks, not in a failed run.

### Catalogue items (SE)

`category`, `categoryId`, `reportId`, `organizationId`, `reportShortName`, `description`
(all strings); flags as strings (`isFavorite`, `isAsIsReport`, `isSavedFilters`,
`isBlocked`, `isMyReport`), meaning not decoded; `reportTags` (`label`/`value`);
`dataPermissions` (`permissionId`/`permissionName`); `savedReports`,
`invalidPermissions`. Whether the list is complete or paged is not known.

Report IDs seen: 1 to 4 Daily Operations (tax and service-style variants; 3 is the
inclusive-tax table-service one), 20 Sales Mix, 30 Discounts, 40 Service Charges,
50 Tender Media, 117 Receipt, 118 Journal, 119 Check Detail, 125 Closed Checks. These
are observations, not a list to hard-code.

### A report definition (SE)

```
definition.report = {
  reportId (string), reportTitle, reportPath,
  searchParams: [ P ],                       the parameters the report takes
  reportComponents: [ { components: [ C ] } ],
  supplements: [...]                         not supported so far
}
C = { componentId, componentTitle, componentReportPath, layout }
P = { searchId, defaultParams, paramSelectionType, maximumSelection,
      isRequired, isPreSelect, isCompareEnabled, disableSysParam }   (not all present)
```

A report is run one component at a time: Sales Mix has 4 components, Tender Media 5,
Daily Operations 26. Component titles and order come from the definition, not from the
answers.

## Parameters

### The parameter kinds

A report declares its parameters in `searchParams`. Each has a `searchId` that says which
kind it is, and each kind has its own object in the request body. From Oracle's page code
(`getFilterObj`):

| `searchId` | Parameter | Object in the request body | In RaCli |
| --- | --- | --- | --- |
| 1 | Business dates | `businessDateSelection` | `--date`: dates, ranges, lists, presets, comparisons |
| 2 | Locations | `locationSelection` | `--location`, comparisons |
| 3 | Revenue centres | `rvcSelection` | `--revenue-center`, comparisons |
| 4 | Order types | `orderTypeSelection` | `--order-type` |
| 5 | Menu items | `menuItemSelection` | `--major-group`, `--family-group`, `--menu-item`, comparisons |
| 6 | Day parts | `dayPartSelection` | `--day-part`, by name |
| 7 | Pay period | `payPeriodSelection` | refused (one report) |
| 8 | Event | `eventSelection` | no report declares it |
| 9 | Event type | `eventTypeSelection` | no report declares it |
| 10 | Event sub-type | `eventSubTypeSelection` | no report declares it |
| 11 | Report-specific ("customized") | `customizedParamSelection` | `--set name=value` |
| 12 | Not identified | | appears in the page code |
| 13 | Order channels | `orderChannelSelection` | `--order-channel` |

The page always adds an empty `userPrefsAdvancedSelection`. Drill-down reports (journal,
receipt, check detail) take `additionalParams` such as `busdate`, `locid` and
`guestcheckid` instead.

### The request body for the explored kinds (SE)

One explicit business date and "all" for the rest:

```json
{
  "businessDateSelection": {
    "selectionLabels": ["Selection1"], "selectionSystemTypes": ["Selection1"],
    "selectionValueTypes": [2],
    "selectionDisplay": ["01/31/2026"],
    "selectionValues": [["2026-01-31"]]
  },
  "locationSelection": { "locationHid": "", "locationIdList": [["All"]] },
  "rvcSelection": { "revCenterHid": "", "revCenterIdList": [["All"]],
                    "revCenterSelectionName": [["All"]], "revCenterSelectionText": [["All"]] },
  "orderTypeSelection": { "orderTypeIdList": [["All"]], "orderTypeSelectionName": [["All"]],
                          "orderTypeSelectionText": [["All"]] },
  "menuItemSelection": { "hierarchyValue": "-1", "menuItemIdList": [["All"]],
                         "menuItemSelectionName": [["All"]], "menuItemSelectionText": [["All"]],
                         "menuitemFilterType": "majorGroupID" },
  "dayPartSelection": { "dayPartsIdList": [["All"]], "dayPartsSelectionName": [["All"]],
                        "dayPartsSelectionText": [["All"]] }
}
```

Only the objects for the parameters the report declares are sent. The other forms, each
verified as listed under "What was verified, form by form":

```json
{
  "businessDateSelection": {
    "selectionLabels": ["2026-01-01 - 2026-01-31", "2025-12-01 - 2025-12-31"],
    "selectionSystemTypes": ["Selection1", "LastMonth"],
    "selectionValueTypes": [2, 3],
    "selectionDisplay": ["01/01/2026 - 01/31/2026", "12/01/2025 - 12/31/2025"],
    "selectionValues": [["2026-01-01*2026-01-31"], ["2025-12-01*2025-12-31"]]
  },
  "locationSelection": { "locationHid": 6, "locationIdList": [[11, 12]] },
  "rvcSelection": { "revCenterHid": "-1", "revCenterIdList": [["21"], ["22", "23"]],
                    "revCenterSelectionName": [["Bar"], ["Café", "Terrace"]],
                    "revCenterSelectionText": [["Bar"], ["Café", "Terrace"]] },
  "menuItemSelection": { "hierarchyValue": "-1", "menuItemIdList": [["*31"]],
                         "menuItemSelectionName": [["Food"]], "menuItemSelectionText": [["Food"]],
                         "menuitemFilterType": "majorGroupID" },
  "customizedParamSelection": { "groupby": "date", "tender": "71,72" }
}
```

- One inner list per selection. A report that compares has two or three; every other
  report has one.
- `selectionValueTypes` 2 is the calendar and 3 a preset. For a preset Oracle uses the
  name in `selectionSystemTypes`; RaCli still fills in the dates it read from
  `filters/myreports`, so that the label says what was covered.
- `selectionLabels` is printed by comparison reports as column headings, so RaCli writes
  the dates there, in the chosen locale. `selectionDisplay` is written as the page does,
  month/day/year.
- A location's ID is a number and comes with its hierarchy ID. A revenue centre's ID is
  text and comes with its name twice.
- A whole major or family group is `*<id>`; menu items are their own IDs with an empty
  filter type.

### What a parameter declaration can restrict (SE, from the page code)

- `paramSelectionType`: 1 means one choice only, 2 means several.
- `maximumSelection`: the most choices allowed; -1 means no limit. Type 1 forces 1.
- `isRequired`, `isPreSelect`, `defaultParams`: whether a choice is needed and what the
  page selects at first.
- `isCompareEnabled`: the report compares two selections.
- `disableSysParam`: the page locks the parameter from session context.

The export portal refuses a report whose declarations it cannot honour with "one date, all
the rest", rather than guess.

### How the page's rules are applied

- `isPreSelect: "true"` or a `maximumSelection` above zero on locations, revenue centres
  or menu items means the page makes the user choose. RaCli requires the option, and
  chooses for the caller when Oracle lists exactly one, as the page does.
- `paramSelectionType: 1` means one choice per selection.
- `isRequired: "1"` on the report-specific parameter means every field without a default
  must be set.
- `disableSysParam` only matters when the page opens a report from another report. It is
  ignored; the one such report the account may view runs normally.

### To do on this track

1. Day parts on a company that has several: confirm that one narrows the report.
2. Pay period, on a company that has pay periods.
3. A company with several location hierarchies.
4. Order channels on a location that has several: confirm that one narrows the report.
5. Events, if a report that declares them turns up.

## Rendering

To be studied in detail when this track starts. What is already known (SE):

### The answer for one component

```
{ reportId, reportName, searchParams: [ { paramName, paramValue } ], topicReport: [ T ] }
T = { name, type, typeProperty, layout, data }
```

`searchParams` is meant to echo the chosen parameters. It echoes the report's defaults
instead, whatever was sent, so it is never shown. A part without data answers
`{ reportMsg, code }` with no `topicReport`: code QE020 is "no information for the
selected range", QE019 is "Database Query Error".

What occurs, counted over the 275 reports of the survey:

| `type` | `typeProperty` | What it is | How it is shown |
| --- | --- | --- | --- |
| 1 | `primary` | Tile: a few label and value lines | large label and value lines |
| 3 | `table` | Rows under `tableHeader`, nested by `children` | table with a repeating header |
| 3 | `grid` | Rows that carry their own heading cells | table; a first row of headings becomes the header |
| 4 | `dynamicTitle` | A title made of cells, such as a name and two dates | a heading; it names the part when the part has no title; "blank" means none |
| 5 | `titleLink` | A link to another report | left out |
| 2 | `pie` | Series with one item each; may carry `extraItem` | pie with a legend of value, share and the extra figure |
| 2, 6 | `bar` | Series and `groupData`; may carry `yAxisRefObjValue` | a bar per series or per group, or bars side by side; a dashed reference line |
| 7 | `bar` | As 6, with `dualY`, `assignedToY2`, `stackValue` | as 6; a table of values when `dualY` is on |
| 9 | `combo` | Series with a `type` each (all were bars) | as 6 |
| 8 | `scatter` | Items are `{x, y}`; `dataTypeXAxisFormat`, `dataTypeYAxisFormat` | points on two value axes |

A topic may carry a `title` of its own. `smartCellValue` lists other measures a column
could show on screen; the answer already holds the default, so it is ignored.
`drilldown` on a row names the report behind a figure; it is ignored too.

Rows are `{ attr, children? }`. `attr` holds the cells `col-0`, `col-1`, ... as raw
values, plus `formatting` per cell (`dataType`, `alignment`, `decimalPlaces`,
`indentLevel`, `suppressZeros`, `suppressFormatting`), `classes` per cell, and
`rowType` (`oj-fbgbu-delimeter` on an empty separator row). Children nest up to four
levels; tables go up to 14 columns; the longest table seen had 1,428 rows.

Data types seen: `text`, `currency`, `integer`, `percent` (a fraction), `numeric`,
`date`, `date-time` and `time` (as `2026-01-31 00:00:00.0`), `minute-second` (minutes),
`hour-min-sec` (hours), `period-start` and `period-hour` (quarter hours numbered from
1). A chart may name a type for its series or group names (`dataTypeSeriesFormat`,
`dataTypeGroupFormat`).

Style names seen, and what the reader makes of them:

| Names | Meaning |
| --- | --- |
| `gridheader1`, `gridheader2`, `grid_header_generic`, `col_header_1`, `col_header_2` | column heading |
| `header_0`, `header_1`, `header_bare`, `grid_total`, `body_7_bold`, `body_8_bold` | strong |
| `header_2`, `header_3` | medium |
| `indent_1` to `indent_9` | indent |
| `aboveavg`, `oj-fbgbu-conditional-high` | marked high |
| `belowavg`, `oj-fbgbu-conditional-low` | marked low |
| `body_7_italic`, `body_8_italic`, `note_7_italic`, `italics` | italic |
| `hidden_cell` | the cell is not shown |
| `empty_col` | a padding column; it is dropped when empty everywhere |
| `empty_cell_col` | running text, a report note |
| `monospace_7` | fixed-width text: a receipt |
| `empty_cell`, `body_7`, `body_8`, `body_7_alt` | nothing |

A name outside this table is ignored with a warning in the receipt.

### What the PDF should be

It should resemble the report as the portal shows it. The PDF a bookkeeper uses today
has: a contents page with every component title and page number; each component on its
own page with its title, the parameter block and the content; a footer with page number
of total and the print time; long tables continued with their header repeated; wide
tables on a landscape page.

The export portal's converter does this in two halves: a reader that turns the definition
and the answers into a plain description of the document, and a renderer that draws that
description. It places components on Oracle's 12-column grid, was checked against thirty
standard reports, and uses the .NET library QuestPDF. Known limits there: number formats
are inferred, bar charts are drawn lying down, a chart with two value axes becomes a
table, and links to other reports are left out.

RaCli has the same two halves in TypeScript (see "How RaCli does it"). Its PDF follows
the portal's screen rather than the bookkeeper's one-part-per-page layout: a contents
page, then the parts on the 12-column grid.

### Reader rules RaCli added

- A body row where only some of the filled cells carry the column-heading look is a
  total line (Oracle marks the label and leaves the figure plain). The whole row is set
  strong instead of shading part of it.
- A chart carries its data type, so the renderer can format the value axis like the
  cells, in the chosen locale. A count axis never steps by less than one.
- Whether a chart is a pie is decided by `typeProperty`: Oracle sends bars under type 2.
- `stackValue: "on"` on a bar chart with several series means one bar per group with the
  series on top of each other. It is drawn that way, also for a single group, where the
  legend then carries the figures. (Missed in the first survey, where these were drawn
  side by side; found on the second company and present on both.)
- Bars side by side are drawn for up to 12 series and 160 bars. Beyond that, and for a
  second value axis, the values become a table with a warning in the receipt. A `combo`
  chart names a `type` per series. `bar` was seen, and once `area` with several hundred
  series, which becomes a table by the same rule. `bar`, `line`, `area` and
  `lineWithArea` are drawn (the kinds of the chart component Oracle's page uses); a
  `typeProperty` of `line` or `area` says it for every series. Another `type` is drawn
  as bars with a warning. **No report with a line or a readable area chart has been
  seen**: the drawing was checked by marking the series of real pulled bar charts as
  lines and areas. Lines take up to 500 groups; the names under the axis are thinned.
- A cell of fixed-width text becomes lines kept exactly as they are. A table of one
  column without a header whose cells end in a line break is a journal tape; Oracle sends
  a tape as four such tables that continue each other, and they are joined into one run.
- A part without a title and without content is an empty slot on screen and is left out.
- An answer with a message and no content is shown as that message. Codes other than
  QE020 are reported in the receipt as errors.
- A report over 20,000 table rows is refused: pdfmake holds the whole document in
  memory, about 24 KB per row.

### Known weak points of the pages

- Boxes in a row share one height, so a pie beside a long table sits in a mostly empty
  box, and on continuation pages the pie's box is an empty frame.
- A row of parts that is kept whole moves to the next page and can leave much of a page
  blank. Row heights are estimates, because pdfmake only knows heights after layout.
- A pie with one slice is a plain disc.
- A scatter chart whose points share one value on an axis draws them on the edge.
- A journal tape runs in as many columns as fit the page. The number of lines per column
  is an estimate, kept low so that a set of columns never breaks across pages.
- A table too wide for a landscape page at 6 pt is cut into several tables
  (`splitWideTables`), each with the first column and as many others as fit unsqueezed,
  placed on landscape pages. Seen once, on a customer's own report of 33 columns: four
  pieces, about forty rows a page where squeezing gave ten. The first column is assumed
  to name the row; where it does not, the pieces can only be matched by row position.
- Both fonts cover Latin with its European accents, Greek, Cyrillic and Vietnamese. A
  character they lack (Chinese, Japanese, Korean, Arabic, Hebrew, Thai, and box-drawing
  lines in fixed-width text) is left blank; there is no fallback font. The receipt
  counts them under `warnings` (`unprintable` in the renderer). Two of Oracle's standard
  reports have Chinese headings and get this warning on both companies. A font for those
  scripts is several megabytes each and is not shipped.
- The PDF is version 1.3 and untagged; PDF/A and accessibility tagging were not tried.

## Choosing the PDF tool

On 2026-12-05 three independent agents each built the same renderer, to one written
specification and on the shared reader, for the pulled Daily Operations report: with
pdfmake 0.3.16, @react-pdf/renderer 4.9.2 and Typst 0.14.2 (through the npm package
`@myriaddreamin/typst-ts-node-compiler` 0.7.0). All three produced a complete PDF, and
the pages were nearly the same apart from the font. The coordinator reran the first two
rows of measurements and got the same figures.

| | pdfmake | @react-pdf/renderer | Typst |
| --- | --- | --- | --- |
| Report as pulled (131 rows) | 0.5 s, 45 MB | 1.3 s, 59 MB | 0.7 s, 60 MB |
| Longest table at 5,000 rows | 2.7 s, 176 MB | 17.5 s, 768 MB | 3.8 s, 373 MB |
| Longest table at 20,000 rows | 9.6 s, 0.5 GB | 71 s, 2.4 GB | 15 s, 0.8 GB |
| Installed | 17 packages, 26 MB, pure JavaScript | 58 packages, 27 MB, JavaScript and WebAssembly | 2 packages, a 50 MB native binary per platform |
| Renderer | 459 lines TypeScript | 428 lines TypeScript | 26 lines TypeScript, 298 lines Typst |

- **pdfmake**: fastest, time and memory in step with the rows, tables with repeated
  headers, mixed orientation and page furniture built in. It cannot report a size before
  layout, so the renderer measures text itself. Its contents list has no dot leaders, so
  that is built by hand. Version 0.3 is a rewrite from January 2026 with frequent layout
  fixes: keep it pinned and compare pages after an upgrade.
- **@react-pdf/renderer**: only acceptable on a page-breaking engine first published in
  August 2026 and still marked experimental; four workarounds for faults in it; no table
  layout; slowest and heaviest; a character the font lacks is silently printed wrong.
- **Typst**: the most capable layout (contents page, measuring before placing, repeated
  headers are built in) and no markup has to be generated or escaped, since the document
  is built by a fixed template from JSON. Against it: a 50 MB native compiler per
  platform from a third-party binding with essentially one maintainer, a second language
  for all layout, a blocking call, and a serif font unless font files are shipped anyway.
- For all three: charts and column widths are the renderer's own work.

Memory is per report and is given back: 100 Daily Operations reports rendered in one
process stayed flat at about 280 MB. A single very large report is the limit, hence the
row limit. Typst remains the fallback if pdfmake's estimates or memory become a problem;
only the renderer would change.

## Measured (SE)

Daily Operations for one business date: 26 components, 581 KB of JSON, 11 seconds. Most
components are 1 to 16 KB; the largest was 379 KB (406 rows).
