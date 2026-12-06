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

The type is written in lower case: `bi`, `sts` or `cc`. Every type has the same verbs;
`ra api-accounts <type> --help` lists them with what each does for that type. In the output, `type` is Oracle's own
value, so a `cc` account says `"type": "CNC"`. Only `types` works across the types.

`ra api-accounts` reads them: which types the company has, the accounts of a type, one
account in full, and what Oracle offers when an account is set up. It also creates,
changes, disables, enables and deletes accounts, and has Oracle mail an account its
connection details or reset its password: see "Changing accounts". This guide is
written for an agent using the `ra` command. How it works inside is in
API-ACCOUNTS-NOTES.md in the source repository.

The noun is ready. Its `bi` and `sts` commands were run for real on one enterprise,
reads and writes. Its `cc` commands were run for real for reading; its `cc` writes are
built from Oracle's page code, with one update watched in a browser. `reset-password`
was watched working on EBO 20.4.2 and is refused on 20.4.1. Each command rests on one of
three things, and the table says which:

- **Run for real**: `ra` itself sent the request to Oracle and read the answer. The
  writes were run once, on the owner's own enterprise, on accounts made for the test,
  on an Oracle environment that reports itself as `EBO 20.4.1.0.00007.20260902064312`
  (the `x-server-version` header).
- **Watched**: Oracle's own page was watched in a browser sending that request, and
  Oracle's answers were kept. `ra` sends the same.
- **Page code**: built from Oracle's page code only. The one create that was watched
  matched the page code field for field, which is why the code is trusted enough to
  build from; but the request has never been seen. Its help says "built from Oracle's
  page code, not yet run for real", and its output says `"builtFrom": "page code"`.

| Verb | `bi` | `sts` | `cc` |
| --- | --- | --- | --- |
| `list`, `show`, `options` | run for real | run for real | run for real |
| `create` | run for real (with and without `--redirect-url`) | run for real | page code |
| `update` | run for real (`--email`, `--level`, `--locations`, `--permissions`, `--redirect-url`, `--clear-redirect-urls`) | run for real (`--email`, `--all-locations`, `--locations`, `--client-scope`, `--redirect-url`, `--clear-redirect-urls`) | watched (`--email`); page code (`--role`, `--unit`, `--redirect-url`, `--clear-redirect-urls`) |
| `send-details` | run for real | run for real | page code |
| `reset-password` | watched on EBO 20.4.2.0.00002.20261111172725; refused with 404 on EBO 20.4.1.0.00007.20260902064312 when run for real | the same | assumed: the request watched for `bi` and `sts` |
| `disable`, `enable`, `delete` | run for real | run for real | page code |

Nothing under `cc` can be run for real for now: the enterprise where accounts are
tested has none. The table is updated as the commands are run.

**What an Oracle environment offers depends on its version.** The account page's reset
(`reset-password`) was watched working on `EBO 20.4.2.0.00002.20261111172725`, and the
same request was answered 404 on `EBO 20.4.1.0.00007.20260902064312`: see "Resetting a
password". `ra api-accounts types` shows the version of the active company's Oracle as
`serverVersion`.

## The steps

```sh
ra api-accounts types                       # 1. which types Oracle offers for the company
ra api-accounts <type> list                 # 2. the accounts of one type
ra api-accounts <type> show <account>       # 3. one account: status, client ID, email, what it may reach
ra api-accounts <type> options              #    what an account of that type can be given
```

Every type has the same verbs. A word that is not a type or a verb is answered with
the verbs there are: `ra api-accounts list` says to give a type first, and
`ra api-accounts cc frob` lists the verbs of `cc`.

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
{ "serverVersion": "EBO 20.4.1.0.00007.20260902064312", "count": 3,
  "types": [
    { "type": "STS", "command": "ra api-accounts sts", "api": "Simphony Transaction Services", "flag": "simphonyEnabled", "enabled": true },
    { "type": "BI", "command": "ra api-accounts bi", "api": "Business Intelligence API", "flag": "biApiEnabled", "enabled": true },
    { "type": "CNC", "command": "ra api-accounts cc", "api": "Configuration and Content API", "flag": "cncapiEnabled", "enabled": false }
  ] }
```

`type` is Oracle's value for the type and `command` is how to reach its accounts. `enabled`
says whether Oracle offers accounts of that type for the active company, and `flag` is
the name of Oracle's own field behind it. A company need not have all three: run `types`
rather than assume. `serverVersion` is the version Oracle reports for itself (its
`x-server-version` header), as Oracle sends it; it is absent when Oracle sends none.
What an environment offers can depend on it.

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
  Both, Local and Cloud. By Oracle's Reporting and Analytics User Guide, release 20.1, chapter "API Accounts" (not tested by `ra`): `BOTH` is
  location-based and cloud-based APIs, `LOCAL` location-based APIs, `CLOUD` cloud-based
  APIs.
- `locations`: the locations an account can be limited to. An account may reach all
  locations, or the selected ones. The portal also offers to pick "an entire level"
  (its Hierarchy tab), but what it saves is the locations under that level at that
  moment: an `sts` account holds locations, never a level, so a location added under
  the level later is not included.

### bi (Oracle: BI)

- `permissions`: the data access permissions, in two groups. `groups` gives the two
  groups with their IDs; `items` gives each permission with its `id`, its `title` and
  the `group` it belongs to. An account's `clientScopes` holds the `id`s.
- `levels`: the levels of the customer's hierarchy an account can be limited to, each
  with `id`, `locationName`, `locRef` and `numTotalLocations`.
- `locations`: the locations an account can be limited to.

An account is limited either to one level or to selected locations. By Oracle's Reporting and Analytics User Guide, release 20.1, chapter "API Accounts": a
level covers every location under it and follows the hierarchy, so a location added
under the level later is included; selected locations stay as they are when locations
are added. Use a level unless the account must reach exactly those locations.

Oracle sends keys of its own texts as titles, not the texts. These were seen, with the
labels the portal shows. "What it covers" is from Oracle's Reporting and Analytics User Guide, release 20.1, chapter "API Accounts", not from anything `ra` read:

| `id` | `title` | Group | Portal label | What it covers |
| --- | --- | --- | --- | --- |
| `7002` | `biapi.salesAndOperations` | totals and definitions (`7000`) | Sales And Operations | Operational daily totals, guest checks, non-sale transactions, journal log, control totals |
| `7003` | `biapi.kitchenPerformance` | totals and definitions | Kitchen Performance | The kitchen display system's performance details |
| `7004` | `biapi.cashManagement` | totals and definitions | Cash Management | Cash management and its adjustments |
| `7005` | `biapi.employeePerformance` | totals and definitions | Employee Performance | A person's daily totals |
| `7006` | `biapi.laborGeneral` | totals and definitions | Labor General | Job code daily totals and time card details |
| `7007` | `biapi.fiscal` | totals and definitions | Fiscal | Fiscal invoice data, totals and invoice control data |
| `7008` | `biapi.extensibility` | totals and definitions | Extensibility | Guest check extensibility data |
| `7033` | `biapi.employeeTCDandPayRates` | totals and definitions | Employee Time Card Details and Pay Rates | Time card details |
| `7009` | `biapi.pointOfSaleDefinitions` | definitions only (`7001`) | Point-of-sale definitions | All point of sale definitions |
| `7010` | `biapi.personalIdentifiableInformation` | definitions only | Personal Identifiable Information | Definitions with personal identifiable information |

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
ra api-accounts sts create --name <name> --email <address> (--all-locations | --locations <ids>) [--client-scope <value>] [--redirect-url <address>]...
ra api-accounts cc create --name <name> --email <address> --role <objectNum> --unit <hierUnitId>
ra api-accounts bi update <account> [--email <address>] [--level <id> | --locations <ids>] [--permissions <ids>]
ra api-accounts sts update <account> [--email <address>] [--all-locations | --locations <ids>] [--client-scope <value>] [--redirect-url <address>... | --clear-redirect-urls]
ra api-accounts cc update <account> [--email <address>] [--role <objectNum>] [--unit <hierUnitId>]
ra api-accounts <type> send-details <account>
ra api-accounts <type> reset-password <account>
ra api-accounts <type> disable <account> [--confirm-name <name>]
ra api-accounts <type> enable <account> [--confirm-name <name>]
ra api-accounts <type> delete <account> [--confirm-name <name>]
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
  account (`ra api-accounts <type> show`, or for a create, `ra api-accounts <type>
  list`) and decide from what you find. Sending again can make a second account or a
  second mail.
- If Oracle refuses a request, its answer is printed unchanged and the command ends
  with exit code 11. Nothing is sent again. **A refused change can still have been
  saved in part**: Oracle once answered HTTP 500 to an update of locations, client
  scope and address, and saved the new address. So after a refusal, and after a request
  that got no answer, the command reads the account again (for a create or a delete,
  the list) and says what it found under `error.details`: `changed: {}` when nothing
  changed, or each field that changed with its value `before` and `after`. Read that
  before doing anything else.
- If the request was accepted but the account could not be read afterwards, the
  output says `"sent": true` with `readBack` saying why, and the exit code is 11. The
  change was made: read the account, do not send it again.
- Every ID and value is checked against Oracle's own lists first; one Oracle does not
  list is refused and nothing is sent. Get them from `ra api-accounts <type> options`.
- An account whose creation failed (status `failed`) is refused by every verb. A
  disabled account (status `inactive`) is refused by `update`, `send-details` and
  `reset-password`, as the portal locks it: `enable` it first.
- **A command built from page code has never been run for real.** Its preview is the
  page code's request; the first real run is the check. Prefer the commands run for
  real where both would do.

### Creating an account

```sh
ra api-accounts bi create --name Synthetic_Export --email integration@example.invalid --level 7001 --permissions 7002,7003
ra api-accounts bi create --name Synthetic_Export --email integration@example.invalid --locations 70001,70002 --permissions 7009
ra api-accounts sts create --name Synthetic_Till --email integration@example.invalid --all-locations
ra api-accounts sts create --name Synthetic_Till --email integration@example.invalid --locations 70001,70002 --client-scope CLOUD
ra api-accounts cc create --name Synthetic_Menus --email integration@example.invalid --role 20 --unit 9002
```

| Option | Type | What it takes |
| --- | --- | --- |
| `--name` | all | The account name. `bi`: 1 to 25 characters, without `@`, `<`, `>` or a backslash. `sts` and `cc`: 1 to 40 characters. It must not be the name of an account of the type already, in any case. |
| `--email` | all | The address Oracle mails the link to set the account's password to. |
| `--level` or `--locations` | `bi` | One level of the hierarchy the account is limited to (an `id` from `levels` of `options`), or the locations (`id`s from `locations`, separated by commas). |
| `--permissions` | `bi` | Its data access permissions: `id`s from `permissions` of `options`, separated by commas. |
| `--all-locations` or `--locations` | `sts` | Every location, or the locations it may reach: `id`s from `options`. |
| `--client-scope` | `sts` | One of the values `options` lists under `clientScope`. `BOTH` when not given, as on Oracle's page. |
| `--redirect-url` | `sts` | A redirect address; give the option once per address, at most three. See "Redirect addresses". |
| `--role` | `cc` | The Simphony role: an `objectNum` from `roles` of `options`. |
| `--unit` | `cc` | The unit the role is given at: a `hierUnitId` from `units` of `options`. Any unit: the enterprise, a zone, a location or a revenue centre. |

**Creating an account makes Oracle mail a link to set the account's password to the
address given, by itself** (seen for a `bi` account). The mail is titled "Set your API
account password". `ra` never sees the link or the password; whoever reads that mailbox
sets the password. The mail cannot be called back: check the address before
`--confirm`.

The output with `--confirm` is the new account as Oracle holds it, with its `userId` and
its client ID (a new `bi` account had one at once), and `asAsked` and `differences` as
for `update`.

**A `cc` account can change Simphony's configuration**, with the rights of its role at
its unit. Check the role and the unit in the preview before `--confirm`.

### Changing an account

```sh
ra api-accounts bi update Synthetic_Export --email integration@example.invalid
ra api-accounts bi update Synthetic_Export --locations 70001,70002
ra api-accounts bi update Synthetic_Export --level 7001 --permissions 7002,7003
ra api-accounts sts update Synthetic_Till --locations 70001 --client-scope LOCAL
ra api-accounts sts update Synthetic_Till --all-locations
ra api-accounts cc update Synthetic_Menus --email integration@example.invalid
ra api-accounts cc update Synthetic_Menus --role 20 --unit 9002
```

Give at least one option; what is not given stays as it is. `--level`, `--locations`
and `--all-locations` replace what the account may reach, and exclude each other.
`--locations`, `--permissions` and `--redirect-url` replace what the account has; they
do not add to it. To add a location, give the account's present locations (from
`show`) and the new one. `cc` accounts have one role at one unit: `--role` and `--unit`
replace them.

Without `--confirm` the output holds:

| Field | What it is |
| --- | --- |
| `changes` | What would change, each from what to what. |
| `changes.duplicatesRemoved` | `bi`: how many repeated permission IDs the account holds that would be sent once. |
| `request` | The method, the address, the size and the whole body that `--confirm` would send. |

If nothing would change, it says so and sends nothing, with or without `--confirm`.

The body is the whole account, as Oracle answered it, with the changes: that is what
Oracle's own page sends. It holds the account's email address and client ID. A `cc`
account is sent back with its one role and unit; an account holding no role or more
than one is refused, because the page sends one back and the others could be lost.

An account whose present limits cannot be told from Oracle's answer is refused with
exit code 11: a `bi` account by `islocationLevel`, `orgLevelId` and `locationIdList`;
an `sts` account by `isOrgAccessAllowed` and `locationIdList`.

With `--confirm`:

| Field | What it is |
| --- | --- |
| `sent`, `status` | `true`, and Oracle's HTTP status. |
| `answerFields` | The names of the fields of Oracle's answer. Their values are not printed. |
| `asAsked` | `true` when Oracle now holds what was asked for. |
| `differences` | Where it does not: `field`, what was `asked` and what Oracle `held`. |
| `account`, `access` | The account as Oracle now holds it, as `show` prints it. |

### Permissions: what to give

Give every permission a `bi` account is to have, by `id`. The permissions come in two
groups (see "What Oracle offers"):

- **Any "totals and definitions" permission brings both "definitions only"
  permissions with it, personal identifiable information (`7010`) included.** Oracle's
  page adds both, every account read that had a totals permission held both, and so
  `ra` adds them too and names them under `addedByRule`. You need not give them.
  Oracle's guide says a totals permission "also grants ... access to all the point of
  sale definitions" and does not name personal information; the page grants it all the
  same. **If the account must not have personal identifiable information, it can have
  no totals permission**: give `7009` alone, and check `addedByRule` in the preview.
- **"Definitions only" permissions alone** are given as they are, for an account that
  is to read definitions only.
- A group's own ID (`7000`, `7001` on the company read) is not a permission and is
  refused.

Each permission is sent once. Oracle stores an ID as often as it is sent, and some
accounts hold IDs twice after saves in the portal; `update` sends them once, and says so
under `duplicatesRemoved`.

### Redirect addresses

Every type has redirect addresses: `--redirect-url` on `create` and `update`, and
`--clear-redirect-urls` on `update`. Run for real for `bi` and `sts`; for `cc` built from
Oracle's page code. An account has a fixed default redirect address,
`apiaccount://callback`, which cannot be changed and is not sent. Beside it, Oracle's page takes at most three
addresses, by these rules, and so does `ra`: each starts with `https://`, has 5 to 256
characters, and holds letters, digits and ``- ; : & = + $ , ! # ' ( ) . * / ? @ _ ` ~``
only (no `#` right after `https://`); no address twice, upper and lower case counting.
Oracle stored the addresses `ra` gave, replaced them and removed them again, for a `bi`
and an `sts` account; no other account read had one.

### Sending an account its details

```sh
ra api-accounts bi send-details Synthetic_Export
ra api-accounts bi send-details Synthetic_Export --confirm
```

Oracle mails the account's connection details to the account's own email address. For
a `bi` account the mail held the account name, the enterprise short name, the
authentication server, the application server and the client ID, with a link to
Oracle's documentation. The output names the address under `mail.to`. The address
cannot be chosen; change it with `update` first.

**This is not a password reset.** The mail holds no password and no link to set one.

### Resetting a password

```sh
ra api-accounts bi reset-password Synthetic_Export
ra api-accounts sts reset-password Synthetic_Till --confirm
```

**This can stop an integration.** By the warning Oracle's page shows before it sends
the reset:

- The account cannot sign in with its password from the moment the reset is accepted,
  until a new password is set from the link Oracle mails (with `ra password set`, or in
  a browser).
- An integration that signs in again with the old password fails until then. Tokens it
  already holds are reported, by the owner, to keep working. `ra` has tested neither.
- The link goes to the account's own address, which the output names under
  `effect.mailbox` and `mail.to`. **If nobody reads that mailbox, the account stays
  without a password.** Check the address first, and change it with
  `ra api-accounts <type> update --email` if it is wrong.

The output leads with these, under `effect`. The request is the reset button of the
account page: `POST {family}/clearPassword/{userId}`, with no body and the saved login.
It was watched for `bi` and `sts` accounts; for `cc` it is assumed to be the same, and
has not been watched. Oracle's answer says that it took the request, **not that a mail
was delivered**. `ra api-accounts` never sees the link or the password.

**Not every Oracle version has it.** The reset was watched working on an environment
that reports `EBO 20.4.2.0.00002.20261111172725`. Run for real on one that reports
`EBO 20.4.1.0.00007.20260902064312`, the same request was answered for a `bi` and an
`sts` account with HTTP 404 `RESOURCE_NOT_FOUND`, "Cannot connect to the URL you
specified", and nothing about the account changed. When that happens the command says
so, gives the version Oracle reports, and says that the password is untouched.
On such an environment an API account's password is reset from the portal's login page
("Can't sign in?"), with the account name and the enterprise short name, not through
`ra`. That reset mails a link too, but leaves the present password working until the
link is used.

It is not the login page's "forgot password", which leaves the present password
working until the link is used.

### Disabling, enabling and deleting

```sh
ra api-accounts bi disable Synthetic_Export
ra api-accounts bi disable Synthetic_Export --confirm --confirm-name Synthetic_Export
ra api-accounts sts enable Synthetic_Till --confirm --confirm-name Synthetic_Till
ra api-accounts cc delete Synthetic_Menus
```

**These can break a live integration.** They were built from Oracle's page code and
have since been run for real for `bi` and `sts` accounts, on accounts made for the
test: the page saves a status like any other change, posting the whole account back
with `isUserDisabled` true or false, and a delete is the same request with
`isApiAccountDeleted` true. Oracle answered 200 each time, changed only the status, and
after a delete the account was gone from the list. For `cc` they are page code only.

- **`disable`**: the portal then shows the account as inactive and locks it. What that
  does to an integration using it has not been seen: assume it stops. Whether tokens it
  holds keep working is not known. `enable` undoes it.
- **`enable`**: the account is active again. Whether an integration works again at once
  has not been seen.
- **`delete`**: **cannot be undone.** Oracle's page code has no request to bring a
  deleted account back. An integration using it stops for good; a new account gets its
  own client ID. Only a disabled account can be deleted, as in the portal: `disable` it
  first. The portal shows a warning before it deletes; its wording is not known to `ra`.

**The account is named twice.** `<account>` finds it, as for `show`. With `--confirm`,
`--confirm-name` must be given too, and must be the account name exactly as Oracle
gives it, upper and lower case included; the preview prints it under `confirmName`.
If the two do not name the same account, nothing is sent. Run the command without
`--confirm` first, read `effect`, and show it to the user.

After a delete, the list of the type is read again: `gone` says whether the account is
still in it, and `answerNamesAccount` whether Oracle's answer named it, which Oracle's
page takes as the sign that the delete worked.

## When something goes wrong

`ra` prints Oracle's own answer unchanged on stdout when Oracle refuses a request, adds
a line on stderr saying what was being read or sent, and ends with exit code 11 (or 9
when Oracle no longer accepts the login: see `ra docs auth`). Nothing is sent after a
refusal, and nothing is retried.

| What you see | What it means |
| --- | --- |
| Exit 6, "needs a type first", "is not a type", "has no verb" | The word after `api-accounts` must be `bi`, `sts` or `cc`, then a verb. The message lists the verbs. |
| Exit 6, "Invalid command or arguments" | An option the verb does not take, or a word too many. `ra api-accounts <type> <verb> --help` lists the options. |
| Exit 6, "Oracle does not offer ... accounts" | The company does not have that API. `ra api-accounts types` shows which it has. |
| Exit 6, "No ... account has the name or userId" | Not in Oracle's list for that type. Check the spelling and the type. |
| Exit 6, "... accounts are named" | Several accounts share the name: give the `userId` from the error. |
| Exit 6, "--confirm-name" | `disable`, `enable` or `delete` with `--confirm` needs the account's exact name a second time. |
| Exit 6, other | The command line is wrong; the message says what. Nothing was sent. |
| Exit 10, "did not deliver" | No answer to a read within `--timeout`, or no connection. Lists can be slow: raise `--timeout`. Nothing was changed. |
| Exit 10, "was sent and no answer came back" | A change was sent and its outcome is not known. Read the account before anything else; never send it again blindly. |
| Exit 11, "does not say with certainty" | The account's present limits could not be told from Oracle's answer, so nothing was sent. Make the change in the portal, and report it. |
| Exit 11, "Oracle refused the request ... Read afterwards" | Oracle refused a change. The message ends with what the account now holds: "nothing changed", or the fields that changed all the same (`error.details.changed`). Read the account before doing anything else. |
| Oracle's answer `RESOURCE_CREATE_FAILED`, `locConfiguration.not.found` (HTTP 500) | A location given is not set up for Transaction Services. Oracle's page code knows this answer. It was seen for an `sts` update with `--locations`; another location of the same company was taken. Part of the same update can have been saved: read the account. |
| Exit 11, "has no reset for API accounts" | `reset-password` on an Oracle version without the reset (404 `RESOURCE_NOT_FOUND`). The password is untouched. See "Resetting a password". |
| Exit 6, "Oracle refused this login ... accounts" | Oracle answered 403 when asked whether the company has that type. Either the company has no such accounts, or the login's role may not administer that type: by Oracle's guide, the privilege is given per type (Roles, Privileges, API Accounts). `ra api-accounts types` shows the type as not offered, with `"http": 403`. |
| Exit 11, "holds 2 roles" | A `cc` account with more than one role: the page would send one back. Nothing was sent. |
| HTTP 400, `VALIDATION_ERRORS`, on an account | Oracle does not know that `userId` under that type. It can only happen when the account was deleted while the command ran. |
| Exit 11, "unexpected shape" | Oracle answered something this version cannot read. Nothing of it is printed. |

`--dry-run` shows the requests a command would send without sending anything. `--quiet`
leaves out the `HTTP <status>` lines on stderr. `--timeout` is in seconds, per request,
120 by default, at most 300.

## What is not possible yet

- **Changing an account's name.**
- **Trying again to create an account whose status is `failed`.** The portal's "Try
  again" is not built.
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

- What `LOCAL` and `CLOUD` allow beyond what Oracle's guide says (see "What Oracle
  offers"): `ra` has not tested it.
- What `isClientDisabled` stands for, and the time zone of `lastSignIn`.
- What a `failed` account looks like in full: none existed. An account read in the
  portal once answered HTTP 500; whether that was a failed one is not known.
- An `sts` account limited to several locations, and a `bi` account limited to several:
  every limited account that was read had one location or one level.
- A redirect address on an account that `ra` did not set: every account read had none.
- How Oracle answers when the login may not see API accounts at all. On a company
  without Configuration and Content accounts, the question whether it has them was
  answered 403.
- Whether every location in the Transaction Services log of `ra api-activity` is a
  `locRef` of this list. The two were not compared value by value.
- Whether more account types exist. Oracle's answers carry a fourth flag,
  `ctapiEnabled`; it was false, and `ra` knows no type for it. If it is ever true,
  `types` says so in a note.
- Which other requests depend on the Oracle version, as the reset does. Reads were made
  on two environments (EBO 20.4.2 and 20.4.1); the writes were run on 20.4.1 only.
- What Oracle answers to a name that exists already, and whether a name must be unique
  across the types (`create` checks the list of its own type only).
- Whether a create made for a location that is not set up for Transaction Services is
  refused the way an update was.
- What happens to an account's tokens, and to an integration signed in with it, when
  the account is changed, disabled or enabled.
- Whether changing the email address mails anything.
- What `send-details` mails for an `sts` or `cc` account, or for an account whose
  password was never set. Oracle took it for both, for accounts whose password was not
  set yet.
- **Nothing under `cc` can be run for real for now**: the company where accounts are
  tested has no Configuration and Content accounts.
