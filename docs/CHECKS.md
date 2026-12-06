# Checks

A **guest check** is one bill at a location: the items rung up, discounts, payments and
who served it. `ra checks` finds guest checks by the same criteria as the Guest Checks
screen of the Reporting and Analytics portal. It is meant for troubleshooting: the user
knows something about a check (its number, roughly when it was opened, what was on it,
how it was paid) and wants to find it. This guide is written for an agent using the `ra`
command. How it works inside is in CHECKS-NOTES.md in the source repository.

Finding a check and opening it (its details, journal and receipt) have been run against
a live system, on two companies; see "What is not possible yet".

Unlike a report, what `ra checks` prints is data: read it and use it.

## The steps

```sh
ra checks options                               # 1. the locations, with IDs
ra checks options --location <id>               # 2. that location's lists of choices, with IDs
ra checks find --location <id> --date <date>    # 3. find checks, adding criteria to narrow
ra checks show    --location <id> --date <businessDate> --check <guestCheckId>   # 4. open one
ra checks journal --location <id> --date <businessDate> --check <guestCheckId>
ra checks receipt --location <id> --date <businessDate> --check <guestCheckId>
```

Every search covers **one location** and **a business date range**, and every criterion
given must match. There is no "or" and no search across locations: to look in several
locations, search each.

## Locations

```sh
ra checks options
```

```
{ "company": "...", "monthsBack": 24, "count": 3,
  "locations": [ { "id": "1001", "name": "Synthetic Harbour" }, ... ] }
```

`monthsBack` is how far back this company keeps checks, in months. Add `--name <text>`
to list only locations whose name contains the text. A location has the same ID in
`reports`, `subjects` and `checks` (seen on one company).

## A location's choices

```sh
ra checks options --location 1001
ra checks options --location 1001 --list menu-items --name chicken
```

The lists are `tender-types`, `revenue-centers`, `menu-items`, `order-types`,
`order-channels` and `discounts`. Each choice has an `id` and a `name`. Without `--list`
all six are printed; menu items and discounts can run to hundreds. `--name` keeps the
choices whose name contains the text, ignoring case.

Names are not unique: a list can hold a disabled copy of an item under a similar name.
Pick the ID that matches what the user means, and ask if two fit.

## Finding checks

```sh
ra checks find --location 1001 --date 2026-01-31
ra checks find --location 1001 --date 2026-01-25..2026-01-31 --number 4021
```

### Dates: give one of the two

| Option | Meaning |
| --- | --- |
| `--date 2026-01-31` | One business date. |
| `--date 2026-01-25..2026-01-31` | A range, both days included, at most eight days. |
| `--opened "2026-01-31 23:45..2026-02-01 00:15"` | Checks opened in this window, in the location's local time. Seconds are optional. At most seven days. |

A business date is the trading day the check belongs to. A check opened just after
midnight usually belongs to the business date before, so if a check is not found by
business date, try `--opened`, or widen the range by a day. Dates after today, and
dates further back than `monthsBack`, are refused.

### Criteria

| Option | Finds checks |
| --- | --- |
| `--number <n>` | with this check number |
| `--number-below <n>`, `--number-above <n>` | with a check number strictly below or above n |
| `--total <amount>` | with this check total, such as `12.50` |
| `--total-below <amount>`, `--total-above <amount>` | with a total strictly below or above the amount |
| `--employee-first-name <name>`, `--employee-last-name <name>` | of the check employee with this name, upper or lower case alike. Without `%` the whole name must match; part of a name finds nothing. `%` stands for any letters: `J%` (starts with J), `%son` (ends with son), `J%n`. |
| `--tender-type <id>` | paid with this tender type |
| `--revenue-center <id>` | in this revenue centre |
| `--menu-item <id>` | with this menu item on it |
| `--order-type <id>` | of this order type |
| `--order-channel <id>` | of this order channel |
| `--discount <id>` | with this discount |
| `--reference <text>` | with this check reference |
| `--table <text>` | with this table reference |
| `--table-contains <text>` | with a table reference containing the text |
| `--card-last4 <dddd>` | paid with a card ending in these four digits |

Give at most one of the `--number` options, one of the `--total` options and one of the
`--table` options. IDs come from `ra checks options --location <id>`, and `ra` checks
each one against the location's list before searching: a wrong ID is refused, not
answered with "nothing found".

To find a check by part of an employee's name, put `%` where letters are unknown, and
quote it in the shell: `--employee-first-name 'Mar%'`. A name with an apostrophe can be
given as it is.

Text options refuse quotes, `_`, `;`, backslashes and control characters. The reference
and table options also refuse apostrophes and `%`. If a user's reference contains one of
these, search by another criterion.

### What it prints

```
{ "company": "...",
  "searched": { "location": { "id": "1001", "name": "Synthetic Harbour" },
                "tender-types": { "id": "2001", "name": "Synthetic Cash" } },
  "count": 2,
  "checks": [
    { "number": "4021", "opened": "2026-01-31 12:00:15", "total": "12.5", "items": "7",
      "employee": "Synthetic Server", "businessDate": "2026-01-31", "locationId": "1001",
      "guestCheckId": "900000001" },
    ...
  ] }
```

| Field | Meaning |
| --- | --- |
| `number` | The check number printed on the check. Numbers repeat over time; a check is identified by the last three fields, not by its number. |
| `opened` | When the check was opened, in the location's local time. |
| `total` | The check total, as Oracle writes it. |
| `items` | The number of items on the check. |
| `employee` | The check employee's name. |
| `businessDate`, `locationId`, `guestCheckId` | What identifies the check. Keep them: they are what will open the check's details, journal and receipt. |
| `more` | Only when Oracle adds a column, under Oracle's heading. Oracle's guide says a check reference or table reference criterion adds its own column; this has not been seen yet. |

`searched` names what was searched for, with the names of the IDs given. No check found
is not an error: `count` is 0 and `checks` is empty.

A check with total 0 and no items is common: a check opened and closed without a sale.

A busy location's day can hold well over a thousand checks, and they are all printed:
narrow with criteria, or a shorter `--opened` window, before reading through them.
Oracle does not cap the result. A search can take a minute; `find` waits up to 120
seconds unless `--timeout` says otherwise.

## Opening a check

Give the three values of one row of `find`: `locationId` as `--location`,
`businessDate` as `--date`, `guestCheckId` as `--check`. The check number is not the
guest check ID.

```sh
ra checks show    --location 1001 --date 2026-01-31 --check 900000001
ra checks journal --location 1001 --date 2026-01-31 --check 900000001
ra checks receipt --location 1001 --date 2026-01-31 --check 900000001
```

### show: the check's details

```
{ "company": "...", "check": { "location": "1001", "date": "2026-01-31", "check": "900000001" },
  "title": "Check Detail",
  "sections": [
    { "title": "Check Header", "fields": { "Check Number": "4021", "Table Number": "",
        "Check Opened Date and Time": "2026-01-31 12:00:15", "Check Duration": "0:00:12",
        "Number of Guests": "0", "Reference Info": "", "Location": "Synthetic Harbour",
        "Order Type": "Synthetic Eat In", "Order Channel": "Synthetic Default", "Check Employee": "Synthetic Server" } },
    { "title": "Check Line Items", "columns": ["Adjustment Type", "Reason", "Transaction Date and Time", "Count", "Name", "Amount", "Revenue Center", "Transaction Employee"],
      "rows": [ { "Adjustment Type": "", "Reason": "", "Transaction Date and Time": "2026-01-31 12:00:28", "Count": "1", "Name": "Synthetic Soup", "Amount": "4.5", ... }, ... ] },
    { "title": "Check Subtotals", "fields": { "Subtotal": "...", "Inclusive Tax Total": "...", "Service Charge Total": "...", "Check Total": "..." } },
    { "title": "Tax Total Breakdown", "columns": ["Tax Name", "Tax Type", "Amount"], "rows": [ ... ] } ] }
```

The labels and headings are Oracle's own. Line items are one row per item, modifier and
payment, in the order rung up; a payment's name is the tender. `Adjustment Type` and
`Reason` say what kind of line it is when it is not a plain sale. Values are as Oracle gives them, tidied: times without the trailing `.0`, whole
numbers without decimals, the duration as hours:minutes:seconds. Sections Oracle has
nothing for are left out.

### journal: what happened on the check

```
{ "company": "...", "check": { ... },
  "fields": { "Check Employee": "Synthetic Server", "Check Opened Date and Time": "2026-01-31 12:00:15" },
  "entries": [
    { "type": "Customer Receipt Image", "lines": [ "      SYNTHETIC CAFE      ", ... ] },
    { "type": "Transaction", "lines": [ "CHK 4021              ...", ... ] } ] }
```

Each entry is a fixed-width text, given line by line exactly as Oracle sends it: keep
the spaces when showing it, and read it with a fixed-width font in mind.

A check can be without a stored journal; see the receipt below for what `ra` prints then.

### receipt: the check as the guest saw it

```
{ "company": "...", "check": { ... }, "title": "Check 4021", "lines": [ "      SYNTHETIC CAFE      ", ... ] }
```

The receipt's lines, exactly as printed.

**A check can be without a stored receipt.** Oracle then answers as it does for a check
that does not exist, so `ra` cannot tell the two apart and says only what is known:

```
{ "company": "...", "check": { ... }, "found": false,
  "message": "Oracle has no receipt for this check: either none is stored for it, or there is no such check. ra checks show with the same three values tells which." }
```

The exit is 0, as for a search that finds nothing. Run `ra checks show` with the same
three values: if it shows the check, the check exists and simply has no stored receipt;
its journal may still hold a "Customer Receipt Image" entry. If `show` says "No check",
the three values are wrong. `journal` answers the same way when no journal is stored.

Each command reads a few parts from Oracle, one after the other. For a busy location
this can take a minute or two; each part waits up to 120 seconds unless `--timeout`
says otherwise. Nothing is saved, and the output is the check's data: it belongs to the
customer.

## When something goes wrong

| What you see | Cause | What to do |
| --- | --- | --- |
| `Location N is not one this login can search` (exit 6) | Wrong ID, or the login cannot see that location. | Run `ra checks options`. |
| `--menu-item N is not in this location's menu items` (exit 6), and so on | The ID is from another location or another list. Nothing was searched. | Run `ra checks options --location <id> --list <list>`. |
| `A search covers at most 8 business dates ...` (exit 6) | The range is too long. | Search several shorter ranges. |
| `Checks are kept for N months here ...` (exit 6) | The date is older than the company keeps checks. | Nothing older can be found. |
| `Give only one of --number, --number-above` (exit 6) | Two options of one kind. | Keep one. |
| `Oracle answered with message ...` (exit 11) | Oracle could not run the search. | Tell the user the message. Do not repeat it blindly. |
| `No check N at location L on business date D` (exit 6, from `show`) | No such check, or the three values are not from one row of `find`. Nothing is printed. | Take all three from one row of `ra checks find`. The check number is not the guest check ID. |
| `"found": false`, `Oracle has no receipt for this check ...` (exit 0, from `receipt` or `journal`) | No receipt or journal is stored for the check, or there is no such check. | Run `ra checks show` with the same three values. If it shows the check, tell the user no receipt (or journal) is stored; the journal may hold a receipt image. |
| `Give --location, --date and --check` (exit 6) | One of the three is missing. | Give all three. |
| A section with `message` and exit 11 | Oracle could not produce one part of the check. The other sections are printed. | Tell the user which part is missing. |
| `RA read request failed; no retry was made` (exit 10) | Oracle took longer than the timeout, or the network failed. | Run it once more with `--timeout 300`; for `find`, narrow the search first. |
| `Oracle did not renew the saved login` (exit 9) | The saved login has lapsed. | Ask the user to run `ra auth login --interactive`. See `ra docs auth`. |

Add `--dry-run` to see the requests and the search that would be sent, without
contacting Oracle. A dry run cannot check IDs or dates against Oracle's lists.

## From Oracle's guide

Oracle's Reporting and Analytics documentation explains the following. `ra` has not
seen all of it; each point is marked with what was seen.

- **How long checks are kept.** Check details are kept three months as standard and
  at most 36 months, as the company has bought (Reports Reference Guide, "Data
  Retention Limits", `rarrg/c_data_retention_limits.htm`). `monthsBack` in
  `ra checks options` is the company's own figure; the companies tried had between 3
  and 36.
- **Card digits** match only where the location uses Oracle's Simphony Payment
  Interface or Payment Cloud Service (User Guide, "Searching for Guest Checks",
  `rause/t_guest_checks.htm`). Elsewhere `--card-last4` finds nothing. Not tried on a
  location that uses them.
- **Check Detail** has a part "Check Information" with the check's notes, and, for
  companies with Payment Cloud Service, "Payments Breakdown", which needs the Payment
  Processing data permission (Reports Reference Guide, "Check Detail",
  `rarrg/c_check_detail_add.htm`). Notes have not been seen yet; `show` prints any it
  gets as `lines`. A part the account may not view is listed under `notAllowed`.
- **Permission.** The Guest Checks screen needs the Sales and Operations data
  permission (User Guide, `rause/t_guest_checks.htm`). What Oracle answers an account
  without it has not been seen; whatever it is, `ra` prints it unchanged.
- **Date range.** The guide says business dates are limited to "a maximum of 7 days".
  The portal's form lets the end be seven days after the start, which is eight business
  dates, start included; `ra` follows the form.

## What is not possible yet

- Choosing several values of one list in one search, as the portal cannot either.
- Searching several locations at once.
- A check that is still open has not been tried; `find` and `show` may not see it.
