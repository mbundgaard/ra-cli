# API activity: RA CLI implementation handoff

> Research of 17 November 2026, brought in from the export portal's repository, where it was written as a handoff to the RA CLI: that is this repository. "This repository" and "the export portal" in the text mean the export portal, and `.local` paths are in its working folder on the research machine. See the [research index](../README.md).
>
> Kept as the first record. The area is now the noun `api-activity` (`ra api-activity`, not the `ra api-log` proposed below); `docs/API-ACTIVITY-NOTES.md` holds what RaCli itself verified and answers what is left open here: the bearer-only login, the time zone, the edges of the window, a third category, and what Oracle answers for an unknown ID. Where the two differ, the notes are right.

## Follow-up evidence

See [RA CLI follow-up](../enterprise-api/portal-code-followup.md) for portal-code findings that supersede
some unknowns below: list envelope, UTC intent, generic BI payload routes, the More toggle,
and conditional `isDownload=true` retrieval. Subsequent [sanitized live references](../enterprise-api/live-reference/README.md)
verify response shapes, pagination, filters and a real flagged BI download. Some boundary/completeness
semantics remain unresolved. The original observations below remain historical evidence.

## Purpose and scope

Browser investigation on **2026-11-17** identified how the Oracle portal lists and filters API activity and retrieves individual logged request/response payloads. The user wants this functionality in the **RA CLI**.

This document records observed HTTP behavior and a proposed CLI shape. **No RA CLI code has been changed.** No captured calls were replayed by the assistant to test the API. The user performed login, searches, filtering, column selection and payload viewing in Camoufox; the assistant inspected the resulting network events.

Implement in the appropriate RA CLI repository after reading its current instructions and authentication conventions. This handoff lives in the export-portal repository only as research documentation; do not implement these endpoints in the export portal by mistake.

## Evidence and confidence

- Browser: visible Camoufox, separate persistent profile `ra-api-log-research`.
- Initial URL supplied by user: `https://mte5-omra-idm.oracleindustry.com/oidc-ui/`.
- Activity API actually called: `https://simphony-home.mte5.oraclerestaurants.com`.
- Observed tenant path: `/{org}/`.
- Successful calls below returned **HTTP 200**, unless otherwise noted.
- Request query parameters and column-selection POST bodies were inspected. Payload response headers were inspected, but actual activity/payload response bodies were **not captured or inspected** in this investigation.
- The user confirmed that their view has **13 columns**, matching the captured BI API column configuration.

A 200 confirms HTTP success, not returned row count, filter matching semantics, completeness, or compatibility with a non-browser authentication flow.

The local browser runtime records request headers/bodies and URLs, including authentication traffic. **Its raw logs are sensitive and must not be committed, pasted into tickets or transferred as a public handoff.** This document excludes credentials, cookies, bearer tokens, authorization codes, actual log-entry IDs and customer payloads.

## Endpoint layout

Use the authenticated CLI environment/company selection to determine the host and tenant; do not hardcode a company or MTE5 as defaults.

```text
https://{approved-api-host}/{company}/enterprise/v1/apiactivity
```

### Activity categories

The portal was observed calling these two category paths:

| Category path | User-selected context |
|---|---|
| `stsg2` | Earlier API-activity view |
| `biapi` | BI API activity |

The category is a path segment, not a query parameter. Treat these as the observed categories, not an exhaustive universal list.

```http
GET /{org}/enterprise/v1/apiactivity
```

This entry-point call returned 200 (`r340`). Its response structure and whether it enumerates categories remain unverified.

### List/query log entries

```http
GET /{org}/enterprise/v1/apiactivity/stsg2
GET /{org}/enterprise/v1/apiactivity/biapi
```

Observed request shape, shown decoded for readability:

```http
GET /{org}/enterprise/v1/apiactivity/stsg2
    ?startDate=2026-11-17T00:00:00
    &endDate=2026-11-17T23:59:59
    &statusCode=200
    &httpMethod=POST
    &limit=50
    &offset=0
```

Construct a proper URL with encoded query values; the multiline examples are not literal request URLs.

| Query parameter | Captured evidence | Limits of evidence |
|---|---|---|
| `startDate` | `2026-11-17T00:00:00` in BI requests | Timezone, requiredness and inclusive boundary not established |
| `endDate` | `2026-11-17T23:59:59` in BI requests | Timezone, fractional-second behavior and inclusive boundary not established |
| `httpMethod` | `POST` for both categories; `GET` also observed for BI | No other method values or multi-select syntax tested |
| `statusCode` | `200` in STSG2 requests | BI status-code filtering and ranges/multiple codes not observed |
| `locationName` | Present in both categories after the user filtered location | Actual location value omitted; matching rules not established |
| `requestDateTime` | BI column filter, examples below | Equality versus text/substring matching not established |
| `limit` | `50` | Maximum/default limit not established |
| `offset` | `0` | Nonzero-page behavior and termination not established |

Confirmed combinations:

- STSG2: date range + `statusCode=200` + `httpMethod=POST` + `limit=50` + `offset=0` (`r378`).
- BI: date range + `httpMethod=POST` + pagination (`r386`).
- BI: date range + `httpMethod=GET` + pagination (`r387`, also `r391`).
- BI: date range + `locationName` + pagination (`r394`). That request omitted `httpMethod`.
- BI: date range + `locationName` + `requestDateTime` + pagination (`r395`–`r397`).

Do not assume selecting a filter in the UI keeps earlier filters: the actual requests sometimes removed previously selected parameters.

### Date/time column filter

The user filtered the date/time column; captured values included:

```text
requestDateTime=11/17/2026 08:30:22
requestDateTime=11/17/2026 08:30:23
```

These were sent alongside:

```text
startDate=2026-11-17T00:00:00
endDate=2026-11-17T23:59:59
```

The column filter uses an observed **`MM/dd/yyyy HH:mm:ss`** form, while the broad range uses **`yyyy-MM-ddTHH:mm:ss`**. Neither carries a UTC offset or `Z`.

Do not silently interpret these as UTC or apply export business-date rules. Establish the API's timezone and locale contract before CLI conversion. A successful response does not prove exact-second filtering or that the format is independent of UI locale.

## Column configuration

Observed reads:

```http
GET /{org}/enterprise/v1/apiactivity/stsg2/columns
GET /{org}/enterprise/v1/apiactivity/biapi/columns
```

Observed writes performed by the user through the portal:

```http
POST /{org}/enterprise/v1/apiactivity/{category}/columns
Content-Type: application/json
```

The body contains one **comma-separated string**, not an array:

```json
{
  "dashboardColumns": "requestDateTime,requestName,httpMethod,statusCode,errorMessage,executionTime,requestJsonPayload,responseJsonPayload,locationName,sourceIP,url,userName,requestId"
}
```

This exact 13-column selection was submitted for BI (`r399`) and accepted with 200. The user confirmed that it matches all 13 columns in their view.

| Order | Identifier | Display meaning |
|---:|---|---|
| 1 | `requestDateTime` | Request date/time |
| 2 | `requestName` | Request name |
| 3 | `httpMethod` | HTTP method |
| 4 | `statusCode` | HTTP response code |
| 5 | `errorMessage` | Error message |
| 6 | `executionTime` | Execution time; unit unverified |
| 7 | `requestJsonPayload` | Request payload column/action |
| 8 | `responseJsonPayload` | Response payload column/action |
| 9 | `locationName` | Location name |
| 10 | `sourceIP` | Source IP address |
| 11 | `url` | Request URL |
| 12 | `userName` | User name |
| 13 | `requestId` | Request ID |

Earlier STSG2 configurations (`r352`, `r358`) selected smaller subsets, including the addition of `statusCode`.

Important distinctions:

- All 13 **identifiers and selected order** are confirmed. Their returned JSON types, nullability and any additional unselected fields are not.
- Do not treat every displayed column as a supported server-side filter. Only the observed filter keys above are verified.
- The two payload columns may be UI actions/indicators rather than inline payload content; the separate calls below exist.
- The POST changes column configuration. Its persistence scope (user, tenant, session, category) and effect on list output are unverified.
- A CLI list command must not silently POST column preferences. Prefer local output projection; add remote preference changes only as an explicit operation if needed.

## Individual request and response payloads

After listing entries, the portal uses an entry-specific ID in separate calls:

```http
GET /{org}/enterprise/v1/apiactivity/stsg2/request/{id}?isDownload=false
GET /{org}/enterprise/v1/apiactivity/stsg2/response/{id}?isDownload=false
```

Observed STSG2 pairs: `r354`/`r356` and `r373`/`r375`; further request views `r379`, `r381`. Actual IDs were UUID-shaped and are intentionally omitted here.

Both request and response endpoints returned:

- HTTP 200.
- `Content-Type: application/json`.
- No `Content-Disposition` header in the inspected responses.

The logical workflow is **list/filter → select an entry → retrieve its request or response payload**. Confirm how the list response exposes the ID before implementing that mapping; the list body was not inspected.

### `isDownload`

Only **`isDownload=false`** was observed. That is the mode used when the user opens a payload in the UI.

`isDownload=true` is a plausible download mode, **not a verified contract**. No download-button call was captured. Do not invent filenames, attachment headers, content transformations, or equivalence between preview and download responses.

For CLI inspection, the observed `false` mode is the starting point. For a faithful download command, capture and compare an explicit download action first.

### The “More” button and completeness

The user reported a **More** button when viewing a payload. We have not established whether it:

1. Expands text already loaded in the browser;
2. Fetches another segment or larger representation;
3. Retrieves a full file or uses another endpoint.

Captured payload requests carried only `isDownload=false`; no payload offset, limit or continuation parameter was observed. This does **not** establish that payloads are complete. List pagination (`limit`/`offset`) is separate from payload completeness.

Before promising complete payload retrieval:

- Observe More on a genuinely large payload, including repeated expansion if offered.
- Inspect the UI code and/or response wrapper for truncation flags, lengths and continuation fields.
- Compare preview and explicit download behavior without reissuing the underlying logged business request.
- Make CLI truncation explicit. Do not save a preview fragment while presenting it as the complete original payload.

The equivalent BI request/response endpoints have **not** been observed. Do not promote the STSG2 path pattern to a verified BI contract without checking.

## Additional observed endpoint

```http
GET /{org}/enterprise/v1/apiactivity/biapi/debug
```

Returned 200 (`r393`). The request had no query parameters. Its purpose, response and any side effects are unverified. Do not implement a CLI debug toggle or assume it is necessary for normal listing from this observation alone.

## Authentication and safety

The user authenticated interactively. The portal redirected through Oracle OIDC and then made tenant-prefixed activity calls.

- Reuse the CLI's approved environment discovery and account-selection flow. Do not hardcode browser cookies or copy session credentials into source/tests/docs.
- Browser success does not prove the activity API accepts the RA CLI's existing bearer authentication. Confirm the supported authentication/permission contract independently.
- Keep the selected tenant/company fixed. URL-encode parameters and validate category/entry-ID path components.
- Activity payloads may themselves contain credentials, tokens, customer data and URLs with sensitive query strings. Avoid automatic dumping, telemetry or committed fixtures containing real payloads.
- Query only the requested date range and filters; bound pagination and output. Do not automatically fetch every request/response body when listing.
- Retrieving a logged payload is not permission to replay the original business API request contained inside it.
- Column updates and any diagnostic/debug operations must be explicit, not incidental to reading logs.

## Proposed CLI shape — not implemented or finalized

Examples discussed with the user:

```bash
ra api-log list --api biapi --from ... --to ... --http-method POST --limit 50 --offset 0
ra api-log list --api stsg2 --from ... --to ... --status-code 200 --http-method POST
ra api-log request <id> --api stsg2
ra api-log response <id> --api stsg2
```

`api-log`, `--api`, and these argument names are proposals. Align with current RA CLI conventions before implementation. Potential additional options include location and request-date/time filtering, local field selection, and explicit output files.

For list output, establish a stable normalized JSON shape only after inspecting the actual response. Preserve useful request IDs and metadata without eagerly including payloads. No promise of automatic all-page retrieval or payload download is made by the examples.

## Implementation checklist

1. Read the current RA CLI architecture, auth and command conventions in its own repository. Do not change that repository merely to publish this research document.
2. Obtain sanitized response-shape evidence for category discovery, column configuration, list results and request/response retrieval. Capture schema/types/counts, not credentials or customer rows in documentation.
3. Verify API authentication with the existing CLI flow, approved host pins and appropriate account permissions.
4. Verify date timezone, locale, range boundaries and `requestDateTime` matching semantics.
5. Verify list pagination using nonzero offsets; identify total/count/continuation or end-of-results behavior and limits.
6. Verify optional filters independently per category, especially BI status codes and STSG2 request-date/time. Do not infer filters from column names.
7. Resolve More/download behavior and BI payload paths before claiming complete cross-category payload support.
8. Implement a small read-oriented command set with explicit category, account, filters and bounded output. Keep column-preference writes optional and separate.
9. Test URL encoding, filter combinations/omission, empty pages, pagination bounds, HTTP errors, authentication failure, optional/null fields and incomplete payload handling with synthetic fixtures.
10. Document confirmed behavior versus remaining limitations. No export-portal changes, source execution, bulk log extraction or shared configuration writes are required merely to implement offline tests.

## Local evidence locations

These are private host-local pointers, not portable dependencies:

- Session/tab reference: `.local/camoufox-api-log-session.json`.
- Sanitized event summary: `.local/api-activity-sanitized-observations.json` (94 relevant events in the final inspection window; **not the full browser session**).
- Browser runtime data root: the local Camoufox browser runtime's data folder on the research machine.
- Raw runtime network logs: `logs/sessions/<sessionId>/tabs/<tabId>/network.jsonl` below that root. Treat these as credential-bearing and do not publish them.

The sanitized summary retains endpoint templates, query-key names, non-secret method/status/date/pagination values and column selections; it omits headers, payload bodies, actual entry IDs and location values. Response-body capture was not enabled. Browser state may expire and should not be used as a permanent credential source.

No Git commit/push or RA CLI implementation accompanies this handoff unless separately requested.
