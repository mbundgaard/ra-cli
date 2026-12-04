import { CliError, Exit } from './output.js';

// Which filters a subject column accepts, and how each is sent to Oracle.
//
// Oracle's metadata does not declare this. The rules below come from what Oracle's own
// query client sends and were each checked live (see docs/SUBJECTS-NOTES.md). The deciding
// input is Oracle's `isMeasure` flag: it marks the columns Oracle filters with a dedicated
// control (dates, quarter hours, lookups). Flagged columns accept only that control's
// filter; text and comparison filters on them make Oracle fail. Unflagged columns are
// filtered by type. A column that matches no rule gets no filter, never a guess.
export type FilterClass = 'businessDate' | 'quarterHour' | 'businessHour' | 'id' | 'text' | 'integer' | 'decimal' | 'date' | 'dateTime';

// Oracle lookup key on a flagged column -> lookup list that supplies its IDs.
const LOOKUPS: Readonly<Record<string, string>> = {
  'LOC.NAME': 'locations', 'RVC.NAME': 'revenuecenters', 'MENU.NAME': 'menuitems', 'FAM.GRP': 'familygroups',
  'MAJ.GRP': 'majorgroups', 'ORDER.NAME': 'ordertypes', 'ORDER.CHANNEL.NAME': 'orderchannels',
};
export const LOOKUP_KINDS: readonly string[] = Object.values(LOOKUPS);

export const OPERATORS: Readonly<Record<FilterClass, readonly string[]>> = {
  businessDate: ['range'], quarterHour: ['range'], businessHour: ['range'], id: ['id'],
  text: ['in', 'eq', 'ne', 'empty', 'notEmpty'],
  integer: ['in', 'eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'],
  decimal: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'],
  date: ['gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'],
  dateTime: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'],
};
// Printed by `subjects show` for the classes a subject uses. Keep each to one line.
export const FILTER_SYNTAX: Readonly<Record<FilterClass, string>> = {
  businessDate: 'range <yyyy-MM-dd> | range <from>..<to>. Both days are included.',
  quarterHour: 'range <n> | range <from>..<to>. Quarter hours 1-96 counted from 00:00 (1 = 00:00, 5 = 01:00). Both ends are included.',
  businessHour: 'range <n> | range <from>..<to>. Hours 0-23. Both ends are included.',
  id: 'id <n>[,<n>...]. The IDs come from: ra subjects lookup <the column\'s lookup>. They are not the column\'s values.',
  text: 'in <value> (repeat --filter to add values) | eq <value> | ne <value> | empty | notEmpty. Exact and case-sensitive.',
  integer: 'in <n>[,<n>...] | eq <n> | ne <n> | gt <n> | gte <n> | lt <n> | lte <n> | empty | notEmpty.',
  decimal: 'eq <number> | ne <number> | gt <number> | gte <number> | lt <number> | lte <number> | empty | notEmpty.',
  date: 'gt | gte | lt | lte <yyyy-MM-dd> | empty | notEmpty. The value means 00:00 that day and the column may hold a time of day: for one day use gte <day> together with lt <next day>.',
  dateTime: 'eq | ne | gt | gte | lt | lte <yyyy-MM-dd HH:mm:ss> | empty | notEmpty.',
};

export function classify(column: { type: string; lookup?: string; flagged: boolean }): { filter?: FilterClass; lookup?: string } {
  const key = column.lookup?.toUpperCase();
  if (column.flagged) {
    if (key === 'BUS.DATE' || key === 'OPT.BUS.DATE') return { filter: 'businessDate' };
    if (key === 'FX.PRD') return { filter: 'quarterHour' };
    if (key === 'BUS.HR' || key === 'BUS.HOUR') return { filter: 'businessHour' };
    if (key !== undefined && Object.hasOwn(LOOKUPS, key)) return { filter: 'id', lookup: LOOKUPS[key]! };
    return {};
  }
  switch (column.type) {
    case 'string': return { filter: 'text' };
    case 'integer': return { filter: 'integer' };
    case 'decimal2': case 'decimal4': return { filter: 'decimal' };
    // A date that Oracle derives through a lookup ignored every filter in live tests.
    case 'date': return key === undefined ? { filter: 'date' } : {};
    case 'date-time': return { filter: 'dateTime' };
    default: return {};
  }
}

export interface FilterInput { column: string; op: string; value?: string }
export interface FilterColumn { name: string; filter?: FilterClass; lookup?: string }
export interface CompiledFilters { regular: object[]; relational: object[] }

const usage = (message: string, hint?: string) => new CliError(Exit.usage, message, hint);
const COMPARISON: Readonly<Record<string, string>> = {
  eq: 'EQUAL', ne: 'NOT_EQUAL', gt: 'GREATER_THAN', gte: 'GREATER_THAN_EQ', lt: 'LESS_THAN', lte: 'LESS_THAN_EQ',
  empty: 'IS_NULL', notEmpty: 'IS_NOT_NULL',
};
const INT64_MIN = -(2n ** 63n), INT64_MAX = 2n ** 63n - 1n, INT32_MIN = -(2n ** 31n), INT32_MAX = 2n ** 31n - 1n;
// Emits a number's own digits into JSON, so 64-bit IDs are never rounded.
const rawNumber = (JSON as unknown as { rawJSON(text: string): unknown }).rawJSON;

// `--filter "<column> <operator> [value]"`. The value is everything after the one space
// that follows the operator, exactly as written. Text values may therefore contain
// commas and spaces, including the leading or trailing spaces some Oracle names carry.
// Values that are not text (numbers, dates, ranges, ID lists) are trimmed when checked.
export function parseFilter(text: string): FilterInput {
  const match = /^\s*(\S+)\s+(\S+)(?:\s([\s\S]*))?$/.exec(text);
  if (!match) throw usage(`--filter "${text}" must be "<column> <operator> [value]"`);
  const [, column, op, value] = match;
  return value === undefined || value === '' ? { column: column!, op: op! } : { column: column!, op: op!, value };
}

function isoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function integer(value: string, min: bigint, max: bigint): boolean {
  if (!/^(0|-?[1-9]\d{0,18})$/.test(value)) return false;
  const number = BigInt(value);
  return number >= min && number <= max;
}
function integers(value: string, min: bigint, max: bigint): string[] | undefined {
  const parts = value.split(',').map(part => part.trim());
  return parts.every(part => integer(part, min, max)) ? parts : undefined;
}
function bounds(value: string): [string, string] | undefined {
  const parts = value.split('..').map(part => part.trim());
  if (parts.length > 2 || parts.some(part => !part)) return undefined;
  return [parts[0]!, parts[1] ?? parts[0]!];
}

// Checks every filter against its column's rules and builds Oracle's filter objects.
// All filters must match (AND); Oracle's OR did not behave as an alternative in live tests.
export function compileFilters(columns: ReadonlyMap<string, FilterColumn>, inputs: readonly FilterInput[], hint: string,
  missing: (name: string) => CliError): CompiledFilters {
  const regular: Record<string, unknown>[] = [], relational: Record<string, unknown>[] = [];
  const lists = new Map<string, { items: string[]; filter: Record<string, unknown> }>(), ranges = new Set<string>();
  const list = (column: string, filterName: string, items: string[], render: (items: string[]) => unknown[]) => {
    const key = `${filterName}:${column}`;
    let entry = lists.get(key);
    if (!entry) { entry = { items: [], filter: { filterName, columnName: column, filterItems: [], index: regular.length } }; lists.set(key, entry); regular.push(entry.filter); }
    for (const item of items) if (!entry.items.includes(item)) entry.items.push(item);
    entry.filter.filterItems = render(entry.items);
  };
  for (const input of inputs) {
    const column = columns.get(input.column);
    if (!column) throw missing(input.column);
    const fail = (expected: string) => usage(`--filter: ${column.name} ${input.op} needs ${expected}`, hint);
    if (!column.filter) throw usage(`--filter: column ${column.name} cannot be filtered`, hint);
    if (!OPERATORS[column.filter].includes(input.op)) throw usage(`--filter: ${column.name} does not accept ${input.op}; it accepts ${OPERATORS[column.filter].join(', ')}`, hint);
    const verbatim = column.filter === 'text' && input.op !== 'empty' && input.op !== 'notEmpty';
    const value = verbatim ? input.value : input.value?.trim() || undefined;
    if (input.op === 'empty' || input.op === 'notEmpty') {
      if (value !== undefined) throw usage(`--filter: ${column.name} ${input.op} takes no value`, hint);
      relational.push({ filterName: 'relationalFilter', columnName: column.name, index: relational.length, logic: 'AND', comparison: COMPARISON[input.op] });
      continue;
    }
    if (value === undefined) throw fail('a value');
    if (/[\u0000-\u001f\u007f]/.test(value)) throw usage(`--filter: the value for ${column.name} contains control characters`);
    if (input.op === 'range') {
      if (ranges.has(column.name)) throw usage(`--filter: ${column.name} has more than one range`);
      ranges.add(column.name);
      const range = bounds(value);
      if (column.filter === 'businessDate') {
        if (!range || !isoDate(range[0]) || !isoDate(range[1])) throw fail('a real date as yyyy-MM-dd, or <from>..<to>');
        if (range[0] > range[1]) throw usage(`--filter: ${column.name} range ends before it starts`);
        regular.push({ filterName: 'dateRangeFilter', columnName: column.name, start: range[0], end: range[1], index: regular.length });
      } else {
        const [low, high] = column.filter === 'quarterHour' ? [1n, 96n] : [0n, 23n];
        if (!range || !integer(range[0], low, high) || !integer(range[1], low, high)) throw fail(`a whole number from ${low} to ${high}, or <from>..<to>`);
        if (BigInt(range[0]) > BigInt(range[1])) throw usage(`--filter: ${column.name} range ends before it starts`);
        regular.push({ filterName: column.filter === 'quarterHour' ? 'fpRangeFilter' : 'busHrRangeFilter', columnName: column.name, start: range[0], end: range[1], index: regular.length });
      }
      continue;
    }
    if (input.op === 'id') {
      const ids = integers(value, INT64_MIN, INT64_MAX);
      if (!ids) throw fail(`one or more whole-number IDs separated by commas, from ra subjects lookup ${column.lookup}`);
      list(column.name, 'longFilter', ids, items => items.map(rawNumber));
      continue;
    }
    if (input.op === 'in') {
      if (column.filter === 'integer') {
        const numbers = integers(value, INT32_MIN, INT32_MAX);
        if (!numbers) throw fail('one or more whole numbers separated by commas');
        list(column.name, 'intFilter', numbers, items => items.map(Number));
      } else list(column.name, 'stringFilter', [value], items => items);
      continue;
    }
    const valid = column.filter === 'integer' ? integer(value, INT64_MIN, INT64_MAX)
      : column.filter === 'decimal' ? /^-?(0|[1-9]\d*)(\.\d+)?$/.test(value)
      : column.filter === 'date' ? isoDate(value)
      : column.filter === 'dateTime' ? isoDate(value.slice(0, 10)) && /^ ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value.slice(10))
      : true;
    if (!valid) throw fail(column.filter === 'integer' ? 'a whole number' : column.filter === 'decimal' ? 'a plain number such as 12 or 12.50'
      : column.filter === 'date' ? 'a real date as yyyy-MM-dd' : 'a date and time as yyyy-MM-dd HH:mm:ss');
    relational.push({ filterName: 'relationalFilter', columnName: column.name, index: relational.length, logic: 'AND', comparison: COMPARISON[input.op], data: value });
  }
  return { regular, relational };
}
