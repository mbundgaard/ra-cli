# Guest checks: plan for the `checks` noun

> A proposal of 5 December 2026, since agreed with the owner; the open questions at the
> end are answered there. What was seen live is in `docs/CHECKS-NOTES.md`, which is
> right where the two differ. Parts 1 and 2 are built (`options`, `find`, `show`, `journal`, `receipt`). It rests on [search-from-portal-code.md](search-from-portal-code.md)
> (read from Oracle's page code) and [guest-checks.md](guest-checks.md) (one browser
> session in October). When the noun exists, its guide is `docs/CHECKS.md` and what was
> verified goes in `docs/CHECKS-NOTES.md`. See the [research index](../README.md).

## What it is for

Troubleshooting: find a guest check from what is known about it, then look at it.
Searching comes first and is the first part to build. Looking at a found check (details,
journal, the check as the guest saw it) is the second part.

## Part 1: search

```
ra checks options                           the locations that can be searched, and how far back
ra checks options --location <id>           that location's tender types, revenue centres, order
                                            types, order channels and discounts, with IDs
ra checks options --location <id> --menu-item <text>
                                            menu items of that location whose name holds the text
ra checks find --location <id> --date <d> [criteria]
```

Every criterion of Oracle's form, and no other:

| Option | Oracle's criterion | Note |
| --- | --- | --- |
| `--location <id>` | Location | Required. One location per search, as on the form. |
| `--date <d>` or `--date <from>..<to>` | Business Date | One of `--date` and `--opened` is required. Written as in `reports` and `subjects`. |
| `--opened <from>..<to>` | Check Opened Date and Time | `yyyy-MM-dd HH:mm[:ss]` at each end. |
| `--number <n>`, `--number-below <n>`, `--number-above <n>` | Check number: Equal, Below, Above | One of the three. |
| `--total <amount>`, `--total-below <amount>`, `--total-above <amount>` | Check total: Equal, Below, Above | One of the three. |
| `--employee-first-name <text>`, `--employee-last-name <text>` | Check Employee First Name, Last Name | |
| `--tender-type <id>` | Tender type | ID from `ra checks options --location`. |
| `--revenue-center <id>` | Revenue center name | ID, as above. |
| `--menu-item <id>` | Menu item name | ID, as above. |
| `--order-type <id>` | Order type name | ID, as above. |
| `--order-channel <id>` | Order channel name | ID, as above. |
| `--discount <id>` | Discount name | ID, as above. |
| `--reference <text>` | Check reference | |
| `--table <text>`, `--table-contains <text>` | Table reference: Equal, Contains | One of the two. |
| `--card-last4 <dddd>` | Credit card number (last 4 digits) | Exactly four digits. |

All criteria given must match; the form has no OR.

### Rules proposed

- **No dates are assumed.** The form starts at yesterday; RaCli asks for the date, as it
  does everywhere else.
- **IDs are checked against Oracle's lists before the search is sent**, as in `reports`.
  A report answers an unknown ID as if nothing were chosen; until a test shows the search
  does otherwise, a mistyped ID must not quietly become a wider search.
- **The form's date rules are applied**: at most seven days after the start, not in the
  future, not older than the number of months Oracle gives. `reports` follows the page in
  the same way where Oracle itself does not refuse.
- **Text is restricted.** The page doubles apostrophes in the two name fields, which
  suggests the text reaches a database query, and it sends check reference and table
  reference as typed. RaCli doubles apostrophes in the names exactly as the page does,
  and refuses apostrophes, quotes, semicolons, backslashes, `%`, `_` and control
  characters in reference and table text. No test of what such characters do is made.
- **One request per search.** No retry, no search of several locations in one command.
- **Nothing is saved.** Lists are fetched when asked for. A result is customer data and
  is delivered like a query result: inline when small, to a file outside the repository
  when large.

### What a search prints

The found checks as rows, with the column names, and for each check the three values
needed to open it (business date, location ID, guest-check ID). This is a deliberate
difference from `reports`, where Oracle's answer is never handed to the agent: a list of
checks is what the command is for.

The answer has the form of a report answer: one table of five columns, and on each row
the three IDs in the check number's drill-down. The rows are read out of that table.
The CSV export was refused (HTTP 406) and is not used.

### How it is built

| Module | What it does |
| --- | --- |
| `src/checks.ts` | The verbs, the help text, delivery of the result. |
| `src/check-search.ts` | The criteria: checking them, and the request body, built field by field as the page builds it. Reading Oracle's lists. Reading a result into columns, rows and the IDs of each check. Pure functions, tested on invented input. |

Reused as they are: `execute.ts` (company, token, request), `transport.ts`,
`responses.ts` (delivery), `output.ts`. Nothing is taken from `report-params.ts`: the
search has its own criteria and its own lists. Part 2 got its own reader instead of `report-model.ts`; see the notes.

No new dependency.

## Part 2: one check

```
ra checks show <check>        Check Details
ra checks journal <check>     the journal
ra checks receipt <check>     the check as the guest saw it
```

Each is one of the three reports Oracle opens from a result row, run with the row's
three values. They are not in the report catalogue, so `ra reports` cannot reach them.
How `<check>` is written, and whether the result is text for the agent, a PDF like
`reports`, or both, is decided when part 1 works and real answers have been seen.

## What must be seen live before code is written

Everything below is read-only. About 45 requests on one company, one location and one
business date range that the owner names.

| Step | Requests | It answers |
| --- | --- | --- |
| Locations list | 1 | Whether RaCli's token is accepted on `checkSearch/`. The form of the list and of `calendarLimit`. |
| The six lists of one location | 6 | Their form and size, the menu items above all. |
| The four definitions (`checkSearch?`, and the three check reports) | 4 | Part IDs, titles, and whether a part is blocked for the account. |
| One search by location and date only | 1 | Columns, row limit, how a row carries its three IDs. |
| The same search as CSV | 1 | Whether CSV is the better source of rows. |
| One search per criterion, built from a check found in the first search | about 20 | That each narrows the result, and how names, references and operators match. |
| An unknown ID, a range over seven days, a date before the limit, no hit | 4 | What Oracle does at the edges. |
| One check: details, journal, receipt | 8 | The answers part 2 has to read. |

The first step can be done with a temporary script on RaCli's own login, as the reports
work was. The browser is useful beside it for two things the script cannot give: the
form's HTML view (which length rule belongs to which field), and seeing the screen next
to what RaCli reads, so that the columns are named as the portal names them.

## Decided

1. A search result is printed as rows, and a found check in full: a check is data for
   the agent, not a report (owner).
2. The noun is `checks`, with `options` and `find`; later `show`, `journal`, `receipt`.
3. The live look was done on 2026-12-05 on one location of the MTE4 test company, with
   RaCli's own login; see `docs/CHECKS-NOTES.md`.
4. The restriction on reference and table text stands. None of the test checks had a
   reference, so there is no evidence against it; it is relaxed only on evidence.
5. Oracle does not enforce the seven-day limit; RaCli applies it anyway, as `reports`
   applies the page's rules.
6. Part 2 prints the journal and receipt as text, line by line, as Oracle sends them.

Learned live that changes the proposal above: names match whole and ignore case (no
partial name search); an unknown ID finds nothing rather than everything; an empty
search is Oracle's message QE020.
