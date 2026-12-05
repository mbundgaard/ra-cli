# Report 50 — Tender Media

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> Kept as the first record. `docs/REPORTS-NOTES.md` holds what RaCli itself verified; where the two differ, the notes are right.

## Navigation and requests

Portal route: `reports/myReports/50`.

```http
GET /{org}/reports/v1/reports/50
GET /{org}/reports/v1/reports/filters/myreports/50
POST /{org}/reports/v1/reports/generate/50/12209
POST /{org}/reports/v1/reports/generate/50/12206
POST /{org}/reports/v1/reports/generate/50/12205
POST /{org}/reports/v1/reports/generate/50/12208
POST /{org}/reports/v1/reports/generate/50/12207
```

All five generation calls returned 200. Visible sections were Payments, Paid Ins, Paid Outs, Payments by Tender Type, and Paid Ins and Paid Outs. The exact mapping from each numeric section ID to each heading is not yet verified.

## Captured selection payload

The same selection structure was sent to all five sections. `performanceMetricParams` is omitted.

```json
{
  "businessDateSelection": {
    "selectionLabels": ["Selection1"],
    "selectionValues": [["2026-10-27"]],
    "selectionValueTypes": [3],
    "selectionDisplay": ["10/27/2026"],
    "selectionSystemTypes": ["MostRecentOperations"]
  },
  "userPrefsAdvancedSelection": {},
  "locationSelection": {
    "locationHid": "",
    "locationIdList": [["All"]]
  },
  "rvcSelection": {
    "revCenterHid": "",
    "revCenterIdList": [["All"]],
    "revCenterSelectionName": [["All"]],
    "revCenterSelectionText": [["All"]]
  },
  "dayPartSelection": {
    "dayPartsIdList": [["All"]],
    "dayPartsSelectionName": [["All"]],
    "dayPartsSelectionText": [["All"]]
  }
}
```

UI summary: Most Recent business date, All locations, All revenue centers, All day parts. In this run, Most Recent resolved to 27 October 2026.

Do not hard-code the observed date as the meaning of Most Recent, or assume `3` is a universally understood date-mode flag. Date ranges, comparisons, and explicit multi-location selections have not been tested for this report.
