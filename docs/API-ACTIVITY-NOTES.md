# API activity: design notes and what is known

For developers of RaCli. The guide for the agent using the CLI is
[API-ACTIVITY.md](API-ACTIVITY.md). The first records, from a browser and from Oracle's
page code, are in `research/api-activity/` and `research/enterprise-api/`; where they
differ from this file, this file is right.

## Decisions

From the coordinator's brief of 2026-12-05:

- Read only. GET requests under `/{org}/enterprise/v1/apiactivity` and nothing else. The
  page's column preference (`POST .../{api}/columns`) and its `debug` route are not built
  and have never been sent by RaCli, not even to look. The `columns` GET was not sent
  either: the list does not need it.
- `--api` is required and takes Oracle's own values. No default.
- The window is required. `--date` means whole days, as in `reports` and `subjects`.
- Four filters, each built only after it was seen to narrow a result through RaCli.
- One page per command; no fetching of all pages.
- The list is curated: known row fields under Oracle's names, no payloads.
- The payload verbs deliver what the page's Download button does: the preview, and the
  download when Oracle marks the preview. The output always says which was read.
- Nothing is saved or cached but an `--out` file. No payload is logged.
- Nothing customer-specific in the code.

## How RaCli does it

`src/api-activity.ts` holds the four verbs. Every command but `apis` runs in this order:
check the command line offline, pin the company, answer a dry run offline, open the
session (which renews the ID token when it has run out), read Oracle's list of APIs and
check `--api` against it, then send the command's own request. One request at a time,
no retries. A payload command sends a third request only when Oracle marks the preview.

| Request | Sent by |
| --- | --- |
| `GET apiactivity` | `apis`, and first in every other command |
| `GET apiactivity/{api}?startDate=&endDate=[&httpMethod=][&statusCode=][&locationName=][&requestDateTime=]&limit=&offset=` | `list` |
| `GET apiactivity/{api}/request/{requestId}?isDownload=false` then, if marked, `=true` | `request` |
| `GET apiactivity/{api}/response/{requestId}?isDownload=false` then, if marked, `=true` | `response` |

Reading goes through `readJson` in `execute.ts`, so an answer that is not 2xx is printed
unchanged and gives exit code 11 (9 for 401). The module adds one line on stderr saying
what the answer means where that was established. Oracle's answers are read strictly:
a shape the module does not know stops the command with "unexpected shape; contents
withheld" and prints nothing of it.

A JSON payload is placed in the output envelope character for character
(`payloadEnvelope`), not parsed and printed again, so long numbers and the order and
layout of fields survive. `--out` writes the `jsonPayload` string as UTF-8, unchanged.

`readJson` stops at 16 MiB. A payload answer larger than that ends the command with exit
code 11 and its own message. Not met live: the largest answer read was about 5.6 MB.

## What was verified live

On 2026-12-05, on one company, in an Oracle environment other than MTE5 where the
research was done. 79 requests were sent, all GET, all under `enterprise/v1/apiactivity`,
one at a time and at least a second apart:

- 55 by the commands themselves, in 28 runs of `node bin/ra.js api-activity ...`.
- 24 by a scratch script that built the same URLs and sent them through RaCli's own
  session code (`pinCompany`, `openSession`, `apiRequest`, `request`), to see raw shapes
  and Oracle's errors before the commands existed. It is not in the repository.

One of the 79 did not come back (see "Volume and time"). Nothing was sent twice because
of a failure. The commands were run while they were being built. What changed between
those runs and the final build is output only (the `stored` field, the message for an
answer over 16 MiB), never a request. `list` and `response` were run once more with the
final build.

Payloads were written to files outside the repository and judged by length, mark and
whether they parse; their contents were never printed. One text is quoted below because
Oracle sends it for an ID that does not exist: it is Oracle's own, not a customer's.

Everything under this heading is from that company unless it says "second company".

### The second company

The same day, after the noun was merged, the coordinator ran the commands on a second
company, in another Oracle environment, with six requests. These are not among the
79 above, and their answers were reported to the author, not read by him:

| Command | Outcome |
| --- | --- |
| `apis` | One API: `stsg2`. |
| `list --api biapi ...` | Refused with exit code 6, naming the one value Oracle lists there. Only the list of APIs was read. |
| `list --api stsg2 --date <today> --limit 5` | Answered: five calls of six in the window, `hasMore` true. |

So three things that rested on one company now rest on two: the ID token alone is
accepted on `enterprise/v1`, the list of APIs is per company, and a whole-day `--date`
window is answered. Nothing else was run there: no filter, no payload, no edge of the
window.

### The login

**RaCli's ID token alone is accepted on `enterprise/v1`.** `Authorization: Bearer <ID
token>`, no cookies, no session header: HTTP 200 on the entry point, the list and the
payload routes. This closes the question the research left open for this family, as far
as API activity goes. Other routes of the family (API accounts, people) were not tried.
On the second company, in another environment, the entry point and the list answered
the same way.

### The entry point: `GET apiactivity`

HTTP 200, `application/json`, an array. Each entry has string `apiAccountId`,
`apiAccountName`, `apiAccountDescription` and boolean `isDebugEnabled`. Three entries:
`biapi`, `cncapi`, `stsg2`. The names are the IDs in capitals; the descriptions say no
more. `isDebugEnabled` was true on all three. No test established what it stands for;
Oracle's guide makes it very likely the Oracle Access setting (see "From Oracle's
guides").

So the categories are listed, and the research's two were not all: `cncapi` is a third.
Its operations (`setup/getLanguages`, `employees/getAssignedModules`) suggest the
Configuration and Content API; nothing from Oracle confirms the name.

**The list differs between companies.** The second company had one entry, `stsg2`,
against three here. That was an assumption when the commands were built and is now
seen: reading the list at run time, rather than fixing the values in the code, is what
made `--api biapi` a clear refusal there instead of a request to a log that does not
exist. What Oracle answers on the list route for an API it does not list for a company
is not known, since the command never sends it.

### The list: `GET apiactivity/{api}`

Envelope, on all three APIs: `items` (array), `limit`, `count`, `offset`, `totalRecords`
(numbers), `hasMore` (boolean). Rows are newest first in every page read.

| Row field | Type | `stsg2` | `biapi` | `cncapi` |
| --- | --- | --- | --- | --- |
| `requestId` | string, UUID in form | yes | yes | yes |
| `requestDateTime` | string, `yyyy-MM-ddTHH:mm:ss.ffffffff`, no zone | yes | yes | yes |
| `requestName`, `httpMethod`, `url` | string | yes | yes | yes |
| `statusCode`, `executionTime`, `totalRecords` | number | yes | yes | yes |
| `userName` | string | yes | yes | yes, UUID in form |
| `locationName` | string | yes, a short reference | yes, a name | absent |
| `sourceIP` | string | absent | yes | absent |
| `queryParameters` | string | most rows | absent | absent |
| `errorMessage` | string | failed rows only | not seen | failed rows only |

The row's `totalRecords` repeats the envelope's and is not passed on. No row held a
payload. `executionTime` ran from tens to tens of thousands; milliseconds fits, nothing
confirms it.

### Time zone and the edges of the window

- **UTC.** The machine ran at UTC+1. With a window ending in the future, the newest
  call's time stamp was half a minute to a minute and a half behind the machine's UTC
  clock, on all three APIs with calls arriving constantly. A window given as "the last
  fifteen minutes" in UTC returned calls of those fifteen minutes. So `startDate`,
  `endDate` and `requestDateTime` are all UTC.
- **`startDate` is included.** The oldest call of a window lay in the window's first
  second, and `startDate=S&endDate=S+1s` returned exactly the calls of second S (26, as
  counted in a page of 500 read before).
- **`endDate` is an instant.** That same request returned none of the 39 calls of second
  S+1, and a window ending on a full minute held no call of that minute's first second.
- **A fraction in `endDate` is not understood.** `endDate=S.99999999` with `startDate=S`
  returned nothing where 26 calls exist. The research saw the same with full fractional
  stamps on both ends.

The page sends `T23:59:59` as the end of a day, which by the above leaves out the calls
of the day's last second. RaCli therefore ends whole days at the following midnight
(`--date 2026-01-31` sends `startDate=2026-01-31T00:00:00&endDate=2026-02-01T00:00:00`).
Whether a call logged at exactly that midnight, to the last digit, would be counted in
both days was not tested.

### How far back

| Window (two minutes each, same day) | Answer |
| --- | --- |
| Six days ago, same time of day | 200, calls |
| Six days before today, 00:00 to 00:02 UTC | 200, calls |
| Seven days before today, 23:57 to 23:59 UTC | 400 |
| Seven days ago less ten minutes; seven days ago plus ten minutes | 400 |
| Eight days ago; thirty days ago | 400 |

The 400 is `{"status":400,"message":"Cannot process your request because of input errors.
Resolve the errors and try again.","code":"VALIDATION_ERRORS"}`. So Oracle answers for
the seven UTC dates ending today and refuses a window that starts earlier, by calendar
date, not by rolling hours. It does not answer quietly with nothing, so RaCli does not
refuse beforehand: it passes the answer on and says on stderr what it means, because
Oracle's message does not. A whole day seven days back was refused the same way through
the command.

Since the start cannot lie more than six days back, no window can be longer than the
seven days the page offers. Whether Oracle limits the length of a window inside those
seven days is not known: see "Not verified".

### Volume and time

The first request of all asked `stsg2` for the whole current day, as the page does. It
had not answered after 60 seconds and was given up; it was not sent again. The company's
`stsg2` log grows by thousands of calls a minute. After that:

| Window | Calls in it | Time to answer |
| --- | --- | --- |
| `stsg2`, 2 minutes | thousands | 0.4 s |
| `stsg2`, 15 minutes | tens of thousands | 0.8 s |
| `biapi`, a day so far | tens of thousands | about 7 s |
| `cncapi`, a day so far | hundreds | under a second |
| `stsg2`, a day | not known, far more | none in 60 s |
| `stsg2`, 2 minutes, coordinator's run | about 3,900 | not reported |
| `stsg2`, 6 hours, coordinator's run, page of 5 | about 650,000 | a few seconds |
| Second company, `stsg2`, a day so far, page of 5 | 6 | answered |

The time grows with the number of calls in the window, not with the page size (a page
of 500 took as long as a page of 50). This is why the help and the guide say to ask for
minutes, and why a timeout on `list` carries the hint to narrow the window. Whether a
longer `--timeout` gets a whole busy day was not tried.

The coordinator's six-hour window shows that a long window is no obstacle in itself, and
the second company's whole day that a day is no obstacle either. What stopped the first
request was then most likely the number of calls: a whole day of that log would hold
several times the 650,000 of six hours. That is an inference; the request was not
repeated, and where the limit lies between the two is not known. The figures do not fit
one rate either: `biapi` took about 7 s for tens of thousands of calls and `stsg2` a few
seconds for hundreds of thousands, so the time per call differs between the APIs.

### Paging

- `limit=500` was honoured: 500 rows, `hasMore` true. Nothing above 500 was tried, so
  500 is the maximum RaCli allows. `limit=5` was honoured too (five rows, `hasMore`
  true). Only 5, 50 and 500 were sent.
- `offset` works as expected: the last page (`offset=3500&limit=500` on a window of
  between 3,500 and 4,000 calls) held the remainder, `hasMore` false, and offset plus
  count equalled `totalRecords`.
- Past the last call Oracle answers no rows, `hasMore` false and `totalRecords` **0**,
  as the research saw. The command adds a `note`, because that 0 reads as "the window is
  empty".
- A window that lies a few minutes in the past gave the same total and the same first
  page over several requests.

### Filters

Each was run alone through `list` on `stsg2`, on a window of several thousand calls:

| Option | Sent as | Outcome |
| --- | --- | --- |
| `--method post` | `httpMethod=POST` | A few hundred calls, every row on the page POST. |
| `--status 400` | `statusCode=400` | One call, status 400, with `errorMessage`. |
| `--location <text>` | `locationName=<text>` | With a location reference less its first character: a few hundred calls over nine locations, every one containing the text, ten of fifty not starting with it. So it matches as "contains". |
| `--at <second>` | `requestDateTime=MM/dd/yyyy HH:mm:ss` | 42 calls, all in that one second, with differing fractions. |

Further:

- `biapi`, `--location` with a full location name in swapped case: seven calls, all with
  the name in its own spelling. So upper and lower case are treated alike. The name less
  its first character gave the same seven: "contains" on `biapi` too.
- `cncapi`, `--status 403 --method POST` on a whole day: 38 calls, all 403, all POST, all
  with `errorMessage`. So two filters together both apply.
- An empty `locationName=` is ignored by Oracle: it answered every call of the window.
  That is why a blank `--location` is refused offline.
- The scratch script saw a full three-character reference return only calls with exactly
  that reference (25), which says nothing against "contains".

RaCli sends a method only as a whole word in capitals and a status only as three digits,
so how Oracle would match a part of either was not asked.

### Stored payloads

The answer is `{"requestId": string, "jsonPayload": string, "moreThanNRecords": boolean}`,
`application/json`, no `Content-Disposition`, for both routes, both forms and all three
APIs that were read.

| What was read, through the commands | Outcome |
| --- | --- |
| `stsg2`, a call that failed with 400: `response` | Preview, not marked, valid JSON object, a few hundred characters. The file holds exactly the string Oracle sent. |
| The same call: `request` | Preview, not marked, valid JSON, a few thousand characters. |
| `biapi`, the slowest call of a page of 500: `response` | Preview marked, so the download was read: 5.57 million characters, valid JSON, an object holding an array of 542. `moreThanNRecords` true on the download as well. |
| The same: `response --preview` | 14,288 characters, marked, not valid JSON, and exactly the first 14,288 characters of the download. Output `truncated: true`. |
| The same call: `request`, printed | 40 characters, valid JSON, placed in the envelope as an object. |
| `cncapi`, a call that failed with 403: `response`, printed | A few hundred characters, valid JSON. |
| `cncapi`, a call answered with 200: `response --out`, with the final build | A few hundred characters, valid JSON, `stored: true`. |
| `stsg2`, a GET call: `request` | 34 characters, not JSON. The same text for two different GET calls. |

So the commands work the same on a failed call, which was the case that matters most.

The download held 542 records, more than the 500 the page's warning speaks of, so it is
not cut at that number. Whether it is always the whole original is still not known.

### When Oracle has nothing, and unknown IDs

With the invented ID `11111111-1111-4111-8111-111111111111`:

| Route | Answer |
| --- | --- |
| `stsg2/request/{id}` | HTTP 500, `{"status":500,"message":...,"traceId":...,"code":"UNEXPECTED_SERVER_ERROR"}`. Twice: once by the scratch script, once by the command. |
| `stsg2/response/{id}` | HTTP 200, `jsonPayload` = `There is no information to display`, not marked. |
| `biapi/response/{id}` | The same 200 and text. |

That text is the same 34 characters the request of a GET call gave. So Oracle answers it
both for a call without a stored body and for an ID it does not know, and on the
response route an unknown ID is answered as a success. An agent would take that for an
empty response. The commands therefore recognise the text (`NOTHING_STORED`), say
`stored: false` with a note naming both causes, and write no `--out` file. If Oracle
changes the wording, the text is delivered as any other non-JSON payload.

### Locations across the nouns

On 2026-12-05, after the noun was ready, the coordinator compared how a location is
identified in `reports`, `subjects`, `checks` and this noun, on the first company (183
locations), with about 22 read-only requests. The author did not send them; the findings
were reported to him:

1. **One ID and one name across three nouns.** `reports options`, `subjects lookup
   locations` and `checks options` give the same ID and the same name for every
   location. All 182 locations in the reports list matched the other two; the other two
   list one location more. Oracle's answers behind all three hold ID and name only.
2. **`biapi` logs the name.** 17 of 17 distinct `locationName` values in the BI log were
   names in those lists.
3. **`stsg2` logs the location reference.** 145 distinct `locationName` values in three
   minutes of the Transaction Services log, all three digits, none equal to any ID or
   name in the lists.
4. **The reference is the customer's own.** It is a value the customer sets for each
   property. It is not the location number (`locNum`, a column in 39 subjects) and not
   the ID; the owner confirmed this. On this company 144 of the 145 references were a
   `locNum` in a one-day query of a daily-total subject, because this customer set them
   alike. That is a choice, not a rule, so translating a reference through `locNum` is
   wrong in general. The guide says so.
5. **The reference lives in Simphony's configuration.** Oracle's Configuration and
   Content API, operation `hierarchy/getHierarchy`, answers with `locRef` and
   `parentLocRef`. The October research's "locations" requests
   (`research/locations/`) were that API, called by the portal behind the scenes. Sent to
   the Reporting and Analytics server with RaCli's login it is not served: of two
   attempts, the second was answered with the server's default page and HTTP 405; the
   first failed too, its status not recorded. The sibling tool for that API is `cc`
   (`cc hierarchy list`). RaCli does not depend on it; the guide points to it as where
   the reference is kept.

What this means for the noun: `--location` takes a name (`biapi`) or a reference
(`stsg2`), never the ID the other nouns take.

**Since `api-accounts` (2026-12-05) `ra` can translate a reference.** The list of
locations an API account can be limited to
(`GET apiaccounts/getAllLocationsAndHierarchies?type=locations`, printed by
`ra api-accounts sts options`) holds one entry per location with `id`,
`locationName` and `locRef` together: 183 entries on the first company, every name and
every reference once. Its `id` is the hierarchy's and belongs to API accounts only;
none of the 183 equals the ID of the three nouns above. The name does: all 183 names
were in the `subjects` list of locations, once each, so the way from a reference to
that ID goes by the name. The guide now says so and keeps `cc hierarchy list` as the
other source. Not done: comparing the references of the `stsg2` log with the `locRef`
values of that list one by one. Both are mostly three digits; see
`docs/API-ACCOUNTS-NOTES.md`.

## From Oracle's guides

Read on 2026-12-06 from Oracle's documentation by another worker of the workspace; its
findings are kept outside this repository. The pages were checked against them for this
section. Nothing in this
section was tested through RaCli. Addresses are relative to
`https://docs.oracle.com/en/industries/food-beverage/back-office/20.1/`.

| What | Oracle's guide | Page |
| --- | --- | --- |
| Privilege | Viewing API activity, viewing payloads and "manage data available to Oracle" need the API Activity privilege. | `rause/t_viewing_API_activity.htm` |
| Oracle Access | The page has Oracle Access: enable it and give the date and time when the data stops being available "for monitoring and diagnostics". | same |
| Columns | Manage Columns shows or hides columns: the column preference RaCli never sends. | same |
| Seven days | The dashboard shows the past seven days of calls. Nothing on how long calls are kept. | same |
| Download | Request and response payloads can each be viewed and downloaded as JSON. | same |
| `applicationName` | Release 20.1.10, under the Business Intelligence API: an optional request parameter in all its APIs, to tell integrations calling the same endpoint apart; it "can be viewed in the request payload in the API activity module". | `eborn/c_featuresandupdates_rna_20.1.10.htm` |
| Versions | Release 20.1.14: a new API activity dashboard for the Simphony Transaction Services Gen2 REST API, for environments on Simphony 19.5.3 or later. | `eborn/c_featuresandupdates_rna_20.1.14.htm` |

What RaCli makes of it, as conclusions and not as findings:

- **`isDebugEnabled` and the `debug` route are very likely Oracle Access.** The page
  offers one per-API switch with an end date, and the entry point carries one per-API
  boolean; the portal was seen calling `GET {api}/debug` (research). Not confirmed: the setting
  was never changed and the route never sent. RaCli keeps both out of reach.
- **A login without the privilege** was never tried, on any noun. Most likely Oracle
  refuses the entry point, the first request of every command, with 401 or 403; RaCli
  passes that on unchanged (exit 9 or 11). The agent guide lists this in its error
  table, marked as not seen.
- **The seven days** agree with the calendar rule Oracle applies ("How far back"). The
  guide says nothing about retention beyond what is shown, so whether older calls are
  kept and merely refused is not known.
- **`applicationName`** has not been looked for: RaCli never read payload contents. The
  release note puts it under the Business Intelligence API, so it is a `biapi` matter.
  One inconsistency: the 20.1.10 note speaks of an API activity module four releases
  before 20.1.14 calls the dashboard new. The guides do not explain it, and they date
  neither the `biapi` log nor `cncapi`.
- **The environments RaCli ran on** report EBO 20.4, later than the last release notes
  (20.2.1). No guide describes 20.3 to 20.5 feature by feature, so nothing in the guides
  dates a change to API activity after 20.1.14.

The guide is silent on the time zone, the filters, paging, the unit of `executionTime`
and `cncapi`.

## Where this departs from the brief, and why

1. **A fourth verb, `apis`.** The brief asked for one only if an agent had no other way
   to learn the values. The refusal of an unknown `--api` lists them, so there was a way.
   The verb was added all the same: there are three APIs, not the two the research saw,
   the entry point carries a description and `isDebugEnabled` for each, and an agent
   should not have to run a command that fails to learn what to write.
2. **Whole days end at the following midnight, not at 23:59:59** as the page sends. See
   "Time zone and the edges of the window".
3. **`stored: false`, and no file, for Oracle's "no information" text.** Not in the
   brief. See above: Oracle answers an unknown ID as a success on the response route.
4. **A whole day is not a practical window on a busy API.** `--date` is built as decided
   and works (`biapi`, `cncapi`, and `stsg2` on the quiet second company), but the help
   and the guide lead with `--from` and `--to`, and the timeout carries a hint.
5. **Not verified, because the brief limits live windows to a day:** a window of more
   than one day, and with it the form `--date <from>..<to>` across days.

The options are `--from` and `--to` for the window in date and time, and `--method`,
`--status`, `--location` and `--at` for the filters.

## Not verified

- A window longer than one day; `--date <from>..<to>` across several days; whether
  Oracle limits a window's length inside the seven days.
- Whether a busy API answers a whole day given a longer `--timeout`, and how many calls
  a window may hold before the default 30 seconds are not enough. More than 650,000 on
  `stsg2`; `biapi` was slower per call.
- A `limit` above 500.
- `--method` alone on `biapi` and `cncapi`; `--status` alone on `biapi`; `--at` on
  `biapi` and `cncapi`; `--location` on `cncapi`, whose calls have no location.
- Upper and lower case in `--location` on `stsg2` (seen on `biapi`).
- How Oracle matches a part of a method or of a status code.
- The download (`isDownload=true`) of a payload whose preview is not marked: never sent,
  because the commands do not need it. The research saw it equal the preview.
- A marked payload on `stsg2` or `cncapi`, and a marked request on any API.
- Whether a download is always the whole original payload; any size limit of Oracle's.
- A payload answer over 16 MiB (the command refuses it; not met live).
- A response with an empty body, such as a 204: expected to give the "no information"
  text, not seen.
- An unknown ID on `cncapi`, on `biapi/request`, and an ID that belongs to another API.
- The unit of `executionTime`.
- That `isDebugEnabled` is Oracle Access: Oracle's guide makes it very likely ("From
  Oracle's guides"); no test confirms it.
- Whether Oracle keeps calls longer than the seven days it answers for.
- `applicationName` in stored BI requests: from Oracle's release notes, never looked for.
- The order of calls with equal time stamps, and how pages behave while calls arrive.
- What Oracle answers an account without the API Activity privilege. Oracle's guide
  names the privilege; the answer itself was never seen.
- On the second company: everything but `apis`, the refusal of an unlisted `--api` and
  one whole-day `list`. So the time zone, the edges of the window, the seven days, the
  filters, paging beyond one page, the payload routes and the answers for an unknown ID
  rest on one company and one environment.
- Any third company or environment.
- What Oracle answers on the list route for an API it does not list for the company.
- Locations, on a second company: that the three nouns share IDs and names, that
  `biapi` logs the name and `stsg2` the reference. All of it was seen on the first
  company only.
- Translating a location reference through the Configuration and Content API (`cc
  hierarchy list`): it is where the reference is kept, but nobody has used it for this.
- That every reference in the `stsg2` log is a `locRef` in the list of
  `ra api-accounts sts options`: the values were not compared one by one.
- The `columns` GET, the column preference POST and the `debug` route: deliberately
  never sent.

## No customer data

This file holds shapes, counts of test results and outcomes. Company, location, account
and person names, request IDs, addresses, URLs and payloads are not recorded here or
anywhere in the repository. Tests use invented values named "Synthetic".
