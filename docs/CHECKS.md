# Checks

A **guest check** is one bill at a location: the items rung up, discounts, payments and
who served it. `ra checks` finds guest checks by the same criteria as the Guest Checks
screen of the Reporting and Analytics portal. It is meant for troubleshooting: the user
knows something about a check (its number, roughly when it was opened, what was on it,
how it was paid) and wants to find it. This guide is written for an agent using the `ra`
command. How it works inside is in CHECKS-NOTES.md in the source repository.

This noun is **in progress**. Finding checks works and has been run against a live
system. Opening a found check (its details, journal and receipt) is not built yet.

Unlike a report, what `ra checks` prints is data: read it and use it.

## The steps

```sh
ra checks options                               # 1. the locations, with IDs
ra checks options --location <id>               # 2. that location's lists of choices, with IDs
ra checks find --location <id> --date <date>    # 3. find checks, adding criteria to narrow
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
to list only locations whose name contains the text.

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
| `--employee-first-name <name>`, `--employee-last-name <name>` | of the check employee with this name. The whole name, upper or lower case alike; part of a name finds nothing. |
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

Text options refuse quotes, `%`, `_`, `;`, backslashes and control characters, and the
reference and table options also refuse apostrophes. If a user's reference contains one
of these, search by another criterion.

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

`searched` names what was searched for, with the names of the IDs given. No check found
is not an error: `count` is 0 and `checks` is empty.

A check with total 0 and no items is common: a check opened and closed without a sale.

## When something goes wrong

| What you see | Cause | What to do |
| --- | --- | --- |
| `Location N is not one this login can search` (exit 6) | Wrong ID, or the login cannot see that location. | Run `ra checks options`. |
| `--menu-item N is not in this location's menu items` (exit 6), and so on | The ID is from another location or another list. Nothing was searched. | Run `ra checks options --location <id> --list <list>`. |
| `A search covers at most 8 business dates ...` (exit 6) | The range is too long. | Search several shorter ranges. |
| `Checks are kept for N months here ...` (exit 6) | The date is older than the company keeps checks. | Nothing older can be found. |
| `Give only one of --number, --number-above` (exit 6) | Two options of one kind. | Keep one. |
| `Oracle answered with message ...` (exit 11) | Oracle could not run the search. | Tell the user the message. Do not repeat it blindly. |
| `Oracle did not renew the saved login` (exit 9) | The saved login has lapsed. | Ask the user to run `ra auth login --interactive`. See `ra docs auth`. |

Add `--dry-run` to see the requests and the search that would be sent, without
contacting Oracle. A dry run cannot check IDs or dates against Oracle's lists.

## What is not possible yet

- Opening a found check: its details, journal and the receipt as the guest saw it.
- Choosing several values of one list in one search, as the portal cannot either.
- Searching several locations at once.
