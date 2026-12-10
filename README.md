<!-- site: hide -->
<div align="center">

# ra

**Oracle Simphony Reporting and Analytics, from your terminal.**

Data. Reports. Guest checks. API activity and API accounts.

[![Node.js](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Install](#install) · [First five minutes](#the-first-five-minutes) · [Nouns and guides](#nouns) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

</div>
<!-- /site: hide -->

`ra` reads what Oracle Simphony's Reporting and Analytics (R&A) portal shows: the iQuery
data behind it, the portal's reports as PDF, guest checks, the log of calls to the
Simphony APIs, and the API accounts integrations use. It is built for people who work
with Simphony customers (support, consultants, integrators) and above all for the AI
agents that work for them: commands print JSON, every noun has a guide written for an
agent, and nothing happens that the command line did not ask for.

`ra` signs in with the user's own portal login and sees what that login may see. It is
not Oracle's licensed Business Intelligence API, and it is not made or supported by
Oracle. What a customer may use depends on Oracle and on the customer's configuration.

- **One command, every platform.** Windows, macOS and Linux. Node.js 22+.
- **One login per company.** Oracle's own sign-in, several saved companies, renewal only
  when a command needs it.
- **Guides for agents.** `ra docs <noun>` prints the guide for the installed version:
  what to run, what to expect, what each refusal means.
- **Nothing surprising.** No retries, no redirects, no background work, no telemetry.
  Help and `--dry-run` never contact Oracle; changes at Oracle need `--confirm`.

## Install

Node.js 22 or later, on Windows, macOS or Linux.

```sh
npm install -g @muneris/ra-cli
ra --version
```

## The first five minutes

1. **Choose the environment.** Three of Oracle's environments are built in:

   ```sh
   ra auth env
   ```

   If the user's portal is in MTE2, MTE4 or MTE5, use that name. For any other, ask the
   user for the address of the sign-in page and of the portal after signing in, and give
   both with `--auth-url` and `--api-url` instead of `--env`.

2. **Configure the login** with the enterprise short name and the user name, exactly as
   the user signs in to the portal:

   ```sh
   ra auth config --env mte2 --org "<shortname>" --username "<user>"
   ```

3. **Log in.** The user types the password at a hidden prompt, in their own terminal. It
   is used for this login only and never saved:

   ```sh
   ra auth login --interactive
   ra auth status
   ```

   After that a command renews the login by itself when it needs to. Several companies
   can be saved; `ra company list` shows them and `ra company select` switches.

4. **Read the guide for the noun you need, then run its first command:**

   ```sh
   ra docs                          # the nouns, their status and guides
   ra docs subjects                 # one guide, printed as Markdown

   ra subjects list                 # data: the iQuery subjects, then show, lookup and query
   ra reports list                  # the portal's reports, then show, options and run into a PDF
   ra checks options                # guest checks: the locations, then find and show
   ra api-activity apis             # the API log: its APIs, then list, request and response
   ra api-accounts types            # API accounts: the types, then list, show and the changes
   ra hierarchy access              # the hierarchy: which locations a user does not get, and why
   ra password set --link "<link>" --check   # whose password link Oracle mailed; sets nothing
   ra company status                # which saved company the commands use
   ```

Commands that contact Oracle can be tried with `--dry-run`, which shows the request and
sends nothing. The `api-accounts` commands that change an account send nothing without
`--confirm`; `ra password set` sets a password only when it is given the new one.

## Nouns

A command reads `ra <noun> <verb>`: the noun says what it works on, the verb what it does.

| Noun | Status | What it covers | Guide |
| --- | --- | --- | --- |
| `auth` | ready | Set up a login, check it, renew it | [docs/AUTH.md](docs/AUTH.md) |
| `company` | ready | Saved logins: list, select, delete | [docs/COMPANY.md](docs/COMPANY.md) |
| `subjects` | ready | Query iQuery subjects with columns, aggregates, filters and sort | [docs/SUBJECTS.md](docs/SUBJECTS.md) |
| `reports` | ready | RA portal reports as PDF, with dates, choices and comparisons | [docs/REPORTS.md](docs/REPORTS.md) |
| `checks` | ready | Find guest checks by the portal's search criteria; read one check's details, journal and receipt | [docs/CHECKS.md](docs/CHECKS.md) |
| `api-activity` | ready | The log of calls to the customer's Simphony APIs, and each call's stored request and response | [docs/API-ACTIVITY.md](docs/API-ACTIVITY.md) |
| `api-accounts` | ready | The accounts integrations use to call the customer's Simphony APIs: list them, read one, see what Oracle offers; create, change, disable, enable and delete them, send details, reset a password, each only with `--confirm` | [docs/API-ACCOUNTS.md](docs/API-ACCOUNTS.md) |
| `hierarchy` | in-progress | The organisational hierarchy (levels and locations) and a portal user's location access: which locations a user does not get, and why. Reads only | [docs/HIERARCHY.md](docs/HIERARCHY.md) |
| `password` | ready | Set an account's password from the link Oracle mails, without a browser and without a saved login | [docs/PASSWORD.md](docs/PASSWORD.md) |
| `feedback` | ready | Send the author of `ra` a remark: a problem, a wish, a question or praise, only when asked and only what the user wrote | [docs/FEEDBACK.md](docs/FEEDBACK.md) |

Planned next, not in this version: `people` (portal users, their roles and what the roles allow, and resetting a person's password). It has no commands yet.

Ready means verified against a live system, with offline tests and a guide that matches.
The guides ship with the package: `ra docs <noun>` prints the one for the installed
version, and `ra <noun> --help` gives each command's options.

## How it behaves

- **Output.** Commands print JSON on stdout (`ra docs <noun>` prints a guide as
  Markdown); diagnostics go to stderr. Errors are `{"ok":false,"error":{"code":…,"message":…,"hint":…}}` with an exit code:
  6 the command was wrong, 7 not configured, 8 no saved login, 9 the login was refused,
  10 network, 11 Oracle answered with an error, 12 the local state file.
- **Oracle's answers** are delivered as Oracle sent them, except where a guide says the
  command prints a curated view. Large answers go to a private file with a receipt on
  stdout. A report is a PDF, not data to read figures from; for figures, use `subjects`.
- **No surprises.** No retries, no redirects, no background process, no automatic login,
  no dates or locations assumed, no update checks, no telemetry. Help, local commands and
  dry runs do not contact Oracle. `ra feedback send` is the only thing that sends anything
  to the tool's author, only when it is run, and only what the user wrote (with the
  version of `ra`, the operating system family and the Node version).
- **Passwords and tokens.** A password is used for the login it was typed for and never
  saved or printed. The saved login (tokens) is kept in `RaCli.json` in the user's own
  application data folder (`ra auth status` prints the path), as plain JSON: treat the
  file like a password. It is separate from the other Muneris tools (`sts`, `bi`, `cc`).
- **Renewal.** Oracle's ID token lasts 15 minutes. A command that finds it run out renews
  it once with the saved refresh token. If Oracle refuses, run `ra auth login` again.

## Documentation

| Document | Contents |
|---|---|
| The ten guides (table above, or `ra docs <noun>`) | What to run for each noun, what to expect, what each refusal means |
| [Changelog](CHANGELOG.md) | Changes per version and per noun |
| [Security](SECURITY.md) | Where the login is kept, where credentials go, reporting a vulnerability |
| [Contributing](CONTRIBUTING.md) | Local setup, tests, the contracts to preserve |
| [Development](docs/DEVELOPMENT.md) | How `ra` is built, how a noun is added, how a version is released |

What was verified live for each noun, and what was not, is in its notes file in `docs/`
in the repository (for example `docs/SUBJECTS-NOTES.md`).

## Support

For direct help, email [support@muneris.dk](mailto:support@muneris.dk), or open an issue
at https://github.com/mbundgaard/ra-cli/issues. Include `ra --version` and a short,
sanitised description of the problem. **Never send a password, a token, a password link
from Oracle's mail, a saved `RaCli.json`, or unreviewed customer data or API answers.**
For security issues, follow [SECURITY.md](SECURITY.md) instead. A remark that needs no
answer can also be sent from the command line with `ra feedback send`; see its guide.

## Contributing

Bug reports, documentation improvements and focused pull requests are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md). Participation follows our
[Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © 2026 Muneris. The Roboto and Roboto Mono fonts used in report PDFs are
under the SIL Open Font License 1.1; their licence texts ship in `assets/fonts`.
