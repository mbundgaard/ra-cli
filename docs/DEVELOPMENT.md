# Development

Node 22+, TypeScript ESM, Node test runner. Runtime dependencies are few and deliberate:
Commander, tough-cookie, and for report PDFs pdfmake and fontkit, both pinned to an exact
version. pdfmake is a young rewrite with frequent layout fixes: after changing its
version, render a pulled report and compare the pages before accepting it. The Roboto
font files in `assets/fonts` are under the SIL Open Font License 1.1; its text ships with
them. Adding a dependency needs the owner's agreement.

```sh
npm ci
npm test
npm run test:package
node bin/ra.js --help
```

Initial auth/state/companies/transport/response foundations are adapted from the sibling
BiCli MIT-licensed implementation. They are independent source copies, not runtime imports
or shared credential stores. Keep fixes aligned intentionally; a shared package can be
considered later rather than coupling three existing CLIs during this experiment.

## Nouns and guides

The CLI grows noun by noun (owner decision, 2026-12-04). The noun is the first word
after `ra`, the verb the second. `src/docs.ts` holds the one list of nouns, with each
noun's status and guide. `ra docs`, the help shown for `ra` without arguments, the README
table and the changelog all follow that list.

One noun reads noun, type, verb: `ra api-accounts <type> <verb>` (owner decision,
2026-12-05). The type (`bi`, `sts`, `cc`) is a command of its own with its own help; every
type has the same verbs, and `ra api-accounts types` is the one verb directly under the
noun. A word that is not a type or a verb is answered with the ones there are. Tests that walk the command tree must go one level
deeper there.

| Status | Meaning |
| --- | --- |
| `ready` | Verified against a live system, covered by offline tests, and its guide describes what it does today. |
| `in-progress` | Usable for what its guide describes, but incomplete. Commands may still change. |
| `paused` | Commands exist but are unverified and not being worked on. |

Each noun has two kinds of documentation:

- `docs/<NOUN>.md` is the guide for the agent using the CLI. It ships in the package and
  is printed by `ra docs <noun>`. It says what to run and what to expect, with examples,
  and nothing about how the CLI is built. Help texts refer to it as `ra docs <noun>`,
  never as a file path.
- Developer notes (protocol, design decisions, live evidence) go in a separate file, for
  example `docs/SUBJECTS-NOTES.md` and `docs/AUTHENTICATION.md`.

Areas of the R&A portal that are not nouns yet are described in `research/`, one folder
per area, with an index in `research/README.md` that says what is known and what is
missing for each. That folder is evidence gathered before RaCli existed. It is not in the
package, and nothing in it counts as verified.

### What comes next, and what does not

- **Planned next: `people`** (owner, 2026-12-06): portal users, their roles and what the
  roles allow, and resetting a person's password. It is listed in `PLANNED` in
  `src/docs.ts`, which puts one line in `ra docs`, in the help for `ra` and `ra docs`, and
  in the README (a test keeps them in step). It has no command and no guide until it is
  built; `ra docs people` says it is planned. The research is in `research/employees/`.
  When it is built, remove it from `PLANNED` and follow "Adding a noun".
- **Ruled out for now** (owner, 2026-12-06): forecasting and budget; scheduled exports;
  locations and hierarchies, which belong to the Configuration and Content API and its
  own tool, not to RaCli (see `research/locations/`).

### Adding a noun

0. Read the area's folder in `research/`, if there is one. Treat every request in it as
   unverified until RaCli has sent it.
1. Add the commands in their own module, with offline tests on synthetic data.
2. Add the noun to `GUIDES` in `src/docs.ts` with status `in-progress`, and write
   `docs/<NOUN>.md`. A test fails while a noun has no guide.
3. Verify the commands against a live system, within the scope the owner has agreed,
   and record what was and was not verified in the noun's notes file.
4. Set the status to `ready`, update the row in the README table, and add the noun to
   the `Unreleased` section of `CHANGELOG.md`.

A noun is not `ready` because its tests pass. It is ready when it has been seen to work
against Oracle and the guide matches what was seen.

## Modules

- docs.ts: the list of nouns with their status, and the `docs` command that prints a
  noun's guide from the installed package.
- auth.ts: iQuery client registration, Oracle cookie jar, PKCE, ID-token login/refresh.
- state.ts: RA-only company registry, validation, fixed paths, locks and atomic recovery.
- companies.ts: exact-key commands, duplicate login and renewal when needed.
- cli.ts: small auth/company command surface and local version.
- execute.ts: validate first, pin company, maintain due profiles, build bearer request.
  executeRead delivers verbatim. pinCompany, openSession and readJson are the same steps
  taken one at a time, for commands that parse a response or may not need the network.
  readBody and readJson print an answer that is not 2xx unchanged, unless the caller
  passes printRefusal false to go on without it.
- metadata.ts: the saved copies of Oracle's subject metadata and of the locations and
  revenue centres lookup lists: one file each per company under `subjects/` in the state
  directory, used for a week. They hold Oracle's response, never the curated view, so a
  change to the curation rules needs no cache handling.
- reports.ts: the five reports verbs (list, find, show, options, run): catalogue, curated
  definition, and running a report part by part into a PDF.
- report-params.ts: what a report takes, Oracle's lists of choices, and the request body
  that runs it. A new form of request goes in only after it has been sent to Oracle and
  judged by the answer; REPORTS-NOTES.md records each.
- report-model.ts: the reader, from Oracle's report answers to a plain description of
  the document. Knows nothing about PDF.
- report-pdf.ts, report-charts.ts: the renderer, from that description to a PDF with
  pdfmake. Knows nothing about Oracle. Imported only by `reports run`.
  See REPORTS.md for use and REPORTS-NOTES.md for the design and the evidence.
- subjects.ts: the five subjects verbs (list, find, show, lookup, query), the curated
  view of metadata, omitted columns, required filters and the agent-facing help.
- filters.ts: the filter class each column accepts and Oracle's filter objects.
  See SUBJECTS.md for use and SUBJECTS-NOTES.md for the evidence behind every rule.
- query.ts: query syntax, checks against the curated subject, Oracle request body.
- api-activity.ts: the four api-activity verbs (apis, list, request, response). GET
  requests under enterprise/v1/apiactivity only; the page's column preference and debug
  routes are not built. See API-ACTIVITY.md for use and API-ACTIVITY-NOTES.md for the
  evidence behind every request form.
- api-accounts.ts: the noun, its three type commands (bi, sts, cc) and the reading verbs
  (types, and list, show, options under each type). GET requests under enterprise/v1 in
  the families apiaccounts, biapiaccounts and cncapiaccounts only; `read()` builds every
  one of them and refuses anything else. See API-ACCOUNTS.md for use and API-ACCOUNTS-NOTES.md for the
  evidence behind every request form and for what the writes will need.
- api-account-writes.ts: the api-accounts verbs that change something, under every type:
  create, update, send-details, reset-password, disable, enable, delete. write() builds
  a POST to one of four addresses per family (the family, an account, sendApiDetails and
  clearPassword of an account) and nothing else. Nothing is sent without --confirm, and
  nothing is ever sent twice. api-account-sts.ts and api-account-cnc.ts hold the rules
  and bodies of those two types, built from Oracle's page code; the notes say what was
  watched and what was not.
- password-link.ts: the noun `password`, one verb (set). Two POST requests on the login
  host of a mailed link, usertokenvalidator and resetPwd, with no saved login and no
  cookie; nothing else, deliberately not asking for a link (api-accounts reset-password does that). The link, its token and
  the password are never printed or saved. See PASSWORD.md for use and
  PASSWORD-NOTES.md for the evidence.
- password.ts: the hidden terminal prompt, used by `auth login --interactive` and
  `password set`.
- responses.ts: byte-preserving inline/file delivery with private storage. ColumnFrame
  puts the requested column names in front of a row result without touching the rows.
- transport.ts: verified TLS, compression decoding, no redirect/retry.
- output.ts: local output and exit codes. tableResult prints one record per line.

The package is private and has no publish workflow, update checker, feedback service,
remote setup or release automation. iQuery subjects are part of this CLI; there is no
separate iQuery CLI and no runtime dependency on another project.

## Contracts

Local output is JSON. Data/error bodies remain opaque bytes, except that `subjects list`
and `subjects show` parse Oracle's metadata and print a curated view (`subjects list --raw`
keeps it verbatim), and `subjects query` adds the requested column names around Oracle's
unchanged rows. Keep parameter files byte-exact
including unknown fields and large integers. No implicit dates, locations, endpoint discovery
or multi-section calls. Server-side permissions are not inferred from HTTP success elsewhere.

Exit codes: 0 success, 1 unexpected local failure, 6 usage, 7 not configured, 8 missing tokens,
9 authentication, 10 transport, 11 API non-success, 12 state/persistence failure.

Only synthetic loopback data belongs in tests. Tests must not use a real user's store,
credentials, captured tenant data, or Oracle endpoints. Package validation checks the actual
installed npm shim, excludes scripts/tests/source/private fixtures, and runs only help,
version and the guides.
Passing local tests is not live API verification or proof of other platforms.
