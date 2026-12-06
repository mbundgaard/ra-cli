import { CliError, Exit } from './output.js';
import { businessDate } from './report-params.js';

// The guest check search of the RA portal: what it takes, the request body, and what it
// answers. Every criterion is one of Oracle's search form, sent as the form sends it; see
// docs/CHECKS-NOTES.md for each one and what it did live. Pure functions: no network.

export interface Choice { id: string; name: string }
type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The six lists a location has, with Oracle's path, the key of its answer, and the field of the search body. */
export const LISTS = {
  'tender-types': { path: 'tendertypes', key: 'tenderTypeSelection', field: 'tenderTypeId', option: '--tender-type', title: 'tender types' },
  'revenue-centers': { path: 'revenuecenters', key: 'rvcNameSelection', field: 'rvcId', option: '--revenue-center', title: 'revenue centres' },
  'menu-items': { path: 'menuitems', key: 'miNameSelection', field: 'miId', option: '--menu-item', title: 'menu items' },
  'order-types': { path: 'ordertypes', key: 'orderTypeNameSelection', field: 'ordertypeId', option: '--order-type', title: 'order types' },
  'order-channels': { path: 'orderchannels', key: 'orderChannelNameSelection', field: 'orderchannelId', option: '--order-channel', title: 'order channels' },
  discounts: { path: 'discounts', key: 'discountNameSelection', field: 'discountId', option: '--discount', title: 'discounts' },
} as const;
export type ListName = keyof typeof LISTS;
export const LIST_NAMES = Object.keys(LISTS) as ListName[];

// Oracle answers a list as an object of ID to name. IDs are kept as text, exactly.
function choices(value: unknown, key: string, what: string): Choice[] {
  const map = isObject(value) ? value[key] : undefined;
  if (!isObject(map)) throw new CliError(Exit.api, `Oracle's list of ${what} has an unexpected form`);
  const items = Object.entries(map).filter(([id, name]) => /^-?\d{1,30}$/.test(id) && typeof name === 'string').map(([id, name]) => ({ id, name: name as string }));
  return items.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
/** `GET checkSearch/locations`: the locations and how many months back a search may go. */
export function parseLocations(value: unknown): { locations: Choice[]; monthsBack: number } {
  const locations = choices(value, 'locationSelection', 'locations');
  const limit = isObject(value) ? value.calendarLimit : undefined;
  // The page reads zero as 240 months.
  const monthsBack = typeof limit === 'number' && Number.isInteger(limit) && limit > 0 ? limit : 240;
  return { locations, monthsBack };
}
export function parseList(value: unknown, list: ListName): Choice[] { return choices(value, LISTS[list].key, LISTS[list].title); }

// ---- What the caller asks for ------------------------------------------------------------

export type Comparison = '<' | '=' | '>';
export interface SearchInput {
  location: string;
  dates?: { from: string; to: string };
  opened?: { from: string; to: string };
  number?: { op: Comparison; value: string };
  total?: { op: Comparison; value: string };
  firstName?: string;
  lastName?: string;
  ids: Partial<Record<ListName, string>>;
  reference?: string;
  table?: { op: '%' | '='; value: string };
  cardLast4?: string;
}

export const id = (value: string, option: string): string => {
  if (!/^\d{1,30}$/.test(value)) throw new CliError(Exit.usage, `${option} takes one ID: digits only, as listed by ra checks options`);
  return value;
};
/** `2026-01-31` or `2026-01-01..2026-01-07`, both days included. */
export function parseDates(value: string): { from: string; to: string } {
  const [from, to, extra] = value.trim().split('..');
  if (from === undefined || extra !== undefined) throw new CliError(Exit.usage, `${JSON.stringify(value)} is not a date or a range; write yyyy-MM-dd or yyyy-MM-dd..yyyy-MM-dd`);
  const start = businessDate(from.trim()), end = to === undefined ? start : businessDate(to.trim());
  if (end < start) throw new CliError(Exit.usage, `The range ${value.trim()} ends before it starts`);
  return { from: start, to: end };
}
/** `yyyy-MM-dd HH:mm[:ss]..yyyy-MM-dd HH:mm[:ss]`, the location's local time. */
export function parseOpened(value: string): { from: string; to: string } {
  const [from, to, extra] = value.trim().split('..');
  if (from === undefined || to === undefined || extra !== undefined) throw new CliError(Exit.usage, `--opened takes a window: yyyy-MM-dd HH:mm..yyyy-MM-dd HH:mm`);
  const stamp = (text: string): string => {
    const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
    if (!match) throw new CliError(Exit.usage, `${JSON.stringify(text.trim())} is not a date and time; write yyyy-MM-dd HH:mm or yyyy-MM-dd HH:mm:ss`);
    const [, day, hour, minute, second = '00'] = match;
    businessDate(day!);
    if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) throw new CliError(Exit.usage, `${JSON.stringify(text.trim())} is not a time of day`);
    return `${day} ${hour}:${minute}:${second}`;
  };
  const start = stamp(from), end = stamp(to);
  if (end <= start) throw new CliError(Exit.usage, `The window ${value.trim()} ends before it starts`);
  return { from: start, to: end };
}
/** `4021`: equal; with below or above, strictly below or above. */
export function parseNumber(value: string, op: Comparison, option: string): { op: Comparison; value: string } {
  if (!/^\d{1,19}$/.test(value.trim())) throw new CliError(Exit.usage, `${option} takes a check number: digits only`);
  return { op, value: value.trim() };
}
export function parseAmount(value: string, op: Comparison, option: string): { op: Comparison; value: string } {
  if (!/^\d{1,15}(\.\d{1,4})?$/.test(value.trim())) throw new CliError(Exit.usage, `${option} takes an amount such as 12.50: digits, and a period before the decimals`);
  return { op, value: value.trim() };
}
// Text reaches Oracle's search as typed (names with an apostrophe doubled, as the page
// does). Characters that could change the meaning of a database query or a pattern are
// refused rather than tried: see docs/CHECKS-NOTES.md. In the two name options `%` is
// Oracle's documented wildcard and is allowed; seen live to match any run of letters at
// the start, the end or in the middle of a name.
const REFUSED = /[\u0000-\u001f\u007f"_;\\]/;
/** `name`: an employee name, where an apostrophe and the wildcard `%` are allowed. */
export function parseText(value: string, option: string, max: number, name: boolean): string {
  const text = value.trim();
  if (!text) throw new CliError(Exit.usage, `${option} needs a value`);
  if (text.length > max) throw new CliError(Exit.usage, `${option} takes at most ${max} characters, as the portal's form does`);
  if (REFUSED.test(text) || (!name && /['%]/.test(text)))
    throw new CliError(Exit.usage, name ? `${option} may not contain quotes, _, ;, backslashes or control characters; % is the wildcard`
      : `${option} may not contain apostrophes, quotes, %, _, ;, backslashes or control characters`);
  return text;
}
export function parseCard(value: string): string {
  if (!/^\d{4}$/.test(value.trim())) throw new CliError(Exit.usage, '--card-last4 takes the last four digits of the card number');
  return value.trim();
}

const DAY = 86_400_000;
const isoDay = (time: number): string => new Date(time).toISOString().slice(0, 10);
const localToday = (now: Date): string => isoDay(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
const addDays = (day: string, count: number): string => isoDay(Date.parse(`${day}T00:00:00Z`) + count * DAY);
function monthsBefore(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return isoDay(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(date, last)));
}
/**
 * The date rules of the portal's form, applied although Oracle does not enforce the
 * first: the end at most seven days after the start, nothing after today (a window of
 * opened times may run to the start of tomorrow), nothing older than Oracle's limit.
 */
export function checkDates(input: SearchInput, monthsBack: number, now = new Date()): void {
  const today = localToday(now), earliest = monthsBefore(today, monthsBack);
  if (input.dates) {
    const { from, to } = input.dates;
    if (to > addDays(from, 7)) throw new CliError(Exit.usage, 'A search covers at most 8 business dates: the end may be at most seven days after the start, as in the portal');
    if (to > today) throw new CliError(Exit.usage, `Business dates after today (${today}) cannot be searched`);
    if (from < earliest) throw new CliError(Exit.usage, `Checks are kept for ${monthsBack} months here; the earliest business date is ${earliest}`);
  }
  if (input.opened) {
    const { from, to } = input.opened;
    if (to > `${addDays(from.slice(0, 10), 7)}${from.slice(10)}`) throw new CliError(Exit.usage, 'A window of opened times covers at most seven days, as in the portal');
    if (to > `${addDays(today, 1)} 00:00:00`) throw new CliError(Exit.usage, `Opened times after today (${today}) cannot be searched`);
    if (from.slice(0, 10) < earliest) throw new CliError(Exit.usage, `Checks are kept for ${monthsBack} months here; the earliest date is ${earliest}`);
  }
}

/** The body of `POST checkSearch/{part}`, built field by field as the portal's form builds it. */
export function searchBody(input: SearchInput): Record<string, string> {
  if (!input.dates === !input.opened) throw new CliError(Exit.usage, 'Give either --date or --opened');
  const body: Record<string, string> = { searchLocationId: input.location };
  if (input.dates) { body.startBusinessDate = input.dates.from; body.endBusinessDate = input.dates.to; }
  if (input.opened) { body.startBusinessDateTime = input.opened.from; body.endBusinessDateTime = input.opened.to; }
  if (input.firstName !== undefined) body.empFirstName = input.firstName.replace(/'/g, "''");
  if (input.lastName !== undefined) body.empLastName = input.lastName.replace(/'/g, "''");
  if (input.total) { body.checkTotalOperator = input.total.op; body.checkTotal = input.total.value; }
  if (input.number) { body.checkNumberOperator = input.number.op; body.checkNumber = input.number.value; }
  for (const list of LIST_NAMES) { const chosen = input.ids[list]; if (chosen !== undefined) body[LISTS[list].field] = chosen; }
  if (input.reference !== undefined) body.checkReference = input.reference;
  if (input.table) { body.tableReferenceOperator = input.table.op; body.tableReference = input.table.value; }
  if (input.cardLast4 !== undefined) body.ccNumber = input.cardLast4;
  return body;
}

// ---- What Oracle answers ------------------------------------------------------------------

/** One found check: the five columns of the result, and what opens it. */
export interface FoundCheck {
  number: string; opened: string; total: string; items: string; employee: string;
  businessDate: string; locationId: string; guestCheckId: string;
  /** Further columns under Oracle's headings. The guide says a check or table reference criterion adds one; not seen live. */
  more?: Record<string, string>;
}
export const COLUMNS = ['Check Number', 'Check Opened Date and Time', 'Check Total', 'Item Count', 'Check Employee Name'] as const;
const FIELDS = ['number', 'opened', 'total', 'items', 'employee'] as const;
export type SearchResult = { checks: FoundCheck[]; headings: string[] } | { checks: []; message: string; code: string };
export const NO_CHECKS = 'QE020';

const cell = (attr: Json, index: number): string => { const value = attr[`col-${index}`]; return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''; };
// Oracle writes date-times with a tenth of a second, `2026-12-04 12:00:15.0`.
const tidy = (value: string): string => value.replace(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\.0$/, '$1');

/** The answer of a search. Oracle's message QE020 means no check matched. */
export function readSearch(value: unknown): SearchResult {
  if (!isObject(value)) throw new CliError(Exit.api, 'Oracle answered the search in an unexpected form');
  if (typeof value.reportMsg === 'string') return { checks: [], message: value.reportMsg, code: typeof value.code === 'string' ? value.code : '' };
  const topic = Array.isArray(value.topicReport) ? value.topicReport.find(isObject) : undefined;
  const data = topic && isObject(topic.data) ? topic.data : undefined;
  if (!data || !Array.isArray(data.rawData)) throw new CliError(Exit.api, 'Oracle answered the search without a table of checks');
  const header = isObject(data.tableHeader) ? data.tableHeader : {};
  // Columns are found by Oracle's heading, so that a further column cannot shift them.
  // Without headings, the five are taken in the order seen live.
  const indexes = Object.keys(header).map(key => /^col-(\d+)$/.exec(key)).filter((match): match is RegExpExecArray => match !== null).map(match => Number(match[1])).sort((a, b) => a - b);
  const headings = indexes.map(index => cell(header, index).trim());
  const at = COLUMNS.map((name, position) => indexes.length ? (indexes[headings.indexOf(name)] ?? -1) : position);
  const others = indexes.filter(index => !at.includes(index));
  const checks: FoundCheck[] = [];
  for (const row of data.rawData) {
    if (!isObject(row) || !isObject(row.attr)) continue;
    const attr = row.attr, drills = isObject(attr.drilldown) ? Object.values(attr.drilldown).filter(isObject) : [];
    const drill = drills.find(item => isObject(item.params) && 'guestcheckid' in item.params);
    const params = drill && isObject(drill.params) ? drill.params : {};
    const text = (key: string): string => typeof params[key] === 'string' ? params[key] as string : typeof params[key] === 'number' ? String(params[key]) : '';
    const day = /^(\d{4}-\d{2}-\d{2})/.exec(text('busdate'));
    const found = Object.fromEntries(FIELDS.map((field, position) => [field, at[position]! < 0 ? '' : cell(attr, at[position]!)])) as Record<typeof FIELDS[number], string>;
    const more = Object.fromEntries(others.map(index => [cell(header, index).trim() || `col-${index}`, tidy(cell(attr, index))]));
    checks.push({ ...found, opened: tidy(found.opened), businessDate: day ? day[1]! : '', locationId: text('locid'), guestCheckId: text('guestcheckid'),
      ...(others.length ? { more } : {}) });
  }
  return { checks, headings: indexes.length ? headings : [...COLUMNS] };
}
