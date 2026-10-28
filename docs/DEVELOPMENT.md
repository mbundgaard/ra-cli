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
- companies.ts: exact-key commands, duplicate login and scheduled maintenance.
- cli.ts: small auth/company command surface and local version.
- execute.ts: validate first, pin company, maintain due profiles, build bearer request.
- reports.ts: numeric definitions, filter configuration, explicit single-section generation.
- responses.ts: byte-preserving inline/file delivery with private storage.
- transport.ts: verified TLS, compression decoding, no redirect/retry.
- output.ts: local output and exit codes.
- scripts/iquery-smoke.mjs: unpackaged cross-API development probe.

The package is private and has no publish workflow, update checker, feedback service,
remote setup or release automation. No iQuery CLI is created by this scaffold.

## Contracts

Local output is JSON. Data/error bodies remain opaque bytes. Keep parameter files byte-exact
including unknown fields and large integers. No implicit dates, locations, endpoint discovery
or multi-section calls. Server-side permissions are not inferred from HTTP success elsewhere.

Exit codes: 0 success, 1 unexpected local failure, 6 usage, 7 not configured, 8 missing tokens,
9 authentication, 10 transport, 11 API non-success, 12 state/persistence failure.

Only synthetic loopback data belongs in tests. Tests must not use a real user's store,
credentials, captured tenant data, or Oracle endpoints. Package validation checks the actual
installed npm shim, excludes scripts/tests/source/private fixtures, and runs only help/version.
Passing local tests is not live API verification or proof of other platforms.
