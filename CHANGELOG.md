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
- `reports`: the portal's predefined reports, delivered as a PDF that resembles the
  report in the portal. `list` and `find` locate a report, `show` gives its parts and
  parameters and whether it can be run, and `run` runs it for one business date and
  saves the PDF. Every location, revenue centre, order type, menu item and day part is
  included; choosing specific ones, date ranges and comparisons are not supported yet,
  and a report that needs them is refused before anything is run. The earlier raw
  commands (`filters`, and `run` with a section and a parameter file) are removed. In
  progress.
- New runtime dependencies for the PDF: `pdfmake` and `fontkit`, pinned, and the Roboto
  font files (SIL Open Font License 1.1) in the package.
