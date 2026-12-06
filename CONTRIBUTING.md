# Contributing to ra

Thank you for helping make Oracle Simphony Reporting and Analytics clearer to work with.
Small, focused changes and documentation improvements are welcome.

## Local setup

Use Node.js 22 or newer:

```sh
npm ci
npm test
npm run test:package
node bin/ra.js --help
```

Tests use local mock servers and invented data. **No Oracle account is needed.** The
package check packs the package, installs it in a temporary folder and runs the
installed `ra` with a temporary home folder; it may download dependencies from npm, and it
never reads your own saved login. Read [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for how
the CLI is built and how a noun is added.

## Before opening a pull request

1. Explain the problem and the expected behaviour. For a request to Oracle, say where the
   request form comes from: what Oracle's portal sends, or Oracle's documentation.
2. Keep the change focused; discuss a new noun or verb in an issue first.
3. Add tests with invented data: request addressing, refusals, exit codes, and output
   that must stay unchanged.
4. Update the command's help and the noun's guide (`docs/<NOUN>.md`, printed by
   `ra docs <noun>`) together with the code. A guide describes what the commands do now.
5. Run `npm test` and `npm run test:package`.
6. Review the diff and the package contents for local paths, customer data, tokens and
   generated files.

Use TypeScript for the code and Node's built-in test runner for tests. Follow the existing
formatting; use UTF-8, LF line endings and two-space indentation.

## Contracts to preserve

- The command reads `ra <noun> <verb>`. `src/docs.ts` is the one list of nouns and their
  status; a noun is `ready` only after it has been seen to work against Oracle.
- Commands print JSON on stdout and diagnostics on stderr. Help, local commands and
  `--dry-run` never contact Oracle.
- A form of request is built into `ra` only after it has been sent to Oracle and judged by
  the answer; the noun's notes file records the evidence. Nothing is guessed: no dates,
  locations, hosts or IDs are assumed, and IDs are checked against Oracle's own lists.
- No retries, no redirects, no background work, no automatic login. A data command renews
  the ID token only when it has run out.
- Passwords are never saved, printed or logged; tokens are never printed. A password link
  from Oracle is treated as a password.
- Changes at Oracle (`api-accounts`) send nothing without `--confirm` and never send a
  request twice.
- A report is delivered as a PDF; Oracle's report JSON is never printed.

## Live testing

Do not send requests to Oracle merely to check a contribution: use the mock servers. A
live test needs the explicit agreement of the account's owner on which company, which
data and which operation. Never put real company, location, account or person names,
addresses, IDs, tokens or unreviewed answers into tests, issues, screenshots or pull
requests. See [SECURITY.md](SECURITY.md) for private vulnerability reports.

## Commits and releases

Use short, descriptive commit subjects that say which noun they concern. Maintainers
handle versions, tags and npm publishing; a pull request should not change the package
version unless asked to. Ordinary CI only validates. Publishing happens when a maintainer
publishes a stable GitHub release, through npm trusted publishing, with no long-lived npm
token; see [the release steps](docs/DEVELOPMENT.md#releases).

By contributing, you agree that your contributions are licensed under this project's
[MIT licence](LICENSE). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
