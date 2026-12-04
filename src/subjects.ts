import { Command } from 'commander';
import { StateStore, type State } from './state.js';
import { apiRequest, executeJson, executeRead, openSession, pinCompany, readJson, type Options } from './execute.js';
import { readOptions } from './reports.js';
import { ColumnFrame, deliverResponse } from './responses.js';
import { buildQuery, columnLabels, parseQuery } from './query.js';
import { CliError, Exit, localResult, tableResult } from './output.js';

// iQuery calls these "subjects". RA portal reports are a different API and ID namespace.
const METADATA = '/query-service/v1/metadata';
const EXECUTE = '/query-service/v1/reports/execute';

// Owner policy, carried over from the owner's export backend: these columns are never
// queried on any subject or environment. They are left out of the curated output and
// only named in `omitted`. financialWeek is deliberately not on this list.
export const OMITTED_COLUMNS: ReadonlySet<string> = new Set(['financialQuarter', 'financialPeriod', 'financialYear']);

// The few Oracle lookup keys that decide how a column is filtered. Every other lookup
// key is display plumbing and is dropped from the curated output.
const ROLES: Readonly<Record<string, string>> = {
  'LOC.NAME': 'location', 'RVC.NAME': 'revenueCenter', 'MENU.NAME': 'menuItem',
  'FAM.GRP': 'familyGroup', 'MAJ.GRP': 'majorGroup', 'ORDER.NAME': 'orderType',
  'ORDER.CHANNEL.NAME': 'orderChannel', 'BUS.DATE': 'businessDate', 'OPT.BUS.DATE': 'businessDate',
  'BUS.TIME': 'businessTime', 'FX.PRD': 'quarterHour', 'BUS.HR': 'businessHour', 'BUS.HOUR': 'businessHour',
};

// Printed with every `subjects show`, where an agent decides what to query. Keep it
// short, and only state what holds for every subject.
export const QUERY_GUIDANCE: readonly string[] = [
  'Select only the columns you need: start with a few and add more as needed.',
  'Keep results small: use a narrow range on a businessDate column and add other filters where possible.',
];

export interface SubjectSummary { id: number; name: string; columns: number | null; copyOf?: string }
export interface SubjectColumn {
  name: string; type: string; role?: string; format?: string;
  aggregatable?: true; aggregates?: string[];
}
export interface SubjectDetail {
  id: number; name: string; copyOf?: string; aggregates: string[];
  columns: SubjectColumn[]; omitted?: string[];
}
interface RawColumn { name: string; type: string; lookup?: string; format?: string; aggregates?: string[] }
interface Entry { id: number; name: string; columns?: RawColumn[]; copies?: string }

function unexpected(): CliError {
  return new CliError(Exit.api, 'Oracle subject metadata has an unexpected shape; contents withheld',
    'Run ra subjects list --raw to save the verbatim metadata for inspection.');
}
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const optionalText = (value: unknown): value is string | undefined => value === undefined || text(value);
const texts = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);

function parseColumn(column: unknown): RawColumn {
  if (!column || typeof column !== 'object' || Array.isArray(column)) throw unexpected();
  const { name, type, lookup, format, aggregates } = column as Record<string, unknown>;
  if (!text(name) || !text(type) || !optionalText(lookup) || !optionalText(format)) throw unexpected();
  if (aggregates !== undefined && !texts(aggregates)) throw unexpected();
  return { name, type, lookup, format, aggregates };
}
function parse(metadata: unknown): { aggregates: string[]; entries: Entry[] } {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw unexpected();
  const { subjects, aggregates } = metadata as Record<string, unknown>;
  if (!Array.isArray(subjects) || (aggregates !== undefined && !texts(aggregates))) throw unexpected();
  const entries = subjects.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw unexpected();
    const { id, name, columns, copies } = entry as Record<string, unknown>;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || !text(name)) throw unexpected();
    if (columns !== undefined && !Array.isArray(columns)) throw unexpected();
    if (copies !== undefined && typeof copies !== 'string') throw unexpected();
    return { id, name, columns: columns?.map(parseColumn), copies };
  });
  return { aggregates: aggregates ?? [], entries };
}
// A subject declared as a copy of another has no column list of its own. Its columns
// are taken from the named subject only when exactly one subject with its own columns
// matches that name (case-insensitively). Copies of copies are not followed. Anything
// else is unresolved (undefined), never guessed.
function resolveColumns(entries: Entry[], entry: Entry): RawColumn[] | undefined {
  if (entry.columns || entry.copies === undefined) return entry.columns;
  const wanted = entry.copies.toLowerCase();
  const sources = entries.filter(other => other.columns && other.name.toLowerCase() === wanted);
  return sources.length === 1 ? sources[0]!.columns : undefined;
}
const usable = (columns: RawColumn[]): RawColumn[] => columns.filter(column => !OMITTED_COLUMNS.has(column.name));

// One entry per subject, ordered by ID. The column count excludes omitted columns.
export function summarizeSubjects(metadata: unknown): SubjectSummary[] {
  const { entries } = parse(metadata);
  return entries.map(entry => {
    const columns = resolveColumns(entries, entry);
    return { id: entry.id, name: entry.name, columns: columns ? usable(columns).length : null,
      ...(entry.copies === undefined ? {} : { copyOf: entry.copies }) };
  }).sort((a, b) => a.id - b.id);
}

// One subject, reduced to what is needed to build a query: column name and type, the
// column's filter role, its display format, and whether it can be aggregated.
// Aggregates use the root list's spelling. `aggregatable` means every root aggregate;
// a column offering only some of them lists those in `aggregates` instead.
export function describeSubject(metadata: unknown, id: number): SubjectDetail {
  const { aggregates, entries } = parse(metadata);
  const matches = entries.filter(entry => entry.id === id);
  if (matches.length === 0) throw new CliError(Exit.usage, `Subject ${id} is not in the metadata for this company`, 'Run ra subjects list to see the available subject IDs.');
  if (matches.length > 1) throw unexpected();
  const entry = matches[0]!;
  const all = resolveColumns(entries, entry);
  if (!all) throw new CliError(Exit.api, `Subject ${id} has no column list and its copy source cannot be resolved`, 'Run ra subjects list --raw to save the verbatim metadata for inspection.');
  const columns = usable(all).map((column): SubjectColumn => {
    const offered = new Set((column.aggregates ?? []).map(name => name.toLowerCase()));
    const allowed = aggregates.filter(name => offered.has(name.toLowerCase()));
    const role = column.lookup === undefined ? undefined : ROLES[column.lookup.toUpperCase()];
    return {
      name: column.name, type: column.type, ...(role ? { role } : {}),
      ...(column.format === undefined ? {} : { format: column.format }),
      ...(allowed.length === 0 ? {} : allowed.length === aggregates.length ? { aggregatable: true as const } : { aggregates: allowed }),
    };
  });
  const omitted = all.filter(column => OMITTED_COLUMNS.has(column.name)).map(column => column.name);
  return {
    id: entry.id, name: entry.name, ...(entry.copies === undefined ? {} : { copyOf: entry.copies }),
    aggregates, columns, ...(omitted.length ? { omitted } : {}),
  };
}

function subjectId(value: string): number {
  if (!/^[1-9]\d{0,14}$/.test(value)) throw new CliError(Exit.usage, 'Subject ID must be a positive decimal integer');
  return Number(value);
}

export function registerSubjects(root: Command, store: StateStore, setExit: (code: number) => void): void {
  const subjects = root.command('subjects').description('iQuery subjects: data sets queried by column, not RA portal reports');
  subjects.addHelpText('after', `
Examples:
  ra subjects list
  ra subjects show 1
  ra subjects query 1 --columns majorGrp,slsTtl:sum --date busDate=2026-01-31 --sort majorGrp
  ra subjects list --raw
list and show read Oracle's metadata once and print a curated view, not Oracle's bytes.
list: id, name and usable column count per subject.
show: one line per column with name and type, plus where they apply:
  role          how the column is filtered: businessDate, businessTime, quarterHour (1-96),
                businessHour (0-23), or an ID list: location, revenueCenter, menuItem,
                familyGroup, majorGroup, orderType, orderChannel
  format        Oracle's display hint, such as hour-min-sec
  aggregatable  every name in the subject's aggregates list may be applied
  aggregates    only these may be applied (shown instead of aggregatable)
Columns financialQuarter, financialPeriod and financialYear are never queried; show names
them under omitted. list --raw delivers the complete metadata verbatim.
show also prints guidance: ${QUERY_GUIDANCE.join(' ')}
query: see ra subjects query --help.
Seeing a subject does not prove the account may query it. Subject IDs are not RA report IDs.
`);
  const build = (timeout?: number) => (state: State) => apiRequest(state, METADATA, undefined, timeout);
  readOptions(subjects.command('list').description('[read-only][network] List available subjects from iQuery metadata'))
    .option('--raw', 'Deliver Oracle\'s complete metadata verbatim instead of the curated list')
    .action(async (opts: Options & { raw?: boolean }) => {
      if (opts.raw) { setExit(await executeRead(store, 'subjects list', build(opts.timeout), opts)); return; }
      const read = await executeJson(store, 'subjects list', build(opts.timeout), opts);
      if (read.value === undefined) { setExit(read.exit); return; }
      const items = summarizeSubjects(read.value);
      tableResult('subjects list', { company: read.company, count: items.length, subjects: items });
      setExit(Exit.ok);
    });
  readOptions(subjects.command('show <id>').description('[read-only][network] Show one subject\'s columns, curated for building a query'))
    .action(async (value: string, opts: Options) => {
      const id = subjectId(value);
      const read = await executeJson(store, 'subjects show', build(opts.timeout), opts);
      if (read.value === undefined) { setExit(read.exit); return; }
      tableResult('subjects show', { company: read.company, subject: describeSubject(read.value, id), guidance: QUERY_GUIDANCE });
      setExit(Exit.ok);
    });
  readOptions(subjects.command('query <id>').description('[read-only][network] Query one subject: chosen columns, date range, optional sort'))
    .requiredOption('--columns <list>', 'Columns in output order, comma-separated: name or name:aggregate')
    .option('--date <column=range>', 'Inclusive date range on a date column: busDate=2026-01-31 or busDate=2026-01-01..2026-01-31. Repeatable', (value: string, earlier: string[]) => [...earlier, value], [] as string[])
    .option('--sort <list>', 'Selected columns to sort by, comma-separated: name, name:asc or name:desc')
    .addHelpText('after', `
Example:
  ra subjects query 1 --columns majorGroupNum,majorGrp,slsNetVatAftDisc:sum --date busDate=2026-01-31 --sort majorGroupNum
Result: {"columns":[...],"rows":[[...],...]}. columns repeats --columns; rows are Oracle's
rows unchanged, one array per row in that column order. Results over 16 KiB or 500 lines
are saved to a private file and a short receipt is printed instead.
One run makes two reads: the subject's metadata, to resolve its name and check the
request, then the query. Nothing is cached and nothing is retried.
A subject with business-date columns needs a --date range on one of them.
Only date ranges can be filtered so far. Transaction-level subjects may also need
quarter-hour or location filters and can be rejected by Oracle without them; Oracle's
error is printed unchanged.
${QUERY_GUIDANCE.join('\n')}
`)
    .action(async (value: string, opts: Options & { columns: string; date: string[]; sort?: string }) => {
      const id = subjectId(value), plan = parseQuery(opts);
      const { key, preview } = await pinCompany(store, build(opts.timeout));
      if (opts.dryRun) {
        localResult('subjects query', { dryRun: true, company: key, networkSent: false,
          requests: [{ method: 'GET', url: preview.url }, { method: 'POST', url: new URL(EXECUTE, preview.url).href }],
          query: { subject: id, columns: columnLabels(plan), dates: plan.dates, sort: plan.sort },
          note: 'Syntax checked only. Column names, aggregates and date columns are checked against metadata on a real run.' });
        setExit(Exit.ok); return;
      }
      const session = await openSession(store, key, opts);
      const read = await readJson(session.authorize(build(opts.timeout)(session.state)), 'subjects query metadata', opts.quiet);
      if (read.value === undefined) { setExit(read.exit); return; }
      const query = buildQuery(describeSubject(read.value, id), plan);
      const request = session.authorize(apiRequest(session.state, EXECUTE, query.body, opts.timeout));
      setExit(await deliverResponse(request, 'subjects query', store.directory, opts.quiet, new ColumnFrame(query.columns)));
    });
}
