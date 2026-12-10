# Changelog

Notable changes are documented here. Versions follow [Semantic Versioning](https://semver.org/).
The CLI grows noun by noun; each entry names the noun it concerns. `ra docs` shows which
nouns are ready in the installed version.

## Unreleased

## 0.2.0 - 2026-12-10

A new noun, `hierarchy`, for the customer's locations and levels and a user's location
access, and a clearer note for agents on the login password.

- `hierarchy`: new noun, read-only: the customer's organisational hierarchy (levels and
  locations) and a portal user's location access. Ready.
  - `access` answers "this user is at the enterprise level, so why can they not see
    these locations?" in one command: the user's level, role and admin flags, and every
    location outside the level with its reason (no parent, under another top level,
    under another branch, inactive); for the logged-in user, compared with the locations
    the login can read data for. `--user` takes another user's user name or opUserId.
  - `tree` shows the levels with their counts and flags extra top levels and locations
    without a parent; `list` gives every location with its hierarchy ID, reporting ID,
    location reference, status, parent and path (`--outside`, `--name`, `--ref`);
    `show` reads one location or level.
- `api-activity`, `api-accounts`: the guides translate a location reference with
  `ra hierarchy list --ref`.
- `auth`: the login help and the guide say what the login password is for: used once to
  obtain tokens and never saved, so a temporary password is fine. Given by the user, it
  goes to `ra auth login --password`; `--interactive` remains for typing it at a hidden
  prompt. Help text and documentation only.

## 0.1.1 - 2026-12-07

The first version on npm. Its content is that of 0.1.0 below, which was tagged on
GitHub but not published to npm.

## 0.1.0 - 2026-12-07

The first published version: nine nouns, each verified against a live system. Each
noun's guide (`ra docs <noun>`) says what it does in full.

- `auth`: log in to Oracle Reporting and Analytics with a user name and password. Ready.
  - Built-in environments MTE2, MTE4 and MTE5; any other by its addresses.
  - The login is renewed only when a data command needs it; nothing runs in the
    background.
- `company`: keep several saved logins, and list, select and delete them. Ready.
- `subjects`: query iQuery subjects. Ready.
  - `list` and `find` locate a subject; `find` also matches Oracle's display names and
    says whether it matched the name, the display name or both.
  - `show` gives each column with Oracle's display name (`displayName`, read from the
    report builder's subject areas), the filter it accepts, and the filters the subject
    requires. When the names cannot be read, `show` and `find` work as before and say so.
  - `lookup` gives the IDs for location, revenue centre and other ID filters.
  - `query` runs a query with columns, aggregates, filters and sort; `list` and query
    results do not change with the display names.
  - Subject metadata, the display names and the locations and revenue centres lists are
    saved per company for a week.
- `reports`: the portal's predefined reports, as a PDF that resembles the report in the
  portal. Ready.
  - `list` and `find` locate a report and mark those the account may not view; `show`
    gives a report's parts and the options it takes; `options` lists the choices Oracle
    offers for them; `run` runs the report and saves the PDF.
  - `--date` takes a date, a range, a list or one of Oracle's presets, and is repeated
    for a report that compares. Locations, revenue centres, order types, order channels
    and menu items are chosen by ID, day parts by the customer's own names, and a
    report's own fields are set with `--set`.
  - Tables, tiles, pie, bar, line, area and scatter charts, receipts and journal tapes
    are drawn; a table too wide for a page is cut into several.
  - A pay period cannot be chosen yet.
- `checks`: find guest checks, for troubleshooting. Ready.
  - `options` lists the locations that can be searched and a location's tender types,
    revenue centres, menu items, order types, order channels and discounts.
  - `find` searches one location by business dates or opened time with every criterion
    of the portal's search form, and prints the checks found with what identifies each
    one. The employee name options take `%` as a wildcard, as Oracle's search does.
  - `show`, `journal` and `receipt` read one found check: its header, line items,
    subtotals and taxes; its journal entries; and the receipt, fixed-width text kept line
    by line.
- `api-activity`: Oracle's log of the calls made to the customer's Simphony APIs. Ready.
  - `apis` lists the APIs Oracle keeps a log for; `list` gives the calls in a time
    window, newest first and one page at a time, narrowed by HTTP method, status code,
    location text or exact second.
  - `request` and `response` read what one call sent and got back, as preview or, for a
    long payload, as download, printed or saved with `--out`.
  - All times are UTC. Read only; nothing is saved but the `--out` file.
- `api-accounts`: the accounts integrations use to call the customer's Simphony APIs
  (Transaction Services, Business Intelligence, Configuration and Content). Ready.
  - The type is a word after the noun: `ra api-accounts bi|sts|cc <verb>`. A type or verb
    that does not exist is answered with the ones that do.
  - `types` says which of the three account types Oracle offers for the company, and the
    version Oracle reports as `serverVersion`.
  - `list` gives the accounts of a type, each with its status, client ID and active
    tokens; `show` reads one account by its user ID or name, with its email address and
    what it may reach, the IDs named from Oracle's own lists; `options` lists what an
    account of a type can be given: connection values, client scope, permissions,
    locations with their location reference, levels, Simphony roles and hierarchy units.
  - For every type, `create` and `update` make and change accounts (email address; level
    or locations and permissions; all or selected locations, client scope and redirect
    addresses; role and unit; redirect addresses for every type). `send-details` has
    Oracle mail an account its connection details. `reset-password` is the account page's
    reset, after which the account cannot sign in until a new password is set from the
    mailed link; it says so when the Oracle version has no reset (seen on EBO 20.4.1).
    `disable`, `enable` and `delete` need the account's name a second time.
  - These send nothing without `--confirm`, check every value against Oracle's lists,
    never send a request twice, and read the account back. After a write Oracle refuses,
    the account is read again and the command says what changed all the same. They wait
    up to 120 seconds for an answer.
  - The writes for Business Intelligence and Transaction Services accounts were run for
    real once; what rests on a watched page or on page code only is marked in each
    command's help and in the guide.
- `password`: `set` sets an account's password from the link Oracle mails, without a
  browser and without a saved login. Ready.
  - It takes a "set" link (after an account is created) or a "reset" link (after a reset
    was asked for). The link's host must be a login service `ra` knows.
  - It shows whose link it is (`--check` stops there), takes the new password at a hidden
    prompt typed twice, from `--password-file` or from `--password-stdin`, never as an
    argument, and sets it with one request. A refused password names Oracle's rules with
    Oracle's sentences.
  - The link, its token and the password are never printed or saved.
  - Verified live with one reset link; a set link is not yet run.
- `feedback`: `send` sends the user's remark (a problem, a wish, a question or praise) to
  the tool's author through the author's Feedback service, only when it is run. Ready.
  - What is sent is the text, its category, `ra`'s name and version, the time, a
    submission ID, the operating system family and the Node major version; nothing about
    the company, the login or Oracle, and the saved login is not read. `--dry-run` prints
    the exact body.
  - The text is read from `--message` or `--message-file`, limited to the service's size,
    and refused when it looks like it holds a token or a password.
  - Nothing is retried; a failed send repeats the text and its submission ID for a second
    attempt. `RA_FEEDBACK_URL` replaces the service's address.
- `docs`: `ra docs` lists the nouns, whether each is ready, and its guide; `ra docs <noun>`
  prints the guide shipped with the installed version. `people` (portal users, their roles
  and what the roles allow) is named as the noun planned next; it has no commands yet.
- The package holds the commands, the nine guides that `ra docs` prints, the README,
  this changelog, the licence, and the security, contributing and conduct notes. Report
  PDFs are made with `pdfmake` and `fontkit`, pinned to exact versions; the Roboto and
  Roboto Mono font files (SIL Open Font License 1.1) ship in the package.
