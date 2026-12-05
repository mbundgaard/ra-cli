# Reporting API and parameter conventions

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> Kept as the first record. `docs/REPORTS-NOTES.md` holds what RaCli itself verified and decodes what is left open here (date modes, selections, parts); where the two differ, the notes are right.

Base host: `https://simphony-home.mte5.oraclerestaurants.com`.

## Observed lifecycle

1. Load report definition:

   ```http
   GET /{org}/reports/v1/reports/{reportIdOrName}
   ```

2. Load filter configuration:

   ```http
   GET /{org}/reports/v1/reports/filters/myreports/{reportId}
   GET /{org}/reports/v1/reports/filters/checksearch/{reportId}
   ```

3. Generate individual report sections:

   ```http
   POST /{org}/reports/v1/reports/generate/{reportId}/{sectionId}
   ```

4. Render sections in the frontend.

“Section ID” describes observed usage; the exact Oracle internal terminology has not been verified. Definition and filter response schemas have not yet been analyzed, so automatic discovery of sections/filters remains a proposed approach rather than a demonstrated implementation.

## Known reports

| Report | Identifier | Observed generated section IDs |
| --- | --- | --- |
| Tender Media | `50` | `12209`, `12206`, `12205`, `12208`, `12207` |
| Closed Checks | `125` | `11474`, `11473`, `11475` |
| Check Detail | `CheckDetail_RPTGRP`, generation ID `119` | `11432`, `11431`, `11429`, `11433`, `11430` |
| Check Journal | `CheckJournalReport_RPTGRP`, generation ID `118` | `11435`, `11434` |
| Check View | `CheckCustomerView_RPTGRP`, generation ID `117` | `11428` |

Guest-check search is separate: `POST /{org}/reports/v1/checkSearch/11130`. The precise meaning of `11130` is unverified; it is not the searched check number.

## Shared and report-specific parameters

Reports 50 and 125 share:

- `businessDateSelection`
- `userPrefsAdvancedSelection`
- `locationSelection`
- `rvcSelection`

Differences observed:

- Report 50 includes `dayPartSelection`.
- Report 125 includes `customizedParamSelection.checkflags` and no day-part field in the captured body.
- Check detail/journal/receipt drill-downs instead use `additionalParams` with a business date, internal location ID, and internal guest-check ID.

Nested arrays must not be flattened based on assumptions. Their full grouping/comparison semantics are unknown. Likewise `selectionValueTypes: [3]` was observed but not decoded.

## Telemetry

Report POST bodies also contain `performanceMetricParams`, omitted from examples. Report requests carried an `audituuid` query parameter. Separate POSTs to `/{org}/enterprise/v1/metrics/{org}` were observed.

These appear related to audit/performance tracking, but whether any are required to execute a report is untested. Examples in these documents are selected request-body excerpts, not guaranteed standalone replay recipes.

## Limits of findings

- All listed observed report section calls returned HTTP 200.
- Exact section-to-widget mappings have not been established for every section ID.
- Response schemas, pagination, export behavior, and error handling remain to be inspected.
- No SQL or underlying database schema was observed.
- “All” reflects a submitted UI selection; do not assume it includes locations outside the signed-in user's permitted scope.
