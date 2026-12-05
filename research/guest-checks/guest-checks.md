# Guest checks, journals, and receipts

> Portal investigation of 27 October 2026 on one company in MTE5, brought in from the earlier RA-Test folder. Company, location, person and check identifiers are replaced by stand-ins. It records what a browser session showed, not a contract; see the [research index](../README.md).
>
> The numbers in the examples are invented. Which kind of ID goes where, and whether it is sent as text or as a number, is as observed.

## Investigation example

The user initially requested one location (business location number `101`), today's date, check `54321`. The later successful user search was check `12345`, business dates 26–27 October 2026.

Observed identifiers:

| Meaning | Value |
| --- | --- |
| Business location number | `101` |
| Internal location ID | `5001` |
| Displayed check number | `12345` |
| Internal guest-check ID | `900000001` |
| Check business date | `2026-10-27` |

The initial automated form entry did not successfully establish the intended date range: a validation error disabled Search. The successful payload below came from the subsequent user search, not a claim that the initial automation succeeded.

## Search

```http
POST /{org}/reports/v1/checkSearch/11130
```

Selected successful request body (performance metadata omitted):

```json
{
  "searchLocationId": "5001",
  "startBusinessDate": "2026-10-26",
  "endBusinessDate": "2026-10-27",
  "checkNumberOperator": "=",
  "checkNumber": "12345"
}
```

Earlier captured searches used `54321`, and one used the operator `<`. The UI offers Below, Equal, and Above; the operator must be checked rather than assumed.

The successful result displayed check 12345 with its opening time, total and number of items.

## Check detail

Clicking the result loaded:

```http
GET /{org}/reports/v1/reports/CheckDetail_RPTGRP
GET /{org}/reports/v1/reports/filters/checksearch/119
POST /{org}/reports/v1/reports/generate/119/11432
POST /{org}/reports/v1/reports/generate/119/11431
POST /{org}/reports/v1/reports/generate/119/11429
POST /{org}/reports/v1/reports/generate/119/11433
POST /{org}/reports/v1/reports/generate/119/11430
```

The UI showed check metadata, transaction lines, totals, taxes, and links to View Journal and View Check.

## View Journal

```http
GET /{org}/reports/v1/reports/CheckJournalReport_RPTGRP
GET /{org}/reports/v1/reports/filters/checksearch/118
POST /{org}/reports/v1/reports/generate/118/11435
POST /{org}/reports/v1/reports/generate/118/11434
```

Both journal section requests used:

```json
{
  "additionalParams": {
    "busdate": "2026-10-27 00:00:00.0",
    "locid": "5001",
    "guestcheckid": "900000001"
  }
}
```

`performanceMetricParams` was also present. Both requests returned 200. The journal response structures and individual section meanings have not been analyzed.

## View Check

This is a separate receipt report:

```http
GET /{org}/reports/v1/reports/CheckCustomerView_RPTGRP
GET /{org}/reports/v1/reports/filters/checksearch/117
POST /{org}/reports/v1/reports/generate/117/11428
```

It used the same `additionalParams` selection. The UI rendered a receipt with item lines, payment, totals, and close time. Receipt contents are intentionally not copied here because they may contain sensitive business or embedded credential-like information.

## Key conclusion

Searching uses a displayed check number and location/date filters. Drilling into detail, journal, or receipt uses the internal guest-check ID plus internal location ID and business date. These IDs are not interchangeable with display numbers.
