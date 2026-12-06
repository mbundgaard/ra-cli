# API activity

Oracle keeps a log of the calls made to the customer's Simphony APIs: the Transaction
Services API that integrations order and pay through, the Business Intelligence API and
others. For each call it records when it was made, which operation, the HTTP method and
status, how long it took, the location, the account, and the request and response that
were sent. In the portal this is Administration, API Activity.

`ra api-activity` reads that log. Use it to troubleshoot an integration: find the calls
in a time window, narrow them down, and read what one call sent and what it got back.
This guide is written for an agent using the `ra` command. How it works inside is in
API-ACTIVITY-NOTES.md in the source repository.

The commands below were run against a live system on one
company, and `apis` and `list` on a second company in another environment. What could
not be checked is listed under "What is not known".

Everything here only reads. Nothing in the log can be changed, and reading a stored
request does not send it again.

## The steps

```sh
ra api-activity apis                                        # 1. the APIs Oracle keeps a log for
ra api-activity list --api <api> --from <t> --to <t>        # 2. the calls in a window, newest first
ra api-activity response <requestId> --api <api> --out f    # 3. what one call got back
ra api-activity request <requestId> --api <api> --out f     #    what it sent
```

The commands run against the active company and need a saved login: see
`ra docs company` and `ra docs auth`. According to Oracle's guide, the login's role
also needs the API Activity privilege (see "What Oracle's guide adds"). Each command first reads Oracle's list of APIs to
check `--api`, then sends its own request, one at a time and without retries.

## Which API

```sh
ra api-activity apis
```

```json
{ "count": 3,
  "apis": [
    { "apiAccountId": "biapi", "apiAccountName": "BIAPI", "apiAccountDescription": "Description BIAPI", "isDebugEnabled": true },
    { "apiAccountId": "cncapi", "apiAccountName": "CNCAPI", "apiAccountDescription": "Description CNCAPI", "isDebugEnabled": true },
    { "apiAccountId": "stsg2", "apiAccountName": "STSG2", "apiAccountDescription": "Description STSAPI", "isDebugEnabled": true }
  ] }
```

`--api` takes an `apiAccountId`. It is required on every other command; there is no
default. The list is Oracle's, is read each time, and **differs between companies**: one
company had the three above, another had `stsg2` alone. Run `apis` on the company you
are working with rather than assume. These three have been seen:

| `--api` | The log of |
| --- | --- |
| `stsg2` | Simphony Transaction Services, generation 2: what ordering and payment integrations call. Operations such as `checks` and `checks/calculator`. |
| `biapi` | The Business Intelligence API. Operations such as `getGuestChecks` and `getMenuItemDimensions`. |
| `cncapi` | A third API. Operations such as `setup/getLanguages` and `employees/getAssignedModules`; its calls carry no location. |

A value Oracle does not list is refused before anything is read, and the error names
the values it does list. Upper and lower case are treated alike.

## Time is UTC

Every time you give and every time printed is **UTC**: the window, `--at`, and each
call's `requestDateTime`. The log knows nothing of the customer's time zone or business
date. Convert before you ask: a call a guest made at 19:30 in Copenhagen in winter is
logged at 18:30.

The window is required and no date is assumed. Give it in one of two ways:

```sh
--from 2026-01-31T18:25 --to 2026-01-31T18:35      # a date and time, to the minute or the second
--date 2026-01-31                                  # a whole day
--date 2026-01-30..2026-01-31                      # whole days, both included
```

- `--from` and `--to` are written `yyyy-MM-ddTHH:mm` or `yyyy-MM-ddTHH:mm:ss`. Calls from
  the `--from` instant on are included. `--to` is an instant too: a call logged later in
  that same second is left out. To be sure of a call at 18:35:00, end at 18:35:01.
- `--date` covers whole days: from 00:00:00 on the first day up to 00:00:00 on the day
  after the last. The output shows the window that was sent.

**Oracle shows seven days:** today (UTC) and the six days before it. A window that
starts earlier is refused by Oracle with HTTP 400 and the code `VALIDATION_ERRORS`; its
message does not say why. Older calls cannot be read.

**Keep the window short on a busy API.** What counts is how many calls the window
holds, not how long it is. An API that integrations poll can log thousands of calls a
minute. On one such log, two minutes (a few thousand calls) took under a second, six
hours (about 650,000 calls) a few seconds, and a whole day did not come back within a
minute. On a quiet company a whole day held a handful of calls and was answered.

So start from the time the user gives you, with a few minutes around it, and widen only
if nothing is found. A short window is also what finds a call: a `totalRecords` in the
hundreds of thousands cannot be paged through. If the command ends with exit code 10 and
"did not deliver the list", narrow the window; raising `--timeout` (at most 300 seconds)
is the second choice.

## Listing calls

```sh
ra api-activity list --api stsg2 --from 2026-01-31T18:25 --to 2026-01-31T18:35 --status 400
```

```json
{
  "api": "stsg2",
  "window": { "from": "2026-01-31T18:25:00", "to": "2026-01-31T18:35:00", "timeZone": "UTC" },
  "filters": { "statusCode": "400" },
  "limit": 50, "offset": 0, "count": 1, "totalRecords": 1, "hasMore": false, "nextOffset": null,
  "calls": [
    { "requestId": "11111111-1111-4111-8111-111111111111", "requestDateTime": "2026-01-31T18:31:07.12345678", "requestName": "Synthetic operation", "httpMethod": "POST", "statusCode": 400, "errorMessage": "Synthetic failure", "executionTime": 587, "locationName": "101", "userName": "Synthetic_Account", "url": "https://example.invalid/api/v1/synthetic" }
  ]
}
```

One call per line, newest first. The fields carry Oracle's names:

| Field | What it is |
| --- | --- |
| `requestId` | The call's ID in the log. `request` and `response` take it. |
| `requestDateTime` | When the call was logged, in UTC, with fractions of a second. |
| `requestName` | The operation that was called, such as `checks` or `getGuestChecks`. |
| `httpMethod`, `statusCode` | The call's HTTP method, and the status it was answered with. |
| `errorMessage` | Oracle's error text. Present on failed calls only. |
| `executionTime` | How long the call took. The figures read as milliseconds; Oracle does not say. |
| `locationName` | The location the call concerned, in a different form per API: for `biapi` the location's name, for `stsg2` the customer's own location reference, which is neither the name nor the ID the other nouns take. `cncapi` calls have none. See "Locations" below. |
| `userName` | The API account that made the call. On `cncapi` it is an ID, not a name. |
| `sourceIP` | The address the call came from. Seen on `biapi` only. |
| `url` | The address that was called. |
| `queryParameters` | The call's query string. Seen on `stsg2` only. |

A field Oracle did not send for a call is absent from that call. The list never holds a
payload: read one with `request` or `response`.

### Filters

All filters given must match. These four are all there are; no other field can be
filtered on.

| Option | Matches | Example |
| --- | --- | --- |
| `--method <method>` | The call's HTTP method. Upper and lower case are treated alike. | `--method POST` |
| `--status <code>` | The status code the call was answered with: one code, three digits. Not a range. | `--status 400` |
| `--location <text>` | Calls whose `locationName` **contains** the text, anywhere in it. Upper and lower case are treated alike. | `--location harbour` |
| `--at <time>` | Calls logged in that one second, whatever the fraction. Written `yyyy-MM-ddTHH:mm:ss`, in UTC. | `--at 2026-01-31T18:31:07` |

- Because `--location` matches a part, `--location 10` also finds locations 101 and 210.
  Check `locationName` in the result. For `stsg2` give the location reference, for
  `biapi` a part of its name: see "Locations" below.
- A location's ID, as `ra reports`, `ra subjects` and `ra checks` take it, does not work
  here: no log holds it.
- To find failed calls, ask for the status codes one at a time (`--status 400`, then
  401, 403, 404, 500); there is no "all errors" filter.
- `--at` narrows inside the window; the window is still required and must contain that
  second.

### Locations

`locationName` does not hold the same thing in every log:

| `--api` | `locationName` holds |
| --- | --- |
| `biapi` | The location's name: the same name `ra reports options`, `ra subjects lookup locations` and `ra checks options` list for it. |
| `stsg2` | The location reference: a short code the customer sets for each property in Simphony's configuration. It is not the location's name, not the ID the other nouns take, and not the location number (`locNum` in subjects). |
| `cncapi` | Nothing. Its calls carry no location. |

**To translate a location reference, use `ra api-accounts sts options`.** The list of
locations an API account can be limited to holds every location with its name and its
location reference together, as `locationName` and `locRef`:

```sh
ra api-accounts sts options                    # every location: id, locationName, locRef
ra api-accounts sts options --name harbour     # only the locations with "harbour" in the name
```

So a reference from the `stsg2` log is found there under `locRef`, with the location's
name beside it; and a name the user gives leads to the reference to put in
`--location`. On a company that has no Transaction Services accounts, use
`ra api-accounts bi options`: its list holds the same locations. See
`ra docs api-accounts`.

The `id` in that list belongs to API accounts only. It is not the location ID that
`ra reports`, `ra subjects` and `ra checks` take. To get from a reference to that ID,
take the name from the list above and find the name in `ra checks options` or
`ra subjects lookup locations`. On the one company where the lists were compared, all
183 locations had the same name in both, each name once.

The reference itself is kept in Simphony's configuration. Oracle's Configuration and
Content API has it too, as `locRef` in the location hierarchy, and the sibling tool for
that API lists the hierarchy with `cc hierarchy list`: the other place to look it up.

**Do not take a location reference for a location number**, even when it looks like
one. Many customers set the reference equal to the location number, and on one company
nearly every reference in the log was also a `locNum`. That is the customer's choice,
not a rule: where a customer has set them differently, a reference that matches some
location number points at the wrong location. Do not translate a reference through
`locNum`.

### Paging

One command reads one page. Nothing fetches all pages for you.

```sh
ra api-activity list --api stsg2 --from 2026-01-31T18:25 --to 2026-01-31T18:35              # calls 1-50
ra api-activity list --api stsg2 --from 2026-01-31T18:25 --to 2026-01-31T18:35 --offset 50  # calls 51-100
```

| Field | What it is |
| --- | --- |
| `count` | The calls on this page. |
| `totalRecords` | Oracle's count of the calls that match the window and filters. |
| `hasMore` | Whether there are calls after this page. |
| `nextOffset` | The `--offset` that gives the next page; `null` on the last page. |

`--limit` sets the page size, from 1 to 500; the default is 50, the portal's own. A page
of 500 is about 170 KB of output, so prefer a narrower window or a filter to a bigger
page.

- A window that reaches the present keeps growing: `totalRecords` rises and the pages
  shift between two commands. For steady pages, end the window a few minutes in the past.
- A call is not in the log the moment it is made. The newest calls seen were half a
  minute to a minute and a half old, so allow a couple of minutes before looking for a
  call that was just made.
- Past the last call, Oracle answers no calls and a `totalRecords` of 0. The output then
  carries a `note`; that 0 is not the number of calls in the window.

## Reading what a call sent and got back

```sh
ra api-activity response 11111111-1111-4111-8111-111111111111 --api stsg2 --out response.json
ra api-activity request  11111111-1111-4111-8111-111111111111 --api stsg2 --out request.json
```

`response` reads what the call was answered with, `request` what it sent. Both take the
`requestId` from `list` and the same `--api` the list was run with.

**A payload can hold tokens, card data and guest data.** Save it with `--out` and read
from the file only what the task needs. Without `--out` the whole payload is printed
into your context. Never send a logged request again: it is a record of something that
already happened, and sending it could order or pay a second time.

With `--out` the payload is written to the file exactly as Oracle sent it, and the
output is a receipt:

```json
{
  "api": "stsg2", "requestId": "11111111-1111-4111-8111-111111111111", "payloadOf": "response",
  "form": "preview", "moreThanNRecords": false, "truncated": false, "stored": true, "json": true, "characters": 342,
  "file": "C:\\work\\response.json", "bytes": 342
}
```

An existing file is not replaced unless `--force` is given; that is checked before
anything is read. Without `--out` the same fields are printed with the payload itself
under `payload`: JSON exactly as Oracle stored it, anything else as a string. Nothing is
saved or kept anywhere else.

| Field | What it is |
| --- | --- |
| `payloadOf` | `request` or `response`. |
| `form` | `preview` or `download`: which of Oracle's two forms was read. See below. |
| `moreThanNRecords` | Oracle's mark on the form that was read. |
| `truncated` | `true` when what was read is a preview that Oracle cut off. |
| `stored` | `false` when Oracle has no payload for this ID. See below. |
| `json` | Whether the payload is valid JSON. |
| `characters` | The payload's length. |
| `file`, `bytes` | With `--out`: where it was saved and the file's size. |

### Long payloads: preview and download

Oracle offers a stored payload in two forms. The **preview** is what the portal shows
when a payload is opened. A long payload is cut off in the preview, and Oracle marks it
with `moreThanNRecords: true`. The **download** is what the portal's Download button
saves.

`request` and `response` read the preview and, if Oracle marked it, read the download
instead. That costs one more request and gives you the long payload: `form` is then
`download`. A response of several million characters was read this way; its preview
was the first 14,000 or so of them. `moreThanNRecords` stays `true` on a download; it
says the payload is long, not that the download is cut.

`--preview` stops at the preview:

```sh
ra api-activity response <requestId> --api biapi --preview
```

When the preview was cut off, the output says `"truncated": true` and carries a `note`.
**A truncated payload is the beginning of the payload, not the payload.** It normally
ends in the middle of a value and is not valid JSON (`"json": false`). Do not parse it,
count in it or present it as what the call returned. Use `--preview` only to glance at
the start of something big.

### When nothing is stored

For some IDs Oracle answers the text `There is no information to display` in place of a
payload. The output then says `"stored": false` with a `note`, and with `--out` no file
is written. It happens in two cases that Oracle does not tell apart:

- **The call had no body.** The request of a GET is the usual case.
- **Oracle does not know the ID under that API.** Check that the `requestId` is copied
  whole and that `--api` is the one the list was run with.

For an ID it does not know, Oracle was also seen to answer HTTP 500 with the code
`UNEXPECTED_SERVER_ERROR` (on `request`). That too means: check the ID and `--api`.

### Failed calls

A call that failed (status 400 and up) is read the same way. `list` shows its
`errorMessage`; `response` gives the full answer the caller got, which usually says what
was wrong; `request` gives what the caller sent.

```sh
ra api-activity list --api stsg2 --from 2026-01-31T18:25 --to 2026-01-31T18:35 --status 400
ra api-activity response <requestId> --api stsg2 --out failed-response.json
ra api-activity request <requestId> --api stsg2 --out failed-request.json
```

## Finding one call

Start with what the user knows and narrow:

1. **When.** Convert the time to UTC and take a few minutes around it:
   `--from 2026-01-31T18:25 --to 2026-01-31T18:35`.
2. **Where.** Add `--location` with the location reference (`stsg2`) or part of the
   location's name (`biapi`). The reference is the customer's own code:
   `ra api-accounts sts options` gives it for a name; see "Locations".
3. **What kind.** Add `--method POST` to leave out the polling GETs, or `--status 400`
   for a failure.
4. Look at `totalRecords`. If it is still large, narrow the window further rather than
   paging through it; `--at` takes one exact second.
5. Read the `response` of the call you found, then the `request` if needed.

## When something goes wrong

`ra` prints Oracle's own answer unchanged on stdout when Oracle refuses a request, adds a
line on stderr saying what it means where that is known, and ends with exit code 11 (or
9 when Oracle no longer accepts the login: see `ra docs auth`).

| What you see | What it means |
| --- | --- |
| Exit 6, "keeps no API log named ..." | `--api` is not one of Oracle's; the error lists them. |
| Exit 6, other | The command line is wrong; the message says what. Nothing was sent. |
| HTTP 400, `VALIDATION_ERRORS`, on `list` | The window starts before 00:00 UTC six days before today. |
| Exit 10, "did not deliver the list" | No answer within `--timeout`, or no connection. If the connection is fine, the window holds too many calls: narrow it. |
| HTTP 500, `UNEXPECTED_SERVER_ERROR`, on `request` | Oracle does not know that `requestId` under that `--api`. |
| `"stored": false` | No payload: a call without a body, or an unknown `requestId`. |
| Exit 11, "unexpected shape" | Oracle answered something this version cannot read. Nothing of it is printed. |
| HTTP 401 or 403 on `apis` or the first request of a command, while other nouns work | Not seen. Per Oracle's guide, most likely the login's role lacks the API Activity privilege; an administrator gives it in the portal. |

`--dry-run` shows the requests a command would send without sending anything. `--quiet`
leaves out the `HTTP <status>` lines on stderr. `--timeout` is in seconds, 30 by default.

## What Oracle's guide adds

Oracle's documentation describes the portal's API Activity page. These points come from
that documentation, not from running `ra`; each names its page under
`https://docs.oracle.com/en/industries/food-beverage/back-office/20.1/`.

- **The privilege** (`rause/t_viewing_API_activity.htm`). Viewing API activity and its
  payloads needs the API Activity privilege, which also covers making data available to
  Oracle. A login without it was never tried. Expect Oracle to refuse: `ra` prints the
  answer unchanged and ends with exit code 11, or 9 for HTTP 401. Only an administrator
  can grant the privilege, in the portal; `ra` cannot.
- **Oracle Access, and `isDebugEnabled`** (same page). The page can make an API's data
  available to Oracle "for monitoring and diagnostics" until a chosen date and time.
  `isDebugEnabled` in `ra api-activity apis` is very likely whether that is switched on.
  `ra` only shows the flag; it neither switches it nor needs it.
- **Seven days** (same page). The page shows the past seven days of calls, which agrees
  with what Oracle answers `ra`. The guide does not say whether Oracle keeps calls
  longer than it shows them.
- **`applicationName`** (`eborn/c_featuresandupdates_rna_20.1.10.htm`). Since release
  20.1.10 a call to the Business Intelligence API may carry an optional
  `applicationName`, set by the integration so that integrations calling the same
  operation can be told apart, and it shows in the stored request. To tell integrations
  apart on the `biapi` log, read a call's `request` and look for `applicationName`. Many
  integrations will not set it; `ra` has not looked.
- **Versions** (`eborn/c_featuresandupdates_rna_20.1.14.htm`). The API activity page
  arrived in release 20.1.14, for Simphony Transaction Services Gen2, on environments
  with Simphony 19.5.3 or later. The guides do not date the `biapi` log, and do not
  mention `cncapi`. An older environment may have no log for an API: `ra api-activity
  apis` says what this company has.

The guide says nothing about the time zone, the filters, paging or the unit of
`executionTime`.

## What is not possible

- **Calls older than seven days.** Oracle does not answer for them.
- **Other filters.** Only method, status, location and the exact second. Not the
  operation, the account, the address, the URL, a text in a payload, or a range of
  status codes. Narrow the window and read the list instead.
- **Filtering a log by a location's ID or, for `stsg2`, by its name.** The log holds
  neither. Translate first: see "Locations".
- **Searching inside payloads.** A payload is read one call at a time, by ID.
- **All pages in one command**, or all payloads of a list.
- **A payload over 16 MiB.** The command stops with exit code 11 and delivers nothing;
  `--preview` still reads the beginning.
- **Changing anything**: the log, the portal's column choice, or Oracle's debug setting.
  Sending a logged call again is not something `ra` does, and not something to do by
  other means.
- **Calls to other systems.** Only the APIs listed by `ra api-activity apis` have a log.

## What is not known

- Whether a download is always the whole original payload. The one compared was valid
  JSON and held more than 500 records; Oracle states no limit.
- The unit of `executionTime`.
- Whether a window of several days is answered within a reasonable time. Windows of up
  to one day were run; the form `--date <from>..<to>` was not run against Oracle.
- How many calls a window may hold before Oracle takes longer than `--timeout` allows.
  It lies somewhere above 650,000 on the one busy log that was tried.
- How Oracle answers a `requestId` that belongs to another API.
- Whether every reference in the `stsg2` log is a `locRef` in the list of
  `ra api-accounts sts options`. The two hold the same kind of value; they were not
  compared value by value.
- Whether `locationName` holds the name (`biapi`) and the reference (`stsg2`) on other
  companies too. It was compared with the location lists on one company only.
- Whether the rest holds elsewhere. The filters, the edges of the window, the seven days
  and the payloads were seen on one company. On the second, in another environment,
  only `apis`, the refusal of an `--api` Oracle does not list there, and one whole-day
  `list` were run. Nothing is known about a third.
- Whether Oracle keeps calls longer than the seven days it shows.

What `isDebugEnabled` stands for has moved out of this list. Oracle's guide answers it
(see "What Oracle's guide adds"), but no test has: nobody switched the setting and
watched the flag.
