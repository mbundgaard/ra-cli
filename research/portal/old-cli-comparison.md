# Existing RA CLI versus the observed portal APIs

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from an earlier working folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> "The CLI" in this document is the earlier C# RA CLI, not RaCli. RaCli now covers both sides compared here: subjects (iQuery) and portal reports.

## Scope

Static source review of the earlier C# RA CLI, compared with the browser observations documented here. The CLI was not executed, saved sessions were not opened, credentials were not read, and cross-API token compatibility was not tested. No CLI source was modified.

## Main conclusion

The CLI and portal use the same identity-provider family but different application flows and data APIs. The CLI constructs metadata-driven iQuery queries; the portal executes predefined report sections and provides additional administrative/transaction-diagnostic screens. They are complementary rather than interchangeable clients.

## Authentication comparison

| Aspect | Existing CLI (source) | Portal (observed traffic) |
| --- | --- | --- |
| Identity provider | `/oidc-provider/v1/oauth2/...` | Same endpoint family on the MTE5 IDM host |
| Flow | Authorization code, S256 PKCE | Authorization code; PKCE not established in observed flow |
| Redirect | `iquery://login` | `/enterprise/v1/oauth/callback` on portal host |
| Scope | `openid` | `openid` |
| Code exchange | CLI directly POSTs `/oauth2/token` with verifier | Not observed in browser; likely server-side |
| Token chosen | Explicitly selects response `id_token` | Bearer header observed; token type not decoded |
| API session | Bearer only in inspected query clients; `UseCookies=false` | Bearer, cookies, and `clientsessionid` present |
| Refresh | Direct `/oauth2/token`, `grant_type=refresh_token` | GET `/{org}/enterprise/v1/oauth/renewtoken` observed |
| Persistence | Serializes session, token, refresh token to `ra.json` beside executable | Browser-managed state; exact token storage unverified |

`AuthService.cs` discovers IDM through the environment registry, then `/query-service/v1/info/opURL`, then hostname fallback. Its browser authorization URL includes state and PKCE. `BrowserAuthService.cs` uses WebView2 and checks returned state before accepting the custom-scheme callback.

A separate direct-credential login path also exists: it POSTs to `/oauth2/signin` with authorization context in a manually constructed Cookie header and exchanges the returned code. This is different from the browser-mediated path.

`SessionHelper.cs` refreshes proactively when the locally stored expiry is within one minute and reacts to HTTP 401 by attempting refresh and retry. The code is not a guarantee of current live authentication behavior.

Important: the CLI stores `id_token` as its bearer token, not `access_token`. Do not generalize that behavior to arbitrary OAuth APIs or assume the portal accepts it. The iQuery client ID/callback registration differs from the portal flow, and compatibility across API families remains untested.

## API comparison

| Capability | CLI/iQuery | Portal |
| --- | --- | --- |
| Metadata | GET `/query-service/v1/metadata` | GET `/{org}/reports/v1/reports/{idOrName}` and per-report filters |
| Location list | GET `/query-service/v1/locations` | Multiple enterprise/configuration hierarchy APIs; report location selection |
| User context | GET `/query-service/v1/user/info` | Enterprise People/permissions APIs |
| Execute data query | POST `/query-service/v1/reports/execute` | POST `/{org}/reports/v1/reports/generate/{reportId}/{sectionId}` |
| Saved reports | GET/POST `/query-service/v1/reports`; GET/DELETE `/reports/{id}` | Predefined report/group IDs such as 50, 125, 118 |
| Check search | Metadata-driven transactional subjects | POST `/{org}/reports/v1/checkSearch/11130` |
| Journal/receipt | No dedicated journal/receipt retrieval found in inspected Query clients | Named journal/receipt reports with internal check selection |
| People, API Activity, API Accounts | Not present in inspected query clients | Enterprise and configuration endpoint families |

The CLI's requests do not include `/{org}` in the URL; organization context comes from the authenticated request rather than an explicit organization route in those clients. The server's exact tenancy enforcement is not visible in source.

## Query bodies are fundamentally different

The CLI models this schema:

```json
{
  "subjectName": "<metadata subject>",
  "columns": [
    {"name": "<column>", "index": 0, "aggregate": "<optional aggregate>"}
  ],
  "orders": [],
  "filters": [
    {"index": 0, "filters": ["<typed filter objects>"]}
  ]
}
```

This is schematic, not an executable example. The model supports `dateRangeFilter`, `stringFilter`, `longFilter`, and `fpRangeFilter`. Null properties are omitted. The client expects a JSON array of row arrays; it assigns column names from the request. HTTP 204 becomes an empty result set. Query timeout is ten minutes.

The portal report 50 instead supplies dates, locations, revenue centers, and day parts to a predefined report. It does not send selected columns/aggregates in the observed generation request. Each section has a separate endpoint. Portal journal requests use `additionalParams` with `guestcheckid`, `locid`, and `busdate`.

Therefore the CLI is better suited to composing custom tabular extracts, while portal report endpoints may provide existing report-specific calculations and journal/receipt representations. Equivalent calculations and underlying data sources have not been verified.

## Report IDs are not established as a shared namespace

`ReportClient.cs` manages saved iQuery query definitions with a title/description and query body. Execution still uses `/query-service/v1/reports/execute`.

Portal `50` is Tender Media in the predefined portal report system. Do not assume `ra report run 50` means Tender Media; a matching number could refer to a completely different saved iQuery query. No relationship between these namespaces has been established.

## Locations and transactional filters

`MetadataClient.cs` models locations as numeric `id` plus `name`. The query command resolves `--location` by case-insensitive name, then constructs a `longFilter` on `locName` carrying the numeric ID. Another query-construction path in Program.cs uses a string filter on `locNum`.

Portal observations distinguish business location reference `101` from reporting location ID `5001` and hierarchy selection value `3001`. It is plausible that iQuery location IDs overlap reporting IDs, but this has not been checked against live location metadata. Keep all identifier domains explicit.

`TransactionalFilters.cs` encodes known iQuery constraints:

- Guest Checks and Tax Guest Checks add a closed-business-date range plus `opnQtrHr` and `clsdQtrHr` ranges 1–96.
- Line-level transactional subjects add `qtrHr` 1–96.
- Tax Guest Checks uses primary date column `opnBusDate`.
- The ad-hoc query command requires a location for transactional subjects.

Code comments associate missing constraints with `RESOURCE_FETCH_FAILED` or `INVALID_REQUEST`. These are prior implementation findings, not newly reproduced failures.

The portal hides these iQuery-style constraints from the observed report request body. That does not establish that its backend invokes iQuery internally. In particular, the CLI's open/closed date constraints may yield a different population from a portal report; reconcile date semantics before comparing totals.

## Reuse recommendation

Retain the iQuery client for flexible analytics. Add a separate portal-report adapter only if authentication compatibility and support requirements are established. Avoid mixing report IDs or payload models.

Potential shared pieces: environment discovery, session abstractions (after compatibility validation), location mapping, output formatting, bounded retry handling, and common CLI UX. Separate pieces: request/response models, report-ID namespaces, required filters, cookies/session context, and privilege-sensitive administration APIs.

A practical next step is to compare a single location/date's tender or closed-check data through both APIs, using existing authorized login flows and sanitized outputs. Verify row grain, business dates, canceled checks, tips, and inclusive taxes before claiming equivalence.

## Security observations from source

- `Session.Save()` writes token and refresh token as plaintext JSON beside the executable. Prefer OS-protected credential storage and restrictive file permissions for production.
- Some failure paths include raw HTTP response bodies in exceptions. Redact sensitive fields before logging authentication/API failures.
- No session file or credential store was inspected during this comparison.

## Source references

All relative to the root of the earlier C# RA CLI's source:

- `Auth/AuthService.cs`: discovery, authorize URL, direct login, code exchange, refresh.
- `Auth/BrowserAuthService.cs`: WebView2 flow and callback/state validation.
- `Auth/Session.cs`: persistence and expiry checks.
- `Cli/SessionHelper.cs`: refresh/retry behavior.
- `Query/MetadataClient.cs`: metadata and locations.
- `Query/QueryClient.cs`: query payload models, execution, tabular results.
- `Query/ReportClient.cs`: saved iQuery definitions.
- `Query/TransactionalFilters.cs`: transactional constraints.
- `Program.cs`: location resolution and query construction, especially around lines 1008–1069.
