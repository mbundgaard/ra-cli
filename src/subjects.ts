import { Command } from 'commander';
import { StateStore, activeState, type State } from './state.js';
import { apiRequest, executeRead, openSession, pinCompany, readBody, readJson, type Options, type Session } from './execute.js';
import { readOptions } from './reports.js';
import { ColumnFrame, deliverBytes, deliverResponse } from './responses.js';
import { buildQuery, columnLabels, parseQuery } from './query.js';
import { FILTER_SYNTAX, LOOKUP_KINDS, classify, type FilterClass } from './filters.js';
import { SAVED_LISTS, readCachedList, readCachedMetadata, readCachedNames, writeCachedList, writeCachedMetadata, writeCachedNames, type CachedMetadata } from './metadata.js';
import { namesFor, namesRequest, parseNames, type NameIndex } from './subject-names.js';
import { CliError, Exit, localResult, tableResult } from './output.js';

// iQuery calls these "subjects". RA portal reports are a different API and ID namespace.
const SERVICE = '/query-service/v1';
const METADATA = `${SERVICE}/metadata`, EXECUTE = `${SERVICE}/reports/execute`;

// Owner policy, carried over from the owner's export backend: these columns are never
// queried on any subject or environment. They are left out of the curated output and
// only named in `omitted`. financialWeek is deliberately not on this list.
export const OMITTED_COLUMNS: ReadonlySet<string> = new Set(['financialQuarter', 'financialPeriod', 'financialYear']);

// Subjects that Oracle only answers when one or more locations are named. Nothing in the
// metadata says so; these were found live (a business date alone gave an error, adding a
// location ID worked). Matched by name, case-insensitively. Subjects not listed may have
// the same need; Oracle's error is then delivered unchanged.
const LOCATION_REQUIRED: ReadonlySet<string> = new Set(['guest checks', 'tax guest checks', 'menu item transaction details',
  'discount transaction details', 'service charge transaction details', 'tender/media transaction details']);

// Printed with every `subjects show` and in `subjects query --help`, where an agent decides
// what to query. Each line was confirmed live; keep it short and true for every subject.
export const QUERY_GUIDANCE: readonly string[] = [
  'Select only the columns you need: start with a few and add more as needed.',
  'Plain columns give one row per distinct combination of their values; identical rows are merged, so do not add up a plain number column yourself.',
  'For totals put an aggregate on the number columns (name:sum, name:count, name:avg, name:max, name:min): each row is then one group of the plain columns, and with no plain column you get one grand-total row.',
  'Filters select the underlying records before any aggregate is calculated. All filters must match; there is no OR between filters.',
  'Keep results small: use a narrow range on the business date and add other filters where possible.',
];

export interface SubjectSummary { id: number; name: string; columns: number | null; copyOf?: string }
// What a search matched: Oracle's name, the display name, or both.
export type Matched = 'name' | 'displayName' | 'both';
export interface ColumnMatch { name: string; displayName?: string; matched: Matched }
export interface SubjectMatch { id: number; name: string; displayName?: string; matched?: Matched; columns: ColumnMatch[] }
export interface SubjectColumn {
  name: string; displayName?: string; type: string; filter?: FilterClass; lookup?: string; format?: string;
  aggregatable?: true; aggregates?: string[];
}
export interface SubjectDetail {
  id: number; name: string; displayName?: string; copyOf?: string; requires?: string[]; aggregates: string[];
  columns: SubjectColumn[]; omitted?: string[]; filters: Partial<Record<FilterClass, string>>;
}
interface RawColumn { name: string; type: string; lookup?: string; format?: string; aggregates?: string[]; flagged: boolean }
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
  const { name, type, lookup, format, aggregates, isMeasure } = column as Record<string, unknown>;
  if (!text(name) || !text(type) || !optionalText(lookup) || !optionalText(format)) throw unexpected();
  if (aggregates !== undefined && !texts(aggregates)) throw unexpected();
  if (isMeasure !== undefined && typeof isMeasure !== 'boolean') throw unexpected();
  return { name, type, lookup, format, aggregates, flagged: isMeasure === true };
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

// The filters a query on this subject must include, as "<column> <operator>".
// - Business date: an application rule, so that a result is always bounded in time.
//   The subject's first business-date column in Oracle's order; where a subject has
//   two, a range on the second alone made Oracle fail.
// - Location: only for the subjects listed in LOCATION_REQUIRED.
function requirements(name: string, columns: SubjectColumn[]): string[] {
  const date = columns.find(column => column.filter === 'businessDate');
  const location = LOCATION_REQUIRED.has(name.toLowerCase()) ? columns.find(column => column.filter === 'id' && column.lookup === 'locations') : undefined;
  return [...(date ? [`${date.name} range`] : []), ...(location ? [`${location.name} id`] : [])];
}

// The display name of a subject, when Oracle's builder names it differently.
const subjectDisplayName = (id: number, name: string, names?: NameIndex): string | undefined => {
  const entry = namesFor(names, id, name);
  return entry && entry.displayName !== name ? entry.displayName : undefined;
};

// One subject, reduced to what is needed to build a query: each column's name and type,
// the filter class it accepts, its display format, and whether it can be aggregated.
// Aggregates use the root list's spelling. `aggregatable` means every root aggregate;
// a column offering only some of them lists those in `aggregates` instead. With the
// builder's names, each column also gets its display name where Oracle gives one.
export function describeSubject(metadata: unknown, id: number, names?: NameIndex): SubjectDetail {
  const { aggregates, entries } = parse(metadata);
  const matches = entries.filter(entry => entry.id === id);
  if (matches.length === 0) throw new CliError(Exit.usage, `Subject ${id} is not in the metadata for this company`, 'Run ra subjects list to see the available subject IDs.');
  if (matches.length > 1) throw unexpected();
  const entry = matches[0]!;
  const all = resolveColumns(entries, entry);
  if (!all) throw new CliError(Exit.api, `Subject ${id} has no column list and its copy source cannot be resolved`, 'Run ra subjects list --raw to save the verbatim metadata for inspection.');
  const display = namesFor(names, entry.id, entry.name)?.columns;
  const columns = usable(all).map((column): SubjectColumn => {
    const offered = new Set((column.aggregates ?? []).map(name => name.toLowerCase()));
    const allowed = aggregates.filter(name => offered.has(name.toLowerCase()));
    const { filter, lookup } = classify(column);
    const displayName = display?.get(column.name);
    return {
      name: column.name, ...(displayName === undefined ? {} : { displayName }), type: column.type, ...(filter ? { filter } : {}), ...(lookup ? { lookup } : {}),
      ...(column.format === undefined ? {} : { format: column.format }),
      ...(allowed.length === 0 ? {} : allowed.length === aggregates.length ? { aggregatable: true as const } : { aggregates: allowed }),
    };
  });
  const omitted = all.filter(column => OMITTED_COLUMNS.has(column.name)).map(column => column.name);
  const requires = requirements(entry.name, columns);
  const used = new Set(columns.map(column => column.filter));
  const filters = Object.fromEntries(Object.entries(FILTER_SYNTAX).filter(([name]) => used.has(name as FilterClass)));
  const subjectName = subjectDisplayName(entry.id, entry.name, names);
  return {
    id: entry.id, name: entry.name, ...(subjectName === undefined ? {} : { displayName: subjectName }),
    ...(entry.copies === undefined ? {} : { copyOf: entry.copies }),
    ...(requires.length ? { requires } : {}), aggregates, columns, ...(omitted.length ? { omitted } : {}), filters,
  };
}

function subjectId(value: string): number {
  if (!/^[1-9]\d{0,14}$/.test(value)) throw new CliError(Exit.usage, 'Subject ID must be a positive decimal integer');
  return Number(value);
}

const CACHE_HELP = `Subject metadata (the subjects and their columns) is fetched from Oracle once and then
saved per company for a week, so list, find and show normally need no network. It is
fetched again after a week, after ra auth login, or when you add --refresh. The output
says where it came from: "metadata": { "from": "cache" | "oracle", "fetchedAt": ... }.
The display names that find and show add, and the locations and revenuecenters lookup
lists, are saved the same way; for the names the output says "names": { ... }.`;

const NAMES_HELP = `displayName is Oracle's display name for a subject or column, as Oracle's report
builder shows it, read from Oracle in the language Oracle answers in (English so far).
It is a label, not a description, and some columns have none. A query always uses the
column name, never the display name. When the names cannot be read, find and show
work without them and say so: "names": { "missing": "<reason>" }.`;

// A lookup list is only saved when it is what the filters need: JSON with an items list.
function isLookupList(body: Buffer): boolean {
  try { return Array.isArray((JSON.parse(body.toString('utf8')) as { items?: unknown } | null)?.items); }
  catch { return false; }
}

const WORKFLOW = `How to query a subject:
  1. ra subjects list                 find the subject and its ID
     ra subjects find <text>          or find it by a word in a subject or column name
  2. ra subjects show <id>            see its columns, the filter each column accepts,
                                      and the filters the subject requires
  3. ra subjects lookup <list>        get the IDs for a column whose filter is "id"
  4. ra subjects query <id> ...       run it`;

const QUERY_HELP = `
Columns (--columns), in output order, comma-separated:
  name              the column as it is
  name:aggregate    sum, count, avg, max or min, on columns that show "aggregatable"
  A column may be listed once plain and once per aggregate: chkTtl:sum,chkTtl:count

Filters (--filter "<column> <operator> [value]"), one per --filter, repeatable:
  ra subjects show <id> gives each column's "filter" class and the exact syntax.
  range       business date, quarter hour, business hour   "busDate range 2026-01-01..2026-01-31"
  id          lookup columns, IDs from ra subjects lookup   "locName id 12,15"
  in          text (one value per --filter) and whole numbers   "tndrName in Cash"  "itemNum in 101,102"
  eq ne       text, numbers, date-times                     "majorGroupNum eq 2"
  gt gte lt lte   numbers, dates, date-times                "chkTtl gte 100"
  empty notEmpty  no value                                  "extRef notEmpty"
  Quote the whole filter. Everything after the one space that follows the operator is
  the value, exactly as written: --filter "itemName eq Coffee, large".
  Text is exact and case-sensitive, spaces included: copy the value from a query result.
  Repeating "in" or "id" for the same column adds to that list. A lookup column takes
  only "id"; to filter by its visible number use the neighbouring column (majorGroupNum).
  A column without a "filter" in show cannot be filtered. The filters under "requires"
  in show are mandatory. All filters must match; there is no OR.

Sort (--sort): selected columns, comma-separated: name, name:asc or name:desc.

Result: {"columns":[...],"rows":[[...],...]}. columns repeats --columns; rows are Oracle's
rows unchanged, one array per row in that column order. No rows gives "rows":[].
Results over 16 KiB or 500 lines are saved to a private file and a short receipt is
printed instead; read or filter that file rather than loading all of it.

Guidance:
${QUERY_GUIDANCE.map(line => `  - ${line}`).join('\n')}
  - An error from Oracle is printed unchanged. RESOURCE_FETCH_FAILED usually means a
    required filter is missing or a filter does not fit its column.

Examples:
  Net sales per major group for one day:
    ra subjects query 1 --columns majorGrp,slsNetVatAftDisc:sum --filter "busDate range 2026-01-31" --sort majorGrp
  Tenders for a month, for one revenue centre (ID from ra subjects lookup revenuecenters):
    ra subjects query 16 --columns tndrName,tndrTtl:sum,tndrCnt:sum --filter "busDate range 2026-01-01..2026-01-31" --filter "rvc id 4321"
  Guest checks of 100 or more for one day (this subject requires a location):
    ra subjects query 12 --columns chkNum,opnTime,chkTtl --filter "busDate range 2026-01-31" --filter "locName id 12" --filter "chkTtl gte 100"

The request is checked against the subject's metadata before it is sent. That metadata
is saved for a week; add --refresh to fetch it again. Query results are never saved or
reused, and nothing is retried.
Full guide and more examples: ra docs subjects.
`;

// Which of the two names contain the text, if any.
function matchOf(wanted: string, name: string, displayName: string | undefined): Matched | undefined {
  const byName = name.toLowerCase().includes(wanted), byDisplay = displayName !== undefined && displayName.toLowerCase().includes(wanted);
  return byName && byDisplay ? 'both' : byName ? 'name' : byDisplay ? 'displayName' : undefined;
}
// Subjects whose name or display name, or any of whose usable columns' name or display
// name, contains the text (case-insensitively), ordered by ID, each with its matching
// columns. `matched` says which of the two names contained the text.
export function findSubjects(metadata: unknown, text: string, names?: NameIndex): SubjectMatch[] {
  const wanted = text.toLowerCase();
  const { entries } = parse(metadata);
  return entries.flatMap((entry): SubjectMatch[] => {
    const own = namesFor(names, entry.id, entry.name);
    const columns = usable(resolveColumns(entries, entry) ?? []).flatMap((column): ColumnMatch[] => {
      const displayName = own?.columns.get(column.name), matched = matchOf(wanted, column.name, displayName);
      return matched ? [{ name: column.name, ...(displayName === undefined ? {} : { displayName }), matched }] : [];
    });
    const displayName = subjectDisplayName(entry.id, entry.name, names), matched = matchOf(wanted, entry.name, displayName);
    if (!matched && columns.length === 0) return [];
    return [{ id: entry.id, name: entry.name, ...(displayName === undefined ? {} : { displayName }), ...(matched ? { matched } : {}), columns }];
  }).sort((a, b) => a.id - b.id);
}

type MetadataOptions = Options & { refresh?: boolean };
interface Source { from: 'cache' | 'oracle'; fetchedAt: string }
interface Loaded { exit: number; value?: unknown; source?: Source; session?: Session }
const metadataRequest = (timeout?: number) => (state: State) => apiRequest(state, METADATA, undefined, timeout);

// The subject metadata for the pinned company: from the week-long cache when it is
// fresh, otherwise from Oracle, saving what Oracle returned for the next command.
// Only metadata this CLI can read is saved. A cache that cannot be written is reported
// and otherwise ignored: the command already has what it needs.
async function loadMetadata(store: StateStore, operation: string, key: string, cached: CachedMetadata | undefined, opts: MetadataOptions): Promise<Loaded> {
  if (cached) {
    if (!opts.quiet) process.stderr.write(`[ra ${operation}] subject metadata from cache, fetched ${cached.fetchedAt}; --refresh fetches it again\n`);
    return { exit: Exit.ok, value: cached.metadata, source: { from: 'cache', fetchedAt: cached.fetchedAt } };
  }
  const session = await openSession(store, key, opts);
  const read = await readJson(session.authorize(metadataRequest(opts.timeout)(session.state)), operation, opts.quiet);
  if (read.value === undefined) return { exit: read.exit, session };
  summarizeSubjects(read.value);
  let fetchedAt = new Date().toISOString();
  try { fetchedAt = await writeCachedMetadata(store.directory, key, read.value); }
  catch { if (!opts.quiet) process.stderr.write(`[ra ${operation}] could not save the subject metadata cache; continuing without it\n`); }
  return { exit: Exit.ok, value: read.value, source: { from: 'oracle', fetchedAt }, session };
}
// The display names for show and find: from the week-long cache when it is fresh,
// otherwise from Oracle. They are extra: whatever goes wrong, the command goes on
// without them, says so on stderr and in its output, and leaves nothing saved.
type NamesSource = Source | { missing: string };
interface LoadedNames { index?: NameIndex; source: NamesSource }
async function loadNames(store: StateStore, operation: string, key: string, loaded: Loaded, opts: MetadataOptions): Promise<LoadedNames> {
  const missing = (reason: string): LoadedNames => {
    if (!opts.quiet) process.stderr.write(`[ra ${operation}] display names missing: ${reason}; shown without them\n`);
    return { source: { missing: reason } };
  };
  const cached = opts.refresh ? undefined : await readCachedNames(store.directory, key);
  if (cached) {
    try {
      const index = parseNames(cached.names);
      if (!opts.quiet) process.stderr.write(`[ra ${operation}] display names from cache, fetched ${cached.fetchedAt}; --refresh fetches them again\n`);
      return { index, source: { from: 'cache', fetchedAt: cached.fetchedAt } };
    } catch { /* A saved copy this version cannot read is fetched again. */ }
  }
  let value: unknown;
  try {
    const session = loaded.session ?? await openSession(store, key, opts);
    const read = await readJson(session.authorize(namesRequest(session.state, opts.timeout)), `${operation} names`, opts.quiet, false);
    if (read.value === undefined) return missing(`Oracle answered HTTP ${read.status}`);
    value = read.value;
  } catch (error) {
    return missing(error instanceof Error ? error.message.replace(/[.;]\s.*$/s, '') : 'the request failed');
  }
  let index: NameIndex;
  try { index = parseNames(value); }
  catch (error) { return missing((error as Error).message); }
  let fetchedAt = new Date().toISOString();
  try { fetchedAt = await writeCachedNames(store.directory, key, value); }
  catch { if (!opts.quiet) process.stderr.write(`[ra ${operation}] could not save the display names; continuing without the saved copy\n`); }
  return { index, source: { from: 'oracle', fetchedAt } };
}
// Shared start of list, show and find: pin the company, look for a fresh cache, and
// answer a dry run without touching the network. For show and find, the dry run also
// says how the display names would be read; the commands read them with loadNames.
async function prepareMetadata(store: StateStore, operation: string, opts: MetadataOptions, withNames = false): Promise<{ key: string; loaded?: Loaded }> {
  const { key, preview } = await pinCompany(store, metadataRequest(opts.timeout));
  const cached = opts.refresh ? undefined : await readCachedMetadata(store.directory, key);
  if (opts.dryRun) {
    const requests = cached ? [] : [{ method: preview.method, url: preview.url }];
    let names: unknown;
    if (withNames) {
      const saved = opts.refresh ? undefined : await readCachedNames(store.directory, key);
      if (saved) names = { from: 'cache', fetchedAt: saved.fetchedAt };
      else {
        names = 'would be fetched from Oracle';
        try { const request = namesRequest(activeState(await store.loadCompanies()), opts.timeout); requests.push({ method: request.method, url: request.url }); }
        catch (error) { names = { missing: (error as Error).message }; }
      }
    }
    localResult(operation, { dryRun: true, company: key, networkSent: false,
      metadata: cached ? { from: 'cache', fetchedAt: cached.fetchedAt } : 'would be fetched from Oracle',
      ...(withNames ? { names } : {}), requests });
    return { key };
  }
  return { key, loaded: await loadMetadata(store, operation, key, cached, opts) };
}
const cacheOptions = (command: Command): Command => readOptions(command).option('--refresh', 'Fetch from Oracle again instead of using the saved copy');

export function registerSubjects(root: Command, store: StateStore, setExit: (code: number) => void): void {
  const subjects = root.command('subjects').description('iQuery subjects: data sets queried by column, with filters and aggregates');
  subjects.addHelpText('after', `
${WORKFLOW}

list, find and show print a curated view of Oracle's subject metadata, not Oracle's bytes
(list --raw gives the metadata verbatim). show prints one line per column:
  displayName   Oracle's display name for the column, where Oracle gives one
  filter        the filter class the column accepts; the "filters" section of the same
                output gives the syntax for each class. No "filter" means not filterable.
  lookup        for filter "id": the list to get IDs from with ra subjects lookup
  format        Oracle's display hint, such as hour-min-sec
  aggregatable  every name in the subject's aggregates list may be applied
  aggregates    only these may be applied (shown instead of aggregatable)
show also prints "requires" (filters every query on the subject must include) and
"guidance". Columns financialQuarter, financialPeriod and financialYear are never
queried; show names them under "omitted".

${NAMES_HELP}

${CACHE_HELP}

Seeing a subject does not prove the account may query it. Subject IDs are not RA report IDs.
The essentials for a query, with examples: ra subjects query --help.
`);
  cacheOptions(subjects.command('list').description('[read-only][network] List available subjects'))
    .option('--raw', 'Fetch Oracle\'s complete metadata and deliver it verbatim instead of the curated list; never uses the saved copy')
    .action(async (opts: MetadataOptions & { raw?: boolean }) => {
      if (opts.raw) { setExit(await executeRead(store, 'subjects list', metadataRequest(opts.timeout), opts)); return; }
      const { key, loaded } = await prepareMetadata(store, 'subjects list', opts);
      if (!loaded) { setExit(Exit.ok); return; }
      if (loaded.value === undefined) { setExit(loaded.exit); return; }
      const items = summarizeSubjects(loaded.value);
      tableResult('subjects list', { company: key, metadata: loaded.source, count: items.length, subjects: items });
      setExit(Exit.ok);
    });
  cacheOptions(subjects.command('find <text>').description('[read-only][network] Find subjects by a word in a subject or column name or display name'))
    .addHelpText('after', `
Example: ra subjects find tip
Lists every subject whose name or display name, or one of whose columns' name or display
name, contains the text, with the matching columns. Upper and lower case are treated
alike. "matched" says which name contained the text: "name", "displayName" or "both";
a subject listed only for its columns has no "matched". Column names are Oracle's
abbreviations (try tip, disc, tndr); display names are words (try discount, tender).
Then run ra subjects show <id> on a subject to see what its columns accept.

${NAMES_HELP}

${CACHE_HELP}
`)
    .action(async (text: string, opts: MetadataOptions) => {
      const wanted = text.trim();
      if (!wanted || /[\u0000-\u001f\u007f]/.test(wanted)) throw new CliError(Exit.usage, 'Give the text to look for, such as: ra subjects find tip');
      const { key, loaded } = await prepareMetadata(store, 'subjects find', opts, true);
      if (!loaded) { setExit(Exit.ok); return; }
      if (loaded.value === undefined) { setExit(loaded.exit); return; }
      findSubjects(loaded.value, wanted); // Unreadable metadata stops here, before the names are read.
      const names = await loadNames(store, 'subjects find', key, loaded, opts);
      const matches = findSubjects(loaded.value, wanted, names.index);
      tableResult('subjects find', { company: key, metadata: loaded.source, names: names.source, text: wanted, count: matches.length, subjects: matches });
      setExit(Exit.ok);
    });
  cacheOptions(subjects.command('show <id>').description('[read-only][network] Show one subject\'s columns, their filters and what a query needs'))
    .action(async (value: string, opts: MetadataOptions) => {
      const id = subjectId(value);
      const { key, loaded } = await prepareMetadata(store, 'subjects show', opts, true);
      if (!loaded) { setExit(Exit.ok); return; }
      if (loaded.value === undefined) { setExit(loaded.exit); return; }
      describeSubject(loaded.value, id); // An unknown ID stops here, before the names are read.
      const names = await loadNames(store, 'subjects show', key, loaded, opts);
      tableResult('subjects show', { company: key, metadata: loaded.source, names: names.source, subject: describeSubject(loaded.value, id, names.index), guidance: QUERY_GUIDANCE });
      setExit(Exit.ok);
    });
  cacheOptions(subjects.command('lookup <list>').description('[read-only][network] List the IDs and names that an "id" filter takes'))
    .addHelpText('after', `
Lists: ${LOOKUP_KINDS.join(', ')}.
ra subjects show <id> names the list for each column whose filter is "id".
Oracle's response is delivered unchanged: {"items":[{"id":...,"name":"..."}],"count":...}.
Use the id values in --filter "<column> id <id>[,<id>...]". The IDs are not the numbers
shown in a subject's own columns (a major group's ID is not its majorGroupNum).
Long lists are saved to a private file and a short receipt is printed instead.

${SAVED_LISTS.join(' and ')} are fetched from Oracle once and then saved per company for
a week, like the subject metadata. They are fetched again after a week, after
ra auth login, or with --refresh. A line on stderr says when the saved copy was used.
Use --refresh when a location or revenue centre you expect is missing.
The other lists are fetched from Oracle every time.
`)
    .action(async (list: string, opts: MetadataOptions) => {
      if (!LOOKUP_KINDS.includes(list)) throw new CliError(Exit.usage, `Unknown lookup list; use one of: ${LOOKUP_KINDS.join(', ')}`);
      const build = (state: State) => apiRequest(state, `${SERVICE}/${list}`, undefined, opts.timeout);
      if (!SAVED_LISTS.includes(list)) { setExit(await executeRead(store, 'subjects lookup', build, opts)); return; }
      const { key, preview } = await pinCompany(store, build);
      const cached = opts.refresh ? undefined : await readCachedList(store.directory, key, list);
      if (opts.dryRun) {
        localResult('subjects lookup', { dryRun: true, company: key, networkSent: false,
          ...(cached ? { list: { from: 'cache', fetchedAt: cached.fetchedAt } } : { method: preview.method, url: preview.url, bodyBytes: 0 }) });
        setExit(Exit.ok); return;
      }
      if (cached) {
        if (!opts.quiet) process.stderr.write(`[ra subjects lookup] ${list} from cache, fetched ${cached.fetchedAt}; --refresh fetches it again\n`);
        await deliverBytes(cached.body, 'subjects lookup', store.directory, { source: 'cache', fetchedAt: cached.fetchedAt });
        setExit(Exit.ok); return;
      }
      const session = await openSession(store, key, opts);
      const read = await readBody(session.authorize(build(session.state)), 'subjects lookup', opts.quiet);
      if (read.body === undefined) { setExit(read.exit); return; }
      if (isLookupList(read.body)) {
        try { await writeCachedList(store.directory, key, list, read.body); }
        catch { if (!opts.quiet) process.stderr.write('[ra subjects lookup] could not save the list for reuse; continuing without it\n'); }
      }
      await deliverBytes(read.body, 'subjects lookup', store.directory, { source: 'oracle', httpStatus: read.status });
      setExit(Exit.ok);
    });
  cacheOptions(subjects.command('query <id>').description('[read-only][network] Query one subject: columns, aggregates, filters and sort'))
    .requiredOption('--columns <list>', 'Columns in output order, comma-separated: name or name:aggregate')
    .option('--filter <filter>', '"<column> <operator> [value]"; repeatable, all filters must match', (value: string, earlier: string[]) => [...earlier, value], [] as string[])
    .option('--sort <list>', 'Selected columns to sort by, comma-separated: name, name:asc or name:desc')
    .addHelpText('after', QUERY_HELP)
    .action(async (value: string, opts: MetadataOptions & { columns: string; filter: string[]; sort?: string }) => {
      const id = subjectId(value), plan = parseQuery(opts);
      const { key, preview } = await pinCompany(store, metadataRequest(opts.timeout));
      const cached = opts.refresh ? undefined : await readCachedMetadata(store.directory, key);
      const execute = { method: 'POST', url: new URL(EXECUTE, preview.url).href };
      if (opts.dryRun) {
        // With saved metadata the whole request can be checked offline, not just its syntax.
        const columns = cached ? buildQuery(describeSubject(cached.metadata, id), plan).columns : columnLabels(plan);
        localResult('subjects query', { dryRun: true, company: key, networkSent: false,
          ...(cached ? { metadata: { from: 'cache', fetchedAt: cached.fetchedAt }, requests: [execute] } : { metadata: 'would be fetched from Oracle', requests: [{ method: 'GET', url: preview.url }, execute] }),
          query: { subject: id, columns, filters: plan.filters, sort: plan.sort },
          note: cached ? 'Checked against the saved subject metadata: column names, aggregates, filters and required filters.'
            : 'Syntax checked only. Column names, aggregates, filters and required filters are checked against metadata on a real run.' });
        setExit(Exit.ok); return;
      }
      const loaded = await loadMetadata(store, 'subjects query metadata', key, cached, opts);
      if (loaded.value === undefined) { setExit(loaded.exit); return; }
      const query = buildQuery(describeSubject(loaded.value, id), plan);
      const session = loaded.session ?? await openSession(store, key, opts);
      const request = session.authorize(apiRequest(session.state, EXECUTE, query.body, opts.timeout));
      const exit = await deliverResponse(request, 'subjects query', store.directory, opts.quiet, new ColumnFrame(query.columns));
      if (exit === Exit.api && !opts.quiet) {
        process.stderr.write(`[ra subjects query] Oracle did not run the query; its answer is printed unchanged. Check the filters against ra subjects show ${id}: a required filter may be missing, or a filter may not fit its column.${loaded.source?.from === 'cache' ? ' The subject metadata came from the saved copy; add --refresh if the subject may have changed.' : ''}\n`);
      }
      setExit(exit);
    });
}
