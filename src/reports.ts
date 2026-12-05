import { Command } from 'commander';
import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { StateStore, type State } from './state.js';
import { apiRequest, executeRead, openSession, pinCompany, readBody, readJson, type Options } from './execute.js';
import { readCachedCatalogue, writeCachedCatalogue } from './metadata.js';
import { businessDate, describeReport, findReports, planRun, summarizeCatalogue, type CatalogueItem } from './report-params.js';
import { ReportInputError, numberLocale, readReport } from './report-model.js';
import { CliError, Exit, localResult, tableResult } from './output.js';

// RA portal reports: predefined reports, delivered as a PDF that resembles the report in
// the portal. Oracle answers a report with the content of its screen (tiles, tables,
// charts) as JSON. That is not data for an agent to read figures from, so it is never
// printed: it is turned into the PDF. For data, the agent uses subjects.

function reportId(value: string): number {
  if (!/^[1-9]\d{0,14}$/.test(value)) throw new CliError(Exit.usage, 'Report ID must be a positive decimal integer');
  return Number(value);
}
function prefix(state: State): string {
  if (!state.auth.orgName || !/^[A-Za-z0-9_-]+$/.test(state.auth.orgName)) throw new CliError(Exit.usage, 'Enterprise shortname must contain only letters, numbers, underscores or hyphens');
  return `/${state.auth.orgName}/reports/v1/reports`;
}
export function readOptions(command: Command): Command {
  return command.option('--dry-run', 'Validate and show method/URL without network or renewal')
    .option('--quiet', 'Suppress HTTP diagnostics')
    .option('--timeout <seconds>', 'Positive timeout, at most 300 seconds', value => {
      const seconds = Number(value);
      if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new CliError(Exit.usage, 'Invalid timeout');
      return seconds;
    }, 30);
}

type CatalogueOptions = Options & { refresh?: boolean };
interface Catalogue { items: CatalogueItem[]; source: { from: 'cache' | 'oracle'; fetchedAt: string } }
// The catalogue for the pinned company: from the week-long saved copy when it is fresh,
// otherwise from Oracle, saving what Oracle returned. Undefined after a dry run or when
// Oracle did not deliver it (the exit code is then set).
async function loadCatalogue(store: StateStore, operation: string, opts: CatalogueOptions, setExit: (code: number) => void): Promise<{ key: string; catalogue?: Catalogue }> {
  const build = (state: State) => apiRequest(state, `${prefix(state)}/browseReports`, undefined, opts.timeout);
  const { key, preview } = await pinCompany(store, build);
  const cached = opts.refresh ? undefined : await readCachedCatalogue(store.directory, key);
  if (opts.dryRun) {
    localResult(operation, { dryRun: true, company: key, networkSent: false,
      ...(cached ? { catalogue: { from: 'cache', fetchedAt: cached.fetchedAt }, requests: [] } : { catalogue: 'would be fetched from Oracle', requests: [{ method: preview.method, url: preview.url }] }) });
    setExit(Exit.ok); return { key };
  }
  if (cached) {
    if (!opts.quiet) process.stderr.write(`[ra ${operation}] report catalogue from cache, fetched ${cached.fetchedAt}; --refresh fetches it again\n`);
    return { key, catalogue: { items: summarizeCatalogue(cached.catalogue), source: { from: 'cache', fetchedAt: cached.fetchedAt } } };
  }
  const session = await openSession(store, key, opts);
  const read = await readJson(session.authorize(build(session.state)), operation, opts.quiet);
  if (read.value === undefined) { setExit(read.exit); return { key }; }
  const items = summarizeCatalogue(read.value); // Only a catalogue this CLI can read is saved.
  let fetchedAt = new Date().toISOString();
  try { fetchedAt = await writeCachedCatalogue(store.directory, key, read.value); }
  catch { if (!opts.quiet) process.stderr.write(`[ra ${operation}] could not save the report catalogue for reuse; continuing without it\n`); }
  return { key, catalogue: { items, source: { from: 'oracle', fetchedAt } } };
}

const two = (value: number): string => String(value).padStart(2, '0');
const localMinute = (now: Date): string => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`;
// A file name from a report title: letters and digits kept, everything else a hyphen.
const slug = (title: string): string => title.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'report';

const HELP = `
RA portal reports are predefined reports. ra delivers one as a PDF that resembles the
report in the portal. A report is not data: do not read figures out of a PDF to answer
a question. For data, use subjects (ra docs subjects).

  1. ra reports list                  the categories, with the number of reports in each
     ra reports list --category <c>   the reports in one category
     ra reports find <text>           or find a report by a word in its name or description
  2. ra reports show <id>             what the report contains and which parameters it takes
  3. ra reports run <id> --date <d>   run it and save the PDF

Report IDs are the portal's own; they are not subject IDs. The catalogue is saved per
company for a week (--refresh fetches it again). Definitions and report answers are
never saved.
`;

export function registerReports(root: Command, store: StateStore, setExit: (code: number) => void): void {
  const reports = root.command('reports').description('RA portal reports, delivered as PDF');
  reports.addHelpText('after', HELP);
  const cached = (command: Command): Command => readOptions(command).option('--refresh', 'Fetch the report catalogue from Oracle again instead of using the saved copy');

  cached(reports.command('list').description('[read-only][network] List report categories, or the reports in one category'))
    .option('--category <name>', 'List the reports in this category (as named by ra reports list)')
    .addHelpText('after', '\nWithout --category the output is the categories and how many reports each holds.\nWith it, one report per line: id, name and description. Upper and lower case are treated alike.\n')
    .action(async (opts: CatalogueOptions & { category?: string }) => {
      const { key, catalogue } = await loadCatalogue(store, 'reports list', opts, setExit);
      if (!catalogue) return;
      if (opts.category === undefined) {
        const counts = new Map<string, number>();
        for (const item of catalogue.items) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
        tableResult('reports list', { company: key, catalogue: catalogue.source, count: catalogue.items.length,
          categories: [...counts].map(([category, reportCount]) => ({ category, reports: reportCount })) });
      } else {
        const wanted = opts.category.trim().toLowerCase(), found = catalogue.items.filter(item => item.category.toLowerCase() === wanted);
        if (found.length === 0) throw new CliError(Exit.usage, `No report category named ${JSON.stringify(opts.category)}`, 'Run ra reports list to see the categories.');
        tableResult('reports list', { company: key, catalogue: catalogue.source, category: found[0]!.category, count: found.length,
          reports: found.map(({ id, name, description }) => ({ id, name, description })) });
      }
      setExit(Exit.ok);
    });

  cached(reports.command('find <text>').description('[read-only][network] Find reports by a word in a name, description or category'))
    .addHelpText('after', '\nExample: ra reports find tender\nUpper and lower case are treated alike. Many reports exist in variants (inclusive tax,\nquick service, comparisons); the description tells them apart.\n')
    .action(async (value: string, opts: CatalogueOptions) => {
      const wanted = value.trim();
      if (!wanted || /[\u0000-\u001f\u007f]/.test(wanted)) throw new CliError(Exit.usage, 'Give the text to look for, such as: ra reports find tender');
      const { key, catalogue } = await loadCatalogue(store, 'reports find', opts, setExit);
      if (!catalogue) return;
      const found = findReports(catalogue.items, wanted);
      tableResult('reports find', { company: key, catalogue: catalogue.source, text: wanted, count: found.length, reports: found });
      setExit(Exit.ok);
    });

  readOptions(reports.command('show <id>').description('[read-only][network] Show what a report contains and which parameters it takes'))
    .option('--raw', 'Deliver Oracle\'s report definition verbatim instead (for development)')
    .addHelpText('after', `
The output names the report's parameters and how each is given:
  --date        a business date, given to ra reports run as --date <yyyy-MM-dd>
  all           every choice is always included (all locations, all revenue centres ...)
  unsupported   the report needs something ra cannot supply yet; "reason" says what
"runnable" says whether ra reports run can run the report today.
`)
    .action(async (value: string, opts: Options & { raw?: boolean }) => {
      const id = reportId(value), build = (state: State) => apiRequest(state, `${prefix(state)}/${id}`, undefined, opts.timeout);
      if (opts.raw) { setExit(await executeRead(store, 'reports show', build, opts)); return; }
      const { key, preview } = await pinCompany(store, build);
      if (opts.dryRun) { localResult('reports show', { dryRun: true, company: key, method: preview.method, url: preview.url, bodyBytes: 0, networkSent: false }); setExit(Exit.ok); return; }
      const session = await openSession(store, key, opts);
      const read = await readJson(session.authorize(build(session.state)), 'reports show', opts.quiet);
      if (read.value === undefined) { setExit(read.exit); return; }
      const summary = describeReport(read.value, id), { components, ...rest } = summary;
      tableResult('reports show', { company: key, report: { ...rest, parts: components.map(component => component.title) },
        run: summary.runnable ? `ra reports run ${id}${summary.parameters.some(parameter => parameter.given === '--date') ? ' --date <yyyy-MM-dd>' : ''}` : null });
      setExit(Exit.ok);
    });

  readOptions(reports.command('run <id>').description('[read-only][network] Run a report and save it as a PDF'))
    .option('--date <yyyy-MM-dd>', 'The business date, for a report that takes one')
    .option('--out <file>', 'Where to save the PDF; default: <report name>-<date>.pdf in the current folder')
    .option('--force', 'Replace the file if it exists')
    .option('--page <size>', 'a4 or letter', 'a4')
    .option('--locale <tag>', 'How figures and dates are written: invariant (1,234.56 and 2026-01-31) or a locale tag such as da-DK', 'invariant')
    .addHelpText('after', `
Examples:
  ra reports run 3 --date 2026-01-31
  ra reports run 3 --date 2026-01-31 --out daily-operations.pdf --locale da-DK

The report runs for one business date with every location, revenue centre, order type,
menu item and day part included. Choosing specific ones is not supported yet; a report
that needs it is refused before anything is run (ra reports show <id> says why).

A report is run one part at a time, one request after another, without retries. If a
part fails, Oracle's answer is printed unchanged, no PDF is saved, and nothing is run
again. Running a report may be recorded in Oracle's audit log.

The result is a short receipt: the file, its pages and size, and the parts that had no
data. The PDF holds the customer's figures: save it where it belongs and do not read
figures out of it. Without --out it is saved in the current folder; an existing file is
not replaced unless --force is given.
`)
    .action(async (value: string, opts: Options & { date?: string; out?: string; force?: boolean; page: string; locale: string }) => {
      const id = reportId(value), date = opts.date === undefined ? undefined : businessDate(opts.date);
      const page = opts.page.toLowerCase() === 'a4' ? 'A4' : opts.page.toLowerCase() === 'letter' ? 'Letter' : undefined;
      if (!page) throw new CliError(Exit.usage, '--page must be a4 or letter');
      let locale: string;
      try { locale = numberLocale(opts.locale); } catch (error) { throw new CliError(Exit.usage, (error as Error).message); }
      const showDate = (iso: string): string => opts.locale === 'invariant' ? iso : new Intl.DateTimeFormat(locale, { timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
      const definition = (state: State) => apiRequest(state, `${prefix(state)}/${id}`, undefined, opts.timeout);
      const { key, preview } = await pinCompany(store, definition);
      if (opts.dryRun) {
        localResult('reports run', { dryRun: true, company: key, networkSent: false,
          requests: [{ method: 'GET', url: preview.url }, { method: 'POST', url: `${preview.url.replace(/\/\d+$/, '')}/generate/${id}/<component id>`, note: 'one request per part of the report' }],
          note: 'The report\'s parameters and parts are read from its definition on a real run. Nothing is run or saved now.' });
        setExit(Exit.ok); return;
      }
      const session = await openSession(store, key, opts);
      const read = await readJson(session.authorize(definition(session.state)), 'reports run definition', opts.quiet);
      if (read.value === undefined) { setExit(read.exit); return; }
      const plan = planRun(read.value, id, date, showDate);
      const target = path.resolve(opts.out ?? `${slug(plan.title)}${date ? `-${date}` : ''}.pdf`);
      // Checked before the report is run, so a run is never wasted on a file that cannot be written.
      if (!opts.force && await access(target).then(() => true, () => false)) throw new CliError(Exit.usage, `${target} exists; nothing was run`, 'Give another --out, or add --force to replace the file.');

      const answers = new Map<string, unknown>();
      for (const [index, component] of plan.components.entries()) {
        const request = session.authorize(apiRequest(session.state, `${prefix(session.state)}/generate/${id}/${component.id}`, plan.body, opts.timeout));
        const answer = await readBody(request, 'reports run', true);
        const label = `part ${index + 1} of ${plan.components.length}${component.title ? ` (${component.title})` : ''}`;
        if (answer.body === undefined) {
          // readBody has printed Oracle's answer unchanged.
          process.stderr.write(`[ra reports run] ${label} failed; Oracle's answer is printed unchanged. No PDF was saved and nothing was run again.\n`);
          setExit(answer.exit); return;
        }
        let parsed: unknown;
        try { parsed = JSON.parse(answer.body.toString('utf8')); }
        catch { throw new CliError(Exit.api, `Oracle's answer for ${label} is not JSON; no PDF was saved`, 'Nothing was run again.'); }
        answers.set(String(component.id), parsed);
      }
      if (!opts.quiet) process.stderr.write(`[ra reports run] ${plan.components.length} of ${plan.components.length} parts received\n`);

      let pdf: Uint8Array, warnings: string[], withoutData: string[];
      try {
        const document = readReport(read.value, answers, opts.locale);
        // Parts that hold nothing but a "no data" message.
        withoutData = document.components.filter(part => part.blocks.every(block => block.kind === 'message' && block.muted)).map(part => part.title || document.title);
        // Loaded only here: the PDF library is slow to import and no other command needs it.
        const { renderReport } = await import('./report-pdf.js');
        pdf = await renderReport(document, { page, printedAt: localMinute(new Date()), parameters: plan.shown, locale: opts.locale, ...(session.state.auth.orgName ? { customer: session.state.auth.orgName } : {}) });
        warnings = document.warnings;
      } catch (error) {
        if (error instanceof ReportInputError) throw new CliError(Exit.api, `${error.message} No PDF was saved.`);
        throw error;
      }
      try { await writeFile(target, pdf, { flag: opts.force ? 'w' : 'wx' }); }
      catch (error) {
        throw new CliError(Exit.state, `Cannot write ${target}; the report was run but no PDF was saved`, 'Check the folder and give another --out.');
      }
      const pages = (Buffer.from(pdf).toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
      tableResult('reports run', { company: key, report: id, title: plan.title, parameters: plan.shown, file: target, pages, bytes: pdf.length,
        parts: plan.components.length, ...(withoutData.length ? { partsWithoutData: withoutData } : {}), ...(warnings.length ? { warnings } : {}) });
      setExit(Exit.ok);
    });
}
