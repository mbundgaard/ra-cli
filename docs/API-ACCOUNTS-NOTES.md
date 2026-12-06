# API accounts: design notes and what is known

For developers of RaCli. The guide for the agent using the CLI is
[API-ACCOUNTS.md](API-ACCOUNTS.md). The first records, from a browser and from Oracle's
page code, are in `research/api-accounts/` and `research/enterprise-api/`; where they
differ from this file, this file is right.

Stage 1 of the noun is everything that only reads. Stage 2 built the writes that were
watched in a browser, for BI accounts. Stage 3 built every verb for every type, from
what was watched where it was, and from Oracle's page code where it was not; "Stage 3"
says which is which and what the first real run of each must show. Stage 4 ran the
writes for real, for BI and STS, and says what Oracle did. "What the writes will
need", at the end, keeps apart what has been seen, what is only read from Oracle's page
code, and what is unknown.

## Decisions

For stage 1, from the coordinator's first brief of 2026-12-05 (stage 2 has its own
section below):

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

## The command form

Owner decision, 2026-12-05, after stage 2: the account type is a word after the noun,
not an option. The noun reads noun, type, verb, where every other noun reads noun, verb:

| Command | Oracle's type | Verbs |
| --- | --- | --- |
| `ra api-accounts bi` | `BI` | list, show, options, create, update, send-details, reset-password, disable, enable, delete |
| `ra api-accounts sts` | `STS` | the same |
| `ra api-accounts cc` | `CNC` | the same |
| `ra api-accounts types` | | which of the three Oracle offers |

(At the decision, `sts` and `cc` had list, show, options and reset-password only;
stage 3 gave every type every verb.)

- `--type` is gone, with no alias: nobody had used the commands. The output keeps
  Oracle's value in `type`, so a `cc` account says `CNC`; `types` gives each type's
  `command` beside it.
- The type words are lower case only, as verbs are. `BI` or `cnc` is an unknown
  command (exit code 6, as for any unknown verb). The help shows only the three.
- There is no verb that exists only to refuse. `watchedType()`, which refused the other
  types in stage 2, is gone. A word that is not a verb of the type is answered with the
  verbs it has (see "Errors that name the verbs" in stage 3).
- There is no list across the types any more. `types` says which exist; `list` is per
  type. In stage 1, `list` without `--type` read the three flags and every list
  offered: six requests, one of them up to half a minute long per type.
- Every type has its own help (`ra api-accounts bi --help`) that says what can be done
  with that kind of account and names the guide. `typeCommands()` gives the write
  module the type commands to add its verbs to.
- What any command sends is unchanged. `ra api-accounts types` was run once in this form
  against the stage 1 company: three GET requests, all answered 200, all three types
  enabled. It is the first run of `types` as a command.

The live runs recorded below, in "What was verified live" and "Reads in stage 2", were
made with the form of their time (`--type`); they are described as they were run.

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
| `GET apiaccounts/getAvailableFeatures`, `GET biapiaccounts/getAvailableFeatures`, `GET cncapiaccounts/getAvailableFeatures` | `types`: all three. Every other command: the one of its type, first. |
| `GET apiaccounts?type=STS`, `GET biapiaccounts?type=BI`, `GET cncapiaccounts` | `list`; `show`, to find the account |
| `GET apiaccounts/{userId}?type=STS`, `GET biapiaccounts/{userId}?type=BI`, `GET cncapiaccounts/{userId}` | `show` |
| `GET {family}/getConnectionValues` | `options` |
| `GET apiaccounts/clientScope?type=STS` | `sts options` |
| `GET biapiaccounts/clientScope?type=BI` | `bi options`; `bi show`; `bi update` and `bi create`, to check the IDs |
| `GET apiaccounts/getAllLocationsAndHierarchies?type=locations` | `sts options`; `sts show` when the account is limited to selected locations |
| `GET biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy` | `bi options`; `bi show`; `bi update` and `bi create`, to check the IDs |
| `GET cncapiaccounts/getCnCRoles`, `GET cncapiaccounts/getAllLocationsAndHierarchies` | `cc options`; `cc show` |

Reading goes through `readJson` in `execute.ts`, so an answer that is not 2xx is printed
unchanged and gives exit code 11 (9 for 401), and the module adds a line on stderr
saying what was being read. `types` reads the three feature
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
`ra api-accounts sts options` prints the list; `--name` narrows it.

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
location reference; since stage 2 it points to `ra api-accounts sts options` for it, with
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

Stage 1:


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

Stage 2:

9. **`reset-password` is allowed for all three types**, not BI only: the request names
   the account and the enterprise, no type. Only BI was tried; the help and the guide
   say so.
10. **`islocationLevel` is written to match the mode**, where the page posts it back
    as read. See "Stage 2", `update`.
11. **The noun's default timeout is 120 seconds**, for the read verbs too: a list took
    36 seconds. Stage 1's guide said 30.
12. **`update` sends nothing when nothing would change**, even with `--confirm`.
13. **`send-details` and `reset-password` were not run against Oracle without
    `--confirm`**: the 40 reads were spent on the account data and on `update` and
    `create`.

## Not verified

- `sts list` and `bi list` as commands (their requests were sent
  by the stage 1 `list` across types and by `show`). None of the present command form
  has been run against Oracle but `types`; the requests are the same.
- Any refusal against Oracle: a type the company does not have, an unknown or
  ambiguous account. Offline tests only.
- `options --name` and `options --revenue-centers`: they filter what was read.
- A company without one of the types, and what Oracle answers on a family's other
  routes then. A login without the right to see API accounts. The 403 the research saw
  on `cncapiaccounts/getAvailableFeatures`.
- A failed account (`creationStatus` false): none existed.
- An STS or BI account limited to more than one location; a BI account with
  definitions permissions only; an account with a redirect URL.
- `bi show` on an account limited to a location, and `sts show` on one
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
- Every write. See "Stage 2" and "What the writes will need".

## Stage 2: the writes

Kept as it was built. Since then, in stage 3: `reset-password` sends `clearPassword`,
not `forgotPassword`; `write()` knows the other families; and the order of the first
real runs is the one under "First real runs" in stage 3, on the owner's own enterprise.

From the coordinator's brief for stage 2 (2026-12-05), with two changes the same evening
after the owner tried more in the portal:

- Build the writes that were watched, for **BI accounts only**: `update` and `create`;
  `send-details` (the portal's "Send details", which is not a password reset); and
  `reset-password` on the login page's "forgot password", seen for a BI account.
- **Nothing is sent without `--confirm`**; without it a command reads and checks and
  prints the request. `--dry-run` stays offline.
- Every ID is checked against Oracle's own lists. `update` posts the whole account and
  writes the mode as the page does, working out the present mode from the read.
  Permissions are sent once each. No retry, ever. After a write, read the account back.
- **No write was to be sent to Oracle by RaCli in this stage, and none was.** The writes
  are tested offline against a synthetic Oracle. At most 40 more reads.

### How RaCli does it

`src/api-account-writes.ts` holds the four verbs. Its requests are built in two places
only, apart from the reads it borrows from `api-accounts.ts`:

- `write()` builds a POST to one of three addresses of the BI family and nothing else:
  `biapiaccounts` (create), `biapiaccounts/{userId}` (update) and
  `biapiaccounts/sendApiDetails/{userId}`, with the user ID in UUID form. `retry`, the
  other families and anything longer are refused before a request exists.
- `forgotPassword()` builds the one request to the login service:
  `POST {auth host}/oidc-provider/v1/user/forgotPassword` with
  `{"userName", "orgName"}`, `Content-Type: application/json` and
  `X-Requested-With: XMLHttpRequest`, as the login page sent it, and **without the ID
  token**: it is sent as built, not through `session.authorize`. The host is the
  saved `authUrl`, the one `ra auth login` uses.

Every write command runs in this order: check the command line offline; pin the
company; answer `--dry-run` offline, listing the reads and the POST; ask whether the
company has the type; find the account in the list and read it whole (or, for
`create`, read the list to see that the name is free); read the BI locations and levels
and the permissions; check everything given against them; build the request; **without
`--confirm`, print it and stop**. With `--confirm`: send it once (`readBody`, so a
refusal is printed unchanged); read the account back; print what Oracle holds.

When the POST gets no answer, the command ends with exit code 10 and says that the
outcome is not known and what to read before anything else; it does not resend. When
Oracle refuses it, its answer is printed and the exit code is 11. When it was accepted
but the read afterwards fails, the output still says `sent: true` and the exit code is
11. None of the paths sends a write twice; a test sends each verb into a server that
never answers and counts one POST each.

The noun now waits 120 seconds for an answer by default, where the other nouns wait
30: a list of BI accounts took Oracle 36 seconds in stage 2, and every command for one
account reads the list first. A write that is given up early would have an unknown
outcome. `accountOptions` holds the shared options; the read verbs use it too.

`accountReader` in `api-accounts.ts` is the reading part of the read verbs (`dry`,
`get`, `begin`, `listOf`), shared with the writes so both read the same way.

#### `update`

The body is **the account as Oracle answered it**, every field, including ones RaCli
does not show (`authZRole`, any field Oracle adds), with:

- `lastSignIn`, `hierType`, `simphonyRole` and `roleId` removed, as the page does;
- `email` and `clientScopes` set to what is wanted;
- the mode written as the page writes it. By level: `isOrgAccessAllowed: true`,
  `orgLevelId` the level's ID as a number, `locationIdList: []`. By locations:
  `isOrgAccessAllowed: false`, `orgLevelId: null`, `locationIdList` the IDs as strings;
- `islocationLevel` set to match the mode (see below);
- `clientScope: "BOTH"` and `isUserDisabled: false` when the account has none (BI
  accounts have no `clientScope`; the page adds it), `redirectURLs` kept as read,
  `isApiAccountDeleted: false`.

`postable()` refuses an account whose numbers would not survive being read and
written again (anything outside the safe integers). None was met.

**The mode as it is** is worked out by `accessAsRead()` from `islocationLevel`
together with `orgLevelId` and `locationIdList`, never from `isOrgAccessAllowed`:

- by level: `islocationLevel` true, `orgLevelId` a level Oracle lists, no
  `locationIdList` (or an empty one);
- by locations: `islocationLevel` false, no `orgLevelId`, a `locationIdList` of
  distinct IDs that are all locations Oracle lists;
- anything else is refused with exit code 11, nothing is sent, and the hint says what
  was seen. All 18 BI accounts read in stage 2 are one of the two cases.

When the access is not being changed, the mode the account has is written back. When
nothing would change (the same email, access and permissions, and no duplicate IDs),
nothing is sent, with or without `--confirm`.

**`islocationLevel` is a choice made here**, and the one thing the first live update
must confirm. The page posts it back as read, so after a change from level to
locations it sent `true` with a list of locations, and its answer still said `true`.
Whether Oracle stores that field from the body or works it out is not known: a create
has no such field and the new account read `true`, which suggests Oracle works it out,
but an update was not read back after a change of mode. RaCli sends the value that
matches the mode, which is also what the page sends for every update that does not
change the mode. If Oracle took a stale `true` from the body, the next read of that
account would be unclear and `update` would refuse it, rather than guess.

The disabled account and the failed one are refused: the page locks a disabled
account and offers only "Try again" for a failed one.

#### Permissions

`wantedScopes()` checks every ID against `biapiaccounts/clientScope?type=BI`: a group's
own ID (`7000`, `7001`) and an unknown ID are refused. When any given ID is in the
group whose title ends in `totalsAndDefinitions`, every ID of the group ending in
`definitionsOnly` is added, as the page does on every save; they are named under
`addedByRule`. The IDs are sent in Oracle's order, each once. Definitions-only
permissions alone are sent as given. That Oracle accepts them alone was not seen (no
account read had definitions only); the page lets a user choose them.

`heldScopes()` reads what the account holds and removes repeated IDs. One account of
18 held 14 entries for 10 permissions; the coordinator had found the same on the
account saved three times in the browser. An `update` without `--permissions` sends the
10 once each and says `duplicatesRemoved`. An account holding an ID Oracle does not list
is refused: the permissions must then be given.

#### `create`

The body is the 14 fields the page sent, in its order, with the mode written as in
`update`. Before it is built: the name must be 1 to 25 characters without `@ < > \`,
the address 5 to 59 characters of the page's form, and no BI account may have the name
in any case. Whether a name must be unique across the types is not known; only the BI
list is read.

After the POST the new account's `userId` is taken from Oracle's answer, and nothing
else of that answer is used or printed (only its field names). The account is read by
that ID. If the answer names no account, the output says the outcome is to be checked
in the list, and nothing is sent again.

#### `send-details` and `reset-password`

`send-details` sends `POST biapiaccounts/sendApiDetails/{userId}` with an empty body and
`Content-Type: application/json` (the page names that type for every request it sends);
`Content-Length` is 0. Its answer is empty; the output gives the status and the length.
The account is read before (for the address) and after (to show that nothing in the
account changed).

`reset-password` reads the account from its own family and sends `forgotPassword` with
the account's `username` and its `orgShortName`, which must equal the saved login's
enterprise short name (ignoring case), or nothing is sent. It is allowed for all three
types, because the request names no type; only BI was tried, and the help and guide say
so. Its answer is read for `status` only: `"accepted": true` is reported as Oracle having
accepted the request, never as a mail delivered. Any other answer is reported as not
known, with exit code 11, and is not resent.

Both refuse a disabled or a failed account.

### Reads in stage 2

38 GET requests, all to `biapiaccounts`, one at a time:

- 21 by the scratch script: the list of BI accounts (it took **36.3 seconds**, which
  led to the longer timeout), each of the 18 accounts once, the hierarchy and the
  permissions. Judged offline, by counts:
  - **All 18 accounts are one of the two modes** of `accessAsRead()`: 12 by level
    (`islocationLevel` true, `orgLevelId` a level, no `locationIdList`) and 6 by
    locations (`islocationLevel` false, `locationIdList` of one location, no
    `orgLevelId`). `isOrgAccessAllowed` was false on all 18.
  - In each, `locationRefList` held the references of exactly the level or locations
    in that order.
  - All 18 held a totals permission and both definitions permissions; one held 14
    entries for 10 permissions; the others none twice. Every ID was in Oracle's list.
  - No redirect URL, no failed account; 4 disabled. Every address and name passed the
    page's own rules. No number outside the safe integers.
- 17 by the commands, with the final build, **without `--confirm`**, through a scratch
  preload that refused every request but a GET to the account families and the token
  renewal, so that no write could leave the machine whatever the command did:
  - `update` of the account holding duplicates, `--email` only: exit 0, 5 requests. The
    body was the account with `email`, `clientScopes` (the 10, once each) and
    `isOrgAccessAllowed` false → true changed, and `locationIdList: []`,
    `clientScope` and `isApiAccountDeleted` added: **exactly the difference the browser
    session showed for the page's email update**, less the duplicates.
    `duplicatesRemoved: 4`.
  - `update` of a disabled account: refused with exit code 6 after 3 requests.
  - `update` of an enabled by-locations account, `--email` only: exit 0, 5 requests.
    The mode was kept (`isOrgAccessAllowed` false, `orgLevelId` null, the same IDs as
    strings, `islocationLevel` false).
  - `create` with an unused name, a level and one definitions permission: exit 0, 4
    requests, the 14 fields.
- `send-details` and `reset-password` without `--confirm` were not run live: two
  requests were left. Offline tests only.

### Not verified in stage 2

- **Every write.** No POST of any kind has been sent by RaCli: not to the account
  families, not to the login service.
- Whether Oracle stores `islocationLevel` from the body (see above); whether it replaces
  `clientScopes` or keeps earlier duplicates; whether it accepts `locationIdList` as
  strings from RaCli as it did from the page.
- Oracle's answer to a create and its fields; a create by locations; a create or an
  update with definitions-only permissions; a name that exists.
- `send-details` and `reset-password` without `--confirm` against Oracle.
- What `forgotPassword` answers for a name Oracle does not know (RaCli only sends a name
  it has just read), and for an `STS` or `CNC` account.
- Whether the login service takes `forgotPassword` from RaCli's transport. **Answered
  since**, not by RaCli: the worker building `password` sent it once from a scratch
  script, without any cookie, for the owner's own test account, and Oracle answered 200
  `{"status":true}`. So no cookie is needed.
- What happens to tokens and signed-in integrations after a change or a reset.

### What the first live write should be watched for

The owner decides on which account and company. For each verb, in this order of risk;
every one of them is `ra api-accounts bi <verb>` but `reset-password`, which any type has:

1. **`send-details`** on an account whose owner expects the mail: one POST, status 200,
   empty answer; the account reads the same afterwards (`changed: []`). The mail is the
   "API Account Details" mail.
2. **`reset-password`**: status 200 and `"accepted": true`; the mail is "Reset your
   password" and goes to the address `show` gives. The login service was seen to take
   the request from code without cookies (see above); RaCli's own transport has not
   sent it yet.
3. **`update --email`** on a by-level account: `asAsked: true`; the next `show` reads the
   same mode as before; `clientScopes` holds each permission once.
4. **`update` from level to locations and back**, on an account that may lose access for
   a moment: after each, `asAsked: true` and, above all, **the account reads
   `islocationLevel` matching the mode**, so that a further `update` is not refused.
5. **`update --permissions`** with one totals permission: Oracle holds it with both
   definitions permissions, each once.
6. **`create`** by level: the answer has a `userId`; the new account reads with its client
   ID, `islocationLevel` true, the permissions once; the "Set your API account password"
   mail arrives. Then by locations, if wanted.

In every case, keep the command's whole output: the request it printed without
`--confirm`, and the result with it.

## Stage 3: every verb for every type

From the coordinator's brief for stage 3 (2026-12-05), widened the same day by the
owner's instruction to build as much as can be built from what is known:

- Under each of `bi`, `sts` and `cc` the same verbs: list, show, options, create,
  update, send-details, reset-password, disable, enable, delete.
- What each rests on is said in its help, in the guide's table and below: **watched**
  in a browser with Oracle's answers kept, or **built from Oracle's page code only**,
  "not yet run for real". The BI create that was watched matched the page code field
  for field; that is why the code is trusted enough to build from.
- A verb built from code must still not guess: where the code has two readings, it
  refuses and says what is open.
- `reset-password` moved from the login service's `forgotPassword` to the account
  page's own reset button, `clearPassword` (watched for BI and STS).
- disable, enable and delete need the account named a second time.
- **No POST was sent, and none may be, until the coordinator says so.** The live reads
  allowed at first were withdrawn during the stage; see "Live requests in stage 3".

### What each verb sends, and what it rests on

`{f}` is the family: `biapiaccounts`, `apiaccounts` or `cncapiaccounts`. Every write is
a POST under `/{org}/enterprise/v1/`, with the saved login (the ID token), built only
by `write()`, which knows four addresses per family and nothing else (`retry` never).

| Verb | Request | `bi` | `sts` | `cc` |
| --- | --- | --- | --- | --- |
| `create` | `POST {f}`, the page's empty account with the choices | watched | page code | page code |
| `update` | `POST {f}/{userId}`, the whole account with the changes | watched (email, level, locations); page code (permissions) | page code | watched (email); page code (role, unit) |
| `send-details` | `POST {f}/sendApiDetails/{userId}`, no body | watched | page code | page code |
| `reset-password` | `POST {f}/clearPassword/{userId}`, no body | watched | watched | assumed (see below) |
| `disable`, `enable` | `POST {f}/{userId}`, the whole account, `isUserDisabled` true or false | page code | page code | page code |
| `delete` | `POST {f}/{userId}`, the whole account, `isApiAccountDeleted: true` | page code | page code | page code |

Every write: nothing sent without `--confirm`; every value checked against Oracle's
lists; the whole account posted back on a change, as read; sent once, never retried;
read back afterwards; an outcome without an answer called unknown. A disabled account is
refused by update, send-details and reset-password (the portal locks it); a failed one
by every verb (the portal offers only "Try again", which is not built).

The page code is the copy in the research (`apiaccount.js` and its templates, C1 to
C3). It is older than the account page's reset button: `clearPassword` is not in it.

### Transaction Services: create and update (`api-account-sts.ts`)

Built from the page's `submit()` and its validators; checked against what stage 1 read
of STS accounts.

| Rule | Where it comes from |
| --- | --- |
| Name 1 to 40 characters, nothing else checked (spaces at either end and control characters refused by RaCli) | The name input's validators: `userNameValidation` = the shared `min1CharacterValidators` (length 1 to 40) for every type but BI |
| Email 5 to 59 characters, `[A-Z0-9a-z._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}` | The shared `emailValidation`; the same check as for BI |
| Client scope one of the values Oracle lists, `BOTH` when not given | `formData().clientScope` is chosen from `apiaccounts/clientScope?type=STS`; `submit()` sets `BOTH` when absent; the page's empty account has `BOTH` |
| Every location, or one or more selected locations | `submit()`: `currentSelectedlocation` `all` gives `isOrgAccessAllowed: true`, `locationIdList: []`, `orgLevelId` untouched; `selected` gives `false`, the IDs, `orgLevelId: null`, and the page refuses an empty selection |
| Location IDs sent as strings | The page sends the IDs it holds: strings from the location list, numbers as read when the selection was not reopened. Strings are what the watched BI change sent and Oracle took |
| Present mode from `isOrgAccessAllowed` with `locationIdList`; anything else refused | Stage 1 read: `true` without a list on the account for all locations, `false` with a list on the limited one; the page reads it the same way (`initialLocationSelection`). Unlike BI, where that flag was false on every account |
| Redirect addresses: at most 3, each `https://` and 5 to 256 characters of the page's character set, none twice (case-sensitive) | `redirectUrlValidation` (the regular expression is copied unchanged), `validateLength(5, 256)`, `verifyUniqueRedirectUrl`, `maxRedirectURLArrLength = 3` |
| The default redirect address is not sent and not asked for | The template shows `apiaccount://callback` in a disabled field; `submit()` sends `redirectURLs` from the added addresses only. The watched BI create sent `[]`. The research's "default redirect URL required" is that disabled field, which always has its value |
| Create body: the 14 fields of the page's empty account, as for BI | `D` in the page code, less `clientName` and `lastSignIn` (removed on create) and `hierType`, `roleId`, `simphonyRole` (removed for every type but CNC) |
| Update body: the account as read, less `lastSignIn`, `hierType`, `simphonyRole`, `roleId`; `clientScope` and `isUserDisabled` defaulted; `isApiAccountDeleted: false` | `submit()`, as for the watched BI update |

`update` replaces the redirect addresses with the ones given, or removes them all with
`--clear-redirect-urls`. The page cannot edit an address it has saved, only delete it
and add another (`canEditredirectURL`); the body is the same list either way.

**What the first real `sts create` and `sts update` must show:** the answer has a
`userId`, and the account reads back `asAsked: true`; for every location
`isOrgAccessAllowed: true` with no `locationIdList`; for selected locations `false` with
the IDs as numbers; the client scope as sent; a redirect address as sent. That Oracle
takes `orgLevelId: ""` on a create for every location, as the page sends it.

### Configuration and Content: update, create (`api-account-cnc.ts`)

**The email update was watched** (`research/api-accounts/browser-session.md`, the CNC
section): `POST cncapiaccounts/{userId}`, the detail as read with `name` dropped from
each role and five fields added, `simphonyRole` (1), `clientScope: "BOTH"`,
`isOrgAccessAllowed: true`, `locationIdList: []`, `isApiAccountDeleted: false`; no
`hierType`, no `roleId`. Answered 200 with the account. `cncUpdateBody()` builds exactly
that, and a test compares it field by field.

**`simphonyRole` is the number of the account's role, by the page code.** When the page
opens an account whose creation finished, it sets `simphonyRole = roles[0].objectNum`
and the selected unit to `roles[0].hierUnitId` (the handler of the detail GET).
`submit()` then rebuilds `roles` as `[{ objectNum: simphonyRole, hierUnitId }]`, the
unit being the one chosen in the tree or else the one read. The role dropdown is keyed
by `objectNum`. So the 1 seen was the role's own `objectNum`, which was 1; it is not a
constant. The code settles it for every role; RaCli does not refuse other numbers. A
save on an account whose role is not 1 will confirm it.

What the code does leave open, and is refused:

- **An account with no role or more than one.** `submit()` sends `roles[0]` only, so an
  account holding two would lose one. Every CNC account read held one. Refused with
  exit code 11 by update, disable, enable and delete.
- A role or unit that Oracle's lists do not hold: refused.

**`cc update --role` and `--unit`**, and **`cc create`**, are page code:

- Update: the same body as the watched one, with `roles: [{objectNum, hierUnitId}]`
  and `simphonyRole` the new role's `objectNum`.
- Create: the page's empty account `D` with `type: "CNC"`, less `clientName` and
  `lastSignIn`; for CNC the page keeps `hierType: ""`, `roleId: ""` and sets
  `simphonyRole` to the chosen `objectNum`; `roles: [{objectNum, hierUnitId}]` appended;
  `isOrgAccessAllowed: true` and `locationIdList: []` (the location choice of a type
  that is not BI stays on "all"); `clientScope: "BOTH"`; `redirectURLs: []` (the
  redirect section of the add form is switched off for CNC: `typeSelected() === 'CNC'
  && false`); `orgLevelId: ""`. 18 fields, `roles` included.
- The name follows the STS rule (`userNameValidation`, 1 to 40); the address the same
  check. The page refuses a create without a unit (`msgNoLocationSelected`) or a role
  (`msgNoRoleSelected`); both options are required.
- Any unit of the tree can be chosen: the tree (`CnC_location_selection`, from
  `getAllLocationsAndHierarchies`) is single selection with no filter on the kind, from
  the enterprise down to a revenue centre.

**What one watched CNC save must settle** (for the owner, in the browser):

1. A change of role on an existing account: the body's `roles` and `simphonyRole`
   (expected: both the new `objectNum`), and the account read afterwards.
2. A change of unit: `roles[0].hierUnitId` the chosen unit, and which units the tree
   lets one choose (expected: any).
3. A create: the body (expected: the 18 fields above, including `hierType: ""` and
   `roleId: ""`), Oracle's answer, and whether a mail goes out as for BI.
4. Whether the page's `clientScope`, `isOrgAccessAllowed` and `locationIdList` matter
   to Oracle for this type at all (they were sent and not read back).
5. Ideally: a save on an account whose role is not `objectNum` 1, to see `simphonyRole`
   take that number.

**Nothing under `cc` can be run for real by us**: the enterprise where accounts are
tested has no Configuration and Content accounts (Oracle answers 403 for the family
there), and creates are not allowed on the first company.

### disable, enable, delete

From the page code: the status is a button set bound to `formData().isUserDisabled`
(`formStatusList`: `false` active, `true` inactive), saved by `submit()` like any change:
the whole account to `POST {f}/{userId}`. Delete is the delete tab's button, the same
`submit()` with `isApiAccountDeleted: true`, and **the page shows that button only for a
disabled account** (`isUserInactive() === true`). The page takes an answer whose
`userId` is empty as a failed delete (`lblErrorDelete`).

RaCli builds the body as the type's update would with nothing changed (`asIs`), then
sets the flag. `delete` refuses an account that is not disabled, as the page does.
After a delete it reads the list of the type and reports `gone` and
`answerNamesAccount`.

**Can a delete be undone?** The page code has no request that brings an account back:
no restore, no undelete, and a deleted account is not listed. The page shows a warning
before it deletes (`deleteMsgForActiveUserSummary`, `deletemsgDetail`); the wording is in
a translation bundle that the research did not capture.

**The account is named twice.** With `--confirm`, `--confirm-name` must equal the
account name exactly as Oracle gives it (case-sensitive), compared after the account is
read. `<account>` may be a user ID or the name in any case, so a slip there cannot hit
another account unless the second name is that account's exact name too. Without
`--confirm` the option is not needed and the preview prints the name to give.

What disable does to an integration is not known, and is said so: the output assumes
the integration stops.

**What the first real runs must show:** `disable`: the account reads `isUserDisabled:
true`, status `inactive`, and nothing else changed (`changed` names only those two);
whether an integration's token still works. `enable`: back to `active`. `delete` (of
an account made for it): Oracle's answer names the `userId`, and the account is gone
from the list; its detail then answers 400.

### reset-password: the account page's reset (`clearPassword`)

`POST {f}/clearPassword/{userId}`, no body, with the saved login: answered 200, empty,
for a BI and an STS account (the record's last section). For CNC the same address is
**assumed**: not watched, and not in the copy of the page code, which is older than the
button. The help and output say so; it is the weakest of all the writes.

By the warning the page shows before it sends it, the account cannot sign in until its
password is set through the mailed link; by the owner, tokens it already holds keep
working. RaCli has tested neither. The output leads with `effect`: sign-in stops, an
integration signing in again fails until a new password is set, the link goes to the
address shown, and an unread mailbox leaves the account without a password, so check
the address first (`update --email`).

**`forgotPassword` is no longer used by this noun.** What was learned about it stays
true: it is what the login page's "forgot password" sends (`POST
{login host}/oidc-provider/v1/user/forgotPassword` with `{userName, orgName}` and
`X-Requested-With`, no login); it works from code without any cookie (sent once from a
scratch script for the owner's test account, answered 200 `{"status":true}`); and it
leaves the present password working until the link is used.

**What the first real `reset-password` must show:** 200 and an empty answer; the mail's
title and which link it carries (`root=setpwd` or `root=resetpwd`); that the account can
no longer sign in with the old password; that a token it held still works.

### send-details for STS and CNC

The page's `onSendApiDetails` posts to `{f}/sendApiDetails/{userId}` for every type
(the button is on every type's details form). Watched for BI only. **The first real
run must show** 200, an empty answer, the account unchanged, and what the mail holds
for that type (an STS account has no application server).

### Errors that name the verbs

A word after `api-accounts` that is not a type, or none, and a word after a type that
is not its verb, or none, are answered with exit code 6 and what there is: the three
types, or the verbs of that type, and for a verb under no type the three commands that
have it. The noun and each type carry a hidden variadic argument for this, rather than
`allowExcessArguments`, which Commander passes on to every subcommand and would let a
verb take words it should refuse.

### Live requests in stage 3

(The live runs of stage 4 are in their own section.)

Before the owner's rule below: `ra api-accounts types` once (three GET, answered 200;
the first run of `types` as a command), and once `ra api-accounts bi list extra` by
mistake, while checking that a stray word is refused (it was not, at that moment; the
fault is fixed and tested): two GET, the feature flag and the BI list, answered 200.
Both on the first company, with a token renewal. Nothing since. No POST.

### Not verified in stage 3

- **Every write**: none has been sent by RaCli.
- Everything built from page code (the guide's table), and `cc reset-password`, which
  rests on neither code nor a watch.
- **Nothing under `cc`**: it cannot be run for real for now (see above).
- What disable, enable and a reset do to an integration's tokens.
- Oracle's answer to any create, update, status change or delete beyond the ones
  watched; the text of the page's delete warning.

### First real runs

Run on 2026-12-06: see "Stage 4". What follows is the plan as it was made.

**Live testing of accounts is done only on the owner's own enterprise**, reads as well
as writes. **No new account may ever be created on the first company**, by anyone, for
any reason. The owner's enterprise has BI and Transaction Services accounts and no
Configuration and Content.

Proposed order, from least to most risk, each first without `--confirm` and the whole
output kept:

1. Reads there: `types`, `bi list`, `sts list`, `bi options`, `sts options`, `show` of
   an account of each type: the shapes match the first company's.
2. `bi create` by level, of an account made for the tests (watched): the account to
   work on from then on. Then `sts create` with `--all-locations` (page code).
3. `send-details` on each (BI watched, STS page code).
4. `update --email` on each; then `bi update` level → locations → level (watched),
   checking `islocationLevel`; then `sts update` all → selected → all and a client
   scope (page code); then `bi update --permissions` (page code); then an `sts` redirect
   address added and cleared.
5. `reset-password` on each test account (watched), with the mailbox read, and the
   password set again with `ra password set`.
6. `disable`, then `enable`, on each test account (page code).
7. `delete` of each test account, disabled first (page code): the last, as it cannot
   be undone.

Nothing under `cc`.

## Stage 4: the first real writes

On the owner's own enterprise, 2026-12-06, on the coordinator's instruction, in the order
proposed under "First real runs" in stage 3. Rules: the active company checked before
every command; writes only on two accounts made for the run, `RACLI_TEST_BI` and
`RACLI_TEST_STS`, whose address was that of the owner's own BI test account (taken at run
time, written nowhere); every other account read-only; one write at a time, never
retried; at the end both test accounts disabled and deleted and every other account as
before. The enterprise has BI and Transaction Services accounts; the question whether it
has Configuration and Content accounts is answered 403. Its Oracle reports itself as
`EBO 20.4.1.0.00007.20260902064312` (`x-server-version`).

Every command ran through a scratch preload that let through the token renewal, GETs to
the three account families, and at most one POST per process, only to the exact address
named for that command; it counted reads and writes against the budget. The log of every
write, kept outside the repository, has the command, Oracle's status, what the read-back
showed and what differed.

22 writes and 160 reads (the last read for the question under "Oracle's own guide"). In short:

| Step | Writes | Oracle | Read back |
| --- | --- | --- | --- |
| create | `bi create` by level with one totals permission; `sts create --all-locations` | 200, the account | as asked: a client ID at once; BI `islocationLevel` true and the three permissions; STS every location, scope `BOTH` |
| send-details | both | 200, empty | unchanged |
| update | `--email` to an `@example.invalid` address and back (no mail to anyone else); BI level → location → level with `--permissions`; STS every location → one location with `--client-scope LOCAL` → every location with `BOTH` and a redirect address → `--clear-redirect-urls` | 200, the account, except one (below) | as asked every time |
| reset-password | both | **404** `RESOURCE_NOT_FOUND` | nothing changed |
| disable, enable, disable | both | 200 | only `isUserDisabled` and the status changed |
| delete | both | 200, the account | gone from the list; the answer named the account |

**The page code held.** Every body built from it (STS create and update, the status
verbs, delete) was taken as built; no field read back differently from what was asked.
The bodies watched for BI were taken as well, and `--permissions`, never watched, did
what the page code said: one totals permission and both definitions permissions, each
once.

What was learned:

- **A refused update can be saved in part.** `sts update --locations <a location>
  --client-scope LOCAL --email <address>` was answered HTTP 500
  `{"code":"RESOURCE_CREATE_FAILED","message":"locConfiguration.not.found"}`. A read
  afterwards found locations and scope as before, **but the new address saved**. Since
  then every write that Oracle refuses or does not answer reads the account again (a
  create or a delete: the list) and ends with what changed, before and after, under
  `error.details` (`send` with `accountCheck` or `listCheck`).
- **`locConfiguration.not.found`** is one of the answers the page code knows for a
  create. Here it came to an update, for a location that is not set up for Transaction
  Services: the same update for the company's other location was taken. The BI family
  took the first location without complaint.
- **The reset is not in this Oracle version.** `clearPassword` was answered 404
  `RESOURCE_NOT_FOUND`, "Cannot connect to the URL you specified. Check the URL and try
  again." for both accounts, and nothing changed. The coordinator found the cause in the
  `x-server-version` header: the reset was watched working on an environment reporting
  `EBO 20.4.2.0.00002.20261111172725`, and this one reports
  `EBO 20.4.1.0.00007.20260902064312` (built in September). The copy of the page code
  RaCli has is older than the button, which fits. `reset-password` now says this when it
  meets that answer, gives the version, and says the password is untouched. **Decided
  by the owner:** `reset-password` stays on the account page's own request, with no
  fallback; the button is expected on every environment. On a version without it, an
  API account's password is reset from the portal's login page ("Can't sign in?", the
  "forgot password" request), with the account name and the enterprise short name, not
  through `ra`. That request is a different thing: it leaves the old password working
  until the link is used.
- **Oracle changes the order of permission IDs.** After a disable the BI account held
  the same four IDs in another order. `differs()` now ignores the order of
  `clientScopes`, `locationIdList` and `locationRefList` when it says what changed.
- `send-details` was taken for accounts whose password had never been set.
- A new account reads `isOrgAccessAllowed: false` on BI whatever its mode, as stage 2
  found; on STS it reads `true` for every location and `false` with `locationIdList` (as
  numbers) for selected ones.
- Oracle's answers to create, update and delete are the account (BI 19 to 23 fields, STS
  18), including `isApiAccountDeleted`, `isClientDisabled` and `authZRole`.
- A 403 to the feature question for a type (CNC here) printed Oracle's raw answer; it is
  now a plain refusal, exit code 6, "Oracle does not let this login see CNC accounts".

**End state:** both test accounts deleted. The final `bi list` and `sts list` held the 2
and 3 accounts that were there before, every field identical to the lists read before
the first write.

**Afterwards, redirect addresses for BI** (built for `bi` and `cc` from the page code, which
gives every type the field): one more test account, `RACLI_TEST_BI_RU`, created with a
redirect address, the address replaced, then cleared, the account disabled and deleted.
Five writes, all 200 and as asked; the other BI accounts identical before and after.
`types` now gives `serverVersion`, the `x-server-version` header as Oracle sends it, and
showed `EBO 20.4.1.0.00007.20260902064312` there. Totals of stage 4: 27 writes, 196 reads.

**Not run for real:** anything under `cc` (no such accounts there); `reset-password`
(not in this version); `create` by locations; a create for a location without
Transaction Services. What disable does to a signed-in integration was not tested: no
integration used the test accounts.

**Version dependence.** Reads ran on both environments with the same shapes; writes on
20.4.1 only. Every request built from the page code copy existed on 20.4.1. A request
first seen on a newer version (the reset) can be missing on an older one; one present
in the copy could in principle be gone in a newer one, though none was seen. Where a
request was watched, the version it was watched on is worth keeping with it.

## Oracle's own guide

Oracle's Reporting and Analytics User Guide, release 20.1, chapter "API Accounts"
(`c_API_accounts`, `t_api_permission`, `c_BI_API_permissions`,
`c_STSG2_API_permissions`, `t_api_cc_add`, `t_api_user_acct_edit`), was read by another
worker on 2026-12-06. What it says is Oracle's description of the portal, **not what
RaCli has seen**; where it is used in the guide, the guide says so.

- **The right to administer API accounts is given per type** (Roles, Privileges, API
  Accounts, then the types). So a 403 to a family's feature question can mean the
  login's role may not administer that type, not only that the company has none. The
  commands now say both: `types` in its note for a family answered 403, and every
  other command in its refusal ("Oracle refused this login CNC accounts ...: either the
  company has no such accounts, or the login's role may not administer them"). On the
  owner's enterprise, which has no such accounts as far as anyone knows, it is 403.
- **Labels.** `7009` is "Point-of-sale definitions" ("All point of sale definitions"),
  `7010` "Personal Identifiable Information" ("Definitions with personal identifiable
  information"). The guide's permission table has a column with what each permission
  covers, from Oracle's guide. The type selector calls CNC "Content and Configuration
  API"; the chapter's own headings say "Configuration and Content API". `ra` keeps the
  latter.
- **Totals permissions and personal information.** The guide says any totals permission
  "also grants the API account access to all the point of sale definitions"; it does
  not name personal identifiable information. The page adds both definitions
  permissions (`7009` and `7010`) and so does RaCli. The guide now says that a totals
  permission brings `7010` with it, and that an account that must not have it can have
  no totals permission.
- **Client scope**: BOTH is location-based and cloud-based APIs, LOCAL location-based,
  CLOUD cloud-based. Not tested.
- **BI level or locations**: a level covers every location under it and follows the
  hierarchy as it changes; selected locations do not grow when locations are added.
- **STS "Selected" has a Hierarchy tab, to grant an entire level.** Checked against the
  page code and one read on the owner's enterprise: `apiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy`
  answers 200 with levels (`type: 1`) and locations (`type: 0`), in the BI shape; the
  page hands both addresses to its chooser (`oj-rna-hierachy-selection-cca`). But
  `locationApplyButton()` keeps only the selected items whose `type` is 0: picking a
  level selects the locations under it, and only those are sent. An STS account holds
  locations, never a level, so it does not follow the hierarchy. No contradiction with
  RaCli's all-or-selected; RaCli has no way to pick by level for STS (the locations
  under a level can be given with `--locations`).
- **And when every item is selected,** the chooser sets `isAll` (its
  `applyFilterEvent`: the count selected equals the count offered), and `submit()` then
  sends "every location" (`isOrgAccessAllowed: true`, no list) for a type that is not
  BI. RaCli sends the locations given, also when they are all of them. Not changed;
  the difference is that such an account would not follow new locations.
- **Redirect addresses for BI and CNC.** The guide shows "Add Redirect URL" for all three
  types. In the page code copy, the redirect template (`redirectURL`) has no condition
  on the type: it is the "Redirect URLs" tab of an existing account (the handoff of the
  first browser session saw that tab on a BI account) and is saved by the same
  `submit()`, `redirectURLs` from that list. Only an older CNC-only block in the add
  form is switched off (`typeSelected() === 'CNC' && false`). So the page code lets a
  BI and a CNC account have redirect addresses as an STS account does; it is not a
  version difference as far as the copy shows. RaCli now builds `--redirect-url`
  for every type, by the same rules: run for real for `sts` and `bi`, page code for `cc`.
- **Not in the guide at all:** deleting an account, and resetting an API account's
  password. Nothing there settles the reset on a version without the button.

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

### Resetting a password (`ra api-accounts reset-password`)

Decided with the owner on 2026-12-05: resetting an API account's password is an
administrator's action, needs a login, and is a verb of this noun. Because it needs a
login, the command knows the account's email address and tells the user where the link
goes. There is no anonymous "request a reset" command. Setting a password from an
emailed link is the one step without a login and is its own noun, `password`, with
`ra password set`; it is not part of this noun.

- **Seen: the login page's "forgot password" works for an API account.** One request
  to the login service, with no login and no Authorization header:
  `POST {login host}/oidc-provider/v1/user/forgotPassword`,
  `Content-Type: application/json`, `X-Requested-With: XMLHttpRequest`, body
  `{"userName": <the account's name>, "orgName": <the enterprise short name>}`.
  Answer 200, `{"status":true}`. The browser sent only the login page's own state
  cookies.
- Seen: Oracle then mails "Reset your password" to the account's address, with a link
  to the login host (`root=resetpwd`). The account page's "Send details" is not this
  (above).
- Seen for one BI account. The request names no type.
- Seen since: it works without any cookie. Sent once from a scratch script for the
  owner's own test account, it was answered 200 `{"status":true}`.
- Unknown: the answer for a name that does not exist; whether it ends the present
  password or the account's tokens before the new one is set; how long the link is
  valid.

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
