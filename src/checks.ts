import { Command } from 'commander';
import { StateStore, type State } from './state.js';
import { apiRequest, openSession, pinCompany, readJson, type Options, type Session } from './execute.js';
import { readOptions } from './reports.js';
import { LISTS, LIST_NAMES, NO_CHECKS, checkDates, id, parseAmount, parseCard, parseDates, parseList, parseLocations, parseNumber, parseOpened, parseText, readSearch, searchBody,
  type Choice, type Comparison, type ListName, type SearchInput } from './check-search.js';
import { CliError, Exit, localResult, tableResult } from './output.js';

// Guest checks: find a check from what is known about it. A troubleshooting tool. Unlike
// reports, what Oracle answers about a check is data for the agent and is printed. Every
// criterion is one of the portal's search form; see docs/CHECKS-NOTES.md.

// The part of the result screen that runs the search. Fixed in Oracle's page code, and the
// same in the definition (GET checkSearch) of every company seen.
const SEARCH_PART = '11130';

function prefix(state: State): string {
  if (!state.auth.orgName || !/^[A-Za-z0-9_-]+$/.test(state.auth.orgName)) throw new CliError(Exit.usage, 'Enterprise shortname must contain only letters, numbers, underscores or hyphens');
  return `/${state.auth.orgName}/reports/v1/checkSearch`;
}
const request = (state: State, path: string, opts: Options, body?: string) => apiRequest(state, `${prefix(state)}/${path}`, body, opts.timeout);

// Oracle answered with an error, which has been printed unchanged.
class Stop extends Error { constructor(readonly exit: number) { super('stopped'); } }
async function read(session: Session, path: string, what: string, opts: Options, body?: string): Promise<unknown> {
  const answer = await readJson(session.authorize(request(session.state, path, opts, body)), `checks ${what}`, opts.quiet);
  if (answer.value === undefined) {
    process.stderr.write(`[ra checks] Oracle did not deliver ${what}; its answer is printed unchanged.\n`);
    throw new Stop(answer.exit);
  }
  return answer.value;
}
const locationsOf = async (session: Session, opts: Options) => parseLocations(await read(session, 'locations', 'the list of locations', opts));
function findLocation(locations: Choice[], wanted: string): Choice {
  const found = locations.find(location => location.id === wanted);
  if (!found) throw new CliError(Exit.usage, `Location ${wanted} is not one this login can search`, 'Run ra checks options to list the locations and their IDs.');
  return found;
}
const listOf = async (session: Session, location: string, list: ListName, opts: Options) =>
  parseList(await read(session, `${location}/${LISTS[list].path}`, `the list of ${LISTS[list].title}`, opts), list);
const run = async (setExit: (code: number) => void, work: () => Promise<void>): Promise<void> => {
  try { await work(); }
  catch (error) { if (error instanceof Stop) { setExit(error.exit); return; } throw error; }
};

const HELP = `
Find a guest check from what is known about it, for troubleshooting. A search covers one
location and at most eight business dates. Every criterion given must match.

  1. ra checks options                         the locations, with IDs
     ra checks options --location <id>         that location's tender types, revenue centres,
                                               menu items, order types, order channels and
                                               discounts, with IDs
  2. ra checks find --location <id> --date <yyyy-MM-dd>[..<yyyy-MM-dd>] [criteria]

The found checks are printed with their number, opened time, total, item count, check
employee, and the business date, location ID and guest check ID that identify each one.
`;

type Raw = Options & Record<string, string | undefined>;
// The criteria options of find, each one of the portal's form.
const CRITERIA: [string, string][] = [
  ['--opened <from>..<to>', 'Checks opened in this window, location time: yyyy-MM-dd HH:mm..yyyy-MM-dd HH:mm (instead of --date)'],
  ['--number <n>', 'Check number equal to n'],
  ['--number-below <n>', 'Check number below n'],
  ['--number-above <n>', 'Check number above n'],
  ['--total <amount>', 'Check total equal to the amount'],
  ['--total-below <amount>', 'Check total below the amount'],
  ['--total-above <amount>', 'Check total above the amount'],
  ['--employee-first-name <text>', 'Check employee first name, whole name; case is ignored'],
  ['--employee-last-name <text>', 'Check employee last name, whole name; case is ignored'],
  ...LIST_NAMES.map((list): [string, string] => [`${LISTS[list].option} <id>`, `A ${LISTS[list].title.replace(/s$/, '')} ID from ra checks options --location`]),
  ['--reference <text>', 'Check reference'],
  ['--table <text>', 'Table reference equal to the text'],
  ['--table-contains <text>', 'Table reference containing the text'],
  ['--card-last4 <digits>', 'Last four digits of the card used'],
];
const camel = (flag: string): string => flag.replace(/^--/, '').split(' ')[0]!.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());

function onlyOne(raw: Raw, flags: string[]): [string, string] | undefined {
  const given = flags.filter(flag => raw[camel(flag)] !== undefined);
  if (given.length > 1) throw new CliError(Exit.usage, `Give only one of ${given.join(', ')}`);
  return given.length ? [given[0]!, raw[camel(given[0]!)]!] : undefined;
}
/** The command line, checked offline. */
export function readInput(raw: Raw): SearchInput {
  if (raw.location === undefined) throw new CliError(Exit.usage, 'Give --location <id>', 'Run ra checks options to list the locations.');
  if ((raw.date === undefined) === (raw.opened === undefined)) throw new CliError(Exit.usage, 'Give either --date or --opened');
  const comparison = (flag: string): Comparison => flag.endsWith('-below') ? '<' : flag.endsWith('-above') ? '>' : '=';
  const number = onlyOne(raw, ['--number', '--number-below', '--number-above']);
  const total = onlyOne(raw, ['--total', '--total-below', '--total-above']);
  const table = onlyOne(raw, ['--table', '--table-contains']);
  const ids: SearchInput['ids'] = {};
  for (const list of LIST_NAMES) { const value = raw[camel(LISTS[list].option)]; if (value !== undefined) ids[list] = id(value, LISTS[list].option); }
  return {
    location: id(raw.location, '--location'),
    ...(raw.date !== undefined ? { dates: parseDates(raw.date) } : {}),
    ...(raw.opened !== undefined ? { opened: parseOpened(raw.opened) } : {}),
    ...(number ? { number: parseNumber(number[1], comparison(number[0]), number[0]) } : {}),
    ...(total ? { total: parseAmount(total[1], comparison(total[0]), total[0]) } : {}),
    ...(raw.employeeFirstName !== undefined ? { firstName: parseText(raw.employeeFirstName, '--employee-first-name', 40, true) } : {}),
    ...(raw.employeeLastName !== undefined ? { lastName: parseText(raw.employeeLastName, '--employee-last-name', 40, true) } : {}),
    ids,
    ...(raw.reference !== undefined ? { reference: parseText(raw.reference, '--reference', 40, false) } : {}),
    ...(table ? { table: { op: table[0] === '--table' ? '=' as const : '%' as const, value: parseText(table[1], table[0], 128, false) } } : {}),
    ...(raw.cardLast4 !== undefined ? { cardLast4: parseCard(raw.cardLast4) } : {}),
  };
}

export function registerChecks(root: Command, store: StateStore, setExit: (code: number) => void): void {
  const checks = root.command('checks').description('Find guest checks, for troubleshooting');
  checks.addHelpText('after', HELP);

  readOptions(checks.command('options').description('[read-only][network] The locations that can be searched, or one location\'s lists of choices'))
    .option('--location <id>', 'List the choices of this location')
    .option('--list <name>', `Only this list: ${LIST_NAMES.join(', ')}`)
    .option('--name <text>', 'Only choices whose name contains the text; case is ignored')
    .addHelpText('after', '\nWithout --location: the locations, and the earliest business date that can be searched.\nWith it: that location\'s lists, each choice with its ID. Use the IDs with ra checks find.\nNames are not unique; a list can hold disabled copies of a name.\n')
    .action((opts: Options & { location?: string; list?: string; name?: string }) => run(setExit, async () => {
      const location = opts.location === undefined ? undefined : id(opts.location, '--location');
      if (opts.list !== undefined && !(LIST_NAMES as string[]).includes(opts.list)) throw new CliError(Exit.usage, `--list takes one of: ${LIST_NAMES.join(', ')}`);
      if (opts.list !== undefined && location === undefined) throw new CliError(Exit.usage, '--list needs --location');
      const wanted = opts.name?.trim().toLowerCase();
      if (opts.name !== undefined && !wanted) throw new CliError(Exit.usage, '--name needs a text');
      const lists = (opts.list ? [opts.list] : location ? LIST_NAMES : []) as ListName[];
      const { key, preview } = await pinCompany(store, state => request(state, 'locations', opts));
      if (opts.dryRun) {
        localResult('checks options', { dryRun: true, company: key, networkSent: false,
          requests: [{ method: preview.method, url: preview.url }, ...lists.map(list => ({ method: 'GET', url: preview.url.replace(/locations$/, `${location}/${LISTS[list].path}`) }))] });
        setExit(Exit.ok); return;
      }
      const session = await openSession(store, key, opts);
      const { locations, monthsBack } = await locationsOf(session, opts);
      const match = (choice: Choice) => wanted === undefined || choice.name.toLowerCase().includes(wanted);
      if (location === undefined) {
        const shown = locations.filter(match);
        tableResult('checks options', { company: key, monthsBack, count: shown.length, locations: shown });
        setExit(Exit.ok); return;
      }
      const found = findLocation(locations, location), result: Record<string, unknown> = {};
      for (const list of lists) { const items = (await listOf(session, location, list, opts)).filter(match); result[list] = { count: items.length, items }; }
      tableResult('checks options', { company: key, location: found, monthsBack, ...result });
      setExit(Exit.ok);
    }));

  const find = readOptions(checks.command('find').description('[read-only][network] Find guest checks in one location by Oracle\'s search criteria'))
    .option('--location <id>', 'The location: an ID from ra checks options (required)')
    .option('--date <date>', 'Business date yyyy-MM-dd, or a range yyyy-MM-dd..yyyy-MM-dd of at most eight days');
  for (const [flag, description] of CRITERIA) find.option(flag, description);
  find.addHelpText('after', `
Example: ra checks find --location <id> --date 2026-01-31 --total-above 100
Give --date or --opened. Below and above are strict. Names match whole, ignoring case.
IDs are checked against the location's lists before the search is sent. No check found
is not an error: count is 0. The guide is ra docs checks.
`);
  find.action((raw: Raw) => run(setExit, async () => {
    const input = readInput(raw);
    const body = searchBody(input);
    const lists = LIST_NAMES.filter(list => input.ids[list] !== undefined);
    const { key, preview } = await pinCompany(store, state => request(state, SEARCH_PART, raw, JSON.stringify(body)));
    if (raw.dryRun) {
      const at = (path: string) => preview.url.replace(new RegExp(`${SEARCH_PART}$`), path);
      localResult('checks find', { dryRun: true, company: key, networkSent: false, body,
        requests: [{ method: 'GET', url: at('locations') }, ...lists.map(list => ({ method: 'GET', url: at(`${input.location}/${LISTS[list].path}`) })), { method: preview.method, url: preview.url }] });
      setExit(Exit.ok); return;
    }
    const session = await openSession(store, key, raw);
    const { locations, monthsBack } = await locationsOf(session, raw);
    const location = findLocation(locations, input.location);
    checkDates(input, monthsBack);
    const chosen: Record<string, Choice> = {};
    for (const list of lists) {
      const choice = (await listOf(session, input.location, list, raw)).find(item => item.id === input.ids[list]);
      if (!choice) throw new CliError(Exit.usage, `${LISTS[list].option} ${input.ids[list]} is not in this location's ${LISTS[list].title}; Oracle would find nothing`, `Run ra checks options --location ${input.location} --list ${list}.`);
      chosen[list] = choice;
    }
    const result = readSearch(await read(session, SEARCH_PART, 'the search', raw, JSON.stringify(body)));
    const searched = { location, ...chosen };
    if ('message' in result) {
      if (result.code !== NO_CHECKS) { process.stderr.write(`[ra checks find] Oracle answered with message ${result.code}: ${result.message}\n`); setExit(Exit.api); return; }
      tableResult('checks find', { company: key, searched, count: 0, checks: [] });
    } else tableResult('checks find', { company: key, searched, count: result.checks.length, checks: result.checks });
    setExit(Exit.ok);
  }));
}
