# Report 125 — Closed Checks

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> Kept as the first record. `docs/REPORTS-NOTES.md` holds what RaCli itself verified; where the two differ, the notes are right.

## Requests

```http
GET /{org}/reports/v1/reports/125
GET /{org}/reports/v1/reports/filters/myreports/125
POST /{org}/reports/v1/reports/generate/125/11474
POST /{org}/reports/v1/reports/generate/125/11473
POST /{org}/reports/v1/reports/generate/125/11475
```

An initial run and subsequent rerun were observed. The latest captured selection was one location only. Generation calls returned 200.

Visible sections included Check Amount, Check Count, and Closed Checks Detail. The exact section-ID-to-heading mapping remains unverified.

## Latest selection payload

Performance metadata omitted:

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
    "locationHid": 3001,
    "locationIdList": [["5001"]]
  },
  "rvcSelection": {
    "revCenterHid": "",
    "revCenterIdList": [["All"]],
    "revCenterSelectionName": [["All"]],
    "revCenterSelectionText": [["All"]]
  },
  "customizedParamSelection": {
    "checkflags": ""
  }
}
```

## Comparison with report 50

- Same observed date, location, and revenue-center selection structure.
- Single-location selection uses `[["5001"]]` rather than `[["All"]]`.
- `locationHid` is numeric `3001` in this request, versus an empty string in report 50's All selection.
- Adds `customizedParamSelection.checkflags`.
- No `dayPartSelection` field in the captured body.

The precise meaning of `locationHid` and valid `checkflags` values are not yet known. Preserve the observed data types until the filter definitions and frontend behavior have been investigated.
