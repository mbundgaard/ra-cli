# RA CLI API activity/accounts follow-up

> Research of 17 November 2026, brought in from the export portal's repository, where it was written as a handoff to the RA CLI: that is this repository. "This repository" and "the export portal" in the text mean the export portal, and `.local` paths are in its working folder on the research machine. Nothing here is built in RaCli yet; see the [research index](../README.md).
>
> For API accounts (sections 5 to 10): reading is now the noun `api-accounts`, and `docs/API-ACCOUNTS-NOTES.md` holds what RaCli itself verified, including a third account type, `CNC`, that these sections mention only in passing. Sections 7 to 10, on creating, are still code-derived and unsent; the notes' "What the writes will need" carries them forward.

Research date: 2026-11-17. Supplements:

- [API activity handoff](../api-activity/handoff.md)
- [API accounts handoff](../api-accounts/handoff.md)

## Live follow-up now available

After reauthentication, bounded read-only checks were completed and saved in
[`live-reference`](live-reference/README.md): observed schemas,
exact STS/BI scope values, pagination/end-page behavior, filter comparisons and a real flagged
BI preview/download comparison. The reference includes sanitized JSON and synthetic fixtures.
**It supersedes the resolved unknowns and initial login blocker below.** The rest of this document
preserves the initial code-derived checkpoint; its remaining-unverified statements describe that
checkpoint unless updated by the live reference. CLI bearer-only compatibility, backend create
side effects and comprehensive payload/time guarantees remain unverified.

## Evidence labels and initial blocker

- **Observed:** network request/response metadata or UI behavior actually inspected in the authenticated browser session.
- **Code-derived:** behavior read from the portal's downloaded JavaScript/templates. This describes the frontend, not an independently verified backend contract.
- **Unverified:** requires an authenticated response, boundary test or server-side documentation.

**At the initial checkpoint, the browser had redirected to OIDC login before response-schema checks could complete.** The two attempted scope probes failed locally in browser evaluation, not with a measured enterprise API result. Later diagnosis also identified a probe syntax error and isolated-context page-global access; `require` being absent in the automation context alone is not evidence of logout. No response schemas, nonzero-offset pages or new filter comparisons were obtained in this follow-up. The user was asked to sign in again. Public portal assets were successfully downloaded and inspected without account submission.

This document deliberately does not claim that all ten implementation gaps are closed. It substantially resolves the frontend contract, while marking the live checks blocked below. No CLI token was read, copied or transferred; no account create/edit/delete, permission change, debug-mode change, credential action, email action or logged business-request replay was performed.

## Evidence references

Assets were fetched from `https://simphony-home.mte5.oraclerestaurants.com`. Hashes are SHA-256 of the saved UTF-8 source text, not credentials. Vendor code remains in ignored local scratch files; it is not included in this commit.

| Ref | Public asset path | SHA-256 |
|---|---|---|
| A1 | `/portal/js/application/modules/administration/system/apiactivity/apiactivity.js` | `30aee1e325bb6382817587f6dc9e20c35d97620b4e7bca3363dc87435be8ed6c` |
| A2 | `/portal/js/application/modules/administration/system/apiactivity/form-templates/dialog-form-template.tmpl.html` | `66b27648b373c706301d77e8391a702929ae518f1509bbeb80987821a4952d43` |
| A3 | `/portal/js/jet-composites/oj-rna/6.2.0/min/bundle.js` | `749fda8a0f1f09bff63739bb23dc1505547bb2e844ad17fdcbfa776fa5ace9f2` |
| C1 | `/portal/js/application/modules/administration/system/apiaccount/apiaccount.js` | `4783f833accaaf850c1ca064685d7d955076d52f99a1adc618bc874a787290b4` |
| C2 | `/portal/js/application/modules/administration/system/apiaccount/form-templates/usersForm.tmpl.html` | `9110bd79bcd6533a18a3550ab0fd3bdf088f2056d41d5b07bf15e0f82223e398` |
| C3 | `/portal/js/application/modules/administration/system/apiaccount/result-list.tmpl.html` | `cce89f7e4c40f7728323c813f4b895572deaca80e51c9c42bd5d75a644fa7ee9` |
| U1 | `/portal/js/bundle.js` | `ec63467ba00c397b34a15da3539df9ed3a76d515fff63cf9fa2bfb477c2cb39b` |

Searchable function/module names below are the primary reference anchors; most assets are minified, so line numbers are not useful. Earlier `rNNN` request IDs refer to the original browser event stream, not server request IDs. That stream is private and may contain credentials.

## 1. Activity envelope, entry IDs and pagination

**Code-derived — A3, `oj-rna/table-custom-filter-cca`, collection `customURL`/`parse`:**

- The list response is consumed as an object containing `items`, `totalRecords`, `offset`, `count`.
- Rows use **`requestId`** for payload retrieval.
- The UI synthesizes `idvalue = requestId + "_" + randomUUID` for its table model. **Do not use `idvalue` as a server ID or durable CLI identifier.** It is not evidence of a server response field.
- Fetch size is50. Requests append `limit=<fetchSize>&offset=<startIndex or 0>`.
- `totalRecords` is used for the displayed total. `offset` and `count` are accessed by the parser. `items` is passed to the table collection.
- No continuation token is consumed in this inspected component. The Oracle JET collection controls subsequent fetches.

Synthetic shape illustrating the frontend's expectations, **not an observed response and not verified field types**:

```json
{
  "items": [
    {
      "requestId": "11111111-1111-4111-8111-111111111111",
      "requestDateTime": "2026-11-17T08:30:22",
      "requestName": "synthetic-operation",
      "httpMethod": "POST",
      "statusCode": 200,
      "locationName": "SYNTHETIC_LOCATION"
    }
  ],
  "totalRecords": 1,
  "offset": 0,
  "count": 1
}
```

**Observed:** both categories accepted `limit=50&offset=0` (original handoff).

**Unverified:** actual JSON types/nullability of every field; nonzero offset; whether `count` is returned-item count; exact last-page/empty-page behavior; server caps; stable ordering/snapshot consistency. Do not assert that `totalRecords` is an immutable traversal ceiling or that a short page necessarily proves exhaustion without verification.

## 2. Activity filters and time semantics

**Observed:**

- STSG2: `httpMethod=POST`, `statusCode=200`, location filter; method/status combination returned200.
- BI: `httpMethod=POST` and `GET`, location filter, and `requestDateTime` alongside location/date range all returned200.
- BI status-code filtering and STSG2 request-date/time filtering have not been exercised.
- These are request acceptance observations; matching rows were not inspected.

**Code-derived — A1/A2:** the broad activity date range is intended to be **UTC**, not the tenant business date or user's local calendar. The UI explicitly labels the range `(UTC)` and the date column uses `requestDateAndTimeUTC`. Helper `v()` constructs UTC wall-clock values using `new Date((new Date).toUTCString().split("GMT")[0])`. Day boundaries are set to `00:00:00.000` and `23:59:59.000`, then sent as offset-less ISO strings.

The custom-range UI constrains selection to approximately the last seven UTC calendar dates, ending today. That is a UI constraint, not proof of backend retention or supported maximum range.

**Code-derived — A3:** column filters are added by column `field` name. Empty values remove the query parameter. `requestDateTime` values matching the component's AM/PM pattern are parsed with `new Date(...)` and reformatted using Moment as `MM/DD/YYYY HH:mm:ss`; other text is passed through. The UI does not attach an equality, contains or comparison operator.

The component concatenates query values directly. The CLI should still use correct URL encoding rather than copy this implementation hazard.

**Unverified server semantics:** inclusive/exclusive date endpoints, fractional seconds, exact vs substring matching, case sensitivity, location names vs references, format/locale alternatives and wildcard behavior. UTC is strongly code-derived intent, not a server boundary test. STSG2 labels its `locationName` column as location reference in A1; do not assume it is the same human-friendly name representation as BI.

## 3. Payload routes for both categories

**Code-derived — A1, `showRequestPayloadEvent` / `showResponsePayloadEvent`:** the same generic construction is used for the selected category:

```http
GET /{company}/enterprise/v1/apiactivity/{category}/request/{requestId}?isDownload=false
GET /{company}/enterprise/v1/apiactivity/{category}/response/{requestId}?isDownload=false
```

This establishes frontend paths for **both `stsg2` and `biapi`**. Only STSG2 payload calls were observed returning200 in the original capture.

The frontend expects this wrapper:

```json
{
  "jsonPayload": "{\"synthetic\":true}",
  "moreThanNRecords": false
}
```

**Code-derived:** `jsonPayload` is consumed as a string. For non-truncated request previews, the UI calls `JSON.parse(jsonPayload)` and pretty-prints it. If `moreThanNRecords` is true, it displays the raw string instead. Response previews display the string directly.

**Unverified:** full response schema, extra fields, null/missing behavior, BI endpoint acceptance, actual retained payload completeness and whether stored payloads can be non-JSON.

## 4. More, download and truncation

**Resolved in frontend code — A1:**

- `payloadGetMoreDetailsEvent` only toggles `#payload-details` and changes the More/Less label. **It performs no network call and does not load another payload segment.** A2 supplies the detail panel using the already selected activity row.
- The separate **`moreThanNRecords`** response flag controls a warning. The warning text is parameterized with500 records in A1. Treat this as the UI's truncation warning threshold, not a universal byte limit or an independently verified server rule.
- Download starts with a Blob of the currently loaded payload.
- **Only if `moreThanNRecords` is true**, Download fetches the matching request/response endpoint with `isDownload=true` and makes the Blob from the returned `jsonPayload`.
- The shared AJAX helper in U1 makes this particular download fetch synchronous (`s=true` sets `async=false`) before saving the Blob.
- The downloaded filename is generated **in the browser**, not inferred from a server attachment header:
  `requestPayload_<requestName>_<requestDateTime>.json` or `responsePayload_<requestName>_<requestDateTime>.json`.
- Blob type: `application/json;charset=utf-8;`.

**Observed:** preview responses used JSON content type without Content-Disposition. No `isDownload=true` call was observed.

**Unverified:** whether download actually removes all truncation, backend maximums, flag values on the true response, stored payload redaction/retention, and byte-for-byte equality when no warning is shown. Do not claim complete original business payloads from UI intent alone. A request preview may also have been pretty-printed before a local download, so it need not preserve original whitespace.

Implementation recommendation: expose the wrapper's truncation state, fetch `isDownload=true` deliberately when full retrieval is requested and preview is flagged, and never silently report a flagged preview as complete. Validate/sanitize local filenames instead of blindly copying portal filenames. Do not implement More as an invented pagination API.

## 5. CLI bearer-only compatibility

**Code-derived — U1, AJAX wrapper around `setRequestHeader("Authorization", ...)`:** the authenticated portal injects `Authorization: Bearer <sessionStorage idt>`. It may add `clientSessionID` when telemetry is enabled. It also rewrites recognized service paths to include the current organization. Authentication failure handling looks for `401` plus `responseJSON.code == "AUTHENTICATION_INVALID"` and redirects to login.

This is evidence that the portal uses an ID-token bearer header. It **does not prove bearer alone is sufficient**, because normal same-origin browser requests can also carry cookies.

**Unverified:** enterprise reads with the implementation session's CLI-issued ID token, no cookies, no session header. No tokens have been transferred between sessions. This check belongs in the implementation session where the CLI token already resides:

1. Use its existing in-memory/token-store auth adapter; do not paste the token into a shell command, document or this browser session.
2. Make one bounded GET to an approved selected-tenant metadata/list endpoint, without Cookie or `clientSessionID`, without redirects/retry.
3. Record status, safe error code and schema only. Compare expiry/audience/permissions within that session if rejected, without disclosing token contents.
4. Do not infer failure/success from the expired browser session or transplant a browser token to make the test pass.

## 6. Account types, reads, search and paging

**Code-derived — C1:** exact type values are **`STS`** and **`BI`**.

| Purpose | STS | BI |
|---|---|---|
| Features | `GET apiaccounts/getAvailableFeatures` | `GET biapiaccounts/getAvailableFeatures` |
| Client scopes | `GET apiaccounts/clientScope?type=STS` | `GET biapiaccounts/clientScope?type=BI` |
| Connection defaults | `GET apiaccounts/getConnectionValues` | `GET biapiaccounts/getConnectionValues` |
| List | `GET apiaccounts?type=STS` | `GET biapiaccounts?type=BI` |
| Detail | `GET apiaccounts/{userId}?type=STS` | `GET biapiaccounts/{userId}?type=BI` |

Paths are relative to `/{company}/enterprise/v1/`. Locations/hierarchy metadata calls use each account family’s `getAllLocationsAndHierarchies`, including observed `type=locations` and `type=locationHierarchy`. Do not confuse this `type` with STS/BI account type.

**Code-derived response expectations:**

- Features: STS reads boolean `simphonyEnabled`; BI reads boolean `biApiEnabled`.
- STS scope metadata reads `string`, an array of scope values. Do not assume a raw array envelope.
- BI scope metadata reads `items[]`, each containing `title`, `attr.id`, `children[]` with child `title` and `attr.id`.
- Connection defaults consume `applicationServer`, `authenticationServer`, `enterpriseShortName`.
- Account list is consumed as a **bare array**, not `{items:...}`. Key field is **`userId`**. `username`, `type`, `creationStatus`, `isUserDisabled`, and `activeTokens` support the table.
- `accountStatus` is computed by the UI: successful creation + enabled -> Active; successful creation + disabled -> Inactive; unsuccessful creation -> Failed. Do not require this computed field from the server.
- `apiCol`, `locSearchApiCall` and `setResults` use an ArrayDataProvider and PagingDataProviderView. Account-name search is a case-insensitive **client-side substring** match on `username`. Sorting and displayed-page navigation are client-side over the fetched array in this code.
- Location search sends repeated **`locRef`** query parameters, one per selected reference: `...?type=BI&locRef=<ref1>&locRef=<ref2>`.
- No account-list `offset`/`limit` parameters are used by this UI. Do not copy activity pagination onto accounts without new evidence.

Synthetic frontend-consumed shapes (not actual response captures):

```json
{"simphonyEnabled":true}
```

```json
{"biApiEnabled":true}
```

```json
[
  {
    "userId":"11111111-1111-4111-8111-111111111111",
    "username":"SYNTHETIC_ACCOUNT",
    "type":"BI",
    "creationStatus":true,
    "isUserDisabled":false,
    "activeTokens":0
  }
]
```

The numeric example for `activeTokens` is illustrative; its actual wire type is not verified. Account detail has the fields consumed by create/edit below, but its complete schema, defaults, nullability and extra fields remain unverified.

## 7. Create method, body and validation — no submission

**Code-derived — C1 `submit`, default working-data object `D`; C2 bindings:**

```http
POST /{company}/enterprise/v1/apiaccounts
Content-Type: application/json
```

for STS, or:

```http
POST /{company}/enterprise/v1/biapiaccounts
Content-Type: application/json
```

for BI. An empty `userId` selects create. Nonempty `userId` instead selects a POST to `.../{userId}` (mutation); do not use that to reconcile an uncertain create.

Synthetic STS all-locations create body, reflecting initialized fields surviving frontend transformations:

```json
{
  "isUserDisabled": false,
  "userId": "",
  "username": "SYNTHETIC_ACCOUNT",
  "clientId": "",
  "email": "owner@example.invalid",
  "type": "STS",
  "clientScopes": [],
  "isOrgAccessAllowed": true,
  "creationStatus": true,
  "isApiAccountDeleted": false,
  "clientScope": "BOTH",
  "locationIdList": [],
  "orgLevelId": "",
  "redirectURLs": ["https://example.invalid/callback"]
}
```

This is **not a minimal backend schema**. It documents what the UI constructs; which fields the server requires, ignores or overwrites is unverified.

Frontend transformations:

- Clone `formData`, set `type` from selection, assign `redirectURLs`.
- Remove `lastSignIn`; on Add remove `clientName`.
- For non-CNC types remove `hierType`, `simphonyRole`, `roleId`.
- Default missing `clientScope` to `BOTH` and missing `isUserDisabled` to false.
- Set `isApiAccountDeleted=false` for normal creation.
- Set location fields and expand BI scopes as described below.
- The request does not set a create-specific idempotency header in this function.

**Frontend validation, code-derived — C1/C2/U1:**

- Required: type, account name, email, default redirect URL. BI Level mode requires a level selection. Selected-location modes require at least one selected location.
- STS account name: shared `min1CharacterValidators`, length1–40.
- BI account name: max25 and regex `[^@<>\\]+` (excludes `@`, `<`, `>`, backslash), plus required input.
- Email: shared validator length5–59 and regex `\s*[A-Z0-9a-z._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\s*`. This allows surrounding whitespace in the frontend regex; do not infer backend trimming.
- Redirect URL: shared regex requires `https://` and a restricted character set; additional length5–256 and duplicate-value validation. The default redirect is required. UI maximum redirect-array length is3; preserve case-sensitive duplicate handling unless backend evidence says otherwise.
- For exact regex compatibility inspect U1 `redirectUrlValidation`; do not replace it with an assumption that all syntactically valid HTTPS URIs are accepted. No backend validation boundary was exercised.
- The handler exits on invalid validation-group state before AJAX.

**Success handling, code-derived:** expects a returned account object with at least `userId`, `username`, `type`, `isUserDisabled`, `redirectURLs`. It stores that object and navigates to edit/details. The frontend does not establish the exact success HTTP status, complete response schema or secret absence.

**Error handling, code-derived:** the UI labels all HTTP400 responses as account-exists, which is too broad to treat as a backend guarantee. It recognizes responseJSON `code`/`message` pairs:

- `UNEXPECTED_SERVER_ERROR` / `connProfile.not.found`.
- `RESOURCE_CREATE_FAILED` / `locConfiguration.not.found`.
- `RESOURCE_CREATE_FAILED` / `hmc.connection.failed`.
- A CNC-only branch recognizes `RESOURCE_CREATE_FAILED` / `cnc.connection.failed`.
- Other failures show a generic creation error.

These are frontend branches, **not observed create failures or a complete server error specification**. Preserve raw status and a safe documented code in CLI diagnostics; do not automatically retry a timeout or assume400 proves duplicate creation.

## 8. STS authorization and client scope encodings

**Code-derived — C1 `submit` and location selection:**

| UI selection | Body |
|---|---|
| All locations | `isOrgAccessAllowed:true`, `locationIdList:[]` |
| Selected locations | `isOrgAccessAllowed:false`, `locationIdList:[selected IDs]`, `orgLevelId:null` |

Selected locations are required to be nonempty. Location selection code passes selected item `.id` values for items whose `type` is0. Actual ID type/representation requires the metadata response; don't substitute displayed labels.

Client scope is the separate scalar **`clientScope`**. **`BOTH`** is an exact code-derived default. The choices are populated from `/apiaccounts/clientScope?type=STS` response `string[]`, using each value as its wire ID and translation key.

**Observed labels:** Both / Local / Cloud. **Still unverified exact remaining wire literals:** the current code does not hardcode Local/Cloud enum values, and the live metadata probe was blocked by expired login. Obtain the values from `string[]`; do not guess their casing or hardcode inferred literals.

## 9. BI location and permission encodings

**Code-derived — C1/C2:**

| UI selection | Body |
|---|---|
| Level (`locationType="level"`, UI-only) | `isOrgAccessAllowed:true`, `locationIdList:[]`, `orgLevelId:<selected level ID>` |
| Locations (`locationType="multipleLocs"`, UI-only) | `isOrgAccessAllowed:false`, `locationIdList:[selected IDs]`, `orgLevelId:null` |

`locationType` is not itself added to the body by `submit`. It controls those fields. BI Level does **not** mean unconditional all-enterprise access: the selected `orgLevelId` matters.

Permissions use **`clientScopes` (array)**, distinct from STS's scalar `clientScope`.

BI scope metadata is interpreted as a tree:

```json
{
  "items": [
    {
      "title": "apiaccount.totalsAndDefinitions",
      "attr": {"id": "SYNTHETIC_MODE_ID"},
      "children": [
        {"title": "apiaccount.syntheticPermission", "attr": {"id": "SYNTHETIC_SCOPE_ID"}}
      ]
    }
  ]
}
```

All values in this example are synthetic. The implementation identifies the two groups by `title.split(".")[1]` equal to `totalsAndDefinitions` or `definitionsOnly`, then obtains exact group/child IDs from `attr.id`. Those IDs are not hardcoded in the module.

**Important create transformation:** if `clientScopes` is nonempty and its first selected ID belongs to the Totals And Definitions group, the UI appends **all definition-only scope IDs** to the selected totals scope IDs before POST. It does not merely send a mode flag. When editing, it removes definition-only IDs from the display selection if any totals-group scope exists. A separate `permissionType` selects the visible group but is not added to the create body by the handler.

**Observed current totals-group labels:** Sales And Operations; Kitchen Performance; Cash Management; Employee Performance; Labor General; Fiscal; Extensibility; Employee Time Card Details and Pay Rates.

**Unverified pending login:** exact group/child `attr.id` values and full Definitions Only option set. These must be read from metadata; do not manufacture names from translated labels or assume a one-to-one pairing across groups. No scope or permission mutation is required to read this metadata.

## 10. Creation side effects, idempotency and reconciliation

**Code-derived:** creation initializes an empty `clientId`, then displays server-returned account details. A separate `onSendApiDetails` handler performs `POST .../{family}/sendApiDetails/{userId}`. The successful-create branch itself does not explicitly call that handler.

**Unverified:** whether the backend automatically sends email during creation, creates passwords/secrets, returns secrets in extra fields, or provisions downstream resources synchronously. A separate email button does not prove create is email-free. No create should be submitted to discover these behaviors without explicit approval.

No create idempotency key or safe timeout-retry protocol was established. The UI includes a separate **mutating** `retry` handler (`apiaccounts/retry/{userId}` for non-CNC) for provisioning failures. Its existence is **not** a safe permission to replay an uncertain create, nor evidence of idempotency. Do not call it in this research.

Read-only reconciliation can list accounts and inspect an exact candidate username/type after an uncertain create, but uniqueness, ownership of the resulting record and complete provisioning must be verified. Finding a matching name alone cannot prove the previous request completed or authorize another POST.

## Next checks and explicit stop conditions

1. User reauthenticates in the research browser. Do not import implementation-session tokens or use old captured cookies.
2. GET scope metadata for both types; record enums/tree IDs and synthetic schema, not accounts/credentials.
3. GET one bounded activity page per category. Record key/type sets, metadata/counts and safe hashes; do not put customer rows in the handoff.
4. Test one nonzero offset and a bounded end page using the returned pagination metadata. Avoid exhaustive history traversal. Report ordering/overlap observations without an exactly-once claim.
5. Compare filters on a bounded known window. Establish matching and boundary semantics only when the evidence distinguishes the alternatives; otherwise leave them unverified.
6. Select an entry in the same browser memory; retrieve both payload wrappers for BI and STSG2 without replaying logged requests. Record flags, lengths and valid-JSON status only. If a preview is flagged, compare true-download representation under the authorized read scope.
7. The implementation agent tests its own CLI bearer token without cookies in its own session. Return a sanitized outcome, not a token.
8. **Stop before any create/edit/delete/retry/email/permission/debug mutation.** The gaps requiring submission are exact backend create success/error behavior and backend side effects. Client code resolves construction but cannot safely establish those side effects.

Local research assets/scripts and any captures stay ignored under `.local`. Only this sanitized document and pointers to it are intended for the follow-up commit. Do not vendor portal bundles, raw payloads or credential-bearing network logs.
