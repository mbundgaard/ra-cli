# Administration — API Accounts

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> Continued on 17 November in [handoff.md](handoff.md).
>
> Kept as the first record. Reading is now the noun `api-accounts`; `docs/API-ACCOUNTS-NOTES.md` holds what RaCli itself verified: the ID token alone is accepted, a third type (`CNC`) exists and its feature request answered, and every list, account and option request with its fields. Where the two differ, the notes are right. Creating and changing accounts is still not built.

The user opened System → API Accounts and listed accounts. The page displayed columns Account Name, Type, Status, and Active Tokens.

## Observed requests

| Method | Path | Status |
| --- | --- | --- |
| GET | `/{org}/enterprise/v1/apiaccounts/getAvailableFeatures` | 200 |
| GET | `/{org}/enterprise/v1/biapiaccounts/getAvailableFeatures` | 200 |
| GET | `/{org}/enterprise/v1/cncapiaccounts/getAvailableFeatures` | 403 |
| GET | `/{org}/enterprise/v1/apiaccounts/getAllLocationsAndHierarchies?type=...` | 200 |
| GET | `/{org}/enterprise/v1/apiaccounts?type=...` | 200 |
| GET | `/{org}/enterprise/v1/biapiaccounts/clientScope?type=...` | 200 |
| GET | `/{org}/enterprise/v1/apiaccounts/{account-id}?type=...` | 500 |

The account list succeeded. A subsequent account-detail request failed with HTTP 500. The cause has not been inspected. A 403 on the CNC feature request means that request was refused; it does not establish whether the cause is permissions, entitlement, or another policy.

## A second account: detail succeeded

After the user opened another STS account, a different account-detail request succeeded:

```http
GET /{org}/enterprise/v1/apiaccounts/{account-id}?type=...
GET /{org}/enterprise/v1/apiaccounts/clientScope?type=...
```

Both returned HTTP 200. This is distinct from the earlier account-detail request that returned 500. The response body, account configuration, and scope values have not been inspected; credentials were not read.

## Implications

The portal has explicit API-account administration and separate `apiaccounts`, `biapiaccounts`, and `cncapiaccounts` route families. The BI-named routes and client-scope endpoint are useful leads for investigating supported reporting integration accounts, but their names alone do not prove access to the portal report endpoints.

Account types, scopes, credential issuance, token lifecycle, and external API compatibility remain unverified. The Active Tokens column does not imply token values were inspected.

No account was created, edited, deleted, or issued a token by the assistant. No account credentials or token values are documented.
