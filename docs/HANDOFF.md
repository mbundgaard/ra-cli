# RaCli development handoff

## Status update 2026-12-04

This section supersedes anything below that contradicts it.

- **Decision:** subjects (iQuery) live inside RaCli. There is no separate IQueryCli and no
  runtime dependency on another project. Terms: reports, subjects, saved queries.
- **Live-verified through TypeScript, one MTE2 company:** login, one refresh shortly
  before expiry, and the `subjects` verbs with every filter class and aggregate.
  What was and was not covered is in `docs/SUBJECTS-NOTES.md`.
- **Renewal (owner policy, 2026-12-04, final):** renew only when needed. Before a data
  call, the company in use has its ID token renewed with the saved refresh token if it
  has run out. If Oracle does not renew, the user is told to run `ra auth login`. No
  schedule, six-hour rule, timer, daemon or tracking of login age; do not add any. Saved
  tokens are never deleted because an ID token expired. This replaces the copied
  +24 hour schedule and the removal of expired token sets. Live on MTE2: the ID token
  lasts 15 minutes and is refused with 401 after that; a refresh after expiry returned
  200 and the read went through without a login; each refresh rotates the refresh token;
  a refresh token idle for 11 h 49 min was still accepted. The refresh token's lifetime
  is unknown and nothing depends on it. Details in `docs/AUTHENTICATION.md`.
- **Reports restarted (owner, 2026-12-04):** a report's result is to be a PDF that
  resembles the portal's report; Oracle's report JSON is not handed to the agent. Two
  tracks, parameters first, then rendering. What is known is in `docs/REPORTS-NOTES.md`.
  Since 2026-12-05 the noun has `list`, `find`, `show` and `run`; `run` makes the PDF with
  pdfmake for one business date. The earlier raw commands are removed.
- **Decision:** subject commands parse Oracle's response and print a curated view for an
  agent, not Oracle's bytes. `financialQuarter`, `financialPeriod` and `financialYear` are
  never queried and are left out, as in the owner's export backend.
- **Decision:** subject metadata and the locations and revenue centres lookup lists are
  saved per company for a week (this replaces the earlier "no metadata cache" decision,
  same day). Query results and the other lookup lists are never saved or reused. RaCli
  does not model the location hierarchy; that belongs to Simphony's own APIs. Query results carry the column names taken from the request, in
  front of Oracle's rows, which are not parsed or changed.
- **Fix:** Oracle's load balancer sets a route cookie for a foreign domain on the MTE2
  sign-in host. `src/auth.ts` now discards such cookies like a browser instead of failing.
- **New:** `mte2` environment preset and the `subjects` noun: `list [--raw]`, `find <text>`,
  `show <id>`, `lookup <list>` and `query <id>` with `--columns` (aggregates), generic
  `--filter` and `--sort`. Code in `src/subjects.ts`, `src/filters.ts`, `src/query.ts`,
  `src/metadata.ts`. `docs/SUBJECTS.md`
  is the agent guide; `docs/SUBJECTS-NOTES.md` holds the protocol and the live evidence.
- **Filter rules:** each column gets one filter class from Oracle's `isMeasure` flag,
  lookup key and type. Every class was checked live. Six named subjects also require a
  location ID.
- **Next:** nothing is queued for subjects. Open points are listed at the end of
  `docs/SUBJECTS-NOTES.md`.
- **Committed locally, not pushed:** the changes above.

## Resume here

The TypeScript scaffold exists and runs at `D:/Source/OracleCli/RaCli`.
The next milestone is a real TypeScript login, token renewal, one or two narrowly
scoped iQuery subject queries, and one RA report-section execution. Do not expand
features until that foundation is verified.

Read `AGENTS.md`, `README.md`, `docs/AUTHENTICATION.md`,
`docs/DEVELOPMENT.md`, and `docs/LIVE-TEST-PLAN.md` first.

```powershell
cd D:\Source\OracleCli\RaCli
node bin/ra.js auth status
node bin/ra.js auth show
```

These are local metadata-only commands. Never read or print raw token-state files.
At handoff, configuration was saved, but no TypeScript login had completed and
there were no saved tokens. Check status again because the user may log in between sessions.

## User intent and product boundaries

The user wants a small, functional foundation before broad endpoint coverage.
Follow the conventions of their TypeScript STS, BI and CC CLIs, especially multi-company
configuration, token renewal, explicit requests, and verbatim response delivery.

Terminology:

- **iQuery API**: `/query-service/v1/...`, metadata-driven analytical queries.
- **RA API**: endpoints called by the Reporting and Analytics portal, including
  `/{org}/reports/v1/...` and enterprise/configuration families.
- **BI API**: distinct licensed Business Intelligence service, already covered by BiCli.

The user describes RA as broadly available without the expensive BI API license,
but does not want to frame RA as merely a reduced BI product. Treat licensing as
user-provided context, not a verified entitlement guarantee.

The user originally requested two separate CLIs, RaCli and IQueryCli. On 2026-12-04 the
user reversed that: everything stays inside RaCli (see the status update above). The
unpackaged developer iQuery smoke script remains for query probing only.

## Workspace and reference projects

Sibling TypeScript repositories cloned under `D:/Source/OracleCli`:

| Directory | Package | Purpose |
| --- | --- | --- |
| `StsCli` | `@muneris/sts-cli` | Transaction Services Gen2 |
| `BiCli` | `@muneris/bi-cli` | Licensed Business Intelligence API |
| `CcCli` | `@muneris/cc-cli` | Configuration and Content |
| `RaCli` | `@muneris/ra-cli` | New local scaffold, private/unpublished |

RaCli was created locally, not cloned. The user subsequently authorized creation of
private GitHub repository `https://github.com/mbundgaard/ra-cli` and the initial push.
Local branch is `main`, with that repository configured as `origin`. Check git status
and remote state when resuming. No releases or npm publication were performed.
The sibling repositories were not modified.

Older C# references, distinct from the newly cloned TypeScript siblings:

- `D:/Source/RA/src/RA/src/RA`: original iQuery-oriented RA CLI.
- `D:/Source/StsCli`: older C# STS CLI, not the TypeScript version.

Investigation workspace:

- `D:/Source/RA-Test/docs/README.md`: index of portal/network findings.
- `D:/Source/RA-Test/docs/cli-iquery-comparison.md`: comparison with C# RA source.
- `D:/Source/RA-Test/ra_auth.py`: Python authentication proof.
- `D:/Source/RA-Test/scripts/test_login.py`: user-run Python cross-API test.

The investigation docs contain real business identifiers. They are local references,
not fixtures or content to copy into RaCli source, tests, npm packages, or public docs.
On 2026-12-05 the owner had them brought into `research/` in this repository, with those
identifiers replaced by stand-ins; see `research/README.md`. The originals stay local.
Do not inspect old saved C# session files or reuse their credentials. Previously found
sessions belonged to a different environment/company and were deliberately not used.

## What is implemented

Package version: `0.1.0-dev.0`, `private: true`. Node.js 22+, TypeScript ESM,
Commander 14, tough-cookie 6. Node executes compiled `dist/`; this is not a C# wrapper
or runtime invocation of the Python prototype.

### Commands

```text
ra version
ra auth env
ra auth config
ra auth status
ra auth show
ra auth login --interactive
ra auth login --password <value>
ra auth refresh
ra auth logout
ra auth restore --file <private-recovery-file> [--force]
ra company list
ra company status
ra company select <exact-key>
ra company delete <exact-key>
ra reports list [--category <name>]
ra reports find <text>
ra reports show <report-id> [--raw]
ra reports options <report-id> [--menu-items]
ra reports run <report-id> [--date <selection>]... [--location <ids>]... [--revenue-center <ids>]... [--order-type <ids>] [--order-channel <ids>]
               [--major-group <ids> | --family-group <ids> | --menu-item <ids>] [--day-part <names>] [--set <name=value>]...
               [--out <file>] [--force] [--page a4|letter] [--locale <tag>]
ra subjects list | find <text> | show <id> | lookup <list> | query <id> ...
ra docs [noun]
```

Data commands have `--dry-run`, `--quiet`, and bounded `--timeout` options.
There is no
location-ID resolver, convenience journal/receipt command, administration write,
update checker, feedback service or release workflow.

### Module map

| File | Responsibility |
| --- | --- |
| `src/auth.ts` | Public iQuery client registration, PKCE, Oracle cookie jar, ID-token login/refresh |
| `src/environments.ts` | Verified environment URL presets, currently MTE2 and MTE5 |
| `src/state.ts` | RA-only company registry, validation, fixed paths, locks, atomic recovery |
| `src/companies.ts` | Company commands, duplicate-safe login, renewal on use |
| `src/password.ts` | Hidden terminal password prompt; cancellation and timeout |
| `src/cli.ts` | Auth/company command tree and local version |
| `src/reports.ts` | Report catalogue, curated definition, and running a report into a PDF |
| `src/report-params.ts` | What a report takes; the request body for one business date and "all" |
| `src/report-model.ts` | Reader: Oracle's report answers to a plain description of the document |
| `src/report-pdf.ts`, `src/report-charts.ts` | Renderer: that description to a PDF with pdfmake |
| `src/execute.ts` | Input validation, pinned company selection, renewal, bearer execution |
| `src/transport.ts` | TLS-verified HTTP, compression decoding, no redirects/retries |
| `src/responses.ts` | Byte-preserving inline/private-file response delivery |
| `src/metadata.ts` | Saved subject metadata and locations/revenue centres lists, per company, used for a week |
| `src/output.ts` | Local result envelopes and error/exit codes |
| `scripts/package-smoke.mjs` | Package allowlist and actual installed npm-shim test |

Core auth/state/transport/response modules were adapted from the MIT-licensed BiCli
implementation as independent copies. They do not import sibling runtime code or state.

## Environment selection

The user's sign-in and post-login portal URLs match the original C# RA MTE5 mapping:

```text
mte5.authUrl = https://ors-idm.mte5.oraclerestaurants.com
mte5.apiUrl  = https://simphony-home.mte5.oraclerestaurants.com
```

The agent should check `ra auth env`. If the user says they are provisioned in MTE5,
use `--env mte5`. If no known environment is supplied, ask for the sign-in and post-login
portal URLs. Never guess hostname substitutions or send credentials to an inferred host.
Other keys such as `mtu1` or `mte4` are intended conventions but are not registered yet.

```powershell
node bin/ra.js auth config --env mte5 --org "<shortname>" --username "<user>"
node bin/ra.js auth config --env mte5 --auth-url https://idm.example.com --api-url https://portal.example.com
```

Precedence is saved configuration, then explicit preset, then explicit overrides.
Both concrete URLs are persisted; the preset is not re-resolved on each call. Config
changes are staged and do not rewrite existing tokens/company profiles until login.
Omitting `--env` retains existing URLs. Reapplying it resets both before overrides.

A separate hostname initially supplied by the user returned 404 for iQuery discovery.
That did not establish its purpose. The known MTE5 RA host returned 200 from the public
`/query-service/v1/info/opURL` discovery endpoint and confirmed the IDM URL above.

## Authentication and state contract

- Authorization-code flow with S256 PKCE, `openid` scope.
- Built-in public iQuery client ID, callback `iquery://login`.
- TypeScript first GETs authorize, then POSTs signin, preserving only cookies Oracle
  returned. No synthetic OAuth cookies or automatic redirects.
- Token exchange selects `id_token`; STS's `access_token` is not a substitute.
- Refresh sends `client_id`, `grant_type=refresh_token`, and `refresh_token`, matching
  the inspected C# iQuery refresh logic. It does not resend the verifier/redirect/scope.
- Password used only during login, never persisted. No raw auth-response logging.
- New login requires ID token and refresh token. Rotation is persisted atomically.
- Interactive prompt has echo disabled, requires a terminal, cancels on Ctrl+C/EOF,
  and expires after five minutes. It skips prompting for a saved valid same-user token.
- Browser SSO/MFA continuation is not implemented. Do not claim it is.
- Data requests currently use Bearer and Accept, plus JSON content type for POST.
  No browser cookies or `clientsessionid` are added to RA/iQuery data requests.

State is stored in fixed per-user RaCli application data, separate from other products:
Windows `~/AppData/Roaming/RaCli/RaCli.json`, macOS
`~/Library/Application Support/RaCli/RaCli.json`, Linux `~/.config/RaCli/RaCli.json`.
It is a JSON token registry, not an encrypted OS credential vault. Protect ACLs/backups.
No user-facing directory override. Tests inject isolated stores internally.

Registry marker is `product: ra`, schema 2. Foreign products and untagged legacy files
are rejected. Company keys are explicit `enterpriseShortname@lowercaseAuthHostname`.
Username/organization/client-ID characters are preserved; do not decode organization
from the iQuery client ID.

### Renewal and company behavior

- Validate data input before network and pin the active company key.
- Before API calls, renew under a lock only the company in use, and only when its ID
  token has run out (see the status update at the top). No schedule.
- A failed renewal keeps the saved tokens and asks for a login.
- Unknown expiry is not guessed or automatically renewed.
- Explicit refresh renews every saved company now.
- No daemon, automatic login, data retry after 401 or automatic company fallback.
- Same-user unexpired duplicate login reports saved tokens without changing selection.
- Config stages changes; failed login leaves saved profiles and active selection intact.
- Same-user configuration replacement requires explicit logout then login.
- A complete recovery copy survives a persistence/rename failure after rotation.
  Do not retry with stale tokens; repair/restore the private recovery copy first.

The renewal rules follow the owner's export backend and the live evidence in
`docs/AUTHENTICATION.md`, no longer the sibling CLIs' +24 hour policy.

## Verification: exact status at handoff

### Passed locally

```powershell
npm test
npm run test:package
node bin/ra.js auth login --help
```

- **47 offline tests pass** using synthetic loopback mocks.
- TypeScript compilation passes.
- Installed-package allowlist and actual `ra` shim help/version checks pass.
- Tests cover PKCE/cookie preservation, rotation/backoff, state isolation and recovery,
  pinned selection, environment override precedence/persistence, response byte/line
  boundaries, explicit report parameter preservation, and hidden-prompt behavior.
- Prompt tests simulate terminal streams; they are not a claim that a human has completed
  the real Windows prompt/login yet.
- Packaging was verified on this Windows machine, not every supported platform.

### Earlier Python live result (user-reported execution)

One Python login and authorization-code exchange succeeded, then the same ID-token bearer
returned HTTP 200 for:

1. iQuery saved reports (list containing 4 items).
2. iQuery metadata (object).
3. RA report 50 definition (object).

That Python script kept tokens in memory, saved no session, and exited. It synthesized
authorization-context cookies for signin, unlike the TypeScript authorize-cookie flow.
Do not treat the Python result as live verification of the new TypeScript implementation.

### Still NOT live-verified

- TypeScript login and persistence.
- TypeScript refresh and renewal rotation.
- Any actual iQuery subject query execution through TypeScript.
- RA report generation through TypeScript.
- Multi-company live permission boundaries.

At handoff, `auth status` reported configured=true, apiConfigured=true,
pendingConfiguration=true, activeCompany=null, state=no-tokens. Only the user's
explicitly supplied environment/organization/username configuration had been staged.
No password was saved, no TypeScript token issued, and no live account/report mutation
was performed by this implementation session.

## Next-session procedure

1. Check `auth status` and `auth show` without reading raw state. Reuse valid tokens
   if the user has since logged in; do not needlessly issue another login.
2. If still no tokens, ask the user to run locally:

   ```powershell
   cd D:\Source\OracleCli\RaCli
   node bin/ra.js auth login --interactive
   ```

   Never repeat a previously supplied password in tools/chat or ask for credentials in
   agent-visible arguments. Do not return bearer/refresh tokens in chat; report presence,
   expiry and actual probe status only.
3. Verify login result and `company status`. Then explicitly test one refresh while
   unexpired. Do not retry an uncertain refresh or persistence failure blindly.
4. With authorized scope, read subject metadata with `ra subjects list` and `show`, and
   query with `ra subjects query` (the earlier developer probe script is removed).

   Select one or two subjects from actual metadata. Agree a location and business date;
   do not query all companies/locations. C# `Query/TransactionalFilters.cs` documents
   quarter-hour and open/closed-date filters for transactional subjects. Keep real query
   files and outputs outside the repository. No assumptions about location-ID equivalence.
5. Test a report: its definition, then one run into a PDF saved outside the repository:

   ```powershell
   node bin/ra.js reports show 3
   node bin/ra.js reports run 3 --date <yyyy-MM-dd> --out <file outside the repository>
   ```

   Review exact filters before execution. The implementation forwards the JSON bytes
   unchanged and does not invent audit/performance metadata. Determine from real evidence
   whether those fields are needed. A definition read does not establish generation access.
6. Record sanitized outcomes and update the verification status. Expand only after these
   milestones work. Separate IQueryCli scaffolding remains future work unless redirected.

## Observed endpoint reference

These are observations, not a guaranteed public Oracle integration contract:

```text
GET  /query-service/v1/metadata
GET  /query-service/v1/locations
GET  /query-service/v1/reports
POST /query-service/v1/reports/execute

GET  /{org}/reports/v1/reports/{idOrName}
GET  /{org}/reports/v1/reports/filters/myreports/{id}
GET  /{org}/reports/v1/reports/filters/checksearch/{id}
POST /{org}/reports/v1/reports/generate/{reportId}/{sectionId}
POST /{org}/reports/v1/checkSearch/11130
```

Known portal IDs: Tender Media 50 (sections 12209/12206/12205/12208/12207), Closed Checks
125 (11474/11473/11475), Check Detail 119, Journal 118 (11435/11434), Receipt 117 (11428).
Named definitions include `CheckDetail_RPTGRP`, `CheckJournalReport_RPTGRP`, and
`CheckCustomerView_RPTGRP`. The scaffold's public report argument currently accepts
numeric IDs only. Do not silently assume saved iQuery report IDs share this namespace.

Journal/receipt drill-downs use `additionalParams` with `busdate`, `locid` and
`guestcheckid`, not just the displayed check number. Reports 50/125 use structured
businessDateSelection/locationSelection/rvcSelection, plus report-specific fields.
Precise schemas, section mappings, pagination and data reconciliation remain incomplete.

## Safety and scope reminders

- Follow local AGENTS.md and keep help/docs/tests synchronized.
- Do not commit, create a remote, push or publish without explicit authorization.
- The user's earlier password was present in conversation; it is intentionally not
  reproduced in this handoff or any project file. Do not search old logs for it.
- No real tenant identities, credentials or API captures in tests/packages/public docs.
- No automatic account changes, transaction writes, API-account token issuance or deletion.
- Raw data responses may contain sensitive business data. Large bodies are saved privately;
  inspect only what is required and do not dump them wholesale into agent context.
- Report facts separately from hypotheses. HTTP 200 is not proof of business correctness,
  complete data, cross-account permissions, or a supported/public endpoint contract.
