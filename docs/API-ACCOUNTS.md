# API accounts

An API account is what an integration signs in with to call one of the customer's
Simphony APIs: a till integration that orders and pays, an export that reads sales, a
tool that maintains the menu. Each account has a name, an email address, a client ID,
and limits on what it may reach. In the portal they are under Administration, API
Accounts.

An account belongs to one type, and each type is one API:

| `--type` | The API | What limits an account |
| --- | --- | --- |
| `STS` | Simphony Transaction Services | All locations or selected locations; a client scope. |
| `BI` | Business Intelligence API | One level of the hierarchy or selected locations; data access permissions. |
| `CNC` | Configuration and Content API | A Simphony role at one unit of the hierarchy. |

`ra api-accounts` reads them: which types the company has, the accounts of a type, one
account in full, and what Oracle offers when an account is set up. This guide is
written for an agent using the `ra` command. How it works inside is in
API-ACCOUNTS-NOTES.md in the source repository.

**Everything here only reads.** Creating, changing, disabling and deleting an account,
and sending its details or a password link by email, are not possible yet: see "What is
not possible yet". The noun is in progress and its commands may still change.

The commands were run against a live system on one company that has all three types.
What could not be checked is listed under "What is not known".

## The steps

```sh
ra api-accounts types                             # 1. which types Oracle offers for the company
ra api-accounts list                              # 2. the accounts of every type offered
ra api-accounts show <account> --type <type>      # 3. one account: status, client ID, email, what it may reach
ra api-accounts options --type <type>             #    what an account of that type can be given
```

The commands run against the active company and need a saved login: see
`ra docs company` and `ra docs auth`. Requests are sent one at a time and without
retries. Nothing is saved or cached.

**No password or secret is ever shown, because Oracle does not send one.** The client ID
and the email address are shown. A client ID identifies the account; it is not a secret,
but it is the customer's: do not copy it anywhere it is not needed.

## Which types the company has

```sh
ra api-accounts types
```

```json
{ "count": 3,
  "types": [
    { "type": "STS", "api": "Simphony Transaction Services", "flag": "simphonyEnabled", "enabled": true },
    { "type": "BI", "api": "Business Intelligence API", "flag": "biApiEnabled", "enabled": true },
    { "type": "CNC", "api": "Configuration and Content API", "flag": "cncapiEnabled", "enabled": false }
  ] }
```

`type` is the value `--type` takes; upper and lower case are treated alike. `enabled`
says whether Oracle offers accounts of that type for the active company, and `flag` is
the name of Oracle's own field behind it. A company need not have all three: run `types`
rather than assume.

If Oracle refuses the question for a type, that type is shown with `"enabled": false`
and the HTTP status under `http`, and a `notes` line says so. It usually means the login
may not see that type. The other types are still answered.

The three type values are fixed in `ra`; Oracle has no list of them. Every other
command asks Oracle first whether the company has the type, and refuses with exit code 6
when it does not, before anything else is read.

## Listing accounts

```sh
ra api-accounts list
ra api-accounts list --type BI
```

Without `--type` the command reads the accounts of every type Oracle offers; with it,
of that type only.

```json
{
  "types": ["STS", "BI"], "notOffered": ["CNC"], "count": 3,
  "accounts": [
    { "userId": "11111111-1111-4111-8111-111111111111", "username": "Synthetic_Till", "type": "STS", "status": "active", "isUserDisabled": false, "creationStatus": true, "activeTokens": 3, "lastSignIn": "2026-01-31T08:30:22", "clientId": "c3ludGhldGljLWNsaWVudA==", "clientScope": "BOTH" },
    { "userId": "22222222-2222-4222-8222-222222222222", "username": "Synthetic_Kiosk", "type": "STS", "status": "inactive", "isUserDisabled": true, "creationStatus": true, "activeTokens": 0, "clientId": "c3ludGhldGljLWNsaWVudDI=", "clientScope": "CLOUD" },
    { "userId": "33333333-3333-4333-8333-333333333333", "username": "Synthetic_Export", "type": "BI", "status": "active", "isUserDisabled": false, "creationStatus": true, "activeTokens": 12, "lastSignIn": "2026-01-30T23:59:59", "clientId": "c3ludGhldGljLWNsaWVudDM=", "clientScopes": ["7002", "7009", "7010"], "orgLevelId": 70001, "locationIdList": [70001] }
  ]
}
```

One account per line, in the order Oracle gives them. The fields carry Oracle's names,
except `status`:

| Field | What it is |
| --- | --- |
| `userId` | The account's ID. `show` takes it. |
| `username` | The account name. `show` takes it too. |
| `type` | `STS`, `BI` or `CNC`. |
| `status` | `active`, `inactive` or `failed`. Not sent by Oracle: see below. |
| `isUserDisabled` | `true` when the account has been disabled. |
| `creationStatus` | `false` when Oracle could not finish creating the account. |
| `isClientDisabled` | `CNC` only. What it stands for beside `isUserDisabled` is not known. |
| `activeTokens` | How many of the account's tokens are valid at the moment. A count, never a token. |
| `lastSignIn` | When the account last signed in. Absent when it never did. Oracle gives no time zone. |
| `clientId` | The client ID the integration signs in with. |
| `clientScope` | `STS` only: `BOTH`, `LOCAL` or `CLOUD`. See "What Oracle offers". |
| `clientScopes` | `BI` only: the IDs of the account's data access permissions. |
| `orgLevelId`, `locationIdList` | `BI` only: the ID of the level or location the account is limited to. In the list both held the same single ID; `show` says which kind it is. |

**`status` is worked out the way the portal's page does it**, from two of Oracle's
fields: `creationStatus` true and `isUserDisabled` false is `active`; `creationStatus`
true and `isUserDisabled` true is `inactive`; anything else is `failed`. The page shows
the same three words in its Status column.

The list does not say which locations an `STS` account may reach, and holds no email
address: `show` does.

There is no search. Oracle's page searches account names in the browser, in a list it
has already read; read the list and look. A list can take Oracle ten to twenty seconds.
If the command ends with exit code 10, raise `--timeout` (in seconds, at most 300).

## One account

```sh
ra api-accounts show Synthetic_Till --type STS
ra api-accounts show 33333333-3333-4333-8333-333333333333 --type BI
```

`<account>` is the account's `userId` or its whole `username`, as `list` prints them.
Upper and lower case are treated alike. `--type` is required, because Oracle keeps each
type apart; `list` gives every account's type.

- A part of a name is refused. The error says how many accounts contain the text and
  names up to five of them: give the whole name.
- A name that two accounts of the type share is refused, and the error lists their
  `userId`s: give the `userId`. If the two differ only in upper and lower case, the
  exact spelling selects one.
- A name or ID Oracle does not list under that type is refused with exit code 6. The
  account may be of another type.

```json
{
  "type": "STS",
  "account": {
    "userId": "11111111-1111-4111-8111-111111111111",
    "username": "Synthetic_Till",
    "type": "STS",
    "status": "active",
    "isUserDisabled": false,
    "creationStatus": true,
    "activeTokens": 3,
    "lastSignIn": "2026-01-31T08:30:22",
    "email": "integration@example.invalid",
    "clientId": "c3ludGhldGljLWNsaWVudA==",
    "clientName": "SYN_Synthetic_Till",
    "orgShortName": "SYN",
    "authenticationServer": "https://auth.example.invalid",
    "redirectURLs": [],
    "clientScope": "BOTH",
    "isOrgAccessAllowed": false,
    "locationIdList": [70001]
  },
  "access": {
    "locationScope": "selected",
    "locations": [
      { "id": "70001", "locationName": "Synthetic Harbour", "locRef": "101", "parentId": "7001", "parentLabel": "Synthetic North" }
    ]
  }
}
```

`account` holds Oracle's fields. Beside those of the list:

| Field | What it is |
| --- | --- |
| `email` | The account's email address. The portal emails an account's details to it. |
| `clientName` | Oracle's name for the client: the enterprise short name, an underscore and the account name. |
| `orgShortName` | The enterprise short name the integration signs in under. |
| `authenticationServer` | The address of the sign-in server the integration uses. |
| `applicationServer` | The address of the API itself. Absent for `STS`: Oracle gives none there. |
| `redirectURLs` | The account's redirect URLs. Empty on every account that was read. |
| `isOrgAccessAllowed` | `STS`: `true` means every location. Do not read it on a `BI` account: it was `false` on all of them, whatever they were limited to. |
| `locationIdList` | The IDs of the locations the account is limited to. |
| `locationRefList` | `BI` only: the location reference of each of those locations, or of the level. |
| `islocationLevel` | `BI` only: `true` when the account is limited to a level, `false` when to locations. |
| `orgLevelId` | `BI` only: the ID of that level. |
| `roles` | `CNC` only: `objectNum` is a Simphony role, `hierUnitId` the unit of the hierarchy it is given at. |

`access` says the same in words. It is `ra`'s reading of the fields above, with the
names Oracle's own lists give those IDs:

| Type | `access` holds |
| --- | --- |
| `STS` | `locationScope`: `all` or `selected`. With `selected`, `locations`: each with `id`, `locationName`, `locRef` and its parent level. |
| `BI` | `locationScope`: `level` or `locations`. With `level`, `level`: its `id`, `locationName`, `locRef` and `numTotalLocations`, the number of locations under it. With `locations`, `locations` as for `STS`. Then `dataAccess`: `totalsAndDefinitions` or `definitionsOnly`, and `permissions`: each with `id`, `title` and `group`. |
| `CNC` | `roles`: for each role its `objectNum` and `role` (the name), and the unit's `hierUnitId`, `hierType` and `unit` (the name). |

An ID that Oracle's lists do not hold is shown as `{ "id": ..., "listed": false }`.

`dataAccess` follows the portal's page: an account with any permission of the totals
group has `totalsAndDefinitions`; an account with definitions permissions only has
`definitionsOnly`. Every account with a totals permission also held both definitions
permissions: the page adds them by itself.

The command asks Oracle whether the company has the type, reads the type's list to find
the account, reads the account, and then reads the lists that name its IDs: four
requests for `STS` (three when the account may reach every location), five for `BI` and
`CNC`. `lastSignIn` comes from the list; the account itself does not carry it.

## What Oracle offers

```sh
ra api-accounts options --type STS
ra api-accounts options --type BI
ra api-accounts options --type CNC
ra api-accounts options --type BI --name harbour
```

What an account of the type can be given, with Oracle's own IDs and values. These are
the IDs an account holds, so the same lists explain what `show` and `list` print.

Every type has `connection`: the values an integration needs beside the account.

| Field | What it is |
| --- | --- |
| `enterpriseShortName` | The enterprise short name. |
| `authenticationServer` | The address of the sign-in server. |
| `applicationServer` | The address of the API. Empty for `STS`: Oracle gives none, and the portal shows "Automatically". |

### STS

```json
{
  "type": "STS",
  "connection": { "enterpriseShortName": "SYN", "authenticationServer": "https://auth.example.invalid", "applicationServer": "" },
  "clientScope": ["BOTH", "LOCAL", "CLOUD"],
  "locations": { "count": 2, "items": [
    { "id": "70001", "locationName": "Synthetic Harbour", "locRef": "101", "parentId": "7001", "parentLabel": "Synthetic North" },
    { "id": "70002", "locationName": "Synthetic Station", "locRef": "ST-2", "parentId": "7001", "parentLabel": "Synthetic North" }
  ] }
}
```

- `clientScope`: the values an account's `clientScope` can have. The portal labels them
  Both, Local and Cloud. Oracle sends only the values; what each one allows is not
  established.
- `locations`: the locations an account can be limited to. An account may reach all
  locations, or the selected ones.

### BI

- `permissions`: the data access permissions, in two groups. `groups` gives the two
  groups with their IDs; `items` gives each permission with its `id`, its `title` and
  the `group` it belongs to. An account's `clientScopes` holds the `id`s.
- `levels`: the levels of the customer's hierarchy an account can be limited to, each
  with `id`, `locationName`, `locRef` and `numTotalLocations`.
- `locations`: the locations an account can be limited to.

An account is limited either to one level or to selected locations.

Oracle sends keys of its own texts as titles, not the texts. These were seen, with the
labels the portal shows where they are known:

| `id` | `title` | Group | Portal label |
| --- | --- | --- | --- |
| `7002` | `biapi.salesAndOperations` | totals and definitions (`7000`) | Sales And Operations |
| `7003` | `biapi.kitchenPerformance` | totals and definitions | Kitchen Performance |
| `7004` | `biapi.cashManagement` | totals and definitions | Cash Management |
| `7005` | `biapi.employeePerformance` | totals and definitions | Employee Performance |
| `7006` | `biapi.laborGeneral` | totals and definitions | Labor General |
| `7007` | `biapi.fiscal` | totals and definitions | Fiscal |
| `7008` | `biapi.extensibility` | totals and definitions | Extensibility |
| `7033` | `biapi.employeeTCDandPayRates` | totals and definitions | Employee Time Card Details and Pay Rates |
| `7009` | `biapi.pointOfSaleDefinitions` | definitions only (`7001`) | not recorded |
| `7010` | `biapi.personalIdentifiableInformation` | definitions only | not recorded |

Read the list from Oracle rather than rely on this table: it can differ between
versions and companies.

### CNC

- `roles`: the Simphony roles an account can be given, each with `objectNum` and `name`.
  They are the customer's own roles.
- `units`: the units of Simphony's hierarchy a role can be given at, each with
  `hierUnitId`, `hierType` (`Enterprise`, `Zone` or `Location`), `name`,
  `hierUnitObjNum` and `parentHierUnitIds`, the units it sits under. A location is
  listed once, with the enterprise and every zone it belongs to as parents.
- Revenue centres are units too, and there are many. They are counted under
  `revenueCenters` and listed only with `--revenue-centers`.

An account has one role at one unit.

### Narrowing the lists

`--name <text>` keeps only the locations, levels and units whose name contains the
text; upper and lower case are treated alike. Permissions, roles, client scope and
connection values are not narrowed.

### Locations, their IDs and their references

**`options` lists every location of the company with its name and its location
reference.** One line of `locations` holds three things about a location together:

| Field | What it is |
| --- | --- |
| `id` | The ID an API account is limited by. It belongs to API accounts only. |
| `locationName` | The location's name. |
| `locRef` | The location reference: the customer's own short code for the location in Simphony. The Transaction Services log of `ra api-activity` names locations by such a reference. |

So this list is where `ra` translates a location reference into a name, and a name
into a reference:

```sh
ra api-accounts options --type STS --name harbour
```

**The `id` here is not the location ID that `ra reports`, `ra subjects` and `ra checks`
take.** They are different numbers for the same location, and neither is the
reference. Use this `id` with API accounts and nowhere else.

To get from a location reference to the ID the other nouns take, go by the name:

1. Find the reference under `locRef` in `ra api-accounts options --type STS` and read
   its `locationName`.
2. Find that name in `ra checks options` or `ra subjects lookup locations` and read
   the ID there.

On the one company where the two lists were compared, all 183 locations had the same
name in both, and each name occurred once. Nothing makes names unique in general: if a
name occurs twice, ask the user which location is meant.

The `BI` list held a few locations more than the `STS` list. The references of levels
are texts of the customer's, not location references.

## When something goes wrong

`ra` prints Oracle's own answer unchanged on stdout when Oracle refuses a request, adds
a line on stderr saying what was being read, and ends with exit code 11 (or 9 when
Oracle no longer accepts the login: see `ra docs auth`). Nothing is sent after a
refusal, and nothing is retried.

| What you see | What it means |
| --- | --- |
| Exit 6, "--type takes one of" | The type is not `STS`, `BI` or `CNC`. |
| Exit 6, "Oracle does not offer ... accounts" | The company does not have that API. `ra api-accounts types` shows which it has. |
| Exit 6, "No ... account has the name or userId" | Not in Oracle's list for that type. Check the spelling and the type. |
| Exit 6, "... accounts are named" | Several accounts share the name: give the `userId` from the error. |
| Exit 6, other | The command line is wrong; the message says what. Nothing was sent. |
| Exit 10, "did not deliver" | No answer within `--timeout`, or no connection. Lists can be slow: raise `--timeout`. |
| HTTP 400, `VALIDATION_ERRORS`, on an account | Oracle does not know that `userId` under that type. It can only happen when the account was deleted while the command ran. |
| Exit 11, "unexpected shape" | Oracle answered something this version cannot read. Nothing of it is printed. |

`--dry-run` shows the requests a command would send without sending anything. `--quiet`
leaves out the `HTTP <status>` lines on stderr. `--timeout` is in seconds, 30 by default.

## What is not possible yet

- **Creating an account.**
- **Changing an account**: its email address, its locations, level, permissions, client
  scope, role or redirect URLs.
- **Disabling or enabling an account.**
- **Deleting an account.**
- **Sending an account's details by email, or resetting its password.**
- **Trying again to create an account whose status is `failed`.**

None of these is built, and `ra` sends nothing that could do any of them. They are
planned. Until then they are done in the portal, under Administration, API Accounts.
Do not try them by other means: a wrong request can create an account, send an email
to the account's owner or break a live integration.

Also not possible:

- **Reading a password, a secret or a token.** Oracle does not send any, in any answer
  these commands read.
- **Searching accounts** by a part of a name, by location or by email address. Read the
  list.
- **All types in one `show` or `options`.** One type per command.
- **Other kinds of account.** Portal users are not API accounts and are not here.

## What is not known

- What `LOCAL` and `CLOUD` allow, beyond their names.
- What `isClientDisabled` stands for, and the time zone of `lastSignIn`.
- What a `failed` account looks like in full: none existed. An account read in the
  portal once answered HTTP 500; whether that was a failed one is not known.
- An `STS` account limited to several locations, and a `BI` account limited to several:
  every limited account that was read had one location or one level.
- A redirect URL on an account: every account read had none.
- How Oracle answers when the company does not have a type, or when the login may not
  see API accounts. The company that was read has all three types.
- Whether every location in the Transaction Services log of `ra api-activity` is a
  `locRef` of this list. The two were not compared value by value.
- Whether more account types exist. Oracle's answers carry a fourth flag,
  `ctapiEnabled`; it was false, and `ra` knows no type for it. If it is ever true,
  `types` says so in a note.
- Whether any of this differs on another company or in another Oracle environment.
  Everything was read on one company.
