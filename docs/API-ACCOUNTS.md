# API accounts

An API account is what an integration signs in with to call one of the customer's
Simphony APIs: a till integration that orders and pays, an export that reads sales, a
tool that maintains the menu. Each account has a name, an email address, a client ID,
and limits on what it may reach. In the portal they are under Administration, API
Accounts.

An account belongs to one type, and each type is one API:

| Type | Oracle's value | The API | What limits an account |
| --- | --- | --- | --- |
| `bi` | `BI` | Business Intelligence API | One level of the hierarchy or selected locations; data access permissions. |
| `sts` | `STS` | Simphony Transaction Services | All locations or selected locations; a client scope. |
| `cc` | `CNC` | Configuration and Content API | A Simphony role at one unit of the hierarchy. |

**This noun reads noun, type, verb**, where the other nouns of `ra` read noun, verb:
the type is the word after `api-accounts`, and the verb comes after the type.

```sh
ra api-accounts bi list
ra api-accounts sts show Synthetic_Till
ra api-accounts cc options
```

The type is written in lower case: `bi`, `sts` or `cc`. Each type has its own verbs,
and `ra api-accounts <type> --help` lists them. In the output, `type` is Oracle's own
value, so a `cc` account says `"type": "CNC"`. Only `types` works across the types.

`ra api-accounts` reads them: which types the company has, the accounts of a type, one
account in full, and what Oracle offers when an account is set up. It also creates and
changes Business Intelligence accounts, and has Oracle mail an account its connection
details or a link to reset its password: see "Changing accounts". This guide is
written for an agent using the `ra` command. How it works inside is in
API-ACCOUNTS-NOTES.md in the source repository.

The noun is in progress and its commands may still change. The reading commands were
run against a live system on one company that has all three types. **The commands that
change something have not yet been sent to Oracle by `ra`**: they are built from what
Oracle's own page was seen sending, and were run against Oracle only up to the point
where they would send. What could not be checked is listed under "What is not known".

## The steps

```sh
ra api-accounts types                       # 1. which types Oracle offers for the company
ra api-accounts <type> list                 # 2. the accounts of one type
ra api-accounts <type> show <account>       # 3. one account: status, client ID, email, what it may reach
ra api-accounts <type> options              #    what an account of that type can be given
```

| Verb | `bi` | `sts` | `cc` |
| --- | --- | --- | --- |
| `list`, `show`, `options` | yes | yes | yes |
| `create`, `update`, `send-details` | yes | not yet | not yet |
| `reset-password` | yes | yes, not yet tried | yes, not yet tried |

A verb that is not there for a type does not exist under it: `ra api-accounts sts
create` is an unknown command. See "What is not possible yet" for why.

To change something, see "Changing accounts": every such command sends nothing until
it is given `--confirm`.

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
    { "type": "STS", "command": "ra api-accounts sts", "api": "Simphony Transaction Services", "flag": "simphonyEnabled", "enabled": true },
    { "type": "BI", "command": "ra api-accounts bi", "api": "Business Intelligence API", "flag": "biApiEnabled", "enabled": true },
    { "type": "CNC", "command": "ra api-accounts cc", "api": "Configuration and Content API", "flag": "cncapiEnabled", "enabled": false }
  ] }
```

`type` is Oracle's value for the type and `command` is how to reach its accounts. `enabled`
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
ra api-accounts sts list
ra api-accounts bi list
ra api-accounts cc list
```

One type per command. There is no list across the types: run `types` to see which the
company has, and `list` for each.

```json
{
  "type": "STS", "count": 2,
  "accounts": [
    { "userId": "11111111-1111-4111-8111-111111111111", "username": "Synthetic_Till", "type": "STS", "status": "active", "isUserDisabled": false, "creationStatus": true, "activeTokens": 3, "lastSignIn": "2026-01-31T08:30:22", "clientId": "c3ludGhldGljLWNsaWVudA==", "clientScope": "BOTH" },
    { "userId": "22222222-2222-4222-8222-222222222222", "username": "Synthetic_Kiosk", "type": "STS", "status": "inactive", "isUserDisabled": true, "creationStatus": true, "activeTokens": 0, "clientId": "c3ludGhldGljLWNsaWVudDI=", "clientScope": "CLOUD" }
  ]
}
```

A `bi` account in the list:

```json
{ "userId": "33333333-3333-4333-8333-333333333333", "username": "Synthetic_Export", "type": "BI", "status": "active", "isUserDisabled": false, "creationStatus": true, "activeTokens": 12, "lastSignIn": "2026-01-30T23:59:59", "clientId": "c3ludGhldGljLWNsaWVudDM=", "clientScopes": ["7002", "7009", "7010"], "orgLevelId": 70001, "locationIdList": [70001] }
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
| `isClientDisabled` | `cc` only. What it stands for beside `isUserDisabled` is not known. |
| `activeTokens` | How many of the account's tokens are valid at the moment. A count, never a token. |
| `lastSignIn` | When the account last signed in. Absent when it never did. Oracle gives no time zone. |
| `clientId` | The client ID the integration signs in with. |
| `clientScope` | `sts` only: `BOTH`, `LOCAL` or `CLOUD`. See "What Oracle offers". |
| `clientScopes` | `bi` only: the IDs of the account's data access permissions. |
| `orgLevelId`, `locationIdList` | `bi` only: the ID of the level or location the account is limited to. In the list both held the same single ID; `show` says which kind it is. |

**`status` is worked out the way the portal's page does it**, from two of Oracle's
fields: `creationStatus` true and `isUserDisabled` false is `active`; `creationStatus`
true and `isUserDisabled` true is `inactive`; anything else is `failed`. The page shows
the same three words in its Status column.

The list does not say which locations an `sts` account may reach, and holds no email
address: `show` does.

There is no search. Oracle's page searches account names in the browser, in a list it
has already read; read the list and look. A list can take Oracle more than half a
minute; the commands wait up to 120 seconds by default. If a command ends with exit code
10, raise `--timeout` (in seconds, at most 300).

## One account

```sh
ra api-accounts sts show Synthetic_Till
ra api-accounts bi show 33333333-3333-4333-8333-333333333333
```

`<account>` is the account's `userId` or its whole `username`, as `list` prints them.
Upper and lower case are treated alike. The type must be the account's own: Oracle keeps
each type apart, and a `bi` account is not found under `sts`.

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
| `applicationServer` | The address of the API itself. Absent for `sts`: Oracle gives none there. |
| `redirectURLs` | The account's redirect URLs. Empty on every account that was read. |
| `isOrgAccessAllowed` | `sts`: `true` means every location. Do not read it on a `bi` account: it was `false` on all of them, whatever they were limited to. |
| `locationIdList` | The IDs of the locations the account is limited to. |
| `locationRefList` | `bi` only: the location reference of each of those locations, or of the level. |
| `islocationLevel` | `bi` only: `true` when the account is limited to a level, `false` when to locations. |
| `orgLevelId` | `bi` only: the ID of that level. |
| `roles` | `cc` only: `objectNum` is a Simphony role, `hierUnitId` the unit of the hierarchy it is given at. |

`access` says the same in words. It is `ra`'s reading of the fields above, with the
names Oracle's own lists give those IDs:

| Type | `access` holds |
| --- | --- |
| `sts` | `locationScope`: `all` or `selected`. With `selected`, `locations`: each with `id`, `locationName`, `locRef` and its parent level. |
| `bi` | `locationScope`: `level` or `locations`. With `level`, `level`: its `id`, `locationName`, `locRef` and `numTotalLocations`, the number of locations under it. With `locations`, `locations` as for `sts`. Then `dataAccess`: `totalsAndDefinitions` or `definitionsOnly`, and `permissions`: each with `id`, `title` and `group`. |
| `cc` | `roles`: for each role its `objectNum` and `role` (the name), and the unit's `hierUnitId`, `hierType` and `unit` (the name). |

An ID that Oracle's lists do not hold is shown as `{ "id": ..., "listed": false }`.

`dataAccess` follows the portal's page: an account with any permission of the totals
group has `totalsAndDefinitions`; an account with definitions permissions only has
`definitionsOnly`. Every account with a totals permission also held both definitions
permissions: the page adds them by itself.

The command asks Oracle whether the company has the type, reads the type's list to find
the account, reads the account, and then reads the lists that name its IDs: four
requests for `sts` (three when the account may reach every location), five for `bi` and
`cc`. `lastSignIn` comes from the list; the account itself does not carry it.

## What Oracle offers

```sh
ra api-accounts sts options
ra api-accounts bi options
ra api-accounts cc options
ra api-accounts bi options --name harbour
```

What an account of the type can be given, with Oracle's own IDs and values. These are
the IDs an account holds, so the same lists explain what `show` and `list` print.

Every type has `connection`: the values an integration needs beside the account.

| Field | What it is |
| --- | --- |
| `enterpriseShortName` | The enterprise short name. |
| `authenticationServer` | The address of the sign-in server. |
| `applicationServer` | The address of the API. Empty for `sts`: Oracle gives none, and the portal shows "Automatically". |

### sts (Oracle: STS)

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

### bi (Oracle: BI)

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

### cc (Oracle: CNC)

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
ra api-accounts sts options --name harbour
```

**The `id` here is not the location ID that `ra reports`, `ra subjects` and `ra checks`
take.** They are different numbers for the same location, and neither is the
reference. Use this `id` with API accounts and nowhere else.

To get from a location reference to the ID the other nouns take, go by the name:

1. Find the reference under `locRef` in `ra api-accounts sts options` and read
   its `locationName`.
2. Find that name in `ra checks options` or `ra subjects lookup locations` and read
   the ID there.

On the one company where the two lists were compared, all 183 locations had the same
name in both, and each name occurred once. Nothing makes names unique in general: if a
name occurs twice, ask the user which location is meant.

The `bi` list held a few locations more than the `sts` list. The references of levels
are texts of the customer's, not location references.

## Changing accounts

```sh
ra api-accounts bi create --name <name> --email <address> (--level <id> | --locations <ids>) --permissions <ids>
ra api-accounts bi update <account> [--email <address>] [--level <id> | --locations <ids>] [--permissions <ids>]
ra api-accounts bi send-details <account>
ra api-accounts <type> reset-password <account>
```

**Each of these changes an account at Oracle or makes Oracle send a mail to a real
person, and none of them sends anything without `--confirm`.** Without it, a command
does everything up to the request: it reads the account and Oracle's lists, checks what
you gave against them, and prints the request it would send (method, address and body)
with what would change, then stops. Read that output, and show it to the user, before
you add `--confirm`. `--dry-run` sends nothing at all, not even the reads.

With `--confirm` the request is sent **once**. Then the account is read again and
printed as Oracle now holds it.

- **Never send a request twice.** If a command ends with exit code 10 and says no
  answer came back, whether Oracle carried the request out is not known. Read the
  account (`ra api-accounts bi show`, or for a create, `ra api-accounts bi list`)
  and decide from what you find. Sending again can make a second account or a second
  mail.
- If Oracle refuses a request, its answer is printed unchanged and the command ends
  with exit code 11. Nothing is sent again.
- If the request was accepted but the account could not be read afterwards, the
  output says `"sent": true` with `readBack` saying why, and the exit code is 11. The
  change was made: read the account, do not send it again.
- Every ID is checked against Oracle's own lists first; an ID Oracle does not list is
  refused and nothing is sent. Get the IDs from `ra api-accounts bi options`.
- A disabled account (status `inactive`) and one whose creation failed are refused.
  The portal does not change them either; enabling an account is not possible yet.

### Creating a BI account

```sh
ra api-accounts bi create --name Synthetic_Export --email integration@example.invalid --level 7001 --permissions 7002,7003
ra api-accounts bi create --name Synthetic_Export --email integration@example.invalid --locations 70001,70002 --permissions 7009
```

| Option | What it takes |
| --- | --- |
| `--name` | The account name: 1 to 25 characters, without `@`, `<`, `>` or a backslash. It must not be the name of a BI account already, in any case. |
| `--email` | The address Oracle mails the link to set the account's password to. |
| `--level` | One level of the hierarchy the account is limited to: an `id` from `levels` of `options`. |
| `--locations` | Or the locations it is limited to: `id`s from `locations` of `options`, separated by commas. |
| `--permissions` | Its data access permissions: `id`s from `permissions` of `options`, separated by commas. |

**Creating an account makes Oracle mail a link to set the account's password to the
address given, by itself.** The mail is titled "Set your API account password". `ra`
never sees the link or the password; whoever reads that mailbox sets the password. The
mail cannot be called back: check the address before `--confirm`.

The output with `--confirm` is the new account as Oracle holds it, with its `userId` and
its client ID (a new account has one at once), and `asAsked` and `differences` as for
`update`.

### Changing a BI account

```sh
ra api-accounts bi update Synthetic_Export --email integration@example.invalid
ra api-accounts bi update Synthetic_Export --locations 70001,70002
ra api-accounts bi update Synthetic_Export --level 7001 --permissions 7002,7003
```

Give at least one of `--email`, `--level`, `--locations` and `--permissions`; what is
not given stays as it is. `--level` and `--locations` exclude each other: an account is
limited to one level or to selected locations, and giving one replaces the other.
`--locations` and `--permissions` replace what the account has; they do not add to it.
To add a location, give the account's present locations (from `show`) and the new one.

Without `--confirm` the output holds:

| Field | What it is |
| --- | --- |
| `changes` | What would change: `email`, `access` and `permissions`, each from what to what. |
| `changes.duplicatesRemoved` | How many repeated permission IDs the account holds that would be sent once. |
| `request` | The method, the address, the size and the whole body that `--confirm` would send. |

If nothing would change, it says so and sends nothing, with or without `--confirm`.

The body is the whole account, as Oracle answered it, with the changes: that is what
Oracle's own page sends. It holds the account's email address and client ID.

With `--confirm`:

| Field | What it is |
| --- | --- |
| `sent`, `status` | `true`, and Oracle's HTTP status. |
| `answerFields` | The names of the fields of Oracle's answer. Their values are not printed. |
| `asAsked` | `true` when Oracle now holds the email, access and permissions that were asked for. |
| `differences` | Where it does not: `field`, what was `asked` and what Oracle `held`. |
| `account`, `access` | The account as Oracle now holds it, as `show` prints it. |

### Permissions: what to give

Give every permission the account is to have, by `id`. The permissions come in two
groups (see "What Oracle offers"):

- **Any "totals and definitions" permission brings both "definitions only"
  permissions with it.** Oracle's page adds them, and every account read that had a
  totals permission held both. So `ra` adds them too, and names them under
  `addedByRule`. You need not give them.
- **"Definitions only" permissions alone** are given as they are, for an account that
  is to read definitions only.
- A group's own ID (`7000`, `7001` on the company read) is not a permission and is
  refused.

Each permission is sent once. Oracle stores an ID as often as it is sent, and some
accounts hold IDs twice after saves in the portal; `update` sends them once, and says so
under `duplicatesRemoved`.

### Sending an account its details

```sh
ra api-accounts bi send-details Synthetic_Export
ra api-accounts bi send-details Synthetic_Export --confirm
```

Oracle mails the account's connection details to the account's own email address: the
account name, the enterprise short name, the authentication server, the application
server and the client ID, with a link to Oracle's documentation. The output names the
address under `mail.to`. The address cannot be chosen; change it with `update` first.

**This is not a password reset.** The mail holds no password and no link to set one.

### Resetting a password

```sh
ra api-accounts bi reset-password Synthetic_Export
ra api-accounts bi reset-password Synthetic_Export --confirm
```

This is the "forgot password" of Oracle's login page, asked for an API account. Oracle
mails a link titled "Reset your password" to the account's own email address; the
output names it under `mail.to`. **The user then sets the new password from the link**,
with `ra password set` or by opening the link in a browser. `ra api-accounts` never sees
the link or the password.

The request goes to the login service of the active company, not to the portal, and
names only the account and the enterprise short name. Oracle's answer (`"accepted":
true`) says that it took the request, **not that a mail was delivered**: if the user
receives nothing, check the address with `show` before asking again.

It was tried for a `bi` account only. The request names no type, so it is there for
`sts` and `cc` accounts too (`ra api-accounts sts reset-password <account>`); nobody
has tried one. A disabled account is refused.

### Only bi

`create`, `update` and `send-details` exist for `bi` accounts only: nothing has been
watched for the other types. Under `sts` and `cc` they are unknown commands.

## When something goes wrong

`ra` prints Oracle's own answer unchanged on stdout when Oracle refuses a request, adds
a line on stderr saying what was being read or sent, and ends with exit code 11 (or 9
when Oracle no longer accepts the login: see `ra docs auth`). Nothing is sent after a
refusal, and nothing is retried.

| What you see | What it means |
| --- | --- |
| Exit 6, "Invalid command or arguments" | The type is not `bi`, `sts` or `cc`, the verb does not exist for that type, or an option is unknown. `ra api-accounts <type> --help` lists the verbs. |
| Exit 6, "Oracle does not offer ... accounts" | The company does not have that API. `ra api-accounts types` shows which it has. |
| Exit 6, "No ... account has the name or userId" | Not in Oracle's list for that type. Check the spelling and the type. |
| Exit 6, "... accounts are named" | Several accounts share the name: give the `userId` from the error. |
| Exit 6, other | The command line is wrong; the message says what. Nothing was sent. |
| Exit 10, "did not deliver" | No answer to a read within `--timeout`, or no connection. Lists can be slow: raise `--timeout`. Nothing was changed. |
| Exit 10, "was sent and no answer came back" | A change was sent and its outcome is not known. Read the account before anything else; never send it again blindly. |
| Exit 11, "does not say with certainty whether the account is limited to a level or to locations" | `update` could not tell the account's present limits from Oracle's answer, so it sent nothing. Make the change in the portal, and report it. |
| HTTP 400, `VALIDATION_ERRORS`, on an account | Oracle does not know that `userId` under that type. It can only happen when the account was deleted while the command ran. |
| Exit 11, "unexpected shape" | Oracle answered something this version cannot read. Nothing of it is printed. |

`--dry-run` shows the requests a command would send without sending anything. `--quiet`
leaves out the `HTTP <status>` lines on stderr. `--timeout` is in seconds, per request,
120 by default, at most 300.

## What is not possible yet

- **Disabling, enabling and deleting** an account.
- **Creating or changing an `sts` or `cc` account**, and sending one its details:
  Oracle's portal has not been watched doing them for those types.
- **Changing a BI account's name, redirect URLs or status.**
- **Changing a disabled account.**
- **Trying again to create an account whose status is `failed`.**
- **Choosing where a mail goes.** Oracle mails the account's own address; change the
  address with `update` first.

None of these is built, and `ra` sends nothing that could do any of them. Until they
are, they are done in the portal, under Administration, API Accounts. Do not try them
by other means: a wrong request can create an account, send an email to the account's
owner or break a live integration.

Also not possible:

- **Reading a password, a secret or a token.** Oracle does not send any, in any answer
  these commands read.
- **Searching accounts** by a part of a name, by location or by email address. Read the
  list.
- **All types in one `list`, `show` or `options`.** One type per command.
- **Other kinds of account.** Portal users are not API accounts and are not here.

## What is not known

- What `LOCAL` and `CLOUD` allow, beyond their names.
- What `isClientDisabled` stands for, and the time zone of `lastSignIn`.
- What a `failed` account looks like in full: none existed. An account read in the
  portal once answered HTTP 500; whether that was a failed one is not known.
- An `sts` account limited to several locations, and a `bi` account limited to several:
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
- **How Oracle answers `ra`'s own writes.** `create`, `update`, `send-details` and
  `reset-password` send what Oracle's page was seen sending, and were run against
  Oracle only without `--confirm`. The first of each that is sent will show it.
- What Oracle answers to a create; what it answers to a name that exists already; and
  whether a name must be unique across the types (`create` checks the BI list only).
- What happens to an account's tokens, and to an integration signed in with it, when
  the account is changed or its password is reset.
- Whether changing the email address mails anything.
- What `reset-password` answers for a name Oracle does not know. It only ever sends a
  name it has just read from Oracle.
- What `send-details` mails for an account whose password was never set.
