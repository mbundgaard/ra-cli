import { Command } from 'commander';
import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { StateStore, type State } from './state.js';
import { apiRequest, executeRead, openSession, pinCompany, readBody, readJson, type Options, type Session } from './execute.js';
import { readCachedCatalogue, writeCachedCatalogue } from './metadata.js';
import { describeReport, findReports, noInput, parseDateSelection, parseFilters, parseGroupPage, parseLocations, parseOrderChannels, parseRevenueCenters, planRun, summarizeCatalogue,
  type CatalogueItem, type Choice, type GroupKind, type OptionSource, type ReportSummary, type RunInput } from './report-params.js';
import { ReportInputError, formatDate, numberLocale, readReport } from './report-model.js';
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
// A report the account may not view is listed, marked, so that it is not mistaken for missing.
const listed = ({ allowed, ...item }: CatalogueItem, category = true): Record<string, unknown> => {
  const { category: name, ...rest } = item;
  return { ...rest, ...(category ? { category: name } : {}), ...(allowed ? {} : { allowed: false }) };
};

// Oracle answered a request for a list of choices with an error, which has been printed unchanged.
class Stop extends Error { constructor(readonly exit: number) { super('stopped'); } }
// Oracle's lists of choices for one report. Each is fetched once, and only when asked for.
function optionSource(session: Session, id: number, opts: Options): OptionSource {
  const fetch = async (what: string, pathname: string, body?: string): Promise<unknown> => {
    const read = await readJson(session.authorize(apiRequest(session.state, `${prefix(session.state)}/${pathname}`, body, opts.timeout)), `reports ${what}`, opts.quiet);
    if (read.value === undefined) { process.stderr.write(`[ra reports] Oracle did not deliver the list of ${what}; its answer is printed unchanged. Nothing was run.\n`); throw new Stop(read.exit); }
    return read.value;
  };
  const once = <T>(load: () => Promise<T>): (() => Promise<T>) => { let known: Promise<T> | undefined; return () => known ??= load(); };
  const filters = once(async () => parseFilters(await fetch('date presets, order types and day parts', `filters/myreports/${id}`)));
  const locations = once(async () => parseLocations(await fetch('locations', `locOrgHierarchy/${id}`)));
  const revenueCenters = new Map<string, ReturnType<OptionSource['revenueCenters']>>(), groups = new Map<GroupKind, Promise<Choice[]>>(), channels = new Map<string, Promise<Choice[]>>();
  return {
    filters, locations,
    revenueCenters: within => {
      const body = JSON.stringify({ locationIdList: within });
      let known = revenueCenters.get(body);
      if (!known) revenueCenters.set(body, known = fetch('revenue centres', `rvcHierarchy/${id}`, body).then(parseRevenueCenters));
      return known;
    },
    orderChannels: within => {
      const body = JSON.stringify({ locationIdList: within });
      let known = channels.get(body);
      if (!known) channels.set(body, known = fetch('order channels', `orderChannel/${id}`, body).then(parseOrderChannels));
      return known;
    },
    group: kind => {
      let known = groups.get(kind);
      if (!known) groups.set(kind, known = (async () => {
        // Oracle pages these lists and refuses a request without a page size.
        const all: Choice[] = [], size = 1000;
        for (let page = 0; page < 100; page++) {
          const { items, more } = parseGroupPage(await fetch(kind === 'menuItems' ? 'menu items' : kind === 'majorGroups' ? 'major groups' : 'family groups', `${kind}/${id}?limit=${size}&offset=${page * size}`));
          all.push(...items);
          if (!more || items.length === 0) return all;
        }
        throw new CliError(Exit.api, 'Oracle lists more than 100,000 menu items; choose by --major-group or --family-group instead');
      })());
      return known;
    },
  };
}

const two = (value: number): string => String(value).padStart(2, '0');
const localMinute = (now: Date): string => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`;
// A file name from a report title: letters and digits kept, everything else a hyphen.
const slug = (title: string): string => title.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'report';
const collect = (value: string, previous: string[]): string[] => [...previous, value];

// The command that runs a report, with a placeholder for everything that must be given.
function example(summary: ReportSummary): string {
  const parts = [`ra reports run ${summary.id}`];
  for (const parameter of summary.parameters) {
    if (!parameter.required) continue;
    if (parameter.kind === 'custom') { for (const field of parameter.fields ?? []) if (field.required) parts.push(`--set ${field.name}=<value>`); continue; }
    const placeholder = parameter.kind === 'businessDate' ? '<yyyy-MM-dd>' : '<id>';
    for (let index = 0; index < (parameter.selections ?? 1); index++) parts.push(`${parameter.option!.split(/[ ,]/)[0]} ${placeholder}`);
  }
  return parts.join(' ');
}

const HELP = `
RA portal reports are predefined reports. ra delivers one as a PDF that resembles the
report in the portal. A report is not data: do not read figures out of a PDF to answer
a question. For data, use subjects (ra docs subjects).

  1. ra reports list                  the categories, with the number of reports in each
     ra reports list --category <c>   the reports in one category
     ra reports find <text>           or find a report by a word in its name or description
  2. ra reports show <id>             what the report contains and which parameters it takes
     ra reports options <id>          the choices for those parameters: IDs and names
  3. ra reports run <id> --date <d>   run it and save the PDF

Report IDs are the portal's own; they are not subject IDs. The catalogue is saved per
company for a week (--refresh fetches it again). Definitions, choices and report answers
are never saved.
`;

export function registerReports(root: Command, store: StateStore, setExit: (code: number) => void): void {
  const reports = root.command('reports').description('RA portal reports, delivered as PDF');
  reports.addHelpText('after', HELP);
  const cached = (command: Command): Command => readOptions(command).option('--refresh', 'Fetch the report catalogue from Oracle again instead of using the saved copy');

  cached(reports.command('list').description('[read-only][network] List report categories, or the reports in one category'))
    .option('--category <name>', 'List the reports in this category (as named by ra reports list)')
    .addHelpText('after', '\nWithout --category the output is the categories and how many reports each holds.\nWith it, one report per line: id, name and description. Upper and lower case are treated alike.\nA report marked "allowed": false exists, but the signed-in account may not view it.\n')
    .action(async (opts: CatalogueOptions & { category?: string }) => {
      const { key, catalogue } = await loadCatalogue(store, 'reports list', opts, setExit);
      if (!catalogue) return;
      if (opts.category === undefined) {
        const counts = new Map<string, { reports: number; notAllowed: number }>();
        for (const item of catalogue.items) { const count = counts.get(item.category) ?? { reports: 0, notAllowed: 0 }; count.reports++; if (!item.allowed) count.notAllowed++; counts.set(item.category, count); }
        tableResult('reports list', { company: key, catalogue: catalogue.source, count: catalogue.items.length, notAllowed: catalogue.items.filter(item => !item.allowed).length,
          categories: [...counts].map(([category, count]) => ({ category, reports: count.reports, ...(count.notAllowed ? { notAllowed: count.notAllowed } : {}) })) });
      } else {
        const wanted = opts.category.trim().toLowerCase(), found = catalogue.items.filter(item => item.category.toLowerCase() === wanted);
        if (found.length === 0) throw new CliError(Exit.usage, `No report category named ${JSON.stringify(opts.category)}`, 'Run ra reports list to see the categories.');
        tableResult('reports list', { company: key, catalogue: catalogue.source, category: found[0]!.category, count: found.length, reports: found.map(item => listed(item, false)) });
      }
      setExit(Exit.ok);
    });

  cached(reports.command('find <text>').description('[read-only][network] Find reports by a word in a name, description or category'))
    .addHelpText('after', '\nExample: ra reports find tender\nUpper and lower case are treated alike. Many reports exist in variants (inclusive tax,\nquick service, comparisons); the description tells them apart.\nA report marked "allowed": false exists, but the signed-in account may not view it.\n')
    .action(async (value: string, opts: CatalogueOptions) => {
      const wanted = value.trim();
      if (!wanted || /[\u0000-\u001f\u007f]/.test(wanted)) throw new CliError(Exit.usage, 'Give the text to look for, such as: ra reports find tender');
      const { key, catalogue } = await loadCatalogue(store, 'reports find', opts, setExit);
      if (!catalogue) return;
      const found = findReports(catalogue.items, wanted);
      tableResult('reports find', { company: key, catalogue: catalogue.source, text: wanted, count: found.length, reports: found.map(item => listed(item)) });
      setExit(Exit.ok);
    });

  // The definition of one report, read live. Undefined after a dry run or when Oracle did not deliver it.
  const definitionOf = async (operation: string, id: number, opts: Options): Promise<{ key: string; session: Session; definition: unknown } | undefined> => {
    const build = (state: State) => apiRequest(state, `${prefix(state)}/${id}`, undefined, opts.timeout);
    const { key, preview } = await pinCompany(store, build);
    if (opts.dryRun) { localResult(operation, { dryRun: true, company: key, method: preview.method, url: preview.url, bodyBytes: 0, networkSent: false }); setExit(Exit.ok); return undefined; }
    const session = await openSession(store, key, opts);
    const read = await readJson(session.authorize(build(session.state)), `${operation} definition`, opts.quiet);
    if (read.value === undefined) { setExit(read.exit); return undefined; }
    return { key, session, definition: read.value };
  };

  readOptions(reports.command('show <id>').description('[read-only][network] Show what a report contains and which parameters it takes'))
    .option('--raw', 'Deliver Oracle\'s report definition verbatim instead (for development)')
    .addHelpText('after', `
Each parameter names the option of ra reports run that supplies it:
  required     the option must be given
  default      what applies when it is left out ("all")
  selections   the report compares that many selections: give the option that many times
  single       one choice only: one date, one location
  maxDays      a date selection may cover at most that many days
  fields       report-specific fields, set with --set name=value
"runnable" says whether ra reports run can run the report; "reasons" says why not.
"run" is the shortest command that runs it. ra reports options <id> lists the choices.
`)
    .action(async (value: string, opts: Options & { raw?: boolean }) => {
      const id = reportId(value);
      if (opts.raw) { setExit(await executeRead(store, 'reports show', (state: State) => apiRequest(state, `${prefix(state)}/${id}`, undefined, opts.timeout), opts)); return; }
      const loaded = await definitionOf('reports show', id, opts);
      if (!loaded) return;
      const summary = describeReport(loaded.definition, id), { components, ...rest } = summary;
      const blocked = components.filter(part => part.blocked).map(part => part.title).filter(Boolean);
      // The choices of a report-specific field are listed by ra reports options; here only how many there are.
      const parameters = rest.parameters.map(parameter => parameter.fields ? { ...parameter, fields: parameter.fields.map(({ choices, ...field }) => ({ ...field, ...(choices ? { choices: choices.length } : {}) })) } : parameter);
      tableResult('reports show', { company: loaded.key, report: { ...rest, parameters, parts: components.filter(part => !part.blocked).map(part => part.title).filter(Boolean), ...(blocked.length ? { partsNotAllowed: blocked } : {}) },
        run: summary.runnable ? example(summary) : null });
      setExit(Exit.ok);
    });

  readOptions(reports.command('options <id>').description('[read-only][network] List the choices for a report\'s parameters: date presets, locations, revenue centres ...'))
    .option('--menu-items', 'Also list every menu item (can be thousands)')
    .addHelpText('after', `
One entry per option of ra reports run that the report takes, with the IDs and names
Oracle offers for it. Menu items are listed only with --menu-items; major groups and
family groups are always listed. Nothing is run. The lists are read from Oracle each time.
`)
    .action(async (value: string, opts: Options & { menuItems?: boolean }) => {
      const id = reportId(value), loaded = await definitionOf('reports options', id, opts);
      if (!loaded) return;
      const summary = describeReport(loaded.definition, id), source = optionSource(loaded.session, id, opts);
      const pick = (items: Choice[]) => items.map(item => ({ id: item.id, name: item.name }));
      const options: Record<string, unknown>[] = [];
      try {
        for (const parameter of summary.parameters) {
          if (parameter.supported === false || !parameter.option) continue;
          if (parameter.kind === 'businessDate') options.push({ option: '--date', name: parameter.name, takes: parameter.single ? 'one date (yyyy-MM-dd), or a preset that is one day' : 'a date (yyyy-MM-dd), a range (yyyy-MM-dd..yyyy-MM-dd), several of those separated by commas, or a preset',
            presets: (await source.filters()).presets.map(preset => ({ name: preset.key, title: preset.title, from: preset.from, ...(preset.to ? { to: preset.to } : {}) })) });
          else if (parameter.kind === 'locations') options.push({ option: '--location', name: parameter.name, choices: pick((await source.locations()).items) });
          else if (parameter.kind === 'revenueCenters') options.push({ option: '--revenue-center', name: parameter.name, choices: pick((await source.revenueCenters([])).items) });
          else if (parameter.kind === 'orderTypes') options.push({ option: '--order-type', name: parameter.name, choices: pick((await source.filters()).orderTypes) });
          else if (parameter.kind === 'orderChannels') options.push({ option: '--order-channel', name: parameter.name, choices: pick(await source.orderChannels([])) });
          // Day parts are the customer's own and are chosen by name.
          else if (parameter.kind === 'dayParts') options.push({ option: '--day-part', name: parameter.name, takes: 'names, not IDs',
            choices: (await source.filters()).dayParts.map(part => ({ name: part.name, ...(part.start ? { start: part.start } : {}), ...(part.end ? { end: part.end } : {}), ...(part.days ? { days: part.days } : {}) })) });
          else if (parameter.kind === 'menuItems') {
            options.push({ option: '--major-group', name: 'Major Groups', choices: pick(await source.group('majorGroups')) }, { option: '--family-group', name: 'Family Groups', choices: pick(await source.group('familyGroups')) });
            options.push(opts.menuItems ? { option: '--menu-item', name: 'Menu Items', choices: pick(await source.group('menuItems')) } : { option: '--menu-item', name: 'Menu Items', choices: 'listed with --menu-items' });
          } else if (parameter.kind === 'custom') for (const field of parameter.fields ?? [])
            options.push({ option: '--set', name: field.name, label: field.label, ...(field.default ? { default: field.default } : {}), ...(field.multiple ? { multiple: true } : {}),
              ...(field.type === 'choice' ? { choices: field.choices ?? [] } : { takes: 'text' }) });
        }
      } catch (error) { if (error instanceof Stop) { setExit(error.exit); return; } throw error; }
      tableResult('reports options', { company: loaded.key, report: id, title: summary.title, options });
      setExit(Exit.ok);
    });

  readOptions(reports.command('run <id>').description('[read-only][network] Run a report and save it as a PDF'))
    .option('--date <selection>', 'Business date: yyyy-MM-dd, a range yyyy-MM-dd..yyyy-MM-dd, several separated by commas, or a preset name. Repeat for a report that compares dates', collect, [])
    .option('--location <ids>', 'Location IDs separated by commas; default all. Repeat for a report that compares locations', collect, [])
    .option('--revenue-center <ids>', 'Revenue centre IDs separated by commas; default all. Repeat for a comparison', collect, [])
    .option('--order-type <ids>', 'Order type IDs separated by commas; default all', collect, [])
    .option('--major-group <ids>', 'Menu items by major group IDs; default all menu items', collect, [])
    .option('--family-group <ids>', 'Menu items by family group IDs', collect, [])
    .option('--menu-item <ids>', 'Menu items by their own IDs', collect, [])
    .option('--order-channel <ids>', 'Order channel IDs separated by commas; default all', collect, [])
    .option('--day-part <names>', 'Day parts by name, separated by commas, as the customer has named them; default all', collect, [])
    .option('--set <name=value>', 'A report-specific field (see ra reports show); repeatable', collect, [])
    .option('--out <file>', 'Where to save the PDF; default: <report name>-<dates>.pdf in the current folder')
    .option('--force', 'Replace the file if it exists')
    .option('--page <size>', 'a4 or letter', 'a4')
    .option('--locale <tag>', 'How figures and dates are written: invariant (1,234.56 and 2026-01-31) or a locale tag such as da-DK', 'invariant')
    .addHelpText('after', `
Examples (the report IDs are examples: find yours with ra reports find, they differ between companies):
  ra reports run 3 --date 2026-01-31
  ra reports run 3 --date 2026-01-01..2026-01-31 --revenue-center 4711 --locale da-DK
  ra reports run 3 --date last-month --day-part lunch --out daily-operations.pdf
  ra reports run 150 --date 2026-01-31 --date 2026-01-24      (a report that compares two dates)

ra reports show <id> says which of these options a report takes and which it requires;
ra reports options <id> lists the IDs, the date presets and the customer's day parts. An option the report does not
take, or an ID Oracle does not list for it, is refused before anything is run. What is
left out means "all", except where the report requires a choice.

A report is run one part at a time, one request after another, without retries. If a
part fails, Oracle's answer is printed unchanged, no PDF is saved, and nothing is run
again. Running a report may be recorded in Oracle's audit log.

The result is a short receipt: the file, its pages and size, and the parts that had no
data. The PDF holds the customer's figures: save it where it belongs and do not read
figures out of it. Without --out it is saved in the current folder; an existing file is
not replaced unless --force is given.
`)
    .action(async (value: string, opts: Options & { date: string[]; location: string[]; revenueCenter: string[]; orderType: string[]; majorGroup: string[]; familyGroup: string[]; menuItem: string[]; dayPart: string[]; orderChannel: string[]; set: string[];
      out?: string; force?: boolean; page: string; locale: string }) => {
      const id = reportId(value);
      const input: RunInput = { ...noInput(), dates: opts.date, locations: opts.location, revenueCenters: opts.revenueCenter, orderTypes: opts.orderType, majorGroups: opts.majorGroup, familyGroups: opts.familyGroup, menuItems: opts.menuItem, dayParts: opts.dayPart, orderChannels: opts.orderChannel, set: opts.set };
      for (const selection of input.dates) parseDateSelection(selection); // what can be checked offline is checked first
      const page = opts.page.toLowerCase() === 'a4' ? 'A4' : opts.page.toLowerCase() === 'letter' ? 'Letter' : undefined;
      if (!page) throw new CliError(Exit.usage, '--page must be a4 or letter');
      try { numberLocale(opts.locale); } catch (error) { throw new CliError(Exit.usage, (error as Error).message); }
      const showDate = (iso: string): string => formatDate(iso, 'date', opts.locale);
      const definition = (state: State) => apiRequest(state, `${prefix(state)}/${id}`, undefined, opts.timeout);
      const { key, preview } = await pinCompany(store, definition);
      if (opts.dryRun) {
        localResult('reports run', { dryRun: true, company: key, networkSent: false,
          requests: [{ method: 'GET', url: preview.url }, { method: 'POST', url: `${preview.url.replace(/\/\d+$/, '')}/generate/${id}/<part id>`, note: 'one request per part of the report' }],
          note: 'The report\'s parameters and parts are read from its definition on a real run, and the IDs given are then checked against Oracle\'s lists. Nothing is run or saved now.' });
        setExit(Exit.ok); return;
      }
      const session = await openSession(store, key, opts);
      const read = await readJson(session.authorize(definition(session.state)), 'reports run definition', opts.quiet);
      if (read.value === undefined) { setExit(read.exit); return; }
      let plan;
      try { plan = await planRun(read.value, id, input, optionSource(session, id, opts), showDate); }
      catch (error) { if (error instanceof Stop) { setExit(error.exit); return; } throw error; }
      const target = path.resolve(opts.out ?? `${slug(plan.title)}${plan.tag ? `-${plan.tag}` : ''}.pdf`);
      // Checked before the report is run, so a run is never wasted on a file that cannot be written.
      if (!opts.force && await access(target).then(() => true, () => false)) throw new CliError(Exit.usage, `${target} exists; nothing was run`, 'Give another --out, or add --force to replace the file.');

      const answers = new Map<string, unknown>(), toRun = plan.components.filter(part => !part.blocked), troubled: { part: string; message: string }[] = [], troubledIds = new Set<string>();
      for (const [index, part] of toRun.entries()) {
        const request = session.authorize(apiRequest(session.state, `${prefix(session.state)}/generate/${id}/${part.id}`, plan.body, opts.timeout));
        const answer = await readBody(request, 'reports run', true);
        const label = `part ${index + 1} of ${toRun.length}${part.title ? ` (${part.title})` : ''}`;
        if (answer.body === undefined) {
          // readBody has printed Oracle's answer unchanged.
          process.stderr.write(`[ra reports run] ${label} failed; Oracle's answer is printed unchanged. No PDF was saved and nothing was run again.\n`);
          setExit(answer.exit); return;
        }
        let parsed: unknown;
        try { parsed = JSON.parse(answer.body.toString('utf8')); }
        catch { throw new CliError(Exit.api, `Oracle's answer for ${label} is not JSON; no PDF was saved`, 'Nothing was run again.'); }
        answers.set(String(part.id), parsed);
        // Oracle reports trouble inside a part as a message with a code; QE020 is plain "no data".
        const answered = parsed as { reportMsg?: unknown; code?: unknown; topicReport?: unknown } | null;
        if (answered && typeof answered === 'object' && typeof answered.reportMsg === 'string' && answered.topicReport === undefined && answered.code !== 'QE020')
          troubledIds.add(String(part.id)), troubled.push({ part: part.title || plan.title, message: `${answered.reportMsg.slice(0, 200)}${typeof answered.code === 'string' ? ` (${answered.code})` : ''}` });
      }
      if (!opts.quiet) process.stderr.write(`[ra reports run] ${toRun.length} of ${toRun.length} parts received\n`);

      let pdf: Uint8Array, warnings: string[], withoutData: string[];
      try {
        const document = readReport(plan.title, plan.components, answers, opts.locale);
        // Parts that hold nothing but a "no data" message.
        const blockedIds = new Set(plan.components.filter(part => part.blocked).map(part => String(part.id)));
        withoutData = document.components.filter(part => !troubledIds.has(part.id) && !blockedIds.has(part.id) && part.blocks.every(block => block.kind === 'message' && block.muted)).map(part => part.title || document.title);
        // Loaded only here: the PDF library is slow to import and no other command needs it.
        const { renderReport, unprintable } = await import('./report-pdf.js');
        pdf = await renderReport(document, { page, printedAt: localMinute(new Date()), parameters: plan.shown, locale: opts.locale, ...(session.state.auth.orgName ? { customer: session.state.auth.orgName } : {}) });
        warnings = [...document.warnings];
        const blank = unprintable(document, plan.shown.flatMap(entry => [entry.name, entry.value]));
        if (blank.count) warnings.push(`${blank.count} character${blank.count === 1 ? ' is' : 's are'} left blank: the report's fonts have no shape for ${blank.count === 1 ? 'it' : 'them'} (${blank.examples.join(', ')})`);
      } catch (error) {
        if (error instanceof ReportInputError) throw new CliError(Exit.api, `${error.message} No PDF was saved.`);
        throw error;
      }
      try { await writeFile(target, pdf, { flag: opts.force ? 'w' : 'wx' }); }
      catch { throw new CliError(Exit.state, `Cannot write ${target}; the report was run but no PDF was saved`, 'Check the folder and give another --out.'); }
      const pages = (Buffer.from(pdf).toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
      const blocked = plan.components.filter(part => part.blocked).map(part => part.title || 'untitled part');
      // Oracle answers some reports with an error until a report-specific field is set; say which were left unset.
      const unset = troubled.length === 0 ? [] : describeReport(read.value, id).parameters.flatMap(parameter => parameter.fields ?? [])
        .filter(field => field.default === undefined && !input.set.some(pair => pair.trim().startsWith(`${field.name}=`))).map(field => field.name);
      tableResult('reports run', { company: key, report: id, title: plan.title, parameters: plan.shown, file: target, pages, bytes: pdf.length, parts: toRun.length,
        ...(withoutData.length ? { partsWithoutData: withoutData } : {}), ...(troubled.length ? { partsWithErrors: troubled } : {}),
        ...(unset.length ? { hint: `Oracle reported an error in a part, and these fields of the report were left unset: ${unset.join(', ')}. Setting them with --set may be what it needs; ra reports options ${id} lists their choices.` } : {}), ...(blocked.length ? { partsNotAllowed: blocked } : {}), ...(warnings.length ? { warnings } : {}) });
      setExit(Exit.ok);
    });
}
