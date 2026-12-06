# RaCli

Initial TypeScript foundation for Oracle Reporting and Analytics access: RA portal
reports and iQuery subjects with one login. Node.js 22+, Windows/macOS/Linux design,
command `ra`. Separate from the licensed BI API. RA is treated as its own capability surface,
not a reduced BI implementation. Availability and permissions depend on Oracle
and the customer's configuration; this project makes no licensing guarantee.

This package is private and unpublished. Source repository: https://github.com/mbundgaard/ra-cli (private). No release has been created.

## Nouns

The CLI grows noun by noun. The noun is the first word after `ra`, the verb the second.

| Noun | Status | What it covers | Guide |
| --- | --- | --- | --- |
| `auth` | ready | Set up a login, check it, renew it | [docs/AUTH.md](docs/AUTH.md) |
| `company` | ready | Saved logins: list, select, delete | [docs/COMPANY.md](docs/COMPANY.md) |
| `subjects` | ready | Query iQuery subjects with columns, aggregates, filters and sort | [docs/SUBJECTS.md](docs/SUBJECTS.md) |
| `reports` | ready | RA portal reports as PDF, with dates, choices and comparisons | [docs/REPORTS.md](docs/REPORTS.md) |
| `checks` | ready | Find guest checks by the portal's search criteria; read one check's details, journal and receipt | [docs/CHECKS.md](docs/CHECKS.md) |
| `api-activity` | ready | The log of calls to the customer's Simphony APIs, and each call's stored request and response | [docs/API-ACTIVITY.md](docs/API-ACTIVITY.md) |
| `api-accounts` | ready | The accounts integrations use to call the customer's Simphony APIs: list them, read one, see what Oracle offers; create, change, disable, enable and delete them, send details, reset a password, each only with `--confirm` | [docs/API-ACCOUNTS.md](docs/API-ACCOUNTS.md) |
| `password` | ready | Set an account's password from the link Oracle mails, without a browser and without a saved login | [docs/PASSWORD.md](docs/PASSWORD.md) |

Planned next, not in this version: `people` (portal users, their roles and what the roles allow, and resetting a person's password). It has no commands yet.

Ready means verified against a live system, with offline tests and a guide that matches.
In progress means usable for what its guide describes, but incomplete.
`ra docs` prints this list for the installed version, and `ra docs <noun>` prints the
guide. Changes are recorded per noun in [CHANGELOG.md](CHANGELOG.md).

## Initial scope

- Company-aware authentication using Oracle authorization code + PKCE and ID tokens.
- Local company list/status/select/delete and auth config/status/show/login/refresh/logout/restore.
- List and search the portal's reports, show what a report takes and the choices for it,
  and run a report into a PDF.
- List and search the iQuery subjects available to the logged-in account, show one
  subject's columns and filters, look up filter IDs, and query a subject with columns,
  aggregates, filters and sort.
- List the logged calls to the customer's Simphony APIs in a time window, and read the
  request and response Oracle stored for one call.
- List the API accounts of the customer's Simphony APIs, read one account with its
  client ID, email address and what it may reach, and list what Oracle offers for an
  account. Create and change Business Intelligence accounts, have Oracle mail an
  account its details or a link to reset its password; nothing is sent without
  `--confirm`.

No location mapping, journal convenience commands or people administration. The only
writes are those of `api-accounts`. No background worker or automatic login.

## Build and inspect

```sh
npm ci
npm test
npm run test:package
node bin/ra.js --help
node bin/ra.js auth status
```

## Configure and log in

If the user says they are provisioned in MTE2 or MTE5, use `--env mte2` or `--env mte5`.
The CLI knows the verified sign-in and portal URL pair for each. For an unspecified/unsupported environment, ask
for the sign-in and post-login portal URLs; never guess hostname substitutions.
Use `auth env` to list supported presets. Currently MTE2 and MTE5 are included.

The portal origin has no organization/path suffix. The iQuery client registration is
built in; `--client-id` is an explicit override, not a required API-account registration.
Enterprise shortname and username are explicit and case-preserved.

```sh
node bin/ra.js auth env
node bin/ra.js auth config --env mte5 --org "<shortname>" --username "<user>"
# Custom deployment, or override either/both preset URLs:
node bin/ra.js auth config --env mte5 --auth-url https://idm.example.com --api-url https://portal.example.com
node bin/ra.js auth login --interactive
node bin/ra.js company list
node bin/ra.js company select "<shortname>@idm.example.com"
node bin/ra.js auth refresh
```

Precedence is saved configuration, then an explicitly selected preset, then explicit
URL flags. Both resolved URLs are persisted in the staged configuration and on the
company profile after successful login. Omitting `--env` retains the current URLs;
reapplying it resets both URLs to that preset before applying overrides. A bare
`auth config` shows the configuration without changing it. No environment is assumed
by default, and unknown preset names fail without changing state.

Passwords are used only for login and never saved. `--interactive` prompts in a local
terminal with echo disabled; Ctrl+C cancels and the prompt times out after five minutes.
It does not prompt when the same user's valid token is already saved. Browser SSO/MFA
is not implemented. The sibling-compatible `--password` alternative remains available,
but argument values can be exposed to shell history/process inspection. Do not paste
real credentials into agent chat, logs, examples, or source.

State is fixed per OS user under RaCli application data, isolated from BI/STS/CC.
Token storage follows the siblings' JSON registry approach; it is not an OS credential vault.

You log in once. When a data call finds that the active company's 15-minute ID token has
run out, it renews it with the saved refresh token and carries on. Nothing is renewed
ahead of need and there is no schedule. If Oracle no longer renews the saved login, for
example after a long idle period, the command stops and asks for `ra auth login`.
See [authentication](docs/AUTHENTICATION.md) for renewal, expiry and persistence rules.

## Reports

```sh
node bin/ra.js reports find "daily operations"
node bin/ra.js reports show 3
node bin/ra.js reports options 3
node bin/ra.js reports run 3 --date 2026-01-31
node bin/ra.js reports run 3 --date 2026-01-01..2026-01-31 --revenue-center 21 --locale da-DK
```

A report is one of the portal's predefined reports. `ra` delivers it as a PDF that
resembles the report in the portal: a contents page, the report's parts laid out as on
screen, tables with repeated headings, pie, bar and scatter charts, wide tables on
landscape pages, receipts and journal tapes in fixed-width type. Oracle answers a report
with the content of its screen as JSON, which is not data to read figures from, so that
JSON is never printed. For figures, use subjects.

- `list` gives the report categories, or the reports in one category; `find` searches
  names and descriptions. Reports the account may not view are marked. The catalogue is
  saved per company for a week.
- `show` gives a report's parts, the options it takes and requires, and whether it can
  be run.
- `options` lists what Oracle offers for those options: date presets, and the IDs and
  names of locations, revenue centres, order types and menu item groups, and the day
  parts the customer has configured.
- `run` runs the report and saves the PDF in the current folder or at `--out`. It prints
  a receipt, not the report. `--date` takes a date, a range, a list or a preset, and is
  repeated for a report that compares. `--location`, `--revenue-center`, `--order-type`,
  `--order-channel`, `--major-group`, `--family-group` and `--menu-item` choose by ID,
  `--day-part` by the customer's own names; `--set` sets a field of one report.
  `--locale` and `--page` choose number format and paper size.

Every form of request was sent to Oracle and checked before it was built, and every
report the test accounts may view was run, on two companies. A pay period cannot be chosen yet.
The guide is [docs/REPORTS.md](docs/REPORTS.md); the design and what has been verified
are in [docs/REPORTS-NOTES.md](docs/REPORTS-NOTES.md).

Other API responses remain exact decoded bytes, including errors. Up to 16 KiB and 500
lines are delivered inline; larger bodies go to a private file with a small stdout
receipt. Local commands emit JSON envelopes; diagnostics go to stderr. No retries or
redirects.

## Subjects

```sh
node bin/ra.js subjects list
node bin/ra.js subjects find tip
node bin/ra.js subjects show 1
node bin/ra.js subjects lookup majorgroups
node bin/ra.js subjects query 1 --columns majorGrp,slsNetVatAftDisc:sum --filter "busDate range 2026-01-31" --sort majorGrp
```

A subject is an iQuery data set you query by column; it is not an RA portal report, and
the IDs are separate. The verbs follow the steps of a query:

- `list` gives each subject's id, name and usable column count.
- `find` lists the subjects whose name or column names, or their display names, contain
  a word, with the matching columns.
- `show` gives one line per column: name, Oracle's display name, type, the filter class
  it accepts, display format and whether it can be aggregated. It also states the
  filters every query on the subject must include, the syntax of each filter class,
  and short guidance.
- `lookup` lists the IDs and names that an `id` filter takes, such as locations.
- `query` takes `--columns` (optionally `name:sum`, `count`, `avg`, `max`, `min`), any
  number of `--filter "<column> <operator> [value]"`, and `--sort`. It returns
  `{"columns":[...],"rows":[...]}`: the column names from the request, then Oracle's
  rows unchanged.

`list`, `find` and `show` print a curated view of Oracle's metadata; `list --raw` delivers
it verbatim. The columns `financialQuarter`, `financialPeriod` and `financialYear` are
never queried. Large results are saved to a private file as described under Reports.

Oracle's subject metadata, the display names (read from the report builder's subject
areas) and the `locations` and `revenuecenters` lookup lists are saved per company, in
`subjects/` in the RaCli state directory, and reused for a week. `list`, `find` and
`show` then need no network, and `query` sends only the query. They are
fetched again after a week, after `ra auth login`, or with `--refresh`. Query results and
the other lookup lists are never saved or reused.

The full guide, with the filter rules and examples for the most used subjects, is
[docs/SUBJECTS.md](docs/SUBJECTS.md). `ra subjects query --help` carries the essentials.

## Validation status

Offline tests use synthetic local mocks. Live-verified through this TypeScript CLI on
2026-12-04 and 2026-12-05, for one MTE2 company: login, one refresh shortly before expiry,
renewal after the 15-minute ID token had expired, without a new login, the `subjects`
verbs with every filter class and aggregate (see
[docs/SUBJECTS-NOTES.md](docs/SUBJECTS-NOTES.md)), and the `reports` verbs, with every
report the account may view run into a PDF (see
[docs/REPORTS-NOTES.md](docs/REPORTS-NOTES.md)). Not yet live-verified: other
environments and companies, how long a refresh token lives, and what the notes list as
not verified. RaCli sends the request and delivers Oracle's answer; the figures
are Oracle's and are not checked by the CLI.

See [development](docs/DEVELOPMENT.md) and [live test plan](docs/LIVE-TEST-PLAN.md).
