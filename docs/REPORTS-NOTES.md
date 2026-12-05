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
- The knowledge comes from the owner's SimphonyExport project, which has a working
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

Everything below marked **(SE)** was established in SimphonyExport, partly from Oracle's
public portal JavaScript and partly from live runs on its own service account. What RaCli
itself has verified is listed under "Verified through RaCli".

## How RaCli does it

| Module | What it does |
| --- | --- |
| `src/reports.ts` | The four verbs. Loads the catalogue (saved a week per company), reads a definition, runs the parts one after another without retries, writes the PDF, prints a receipt. |
| `src/report-params.ts` | What a report takes, and the request body. Supports one explicit business date and "all" for search IDs 2 to 6. Everything else is refused with the reason before anything is run. |
| `src/report-model.ts` | The reader: Oracle's answers to a plain description of the document (`ReportDoc`), every value already display text. Knows nothing about PDF. |
| `src/report-pdf.ts`, `src/report-charts.ts` | The renderer: draws a `ReportDoc` with pdfmake. Knows nothing about Oracle. Loaded only by `reports run`, because pdfmake is slow to import. |

The split between reader and renderer is the point of the design. The several hundred
different reports are the reader's problem; the renderer only knows tiles, tables, charts
and messages, and could be replaced without touching the reader.

Oracle's JSON is never printed. `reports show --raw` prints a definition verbatim, for
development; a definition is metadata, not report content.

Runtime dependencies added for this: `pdfmake` and `fontkit`, both pinned to an exact
version, and four weights of Roboto (SIL Open Font License 1.1) in `assets/fonts` with
the licence text. pdfmake's network access is switched off and its file access limited to
the font folder.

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
answered HTTP 200 with it. (SimphonyExport sends the access token; both work.)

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

Not verified: any report other than Daily Operations (report 3), any report with order
type or menu item parameters through RaCli, Letter on a live run (rendered from the
pulled answers only), a failing part against the real Oracle.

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

| `searchId` | Parameter | Object in the request body | Status |
| --- | --- | --- | --- |
| 1 | Business dates | `businessDateSelection` | (SE) one explicit date: live |
| 2 | Locations | `locationSelection` | (SE) all: live |
| 3 | Revenue centres | `rvcSelection` | (SE) all: live |
| 4 | Order types | `orderTypeSelection` | (SE) all: live |
| 5 | Menu items | `menuItemSelection` | (SE) all: live |
| 6 | Day parts | `dayPartSelection` | (SE) all: live |
| 7 | Pay period | `payPeriodSelection` | not explored |
| 8 | Event | `eventSelection` | not explored |
| 9 | Event type | `eventTypeSelection` | not explored |
| 10 | Event sub-type | `eventSubTypeSelection` | not explored |
| 11 | Report-specific ("customized") | `customizedParamSelection` | not explored; seen on Discounts (30) |
| 12 | Not identified | | appears in the page code |
| 13 | Order channels | `orderChannelSelection` | not explored |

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

Only the objects for the parameters the report declares are sent. Notes:

- `selectionValueTypes: [2]` is the explicit-calendar choice. `selectionDisplay` is the
  date as the page shows it; SimphonyExport sends US format `MM/dd/yyyy`.
- The page code treats a value containing `*` as a range, `start*end`. Ranges, the 22
  date presets that `filters/myreports` lists, and comparisons (two selections) are not
  explored.
- `locationHid` is a location hierarchy ID. Empty with "all" was accepted. A specific
  hierarchy comes from `locOrgHierarchy`: a top-level array of
  `{ reportingHierarchyId, type, rawData: [ { id, locationName, ... } ] }`; type 1
  hierarchies are skipped.
- **Choosing specific locations, revenue centres, order types, menu items or day parts
  is not worked out.** The IDs must be sent together with their names and texts, taken
  from the option calls. SimphonyExport recognises the request and refuses it.

### What a parameter declaration can restrict (SE, from the page code)

- `paramSelectionType`: 1 means one choice only, 2 means several.
- `maximumSelection`: the most choices allowed; -1 means no limit. Type 1 forces 1.
- `isRequired`, `isPreSelect`, `defaultParams`: whether a choice is needed and what the
  page selects at first.
- `isCompareEnabled`: the report compares two selections.
- `disableSysParam`: the page locks the parameter from session context.

SimphonyExport refuses a report whose declarations it cannot honour with "one date, all
the rest", rather than guess.

### To do on this track

Done: the commands, one business date and "all" for search IDs 2 to 6, and refusal of
everything else.

1. Read every definition through RaCli and tabulate which parameter kinds, restrictions
   and defaults occur, to see how many of the 395 reports can be run today and what to
   support next. Metadata only; no report is run.
2. Read the option calls for a few reports to see what choices look like.
3. Work out specific choices (locations and revenue centres first), date ranges and
   presets, comparisons and the report-specific kind, from the page code and then live.

## Rendering

To be studied in detail when this track starts. What is already known (SE):

### The answer for one component

```
{ reportId, reportName, searchParams: [ { paramName, paramValue } ], topicReport: [ T ] }
T = { name, type, typeProperty, layout, data }
```

`searchParams` echoes the chosen parameters as display text. `topicReport` can be empty
when there is no data.

| `type` | `typeProperty` | What it is |
| --- | --- | --- |
| 1 | `primary` | Tile: a few label and value lines |
| 5 | `titleLink` | Titled list of label and value rows |
| 3 | `table` | Table with `tableHeader` |
| 3 | `grid` | Grid whose rows carry their own header cells |
| 2 | `pie` | Pie chart: series with one item each |
| 6 | `bar` | Bar chart: series, `groupData`, `yAxisTitle` |

Rows are `{ attr, children? }`. `attr` holds the cells `col-0`, `col-1`, ... as text that
Oracle has already formatted, plus `formatting` (per cell: `dataType`, `alignment`,
`decimalPlaces`, `indentLevel`, `suppressZeros`) and `classes` (per cell: `header_0`,
`header_1`, `header_2`, `header_bare`, `gridheader1`, `grid_header_generic`, `indent_2`,
`indent_3`, `indent_6`, `empty_cell_col`). Children nest up to four levels. Tables go
up to 13 columns. Scatter charts and charts with several values per series also occur.

### What the PDF should be

It should resemble the report as the portal shows it. The PDF a bookkeeper uses today
has: a contents page with every component title and page number; each component on its
own page with its title, the parameter block and the content; a footer with page number
of total and the print time; long tables continued with their header repeated; wide
tables on a landscape page.

SimphonyExport's converter does this in two halves: a reader that turns the definition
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
  cells, in the chosen locale.
- Several series over several groups, and scatter charts, become a table of their
  values, with a warning in the receipt. A second value axis is not detected separately.
- A report over 20,000 table rows is refused: pdfmake holds the whole document in
  memory, about 24 KB per row.

### Known weak points of the pages

- Boxes in a row share one height, so a pie beside a long table sits in a mostly empty
  box, and on continuation pages the pie's box is an empty frame.
- A row of parts that is kept whole moves to the next page and can leave much of a page
  blank. Row heights are estimates, because pdfmake only knows heights after layout.
- A pie with one slice is a plain disc.
- A table too wide for a landscape page at 6 pt is squeezed, and words and figures break.
  Splitting a table's columns over pages is not done.
- A character Roboto lacks (Chinese, Arabic, Thai) is not printed; there is no fallback
  font.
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
