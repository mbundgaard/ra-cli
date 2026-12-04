# Changelog

Notable changes are documented here. Versions follow [Semantic Versioning](https://semver.org/).
The CLI grows noun by noun; each entry names the noun it concerns. `ra docs` shows which
nouns are ready in the installed version.

No version has been released yet.

## Unreleased

- `auth`: log in to Oracle Reporting and Analytics with a user name and password, with
  built-in environments MTE2 and MTE5. The login is renewed only when a data command
  needs it; nothing runs in the background. Ready.
- `company`: keep several saved logins, and list, select and delete them. Ready.
- `subjects`: query iQuery subjects. `list` and `find` locate a subject, `show` gives its
  columns, the filters each column accepts and the filters the subject requires,
  `lookup` gives the IDs for location, revenue centre and other ID filters, and `query`
  runs a query with columns, aggregates, filters and sort. Subject metadata and the
  locations and revenue centres lists are saved per company for a week. Ready.
- `docs`: `ra docs` lists the nouns, whether each is ready, and its guide; `ra docs <noun>`
  prints the guide shipped with the installed version.
- `reports`: being built towards reports delivered as PDF. The earlier definition, filter
  configuration and single-section commands exist but are unverified. In progress.
