# Report PDF experiment

A throwaway comparison of three ways to turn an Oracle Reporting and Analytics report
into a PDF: **pdfmake**, **@react-pdf/renderer** and **Typst**. It is not part of the
`ra` package. The winner's approach will later be built into `ra reports` properly.

Background: [docs/REPORTS-NOTES.md](../../docs/REPORTS-NOTES.md).

## What is shared and what a branch builds

Shared, on `main`, the same for all three (do not change these in a renderer branch):

- `model.ts`: reads Oracle's answer into a plain description of the document
  (`ReportDoc`). Every value is already display text.
- `run.ts`: runs the renderer on a pulled report and prints time, size and page count.

No data is made up (owner decision): every run uses a report that was pulled from Oracle.
The assignment says where it is.

A renderer branch builds:

- `render.ts`: `render(doc, options) => Promise<Uint8Array>`, the PDF bytes. It may add
  files next to it and its tool's packages to this folder's `package.json`.
- `RESULT.md`: the findings (see "What to report").

The renderer is a pure function: no network at render time, no clock (the print time is
passed in), nothing written to disk except what the tool itself needs in a temporary
folder. The same input should give the same pages.

## How to run

Node 22.18 or later runs the `.ts` files directly.

```sh
cd experiments/report-pdf
npm install
node run.ts --definition <definition.json> --run <run.json> --date 11/05/2026 --customer "<name>" --out <folder outside the repository>/report.pdf
node run.ts --definition <definition.json> --run <run.json> --repeat 200 --out <folder outside the repository>/repeat-200.pdf
```

`--repeat N` makes the report's longest table N times as long by repeating its own rows.
It is the test of a very large table.

The pulled report and the PDFs made from it are customer data. Read the report where it
lies and write PDFs to the folder given in the assignment. Never copy the report, its
figures or names, or a PDF into the repository, a commit message, `RESULT.md` or a
message to the coordinator. Describe results in terms of structure: pages, rows, columns,
what lined up and what did not.

## What the PDF must contain

The reference is the report as the portal shows it, and the PDF a bookkeeper files.

1. **Contents page.** The report title, then every component title with dot leaders and
   the number of the page it starts on.
2. **Overview.** After the contents page, the components laid out on Oracle's 12-column
   grid using `component.width`: three tiles of width 4 side by side, two grids of width
   6 side by side, a pie of width 3 beside a table of width 9, and so on. A row of
   components that does not fit a portrait page goes on a landscape page.
3. **Every component** has its title and its content inside a thin ruled box. The
   parameter block (`options.parameters`: name and value) is shown once per page, under
   the page header.
4. **Tables.**
   - `header` repeats at the top of every page the table continues on.
   - `cell.right` aligns right; figures must line up.
   - `cell.emphasis`: `columnHeader` (header look), `strong` (bold), `medium`
     (semi-bold), `note` (running text), `normal`.
   - `cell.indent` (0 to 20) indents the text, about 2 mm per 3 steps.
   - `cell.tone` `high`/`low`, when present, tints the cell.
   - A row is never split across pages. A 13-column table must be readable: landscape,
     smaller type, wrapped headings.
   - `look: 'tile'` shows its few label and value lines large. `look: 'grid'` and
     `'table'` are ordinary tables.
5. **Charts**, drawn as vector graphics, not images: a pie with a legend (name, value),
   and a bar chart with a value axis, one bar per point, names readable, negative values
   below the axis.
6. **Messages**: `muted` ones (no data) in grey italics; others as running text.
7. **Every page**: a header with the report title and `options.customer`; a footer with
   "page / total" in the middle and `options.printedAt` on the right.
8. **Text**: embedded fonts; æ ø å Æ Ø Å é ü ñ € must print correctly. Text must be
   selectable (real text, not outlines or images).
9. Page size from `options.page` (A4 or Letter).

Where the tool cannot do one of these, do the nearest thing and say so in `RESULT.md`.
Do not spend long on polish: the question is what the tool makes easy, hard or impossible.

## What to report

Write `RESULT.md` in this folder, short and factual:

- **Packages**: name, version, licence, number of packages installed, installed size on
  disk (`node_modules`), and whether anything is platform-specific or downloaded at run
  time.
- **Coverage**: for each of the nine points above: done, done with a workaround (say
  which), or not possible.
- **Measurements** from `run.ts`, each run three times, the median: the report as
  pulled, and with `--repeat` 25, 125 and 500 (about 1,000, 5,000 and 20,000 rows in the
  longest table). Give render time, PDF size, pages and memory growth. If a run takes
  more than five minutes, stop it and say so.
- **Code**: lines of renderer code, and what was awkward.
- **Flexibility**: how hard it would be to add a new kind of content (a grouped bar
  chart, a scatter chart, a table with 20 columns), and what would break first.
- **Risks**: maintenance state of the tool, licence, anything that worried you.
- **Verdict** in three lines.

Commit `render.ts`, any helper files, `package.json`, `package-lock.json` and `RESULT.md`
to your branch. Do not commit PDFs or `node_modules`.
