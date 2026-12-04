# Development

Node 22+, TypeScript ESM, Commander, tough-cookie, Node test runner.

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

## Modules

- auth.ts: iQuery client registration, Oracle cookie jar, PKCE, ID-token login/refresh.
- state.ts: RA-only company registry, validation, fixed paths, locks and atomic recovery.
- companies.ts: exact-key commands, duplicate login and renewal when needed.
- cli.ts: small auth/company command surface and local version.
- execute.ts: validate first, pin company, maintain due profiles, build bearer request.
  executeRead delivers verbatim. pinCompany, openSession and readJson are the same steps
  taken one at a time, for commands that parse a response or may not need the network.
- metadata.ts: the saved copies of Oracle's subject metadata and of the locations and
  revenue centres lookup lists: one file each per company under `subjects/` in the state
  directory, used for a week. They hold Oracle's response, never the curated view, so a
  change to the curation rules needs no cache handling.
- reports.ts: numeric definitions, filter configuration, explicit single-section generation.
- subjects.ts: the five subjects verbs (list, find, show, lookup, query), the curated
  view of metadata, omitted columns, required filters and the agent-facing help.
- filters.ts: the filter class each column accepts and Oracle's filter objects.
  See SUBJECTS.md for use and SUBJECTS-NOTES.md for the evidence behind every rule.
- query.ts: query syntax, checks against the curated subject, Oracle request body.
- responses.ts: byte-preserving inline/file delivery with private storage. ColumnFrame
  puts the requested column names in front of a row result without touching the rows.
- transport.ts: verified TLS, compression decoding, no redirect/retry.
- output.ts: local output and exit codes. tableResult prints one record per line.
- scripts/iquery-smoke.mjs: unpackaged cross-API development probe.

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
installed npm shim, excludes scripts/tests/source/private fixtures, and runs only help/version.
Passing local tests is not live API verification or proof of other platforms.
