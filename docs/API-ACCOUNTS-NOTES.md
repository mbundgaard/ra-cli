# API accounts: design notes and what is known

For developers of RaCli. The guide for the agent using the CLI is
[API-ACCOUNTS.md](API-ACCOUNTS.md). The first records, from a browser and from Oracle's
page code, are in `research/api-accounts/` and `research/enterprise-api/`; where they
differ from this file, this file is right.

Stage 1 of the noun is everything that only reads, and most of this file is about it.
The writes come after, each only once it has been watched in a browser session with
the owner. "What the writes will need", at the end, keeps apart what has been seen,
what is only read from Oracle's page code, and what is unknown.

## Decisions

From the coordinator's brief of 2026-12-05:

- Read only. GET requests under `/{org}/enterprise/v1/` in the families `apiaccounts`,
  `biapiaccounts` and `cncapiaccounts`, and nothing else. No POST, PUT, PATCH or DELETE
  has been sent to these families by RaCli, not even to look; in particular never
  `sendApiDetails`, never `retry`, never a POST to an account.
- The types come from Oracle as far as Oracle has them: whether the company has a type
  is read from Oracle each time. The type values themselves are not listed by any
  request; they are in Oracle's page code and are fixed in `TYPES`.
- Output is curated, under Oracle's field names. The client ID is shown. The status the
  page computes is shown and the guide says how it is derived.
- An account is named by its user ID or its whole account name.
- `options` gives what a later `create` and `update` will need.
- Nothing is saved or cached. Nothing customer-specific in the code.

## How RaCli does it

`src/api-accounts.ts` holds the four verbs. `read()` is the one place a request is
built: it takes a path relative to `enterprise/v1`, refuses anything outside the three
families and anything on the two action routes, and builds a request without a body,
which `apiRequest` makes a GET. The write verbs of stage 2 get their own builder beside
it; nothing in `read()` should be loosened for them.

Every command for one type runs in this order: check the command line offline, pin the
company, answer a dry run offline, open the session (which renews the ID token when it
has run out), ask Oracle whether the company has the type (`getAvailableFeatures`), then
send the command's own requests. One request at a time, no retries.

| Request | Sent by |
| --- | --- |
| `GET apiaccounts/getAvailableFeatures`, `GET biapiaccounts/getAvailableFeatures`, `GET cncapiaccounts/getAvailableFeatures` | `types` and `list` without `--type`: all three. Every other command: the one of its type, first. |
| `GET apiaccounts?type=STS`, `GET biapiaccounts?type=BI`, `GET cncapiaccounts` | `list`; `show`, to find the account |
| `GET apiaccounts/{userId}?type=STS`, `GET biapiaccounts/{userId}?type=BI`, `GET cncapiaccounts/{userId}` | `show` |
| `GET {family}/getConnectionValues` | `options` |
| `GET apiaccounts/clientScope?type=STS` | `options --type STS` |
| `GET biapiaccounts/clientScope?type=BI` | `options --type BI`; `show --type BI` |
| `GET apiaccounts/getAllLocationsAndHierarchies?type=locations` | `options --type STS`; `show --type STS` when the account is limited to selected locations |
| `GET biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy` | `options --type BI`; `show --type BI` |
| `GET cncapiaccounts/getCnCRoles`, `GET cncapiaccounts/getAllLocationsAndHierarchies` | `options --type CNC`; `show --type CNC` |

Reading goes through `readJson` in `execute.ts`, so an answer that is not 2xx is printed
unchanged and gives exit code 11 (9 for 401), and the module adds a line on stderr
saying what was being read. `types`, and `list` without `--type`, read the three feature
answers with `printRefusal` false (new in `readBody` and `readJson`): a family that
refuses is then reported as not offered, with its status, and the command's output stays
one JSON document. A 401 still ends the command with exit code 9.

Oracle's answers are read strictly. A shape the module does not know stops the command
with "unexpected shape; contents withheld" and prints nothing of it. An account passes
on only the fields in `FIELDS`, each only in the type it was seen in, so a field Oracle
adds later is not printed until someone has looked at it.

`show` reads the list before the account, for three reasons: the account may be named
by its name; the user ID that goes into the path is then one Oracle itself listed; and
`lastSignIn` is in the list only.

## What was verified live

On 2026-12-05, on one company, in an Oracle environment other than MTE5 where the
research was done. The company has all three types. 60 requests were sent, all GET, all
in the three families, one at a time and at least 1.2 seconds apart:

- 26 by a scratch script that built the URLs and sent them through RaCli's own session
  code (`pinCompany`, `openSession`, `apiRequest`, `request`), to see shapes and
  Oracle's errors before the commands existed. It printed shapes, counts and Oracle's
  own vocabulary, never a name, an address, an ID or a reference. It is not in the
  repository.
- 34 by the commands themselves, in eight runs of `node bin/ra.js api-accounts ...` with
  the final build: `list` (6), `show` on an STS account by its name in lower case (4),
  `show` on a BI account by its user ID in capitals (5), `show` on a CNC account by name
  (5), `options` for STS, BI and CNC (4 each), `list --type cnc` (2). All ended with
  exit code 0. Their output went to files outside the repository and was judged by
  shape.

59 answers were HTTP 200 and one was the 400 described under "An unknown user ID". No
request failed to come back, and nothing was sent twice because of a failure. The
commands kept the spacing through a scratch preload that delays each request; the
commands themselves do not pace. The saved login was renewed when its ID token had run
out, as every data command does; `company select` and `auth login` were not run.

**`types` was not run as a command**: the budget of 60 requests was used up. Its three
requests are the first three of `list`, read by the same function, and were also sent
by the scratch script.

### The login

**RaCli's ID token alone is accepted on the three account families.** `Authorization:
Bearer <ID token>`, no cookies, no session header: HTTP 200 on every route below. This
closes, for API accounts, the question the research index left open.

### Which types: `GET {family}/getAvailableFeatures`

HTTP 200, `application/json`, 88 bytes, 30 to 90 ms. Each of the three families answers
an object with the same four booleans: `simphonyEnabled`, `biApiEnabled`,
`cncapiEnabled`, `ctapiEnabled`. **Each family set only its own flag to true**:

| Family | `simphonyEnabled` | `biApiEnabled` | `cncapiEnabled` | `ctapiEnabled` |
| --- | --- | --- | --- | --- |
| `apiaccounts` | true | false | false | false |
| `biapiaccounts` | false | true | false | false |
| `cncapiaccounts` | false | false | true | false |

So a flag says "this family's API is available to the company", and has to be read from
its own family. That is how Oracle's page uses them: `simphonyEnabled` from
`apiaccounts` puts `STS` in the type selector, `biApiEnabled` from `biapiaccounts` puts
`BI` there, `cncapiEnabled` from `cncapiaccounts` puts `CNC` there, and an error on any
of the three counts as false. The research saw HTTP 403 on the `cncapiaccounts` request
in another environment; here it answered.

`ctapiEnabled` was false in all three answers and the page code never reads it. No
account type and no family is known for it. `readFeatures` reports any flag that is
true and belongs to no known type, and `types` and `list` pass that on as a note.

The type values `STS`, `BI` and `CNC`, their families and their paths are from the page
code (`apiaccount.js`, the file the research calls C1; the copy read has the same
SHA-256). Every path in `TYPES` was then sent and answered. The page labels them
Simphony Transaction Services and Business Intelligence API; its label for `CNC` is a
translation key (`optionUserTypeCCAPI`) whose text was not seen, and "Configuration and
Content API" is the owner's name for it.

### The lists

| Request | Answer |
| --- | --- |
| `GET apiaccounts?type=STS` | 200, a bare array, 25 accounts |
| `GET biapiaccounts?type=BI` | 200, a bare array, 18 accounts |
| `GET cncapiaccounts` | 200, a bare array, 4 accounts |

The page sends the CNC list without `type`, and so does RaCli. No paging parameters
exist in the page code, and none were sent.

| Row field | Type | STS | BI | CNC |
| --- | --- | --- | --- | --- |
| `userId` | string, UUID in form | yes | yes | yes |
| `username` | string | yes | yes | yes |
| `clientId` | string, 54 or 56 characters of base64 | yes | yes | yes |
| `type` | string, the type asked for | yes | yes | yes |
| `isUserDisabled`, `creationStatus` | boolean | yes | yes | yes |
| `activeTokens` | number | yes | yes | yes |
| `authZRole` | number, always 0 | yes | yes | yes |
| `lastSignIn` | string, `yyyy-MM-ddTHH:mm:ss`, no zone | 19 of 25 | 12 of 18 | 4 of 4 |
| `clientScope` | string | yes, `BOTH` on all 25 | absent | absent |
| `clientScopes` | array of strings, 3 to 10 | absent | yes | absent |
| `isOrgAccessAllowed` | boolean | absent | yes, false on all 18 | absent |
| `orgLevelId` | number | absent | yes | absent |
| `locationIdList` | array of numbers | absent | yes, always one, equal to `orgLevelId` | absent |
| `clientName`, `isClientDisabled` | string, boolean | absent | absent | yes |
| `roles` | array of `{objectNum, name, hierUnitId}`, one entry, `name` an empty object | absent | absent | yes |

- All 47 user IDs, 47 names and 47 client IDs were distinct, and no two names differed
  only in upper and lower case. Names held letters, digits, `_`, `.` and `-` only.
- A client ID decodes from base64 to the enterprise short name, a full stop and a
  UUID. It is an identifier. RaCli prints it as Oracle sends it.
- Status by the page's rule: 42 active, 5 inactive (1 STS, 4 BI), none failed.
- `activeTokens` ran from 0 to more than 100,000 on one account; 26 of 47 had none.
- `authZRole` is not passed on: it was 0 everywhere and nothing says what it is.
- In a BI row `locationIdList` and `isOrgAccessAllowed` say less than they seem to: the
  one ID is the level's for an account limited to a level, and `isOrgAccessAllowed` is
  false either way. 12 of the 18 `orgLevelId`s were levels and 6 were locations. Both
  fields are passed on as Oracle sends them, and the guide says to use `show`.
- The time the lists took varied: 11.6 s (STS), 18.5 s (BI) and 1.8 s (CNC) when first
  read, a few seconds each later; the whole `list` command took 12 s. The default
  timeout of 30 seconds was kept, and a timeout carries the hint to raise it.

### One account

| Request | Answer |
| --- | --- |
| `GET apiaccounts/{userId}?type=STS` | 200 for two accounts (one limited to a location, one disabled with access to all), 3 s each |
| `GET biapiaccounts/{userId}?type=BI` | 200 for two accounts (one limited to a location, one to a level), 0.1 s each |
| `GET cncapiaccounts/{userId}` | 200 for one account |

An account holds what its list row holds, with the same values, less `lastSignIn` (and,
for BI, less whichever of `orgLevelId` and `locationIdList` does not apply), plus:

| Field | Type | STS | BI | CNC |
| --- | --- | --- | --- | --- |
| `email` | string | yes | yes | yes |
| `clientName` | string | yes | yes | yes |
| `orgShortName`, `authenticationServer` | string | yes | yes | yes |
| `applicationServer` | string | absent | yes | yes |
| `redirectURLs` | array, empty on all five | yes | yes | yes |
| `isOrgAccessAllowed` | boolean | yes | yes, false on both | absent |
| `locationIdList` | array of numbers | when limited to locations | when limited to locations | absent |
| `locationRefList` | array of strings | absent | yes | absent |
| `islocationLevel` | boolean | absent | yes | absent |
| `orgLevelId` | number | absent | when limited to a level | absent |

- **STS.** `isOrgAccessAllowed` true means every location and no `locationIdList`;
  false comes with `locationIdList`. The one read held a single ID, which is the `id` of
  a location in the STS list of locations. There is no `locationRefList`.
- **BI, limited to a location.** `islocationLevel` false, `locationIdList` with one ID
  and `locationRefList` with one reference. The two are the same entry of the BI list:
  that entry's `id` and its `locRef`.
- **BI, limited to a level.** `islocationLevel` true, `orgLevelId`, and
  `locationRefList` holding the level's `locRef`. No `locationIdList`.
- **CNC.** `roles` as in the list. The role's `objectNum` was in `getCnCRoles` and its
  `hierUnitId` in the hierarchy, for all four accounts.
- `orgShortName`, `authenticationServer` and `applicationServer` equal the connection
  values of the type (below).
- `clientName` is the enterprise short name, an underscore and the account name, on all
  five. On three of them the name's upper and lower case differed from `username`.
- `activeTokens` differed between list and account for two accounts read minutes
  apart: it is a live count.

### An unknown user ID

`GET apiaccounts/11111111-1111-4111-8111-111111111111?type=STS` (an invented ID):
HTTP 400, `{"status":400,"message":"Cannot process your request because of input
errors. Resolve the errors and try again.","code":"VALIDATION_ERRORS"}`. `show` never
sends an ID that is not in the list, so this can only be met when an account disappears
between the two requests. The research once saw HTTP 500 on an account in the portal;
that was not met.

### Client scope and permissions

`GET apiaccounts/clientScope?type=STS`: `{"string":["BOTH","LOCAL","CLOUD"]}`.

`GET biapiaccounts/clientScope?type=BI`: `{"items":[...]}`, two groups, each with
`title`, `attr.id` and `children` of the same form:

| Group | ID | Children |
| --- | --- | --- |
| `biapi.totalsAndDefinitions` | `7000` | `7002` salesAndOperations, `7003` kitchenPerformance, `7004` cashManagement, `7005` employeePerformance, `7006` laborGeneral, `7007` fiscal, `7008` extensibility, `7033` employeeTCDandPayRates |
| `biapi.definitionsOnly` | `7001` | `7009` pointOfSaleDefinitions, `7010` personalIdentifiableInformation |

Both are exactly what the research recorded in another environment. All IDs are
strings. Every one of the 18 BI accounts held `7002`, `7009` and `7010`; that fits the
page adding the definitions permissions to any account with a totals permission. No
account with definitions permissions only existed, so `dataAccess: definitionsOnly`
rests on the page code and the offline tests.

The page has no client scope request for CNC, and none was sent.

### Connection values: `GET {family}/getConnectionValues`

An object with strings `authenticationServer`, `enterpriseShortName` and
`applicationServer`, for all three families. The enterprise short name equals RaCli's
own `orgName`, and the authentication server is on the host RaCli signs in at. For
`apiaccounts` the application server is an empty string (the page then shows
"Automatically"); for `biapiaccounts` it is on the R&A host; for `cncapiaccounts` it is
another address.

### Locations and levels

| Request | Answer |
| --- | --- |
| `GET apiaccounts/getAllLocationsAndHierarchies?type=locations` | array of 183, all `type` 0 |
| `GET apiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy` | array of 222: the same 183 and 39 of `type` 1 |
| `GET biapiaccounts/getAllLocationsAndHierarchies?type=locations` | array of 188, all `type` 0 |
| `GET biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy` | array of 229: the same 188 and 41 of `type` 1 |
| `GET biapiaccounts/getAllLocationsAndHierarchies?type=level` | array of 41, all `type` 1: the levels of the one above |
| `GET biapiaccounts/getAllLocationsAndHierarchies` | `{items, count}`: 229 entries of `orgLevelId` (number) and `orgLevelName` only. The same 229 IDs as the hierarchy. |

An entry of the five arrays has string `id`, `locationName`, `locRef`, number `type`,
`numTotalLocations`, `selectedLocations` (0) and an empty array `selectedState`, and,
except at the top of the hierarchy, string `parentId` and `parentLabel`. `type` 0 is a
location and 1 a level: the page's own selection code takes "items whose type is 0" as
locations. A level's `numTotalLocations` is the number of locations under it (0 for 13
of the 41); a location's is 1. Every `parentId` in a hierarchy answer is the `id` of a
level in it.

RaCli reads `type=locations` for STS, because an STS account is limited to locations
only, and `type=locationHierarchy` for BI, which gives locations and levels in one
request. The other four forms were read once by the scratch script and are not used.

The BI list has five locations more than the STS list. None of the five has a parent
and none is in the reporting list of locations. What they are was not established.

### The Configuration and Content lists

`GET cncapiaccounts/getCnCRoles`: an array of 11, each `{objectNum, name}`, `name` an
object with `en-US` and an empty `defaultLang`. They are the customer's Simphony roles.

`GET cncapiaccounts/getAllLocationsAndHierarchies`: `{items, limit, count, hasMore,
offset, totalResults}` with one item, the enterprise, 295 KB. Each node has `name` (as
above), `hierType`, `hierUnitId`, `hierUnitObjNum`, `parentHierUnitId` and, unless it is
a leaf, `nodes`. `hierType` is `Enterprise`, `Zone`, `Location` or `RVC`. The tree has
2,222 nodes and 1,097 distinct units (1 enterprise, 49 zones, 184 locations, 863
revenue centres): a location is repeated, with its revenue centres, under the
enterprise and under every zone it belongs to, each time with that parent in
`parentHierUnitId`. `readUnits` lists each unit once with all its parents. Zones nest
up to six deep.

`GET cncapiaccounts/getLocationsAndHierarchies`: the same 2,222 nodes as a flat array.
Read once; not used.

The paging fields say one item of one, so the tree came whole. No request with a
`limit` or `offset` was sent.

## Locations: does one answer pair the ID with the location reference?

**Yes.** `GET apiaccounts/getAllLocationsAndHierarchies?type=locations` answers one
entry per location with `id`, `locationName` and `locRef` together: 183 entries, 183
distinct IDs, 183 distinct names, 183 distinct references, none blank. 181 of the
references are all digits (168 of three digits) and two are not. The BI family's lists
hold the same 183 with the same ID, name and reference, and five locations more.
`ra api-accounts options --type STS` prints the list; `--name` narrows it.

**But that `id` is not the location ID the other nouns take.** Compared, offline, with
the saved copy of the `subjects` locations lookup list for the same company (183 rows
of `id` and `name`, fetched the same day), which the coordinator found to be the list
`checks options` and `reports options` give:

| Compared | Result |
| --- | --- |
| Rows | 183 here, 183 there |
| Names | all 183 equal, each name once in both lists |
| IDs | none of the 183 equal: here five to seven digits, there four or five; here always the larger number, with no constant difference |
| Reporting ID equal to a `locRef` | none |

So the account lists carry the hierarchy's ID (the page calls it `orgLevelId`), which is
what an account is limited by, and the name is the bridge to the reporting ID. On this
company the name joins the two lists completely and without ambiguity; nothing makes
names unique in general. `ra checks options` itself was not run for this: the brief
allowed requests to the account families only, and its list was already on disk.

Two more things were seen and not built on:

- A BI account's `locationRefList` gives the reference beside the ID in the account
  itself; an STS account has the ID only.
- In the Configuration and Content hierarchy, 164 of the 184 `Location` units have
  the name of a location of the STS list. For 163 of them `hierUnitObjNum` equals that
  location's `locRef`; the one exception has a reference that is not a number. That
  fits the owner's remark that this customer set its references equal to its numbers;
  it is not a rule.

Whether every `locationName` in the `stsg2` log of `api-activity` is a `locRef` of this
list was not compared: it would need requests outside the account families. The forms
agree (mostly three digits). The `api-activity` guide said RaCli cannot translate a
location reference; since stage 2 it points to `ra api-accounts options` for it, with
this caveat under "What is not known".

## Secrets

**No answer held anything that looks like a password, a secret or a token.** Every
field name of every answer was checked against `pass`, `secret`, `token`, `credential`,
`apikey` and `private` before the answer was looked at; the only match was
`activeTokens`, a number. The client ID is an identifier and is shown, as decided. So
there was nothing to withhold. The curated output would withhold it anyway: an account
passes on named fields only.

## Naming an account

By `userId` or by the whole `username`, upper and lower case treated alike. The list
has both for every account, IDs are unique, and names were unique on this company even
ignoring case; nothing says Oracle enforces that, so `findAccount` handles the rest:

- A user ID match wins.
- One account with exactly that spelling wins over others that differ in case.
- Several accounts of that name: refused with exit code 6, and the hint lists their
  user IDs.
- No such name: refused with exit code 6. The hint counts the accounts that contain the
  text and names up to five, or says how many accounts the type has.

A part of a name is never taken for the account. The page's search does that, in the
browser; a command that may later disable or delete must not.

## Where this departs from the brief, and why

1. **A fourth verb, `types`.** The brief asked for one if an agent had no way to learn
   the type values. The values are in the help, but which of them a company has is a
   question of its own, answered by three small requests.
2. **Three types, not two: `CNC` is built.** Its list, account, connection values,
   roles and hierarchy were all read through RaCli.
3. **Every single-type command first asks whether the company has the type**, one
   extra request of some 50 ms. It makes "the company has no BI API" a clear refusal
   before anything else is sent. What Oracle answers on the other routes of a family
   that is not enabled is not known, because that request is never made.
4. **`show` adds `access`**, which is not Oracle's: the account's IDs with the names of
   Oracle's own lists. It costs one or two more requests. Without it an account's
   limits are bare numbers.
5. **`options` has `--name` and `--revenue-centers`.** The lists run to hundreds of
   lines, and the 863 revenue centres are left out unless asked for.
6. **`readBody` and `readJson` in `execute.ts` gained an optional `printRefusal`** and
   return the status of a refused answer. Nothing changes for the existing callers.
7. **The comparison with `ra checks options` used the saved `subjects` list**, not a
   run of the command; see above.
8. **Not run live: `types` as a command, the refusals, and `--name`.** The 60 requests
   were spent before them; all three are covered by offline tests.

## Not verified

- `types` as a command; `list --type STS` and `list --type BI` as commands (their
  requests were sent by `list` and by `show`).
- Any refusal against Oracle: a type the company does not have, an unknown or
  ambiguous account. Offline tests only.
- `options --name` and `options --revenue-centers`: they filter what was read.
- A company without one of the types, and what Oracle answers on a family's other
  routes then. A login without the right to see API accounts. The 403 the research saw
  on `cncapiaccounts/getAvailableFeatures`.
- A failed account (`creationStatus` false): none existed.
- An STS or BI account limited to more than one location; a BI account with
  definitions permissions only; an account with a redirect URL.
- `show --type BI` on an account limited to a location, and `show --type STS` on one
  with access to all locations, as commands. Both accounts were read by the scratch
  script and their answers run through the built parsers offline.
- An unknown user ID on `biapiaccounts` and `cncapiaccounts`; a user ID of another
  type.
- The list filters of the page: `&locRef=` (repeated, one per reference) and
  `cncapiaccounts?type=CNC`. Never sent.
- `cncapiaccounts/getAllLocationsAndHierarchies?type=CNC&name=`, the page's search in
  the hierarchy. Never sent.
- Whether the lists are complete: no paging exists in the page code, and 25, 18 and 4
  accounts say nothing about a cap.
- What `LOCAL` and `CLOUD` allow; what `authZRole` and `isClientDisabled` are; the time
  zone of `lastSignIn`; what `ctapiEnabled` stands for; the five BI locations the STS
  list does not have.
- Whether the location references here are the ones in the `stsg2` log.
- A second company or environment: everything here rests on one.
- Every write. See below.

## What the writes will need

Three kinds of knowledge are kept apart here:

- **Seen**: Oracle's page sent it in a browser while the coordinator read the requests,
  on 2026-12-05. The record is `research/api-accounts/browser-session.md`. Only
  Business Intelligence accounts were watched: send details, three updates of one
  account, one create, and the emailed link.
- **Read from code**: what Oracle's page code does (`apiaccount.js` and its templates,
  the research's C1 to C3). It describes the page, not the server.
- **Unknown**: neither.

RaCli itself has sent no write. Nothing below is verified through RaCli.

**There is no PUT, PATCH or DELETE in the page.** Every change is a POST, to one of two
places:

| What | Request of the page | Known how |
| --- | --- | --- |
| Create | `POST {family}` with `userId: ""` | Seen for BI |
| Change | `POST {family}/{userId}` with the whole account | Seen for BI: email, level to locations, locations to level |
| Disable, enable | the same, with `isUserDisabled` | Read from code |
| Delete | the same, with `isApiAccountDeleted: true` | Read from code |
| Send details by email | `POST {family}/sendApiDetails/{userId}`, no body | Seen for BI |
| Try a failed creation again | `POST apiaccounts/retry/{userId}` for STS and BI, `POST cncapiaccounts/{userId}` for CNC, with the whole account | Read from code |

`{family}` is `apiaccounts`, `biapiaccounts` or `cncapiaccounts`, by type. Because the
same address creates or changes depending on one field, and deletes depending on
another, a wrong body does something else than intended. The body of each verb is built
from what was watched, field by field.

### What a read says and what a write says

The fields that carry an account's limits do not mean the same in both directions.
This is the part most easily got wrong.

| Field | In a read (the account) | In a write (the page's body) |
| --- | --- | --- |
| `isOrgAccessAllowed` | BI: false on every account read, by level or by locations, also on one the page had just written with true. It does not tell the mode. | **It is the mode.** true: by level. false: selected locations. Seen. |
| `orgLevelId` | The level's ID, a number, on a by-level account. Absent otherwise. | By level: the level's ID as a number. Selected locations: `null`. Seen. |
| `locationIdList` | Selected locations: the IDs as numbers. Absent on a by-level account. | By level: `[]`. Selected locations: the IDs **as strings**. Seen; Oracle answered them as numbers. |
| `locationRefList` | The references of those locations, or the level's. Oracle's. | Posted back as read. Oracle fills it itself: after a change to 183 locations the answer held their 183 references. Seen. |
| `islocationLevel` | true by level, false by locations (stage 1, two accounts). | Posted back as read. After level to locations the *answer to the POST* still said true. What a later read says was not looked at. So whether Oracle takes it from the body is unknown. |
| `clientScopes` | The permission IDs, strings. Can hold an ID twice: the account that was saved three times in one dialog read back 14 entries for 10 permissions. | The chosen IDs. With a totals permission the page appends both definitions IDs, on every save, even when present; Oracle stores what it gets. Seen. |

The mode of an account as it is must therefore be worked out from `islocationLevel`
together with `orgLevelId` and `locationIdList`, never from `isOrgAccessAllowed`.

### Send details (`ra api-accounts send-details`)

- Seen: `POST biapiaccounts/sendApiDetails/{userId}`, no body. Answer 200, empty, no
  content type.
- **Seen: it is not a password reset.** Pressed on an account that already had a
  password, it produced a mail titled "API Account Details": the account name, the
  enterprise short name, the authentication server, the application server and the
  client ID, with a link to Oracle's documentation. No link to set a password, and no
  password.
- Read from code: it is the only route in the account page that mails. The button is
  locked while the account is disabled. On success the page says the mail went to the
  account's address. The page's call names the content type `application/json`.
- Unknown: what it mails for an account whose password was never set; what a second
  send does; whether Oracle limits how often it can be sent.

### Resetting a password: not seen

Decided with the owner on 2026-12-05: resetting an API account's password is an
administrator's action, needs a login, and will be a verb of this noun,
`ra api-accounts reset-password`. There is no anonymous "request a reset" command.
Setting a password from an emailed link is the one step without a login and will be
its own noun, `password`, with one verb, `ra password set`.

**How a password is reset for an account that has one has not been seen.** "Send
details" is not it (above). The mail with the link to set a password was seen only
when an account was created. The account page's code has no other route that mails;
the login page's own "forgot password" is the candidate. Nothing is built for it.

### Update (`ra api-accounts update`)

- Seen, three times on one by-level BI account: `POST biapiaccounts/{userId}` with the
  account as the detail read gave it, plus `clientScope: "BOTH"`, `locationIdList` and
  `isApiAccountDeleted: false`. Answer 200 with the account: the fields sent, plus
  `isClientDisabled`. The three changes: the email address; level to selected
  locations; back to the level. The table above is what they showed.
- Seen: after the third save the page's next read was answered 401 and the page went
  to the login service. Why is not known; it may have had nothing to do with the save.
- Read from code: the page removes `lastSignIn`, sets `type` and `redirectURLs`, and
  defaults `clientScope` to `BOTH` and `isUserDisabled` to false when the account has
  none. The Save buttons exist only while `creationStatus` is true, and the form is
  locked while the account is disabled. An existing redirect URL cannot be edited.
- Read from code, and the reason for the repeated permission IDs: when an account is
  opened the page hides the definitions IDs of an account that has a totals
  permission, and adds them again on save. After "Save" without closing, it works on
  Oracle's answer, where they are not hidden, and adds them once more.
- **Not watched: changing the permissions.** The body is known (the same field, in
  the same POST); that Oracle then holds exactly the IDs sent is an expectation.
- Unknown: whether Oracle replaces `clientScopes` by what is sent or keeps earlier
  duplicates; whether a field left out of the body is kept or cleared (so the whole
  account is always sent); whether changing the email address mails anything; whether
  the account's tokens survive a change; whether the name can be changed.

### Create (`ra api-accounts create`)

- Seen, once, a by-level BI account on a second company: `POST biapiaccounts`, status
  200, with these 14 fields: `isUserDisabled: false`, `userId: ""`, `username`,
  `clientId: ""`, `email`, `type: "BI"`, `clientScopes` (the eight totals IDs and the
  two definitions IDs, each once), `isOrgAccessAllowed: true`, `orgLevelId` (the
  level's ID, a number), `locationIdList: []`, `creationStatus: true`,
  `isApiAccountDeleted: false`, `clientScope: "BOTH"`, `redirectURLs: []`. The page then
  read the new account by its user ID, which it can only have from the answer.
- **Seen: creating mails by itself**, to the account's address, without "send
  details". The subject is "Set your API account password". The mail names the account,
  its type, the enterprise and its short name, and carries a link to the login host
  with a token. It holds no client ID, no server address and no password.
- Read from code: for selected locations the body is `isOrgAccessAllowed: false`,
  `locationIdList` with the IDs and `orgLevelId: null`, as in an update. The page
  checks the name (at most 25 characters, none of `@ < > \`), the email (5 to 59
  characters) and the redirect URLs. It reads every HTTP 400 as "the account exists",
  and knows the codes `UNEXPECTED_SERVER_ERROR` / `connProfile.not.found` and
  `RESOURCE_CREATE_FAILED` with `locConfiguration.not.found` or
  `hmc.connection.failed`.
- **Not watched: a create with selected locations**, a create with definitions
  permissions only, and a create Oracle refuses.
- Seen: a new account read back at once has its `clientId` and `clientName`, reads
  `isOrgAccessAllowed: false` with `islocationLevel: true` and its `orgLevelId`, and
  holds the ten permissions once each. So Oracle itself works out `islocationLevel` for
  a new account (the body has no such field), and a by-level account reads the same
  whether the page made it or changed it.
- Unknown: Oracle's answer to a create (it was not kept); what a second create with
  the same name answers; whether a name is
  unique across types; what a `failed` account is and how it comes about. No
  idempotency key exists: a create whose answer did not arrive must be looked for in
  the list, never sent again.

### Setting the password from the link (the later noun `password`)

Seen, and recorded in `research/api-accounts/browser-session.md`: two POSTs on the
login host, with no company in the path and no Authorization header, the first to
check the token of the link and the second to set the password. Not part of this
noun: `api-accounts` never handles a password, a token or a link.

### Not watched at all

- **Disable and enable.** Read from code: `isUserDisabled` in the same POST as any
  change. To watch: the body when only the status is switched, what happens to
  `activeTokens` and to an integration that is signed in, and what `isClientDisabled`
  does.
- **Delete.** Read from code: offered only for an account that is already inactive;
  the same POST with `isApiAccountDeleted: true`; an answer without a `userId` counts
  as failed. To watch: whether Oracle itself refuses an active account, whether the
  name can be used again, whether the account leaves the list at once. It cannot be
  undone.
- **Redirect URLs.** Read from code: at most three beside the fixed default
  `apiaccount://callback`, each `https://`, 5 to 256 characters, no duplicates.
- **Try again** for a failed creation.
- **Transaction Services accounts** (`apiaccounts`, `STS`): all or selected locations,
  and a client scope. Read from code only.
- **Configuration and Content accounts** (`cncapiaccounts`, `CNC`): a role at a unit,
  sent as `roles: [{objectNum, hierUnitId}]` with `simphonyRole`. Read from code only.

## No customer data

This file holds shapes, counts and outcomes, and Oracle's own vocabulary: type values,
flags, scope values, permission IDs and their titles, hierarchy types. Company,
location, account and person names, user IDs, client IDs, email addresses, server
addresses, role names and location references are not recorded here or anywhere in the
repository. Tests use invented values named "Synthetic".
