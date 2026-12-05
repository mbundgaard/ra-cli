# Administration — API Activity

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> Continued on 17 November in [handoff.md](handoff.md).
>
> Kept as the first record. The area is now the noun `api-activity`; `docs/API-ACTIVITY-NOTES.md` holds what RaCli itself verified (the date form, the bounds, the page size, the payload routes). Where the two differ, the notes are right.

## Observed screen

The user opened Administration → API Activity → Simphony Gen2 Transaction API.

The screen showed 2,744 records for 27 October 2026 at the observed refresh, with UTC timestamps and columns for request name, method, request/response payload links, location reference, and account name.

Examples of logged transaction operations:

```text
POST checks
GET checks/{transaction-check-id}
POST checks/{transaction-check-id}/round
```

Online-ordering and pay-at-table integration accounts appeared in the list. These records concern transaction API traffic, not the report-generation calls explored elsewhere.

## API Activity UI endpoints

```http
GET /{org}/enterprise/v1/apiactivity
GET /{org}/enterprise/v1/apiactivity/stsg2/columns
GET /{org}/enterprise/v1/apiactivity/stsg2
```

The activity listing used query parameters:

```text
startDate
endDate
limit
offset
```

This indicates server-side date filtering and pagination. Exact date serialization, bounds, and maximum page size remain unverified.

## Stored request and response payloads

The user selected payload links, producing:

```http
GET /{org}/enterprise/v1/apiactivity/stsg2/request/{payload-id}?isDownload=...
GET /{org}/enterprise/v1/apiactivity/stsg2/response/{payload-id}?isDownload=...
```

Both returned 200. The Response panel was observed open.

The two observed payload IDs differed. Whether they represented the same transaction was not established; different IDs alone do not prove either a match or a mismatch.

These GETs retrieve stored payloads. They do not execute the original `POST checks` or other logged operation. No transaction payload was replayed.

## Security and interpretation

Payloads can contain customer, payment, or other sensitive information. Do not commit full payloads or authentication material. This documentation records endpoint shapes only.

The activity screen does not by itself establish the public transaction API base URL, authentication contract, or available permissions. It also does not prove that the logged transaction API offers the same historical data as Reporting and Analytics.
