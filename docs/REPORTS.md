# RA portal reports

The `reports` noun reaches the predefined reports of the Reporting and Analytics portal.
This guide is written for an agent using the `ra` command.

**This part of the CLI is being built and will change.** The aim is a report delivered
as a PDF that looks like the report in the portal. The commands below are the earlier,
raw ones; they have not been verified against a live system. To get data, use subjects:
run `ra docs subjects`.

A report's JSON answer is the content of a formatted report (tiles, tables, charts), not
structured data. Do not read figures out of it.

Use the report commands only when the user asks for them by name and supplies the report
ID, the section ID and the parameters. Do not choose them yourself.

## What exists today

```sh
ra reports show <id>                 # a report's definition
ra reports filters <id>              # a report's filter configuration
ra reports run <id> --section <section id> --parameters <file>   # one section of a report
```

- Report IDs and section IDs are the portal's own. They are not subject IDs.
- There is no command that lists the reports.
- `run` produces exactly one section. The parameters come from a JSON file that the user
  has reviewed; the CLI sends it unchanged and does not check that it suits the report.
  No dates or locations are assumed.
- `run` may be recorded in Oracle's audit log. It does not change a report.
- Add `--dry-run` to see what would be sent without contacting Oracle.
- Oracle's answer, including an error, is printed unchanged. An answer over 16 KiB or
  500 lines is saved to a private file and a short receipt is printed instead.
