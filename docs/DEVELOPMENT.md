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
- **Ruled out for now** (owner, 2026-12-06): forecasting and budget; scheduled exports.
  Locations and hierarchies were ruled out with them as the Configuration and Content
  API's; on 2026-12-10 the owner decided RaCli reads them through Reporting and
  Analytics' own `enterprise/v1` requests: the noun `hierarchy`. Changing the hierarchy
  stays out.

### Adding a noun

0. Read the area's folder in `research/`, if there is one. Treat every request in it as
   unverified until RaCli has sent it.
1. Add the commands in their own module, with offline tests on synthetic data.
2. Add the noun to `GUIDES` in `src/docs.ts` with status `in-progress`, write
   `docs/<NOUN>.md` and add it to `files` in `package.json`. A test fails while a noun has
   no guide or its guide would not ship.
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
- hierarchy.ts: the noun `hierarchy` (list, tree, show, access), read-only. GET requests
  under enterprise/v1 (the BI account family's hierarchy list, locations, one location,
  profile, one user) and the iQuery list of locations; one POST that only reads, the
  People search, for access --user by user name. `read()` builds every GET and refuses
  anything else. See HIERARCHY.md for use and HIERARCHY-NOTES.md for the evidence.
- password-link.ts: the noun `password`, one verb (set). Two POST requests on the login
  host of a mailed link, usertokenvalidator and resetPwd, with no saved login and no
  cookie; nothing else, deliberately not asking for a link (api-accounts reset-password does that). The link, its token and
  the password are never printed or saved. See PASSWORD.md for use and
  PASSWORD-NOTES.md for the evidence.
- feedback.ts: the noun `feedback`, one verb (send). One POST of the user's remark to the
  owner's Feedback service (`RA_FEEDBACK_URL`, default https://feedback.muneris.cloud),
  only when run; no saved login, nothing about the company or Oracle. See FEEDBACK.md
  for use and FEEDBACK-NOTES.md for the design and the live test.
- password.ts: the hidden terminal prompt, used by `auth login --interactive` and
  `password set`.
- responses.ts: byte-preserving inline/file delivery with private storage. ColumnFrame
  puts the requested column names in front of a row result without touching the rows.
- transport.ts: verified TLS, compression decoding, no redirect/retry.
- output.ts: local output and exit codes. tableResult prints one record per line.

The package has no update checker and no telemetry: `feedback send` sends the user's own
remark when it is run, and nothing else ever contacts the author. It is published from a
GitHub release (see "Releases"). iQuery subjects are part of this CLI; there is no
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
credentials, captured tenant data, or Oracle endpoints. The package check
(`scripts/package-smoke.mjs`) packs the package, refuses any file that is not on its list
(the commands, the fonts, the ten guides, README, changelog, licence, security,
contributing, code of conduct), installs the
archive globally into a throwaway prefix and runs the installed `ra` from outside the
repository with a throwaway home folder: help, version, every guide, `auth env`, `auth
status` and dry runs. It never reads the user's saved login and never contacts Oracle.
Catalog, publishing and release-gate tests work in temporary folders and never contact
npm, GitHub or MunerisTools.
Passing local tests is not live API verification or proof of other platforms.

## What ships

The package holds `bin/`, the compiled `dist/` (emptied before each build, so a module
whose source is gone cannot ship), the fonts with their licences, `README.md`,
`CHANGELOG.md`, `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and the
ten guides in `docs/` that `ra docs` prints. The notes files, `AUTHENTICATION.md`, this
file, `research/`, `catalog/`, the tests, the scripts and the workflows stay in the
repository; the package check refuses them by name. A guide may name a notes file "in the
source repository", but may not link to a file that does not ship; a test checks this,
and that `files` in `package.json` lists exactly the guides in `GUIDES`. A new noun's
guide must be added to `files` and to the catalog's documents (see below).

## Releases

RaCli is published to npm as `@muneris/ra-cli` from a GitHub release, through npm's
trusted publishing, and its page on the Muneris tools site is published by the same
release, the way `@muneris/sts-cli` and `@muneris/bi-cli` are. The workflows and scripts
are RaCli's own; no code, workflow or credential is shared with them. Ordinary CI
(`.github/workflows/ci.yml`: Windows, macOS and Linux, Node 22 and 24) never publishes.
`.github/workflows/publish.yml` runs only when a **stable GitHub release is published**.
Pushing commits or tags, saving a draft release and publishing a prerelease publish
nothing.

What the publishing workflow does:

1. Builds and tests the tagged commit on the six systems and versions, like CI.
2. On Ubuntu with Node 24 and npm 11, runs `scripts/release-check.mjs`: the tag must be
   `v` and the package version; the version must be stable (`x.y.z`) and the same in
   `package.json` and both places in `package-lock.json`; the package must not be private,
   must publish publicly and must name `git+https://github.com/mbundgaard/ra-cli.git` as
   its repository; `CHANGELOG.md` must have `## <version> - <yyyy-MM-dd>` and nothing
   under `## Unreleased` but, at most, the `- None.` placeholder; the real catalog
   exporter must export the tagged tree; the repository must be public; and the version
   must not be on npm. An answer it cannot read from GitHub or npm stops the release.
3. Tests again, packs, and publishes that archive with `--provenance`, authenticated by a
   short-lived GitHub OIDC token. No npm token exists in the repository or its secrets.
4. Then, and only if the publication succeeded, publishes the catalog page (see
   "MunerisTools catalog publishing").

### Releasing a version

1. On a branch: set the version with `npm version <x.y.z> --no-git-tag-version` (it
   changes `package.json` and `package-lock.json`), and in `CHANGELOG.md` move the notes
   under `## Unreleased` to a new heading `## <x.y.z> - not released yet` below it, leaving
   `## Unreleased` empty. If coverage changed, update `catalog/tool.json` with the README.
   Merge to `main` and see CI pass.
2. On the release day, make the one edit: replace `not released yet` with the date,
   `yyyy-MM-dd`. Commit it to `main` and see CI pass.
3. Run the gate on that commit: `npm run release:check -- v<x.y.z>`. It runs the catalog
   exporter into a temporary folder, reads GitHub and the npm registry, and changes
   nothing. It must print `Ready to release v<x.y.z>`.
4. Tag that commit and publish its GitHub release:

   ```sh
   git tag v<x.y.z> <commit>
   git push origin v<x.y.z>
   gh release create v<x.y.z> --verify-tag --title v<x.y.z> --notes "<the version's changelog notes>"
   ```

   A release marked as a prerelease is skipped.
5. Watch **Actions > Publish to npm**: six validation jobs, then "Publish the release
   archive" (its last step prints `+ @muneris/ra-cli@<x.y.z>` and a provenance
   statement), then "Publish catalog to MunerisTools" (it ends with
   `Prepared site/tools/ra-cli for @muneris/ra-cli@<x.y.z>` and a push to MunerisTools).
6. Verify (below). If the outcome of the publish step is uncertain, look at the registry
   before running anything again. Never re-run a publish blindly. A published version can
   never be published again: to release another build, raise the version.

Notes for the next version start again under `## Unreleased`.

### Verifying a release

- `npm view @muneris/ra-cli@<x.y.z> version dist.attestations --json` shows the version
  and an `attestations` entry (the provenance).
- The package page on npmjs.com shows the version and the provenance ("Built and signed
  on GitHub Actions", linking to the workflow run and the commit).
- In a clean shell, not in the repository: `npm install -g @muneris/ra-cli`, then
  `ra --version` prints the version and `ra docs` lists the ten guides.
- MunerisTools has a commit `site: publish ra-cli v<x.y.z>`, its Pages deployment has run,
  and https://tools.muneris.cloud/ shows RA CLI with the version, the install command and
  the tabs Overview, Guides and Changelog; https://tools.muneris.cloud/llms.txt lists
  `ra-cli`.

### Once, before the first release (owner)

On GitHub:

- **Make `mbundgaard/ra-cli` public.** npm adds provenance only for a public repository,
  and `--provenance` fails for a private one; the release check refuses a private
  repository. The whole history becomes public: it was checked for customer data,
  addresses, IDs and tokens on 2026-12-06.
- Recommended: let only the owner create `v*` tags and publish releases (a tag ruleset),
  since publishing a release is what publishes the package.
- **The catalog deploy key.** Make a new SSH key pair for RaCli alone (ed25519, no
  passphrase), for example `ssh-keygen -t ed25519 -N "" -C "ra-cli catalog publish" -f ra-cli-catalog`.
  On `mbundgaard/MunerisTools`: Settings, Deploy keys, Add deploy key, title
  `ra-cli catalog publish`, the public half (`ra-cli-catalog.pub`), **Allow write access**.
  On `mbundgaard/ra-cli`: Settings, Secrets and variables, Actions, New repository secret,
  name `MUNERISTOOLS_DEPLOY_KEY`, value the whole private half (`ra-cli-catalog`). Then
  delete both files from the machine. The STS and BI CLIs each have their own key; do not
  reuse theirs.
- MunerisTools has a folder `site/tools/iquery-cli/` ("IqueryCLI", "coming soon"), the
  tool RaCli replaced. The release does not touch it; remove it in MunerisTools if it is
  no longer wanted. RaCli's card uses the same place (`order` 6).

On npm, from npm's documentation as read on 2026-12-06
(https://docs.npmjs.com/trusted-publishers, `npm trust`, staged publishing):

- A trusted publisher can only be set for a package that already exists. `@muneris/ra-cli`
  does not exist yet, so the workflow cannot publish the first version until the package
  has been created by hand.
- A trusted publisher set up after 2026-09-03 allows only `npm stage publish` unless
  **npm publish** is also ticked under "Allowed actions". This workflow runs `npm publish`.
- A new trusted publisher must complete its first publication within **2 days**, or it
  expires and has to be deleted and made again. Set it up just before the release.
- Staging a package that does not exist creates it with a public placeholder version
  `0.0.0-stage`; the staged version itself stays private until it is approved or
  rejected. This is how `@muneris/sts-cli` was created (its `0.0.0-stage`, then a first
  version published by hand, then trusted publishing from the next version).
- The npm account needs two-factor authentication and publish rights in the `@muneris`
  organisation.
- **The local npm must be 11.15.0 or later** for `npm stage` and `npm trust`; in npm 10
  both are unknown commands. Check with `npm --version`; update with
  `npm install -g npm@11`.

The first publication, so that `0.1.0` itself is published by the workflow with
provenance:

1. In a clean checkout of the release commit, with npm 11.15.0 or later and logged in
   (`npm login`): `npm ci`, `npm test`, then `npm stage publish --access public`. npm
   creates `@muneris/ra-cli` with the placeholder `0.0.0-stage` and stages `0.1.0`.
2. **Reject** the staged `0.1.0` (npmjs.com, Staged Packages, Reject; or `npm stage list`
   and `npm stage reject <id>`), so that `0.1.0` is not published by hand.
   `npm view @muneris/ra-cli versions` must now show `[ '0.0.0-stage' ]`.
3. Set the trusted publisher: npmjs.com, Packages, `@muneris/ra-cli`, Settings, Trusted
   publishing, GitHub Actions: organisation or user `mbundgaard`, repository `ra-cli`,
   workflow filename `publish.yml`, environment empty, allowed actions: tick **npm
   publish**. Or on the command line:
   `npm trust github @muneris/ra-cli --file publish.yml --repo mbundgaard/ra-cli --allow-publish`.
4. Within two days: steps 3 to 6 of "Releasing a version".
5. Afterwards: Settings, Publishing access, "Require two-factor authentication and
   disallow tokens". Optionally `npm deprecate @muneris/ra-cli@0.0.0-stage "placeholder"`.

If `npm view` in step 2 shows no package (the rejection removed it after all), stage
again and **approve** instead: `0.1.0` is then published by hand, without provenance, as
`@muneris/sts-cli`'s first version was. Set the trusted publisher as in step 3; it is
used from the next version on. Publish the `v0.1.0` GitHub release all the same: its
workflow then stops at the release check ("already on npm") and publishes nothing, which
is expected, and its catalog job does not run. Publish the catalog page by hand:
**Actions > Publish catalog to MunerisTools > Run workflow** with the tag `v0.1.0`
(`gh workflow run publish-catalog.yml -f tag=v0.1.0`).

A manual publication with a token is not part of this process.

### MunerisTools catalog publishing

RaCli has a page on the tools site (https://tools.muneris.cloud/), built from the folder
`site/tools/ra-cli/` in `mbundgaard/MunerisTools`. RaCli writes that folder itself; the
site never polls for releases. What the page shows comes from:

| On the page | From |
| --- | --- |
| Card and header: name, icon, the three feature labels, description, order among the tools | `catalog/tool.json` |
| Details box: version, date, size, runtime, licence | `release.json` (the release, its date, npm's unpacked size), `tool.json` (runtime, licence) |
| Install command and "View on npm" button | `release.json` `actions`, written by the exporter |
| Tabs | the bundle's Markdown files (below) |
| Screenshots tab | `catalog/screenshots/`, the files listed in `tool.json` |
| `llms.txt` line for agents | `tool.json` description and agent guidance, the release version and date |

The tabs:

| Tab | Content |
| --- | --- |
| Overview | `README.md`, without the centred header between `<!-- site: hide -->` and `<!-- /site: hide -->`: the page already shows the name, the description and the version above the tabs |
| Guides | every guide the package ships, in `ra docs` order, on one page with a list of contents at the top |
| Changelog | `CHANGELOG.md`, without an empty `Unreleased` section |
| Screenshots | added last by the site when screenshots are listed |

The rule for the Guides tab: it holds the `docs/<NOUN>.md` entries of `files` in
`package.json`, in that order, and a test keeps them equal to `ra docs`. A new noun's
guide is on the page as soon as "Adding a noun" is followed; nothing in the catalog
changes. The siblings show four tabs (Overview, one command reference, one login guide,
Changelog). RaCli's guides are its command reference; as separate tabs they made ten,
(eleven with feedback), which wrapped onto two lines on a laptop and scrolled sideways on a phone. One tab keeps
the row to three and puts the same guides on the site and in `llms.txt` as in the
package. Notes files, `AUTHENTICATION.md`, this file, `SECURITY.md`, `CONTRIBUTING.md` and
`research/` are not on the page; relative links in it are anchored to the commit on
GitHub. `tool.json` claims only what is implemented and verified: its agent guidance names
what is not verified live and that `people` is planned, not present. Update it with the
README when coverage changes. `order` is 6, the place of the `iquery-cli` entry RaCli
replaced (STS 4, BI 5); `icon` is `terminal`, as for the other CLIs. None of the catalog
inputs or scripts enter the npm package.

**How the page is synchronised.** Publishing a GitHub release runs `publish.yml`; after
npm has the version, its last job calls `.github/workflows/publish-catalog.yml` with the
tag:

1. It checks out the release tag, and separately the publishing tooling.
2. `scripts/publish-catalog.mjs` checks that the tag is `v<package version>`, that it
   has a published GitHub release (not a draft or prerelease) and that the version is
   on npm (it waits up to five minutes for the registry), and reads the package size.
3. It runs the tag's own exporter with no tokens in its environment, deletes
   `site/tools/ra-cli/` in a MunerisTools clone and puts the new bundle in its place. It
   refuses to replace a newer version with an older one.
4. It commits as `muneris-ci` with `site: publish ra-cli v<version>` and pushes to
   MunerisTools `main`; it refuses any change outside `site/tools/ra-cli`. That push runs
   the site's own build and deployment. Nothing is committed when the site already has
   the same bundle.

The site shows one version per tool: the previous version's page is replaced, and its
changelog lives on in the new Changelog tab. A catalog failure does not undo the npm
release; the page keeps the previous version until the job succeeds. Fix the cause, then
re-run the failed job, or run **Publish catalog to MunerisTools > Run workflow** with the
tag (`gh workflow run publish-catalog.yml -f tag=v1.2.3`). Running it again is safe.

**Updating the page without a new version** (screenshots, a typo): merge the change to
`main`, then run the workflow with the tag and that commit:
`gh workflow run publish-catalog.yml -f tag=v1.2.3 -f page=<full commit hash on main>`.
It takes the page text from that commit and everything else as for the release, and
commits `site: update ra-cli v1.2.3`. It refuses a commit that is not on `main`, that does
not follow the tag, or after which the program (`bin/`, `src/`, `package.json`,
`package-lock.json`) differs from the tag: the page must describe what npm holds. Its
changelog must still have no unpublished notes. A guide changed this way differs from the
one in the installed package until the next version.

The workflow needs the repository secret `MUNERISTOOLS_DEPLOY_KEY` (see "Once, before the
first release"): the private half of an SSH deploy key whose public half is a
write-enabled deploy key named `ra-cli catalog publish` on MunerisTools. The key can write
to that repository only. It is used over SSH with GitHub's host key pinned and strict
host checking, never printed, and removed from the runner at the end. To rotate it, add a
new deploy key there, update the secret here, then delete the old key.

The exporter runs from the release tag, so an export failure cannot be fixed on main: the
release stays off the site until a page update or another version. Two checks run the
real exporter on the real tree before that can happen: the test `the gate runs the
catalog exporter` (on a copy of the tree with the release-day date set) and
`scripts/release-check.mjs`, which runs before `npm publish` on the tagged tree itself.
A release's changelog must have a matching `## <version> - <yyyy-MM-dd>` heading, and its
`Unreleased` section may be absent, empty, or hold exactly the `- None.` placeholder.

**Adding screenshots** (none yet):

1. Take them of `ra` in a terminal or an agent tool, with synthetic or demo data only: no customer name, location, check, account, e-mail address, token, path or user name.
2. Save them as PNG, JPEG, GIF, WebP or AVIF, at most 2 MiB each and 12 in all, under `catalog/screenshots/` named `NN-caption.png` (`01-subjects-query.png`); the site orders by name and makes the caption from it ("Subjects query").
3. Look at every pixel and strip metadata (`exiftool -all= <file>`); a second person reviews them in the pull request.
4. List the file names, in order, in the `screenshots` array of `catalog/tool.json`; only listed files are copied, and `npm test` checks names, sizes and that each file exists.
5. Merge to `main`; they appear with the next release, or at once with a page update (above).

On 2026-12-06 this tree's bundle (with the release-day date set) was exported and built
into a copy of the MunerisTools site, whose own build and tests passed with it; the
rendered pages were checked on a laptop and a phone width. MunerisTools itself was not
changed. The automatic call from `publish.yml` is unproven for RaCli until its first
release has run.
