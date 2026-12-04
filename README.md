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
| `reports` | in-progress | RA portal reports as PDF; being built, commands will change | [docs/REPORTS.md](docs/REPORTS.md) |

Ready means verified against a live system, with offline tests and a guide that matches.
`ra docs` prints this list for the installed version, and `ra docs <noun>` prints the
guide. Changes are recorded per noun in [CHANGELOG.md](CHANGELOG.md).

## Initial scope

- Company-aware authentication using Oracle authorization code + PKCE and ID tokens.
- Local company list/status/select/delete and auth config/status/show/login/refresh/logout/restore.
- Read a numeric RA report definition and its filter configuration.
- Generate one explicitly selected report section from an exact JSON parameter file.
- List and search the iQuery subjects available to the logged-in account, show one
  subject's columns and filters, look up filter IDs, and query a subject with columns,
  aggregates, filters and sort.
- Developer-only iQuery probes, not part of the packaged command surface.

No automatic report discovery, multi-section assembly, location mapping, journal convenience
commands, people administration, or writes. No background worker or automatic login.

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
node bin/ra.js reports show 50
node bin/ra.js reports filters 50
node bin/ra.js reports filters 118 --context checksearch
node bin/ra.js reports run 50 --section 12209 --parameters ./parameters.json --dry-run
node bin/ra.js reports run 50 --section 12209 --parameters ./parameters.json
```

Report and section IDs are portal IDs, not saved iQuery report IDs. Supply a reviewed
parameter file for the authorized locations/dates. There are no inferred All/today defaults.
The CLI validates that the file is a JSON object and forwards its bytes unchanged;
it does not yet validate each report's parameter semantics or add audit/metrics fields.
Running a section may create server audit activity but does not edit a report definition.

API responses remain exact decoded bytes, including errors. Up to 16 KiB and 500 lines
are delivered inline; larger bodies go to a private file with a small stdout receipt.
Local commands emit JSON envelopes; diagnostics go to stderr. No retries or redirects.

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
- `find` lists the subjects whose name or column names contain a word, with the matching
  columns.
- `show` gives one line per column: name, type, the filter class it accepts, display
  format and whether it can be aggregated. It also states the filters every query on the
  subject must include, the syntax of each filter class, and short guidance.
- `lookup` lists the IDs and names that an `id` filter takes, such as locations.
- `query` takes `--columns` (optionally `name:sum`, `count`, `avg`, `max`, `min`), any
  number of `--filter "<column> <operator> [value]"`, and `--sort`. It returns
  `{"columns":[...],"rows":[...]}`: the column names from the request, then Oracle's
  rows unchanged.

`list`, `find` and `show` print a curated view of Oracle's metadata; `list --raw` delivers
it verbatim. The columns `financialQuarter`, `financialPeriod` and `financialYear` are
never queried. Large results are saved to a private file as described under Reports.

Oracle's subject metadata and the `locations` and `revenuecenters` lookup lists are saved
per company, in `subjects/` in the RaCli state directory, and reused for a week. `list`,
`find` and `show` then need no network, and `query` sends only the query. They are
fetched again after a week, after `ra auth login`, or with `--refresh`. Query results and
the other lookup lists are never saved or reused.

The full guide, with the filter rules and examples for the most used subjects, is
[docs/SUBJECTS.md](docs/SUBJECTS.md). `ra subjects query --help` carries the essentials.

## Developer iQuery checks

```sh
node scripts/iquery-smoke.mjs metadata
node scripts/iquery-smoke.mjs reports
node scripts/iquery-smoke.mjs query --file ./query.json --dry-run
node scripts/iquery-smoke.mjs query --file ./query.json
```

These explicitly use the active RA profile for cross-API foundation testing. Metadata
access is not query execution. Choose one or two subjects from live metadata and build
narrow date/location requests. Transactional subjects may need additional filters.
The script is excluded from the package. It predates `ra subjects` and remains only for
sending a hand-written request body when investigating Oracle's behaviour.

## Validation status

Offline tests use synthetic local mocks. Live-verified through this TypeScript CLI on
2026-12-04, for one MTE2 company: login, one refresh shortly before expiry,
the `subjects` verbs with every filter class and aggregate (see
[docs/SUBJECTS-NOTES.md](docs/SUBJECTS-NOTES.md) for what was and was not covered), and
renewal after the 15-minute ID token had expired, without a new login. Not yet
live-verified: other environments, how long a refresh token lives, report definitions,
filters and section generation. RaCli sends the query and delivers Oracle's answer; the
figures are Oracle's and are not checked by the CLI. Report work restarted on 2026-12-04:
see [docs/REPORTS-NOTES.md](docs/REPORTS-NOTES.md).

See [development](docs/DEVELOPMENT.md) and [live test plan](docs/LIVE-TEST-PLAN.md).
