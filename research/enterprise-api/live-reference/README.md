# Oracle enterprise API: sanitized live reference evidence

> Live evidence of 17 November 2026, brought in from the export portal's repository (`references/ra-enterprise-api`). It covers both API activity and API accounts; see the [research index](../../README.md).
>
> For API accounts ("Observed account schemas and exact scope values"): overtaken by `docs/API-ACCOUNTS-NOTES.md`, which holds what RaCli itself read on another company and environment. The scope values and permission IDs were the same there.

Captured on 2026-11-17 after browser reauthentication, against one company on MTE5. This is the live follow-up to [the code-derived handoff](../portal-code-followup.md). **These observations supersede that document's initial expired-session blocker and the specific unverified items resolved here.** They do not authorize account mutations or establish CLI authentication compatibility.

## Files and evidence boundaries

- `observations.json`: 40 sanitized records: schemas/types, public permission metadata, pagination, filter comparisons and payload flags/lengths. No account values, real entry IDs or customer payloads.
- `network-metadata.json`: 53 selected GET requests and their 53 HTTP200 responses; query values, headers, cookies and real entry IDs removed. Browser event IDs only correlate network observations; they are not API entry IDs. All selected response content types are recorded without other headers.
- `synthetic-examples.json`: invented examples for implementation fixtures, **not captured rows**.
- Source asset paths, hashes and function anchors remain in the code-derived handoff. Vendor bundles and raw captures remain outside Git.

`undefined` in field-type summaries means the field was absent in a sampled row; it is not a JSON type. These are observed shapes, not exhaustive schemas or guarantees about other tenants. `payloadLength` is a JavaScript string's UTF-16 code-unit count, **not a byte count**. `success` means the portal AJAX helper resolved; network metadata separately records HTTP statuses.

Collection note: an early probe had a JavaScript syntax error; the browser automation context also hides page globals. Those local failures did not establish endpoint failure or prove logout. After login, the collector used the authenticated page's own module/helper via a DOM bridge. Only sanitized results crossed that bridge; no token was read or transferred. One multi-request filter collector exceeded its result-collection deadline after requests were dispatched; its matching results were not retained or claimed. Individual bounded reads were subsequently used to retain explicit comparisons. The network reference includes these repeated read-only requests. No mutations or business-request replays occurred.

## Observed activity list contract

Both categories return an object with:

| Field | Observed type |
|---|---|
| `items` | array |
| `limit`, `count`, `offset`, `totalRecords` | number |
| `hasMore` | boolean |

`requestId` is a string and every ID in the two initial 50-row pages matched UUID syntax. Treat IDs as opaque strings rather than assuming the backend guarantees UUIDs universally.

Common observed row fields: string `requestId`, `requestDateTime`, `locationName`, `userName`, `requestName`, `httpMethod`, `url`; numeric `statusCode`, `executionTime`, `totalRecords`. STSG2 samples additionally had optional string `errorMessage` and `queryParameters`; BI samples had string `sourceIP`. The list did **not** contain actual request/response payloads in these samples. UI payload column identifiers are not evidence of inline payload bodies.

Observed timestamp pattern: `YYYY-MM-DDTHH:mm:ss.ffffffff` (eight fractional digits), no timezone suffix. UTC intent is separately **code-derived** from the portal, not proven by a server timezone comparison. Execution-time units remain unverified.

### Pagination

All requests used `limit=50`, the same UTC-intended date window and the indicated offset:

| Category | Offset | Returned count | `hasMore` | `totalRecords` |
|---|---:|---:|---|---:|
| STSG2 | 0 | 50 | true | 2752 |
| STSG2 | 50 | 50 | true | 2752 |
| STSG2 | 2750 | 2 | false | 2752 |
| STSG2 | 2752 | 0 | false | **0** |
| BI | 0 | 50 | true | 8190 |
| BI | 50 | 50 | true | 8190 |
| BI | 8150 | 40 | false | 8190 |
| BI | 8190 | 0 | false | **0** |

There was no ID overlap between offsets0 and50 in either category; both first pages were descending by timestamp. These observations do not establish stable ordering among equal timestamps or snapshot pagination. Later BI method/status-filter reads reported8192 records, so **totals changed during research**.

Implementation implication: respect `hasMore`, validate count/offset consistency and enforce traversal bounds; also stop on an empty page. Do not require an empty page to repeat the original total, or rely on that original total as a fixed snapshot boundary. The traversal was sampled, not an exhaustive download.

## Observed activity filters

For both categories, each of these single filters returned200, included the selected reference entry, and all returned rows matched the requested field:

- `httpMethod=POST`
- `statusCode=200`
- `locationName=<full selected value>`
- `requestDateTime=MM/DD/YYYY HH:mm:ss`

The request-date/time filter matched **the selected second**, not necessarily the exact fractional timestamp: BI returned50 rows of55 matching records, all within that second, with different fractions. STSG2 returned one matching row in its sample. This does not establish all alternative date formats or locale behavior.

A shortened location fragment also matched records. All sampled STSG2 results contained the fragment, and some did **not** start with it: this demonstrates substring rather than strict equality/prefix-only behavior for that tested STSG2 query. BI returned multiple full locations containing the shortened fragment; all happened to start with it, so that sample alone cannot distinguish prefix from substring matching for BI. Full-name filtering returning equal names is not proof of equality-only semantics.

An exact range with both `startDate` and `endDate` set to the selected row's full fractional timestamp returned200 and zero rows in both categories. **Do not infer exclusive boundaries from this alone**: precision normalization, zero-width range handling and parsing are unresolved. Inclusive/exclusive day boundaries, case sensitivity, wildcard behavior and timezone conversions remain unverified.

## Observed payload routes and download behavior

Verified both `request` and `response`, for both `stsg2` and `biapi`, with both `isDownload=false` and `isDownload=true`:

```text
GET /{company}/enterprise/v1/apiactivity/{category}/{request|response}/{requestId}?isDownload={false|true}
```

Responses are JSON wrappers with string `jsonPayload` and boolean `moreThanNRecords`. No selected response had Content-Disposition; the portal's file creation is client-side.

Four initial unflagged payloads were valid JSON. Their true-download `jsonPayload` strings exactly matched their previews:

| Category / payload | String length | Flag |
|---|---:|---|
| STSG2 request | 781 | false |
| STSG2 response | 3973 | false |
| BI request | 40 | false |
| BI response | 11865 | false |

### A real flagged BI response

A further bounded sample selected the highest-execution-time entry from the already captured first page, without scanning payloads exhaustively:

| Representation | String length | JSON parses | `moreThanNRecords` |
|---|---:|---|---|
| Preview (`false`) | 13964 | **no** | true |
| Download (`true`) | 80636 | **yes** | **true** |

The download was larger and different, but **the flag remained true**. Therefore:

- Do not require a flagged preview's `jsonPayload` to parse as JSON.
- Do not wrap/alter a truncated preview and represent it as a complete business response.
- Do not assume `moreThanNRecords` becomes false after download; expose the server flag and retrieval mode separately.
- The tested download is syntactically complete JSON and larger than the preview. This does **not** prove equality to the original business response, absence of redaction, complete retained records or universal backend size limits.

More/Less is still **code-derived** as a local panel toggle; the separate Download action controls retrieval of the larger representation. No business request shown in a log was replayed.

## Observed account schemas and exact scope values

Lists for `type=STS` and `type=BI` are bare arrays (12 and13 records respectively in these reads). Both feature endpoints return boolean `simphonyEnabled`, `ctapiEnabled`, `cncapiEnabled`, `biApiEnabled`. Exact values are not needed to establish the field shapes.

Lists use string `userId`, `username`, `clientId`, `type`; boolean `isUserDisabled`, `creationStatus`; numeric `activeTokens`, `authZRole`; optional string `lastSignIn`. STS lists have string `clientScope`. BI lists additionally contain location/scopes fields; observed `orgLevelId` is numeric. Detailed field summaries are in the JSON reference.

One detail GET per type confirmed numeric BI `locationIdList` elements, string `locationRefList` elements and string `clientScopes` elements. Both samples had empty `redirectURLs`; this does not establish nonempty item types by observation. The BI detail sample also included `islocationLevel` with that exact casing. Fields vary by type and authorization mode—do not require every sample-specific property universally.

### STS client scope

Observed response:

```json
{"string":["BOTH","LOCAL","CLOUD"]}
```

These are exact wire values for this host. They are separate from all/selected location authorization. All/selected request-field mapping remains code-derived in the handoff; no change was submitted.

### BI permissions

Metadata group and child IDs are **strings**:

| Group | ID |
|---|---|
| `biapi.totalsAndDefinitions` | `7000` |
| `biapi.definitionsOnly` | `7001` |

| Totals And Definitions child | Scope ID |
|---|---|
| `biapi.salesAndOperations` | `7002` |
| `biapi.kitchenPerformance` | `7003` |
| `biapi.cashManagement` | `7004` |
| `biapi.employeePerformance` | `7005` |
| `biapi.laborGeneral` | `7006` |
| `biapi.fiscal` | `7007` |
| `biapi.extensibility` | `7008` |
| `biapi.employeeTCDandPayRates` | `7033` |

| Definitions Only child | Scope ID |
|---|---|
| `biapi.pointOfSaleDefinitions` | `7009` |
| `biapi.personalIdentifiableInformation` | `7010` |

The earlier code-derived transformation therefore means that selecting `7002`, for example, causes the portal to submit `clientScopes:["7002","7009","7010"]`. **No such submission was performed.** Fetch metadata instead of assuming every tenant/version has the same choices. Group IDs choose the UI mode; child IDs populate the scope array.

## Remaining gaps / stop conditions

- **CLI bearer alone:** untested. The implementation agent must use its own saved ID token in its own session, without cookies. Browser success is not proof of cookie-free compatibility. No token was transferred.
- **Create contract:** method/body construction and validation remain code-derived. Backend success/error schemas, automatic email/credential provisioning, idempotency and uncertain-create reconciliation remain unverified. Do not submit create/edit/delete/retry/send-details to fill these gaps without authorization.
- **Account completeness/paging:** current UI fetches arrays and paginates/searches names locally. These reads do not prove absence of undocumented server caps or alternate paging parameters.
- **Time/filter semantics:** fractional boundary handling, timezone conversions, case/wildcard behavior and stable pagination remain unresolved as described above.
- **Payload completeness:** one real truncation/download comparison is now observed, but original business-response equality and backend retention/size/redaction guarantees remain unverified.

This reference is sufficient to implement conservative response parsing, observed enums and bounded read commands with synthetic tests, while retaining explicit uncertainty where the evidence stops.
