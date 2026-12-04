import { CliError, Exit } from './output.js';
import type { SubjectDetail } from './subjects.js';

// First, deliberately narrow subject query: explicit columns with optional aggregates,
// inclusive date ranges, and sorting on selected columns. See docs/SUBJECTS.md for the
// evidence behind the request shape. Nothing here adds a column, aggregate, date or
// location the caller did not ask for.
export interface QueryPlan {
  columns: { name: string; aggregate?: string }[];
  dates: { column: string; start: string; end: string }[];
  sort: { column: string; direction: 'ASC' | 'DESC' }[];
}
export interface QueryInput { columns: string; date?: string[]; sort?: string }

const NAME = /^[^\s,:=]{1,256}$/;
const usage = (message: string, hint?: string) => new CliError(Exit.usage, message, hint);
function tokens(list: string, flag: string): string[] {
  const parts = list.split(',').map(part => part.trim());
  if (parts.some(part => !part)) throw usage(`${flag} needs a comma-separated list without empty entries`);
  return parts;
}
function unique(names: string[], flag: string): void {
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  if (repeated !== undefined) throw usage(`${flag} names ${repeated} more than once`);
}
function isoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// Syntax only, so it runs before any network use. Names are checked against metadata later.
export function parseQuery(input: QueryInput): QueryPlan {
  const columns = tokens(input.columns, '--columns').map(token => {
    const [name, aggregate, ...rest] = token.split(':');
    if (!name || !NAME.test(name) || rest.length || (aggregate !== undefined && !NAME.test(aggregate))) throw usage(`--columns entry "${token}" must be name or name:aggregate`);
    return aggregate === undefined ? { name } : { name, aggregate };
  });
  unique(columns.map(column => column.name), '--columns');
  const dates = (input.date ?? []).map(token => {
    const [column, range, ...rest] = token.split('=');
    const [start, end = start, ...more] = (range ?? '').split('..');
    if (!column || !NAME.test(column) || rest.length || more.length || !start || !isoDate(start) || !end || !isoDate(end)) throw usage(`--date "${token}" must be column=yyyy-MM-dd or column=yyyy-MM-dd..yyyy-MM-dd with real dates`);
    if (start > end) throw usage(`--date "${token}" ends before it starts`);
    return { column, start, end };
  });
  unique(dates.map(date => date.column), '--date');
  const sort = input.sort === undefined ? [] : tokens(input.sort, '--sort').map(token => {
    const [column, direction = 'asc', ...rest] = token.split(':');
    if (!column || !NAME.test(column) || rest.length || !/^(asc|desc)$/i.test(direction)) throw usage(`--sort entry "${token}" must be name, name:asc or name:desc`);
    return { column, direction: direction.toUpperCase() as 'ASC' | 'DESC' };
  });
  unique(sort.map(order => order.column), '--sort');
  return { columns, dates, sort };
}

// The column labels in output order, exactly as they are added to the result.
export const columnLabels = (plan: QueryPlan): string[] =>
  plan.columns.map(column => column.aggregate === undefined ? column.name : `${column.name}:${column.aggregate}`);

// Checks the plan against the curated subject and builds Oracle's request body.
// Aggregates are sent in the subject's own spelling of the name.
export function buildQuery(subject: SubjectDetail, plan: QueryPlan): { body: string; columns: string[] } {
  const hint = `Run ra subjects show ${subject.id} to see this subject's columns.`;
  const known = new Map(subject.columns.map(column => [column.name, column]));
  const find = (name: string, flag: string) => {
    const column = known.get(name);
    if (column) return column;
    if (subject.omitted?.includes(name)) throw usage(`${flag}: column ${name} is never queried and cannot be used`, hint);
    throw usage(`${flag}: subject ${subject.id} has no column ${name}`, hint);
  };
  const resolved = plan.columns.map(selection => {
    const column = find(selection.name, '--columns');
    if (selection.aggregate === undefined) return { name: column.name };
    const wanted = selection.aggregate.toLowerCase();
    const aggregate = subject.aggregates.find(name => name.toLowerCase() === wanted);
    const allowed = aggregate !== undefined && (column.aggregatable === true || column.aggregates?.includes(aggregate));
    if (!allowed) throw usage(`--columns: ${selection.aggregate} cannot be applied to ${column.name}`, hint);
    return { name: column.name, aggregate };
  });
  for (const date of plan.dates) {
    if (find(date.column, '--date').type !== 'date') throw usage(`--date: ${date.column} is not a date column`, hint);
  }
  const businessDates = subject.columns.filter(column => column.role === 'businessDate').map(column => column.name);
  if (businessDates.length && !plan.dates.some(date => businessDates.includes(date.column))) {
    throw usage(`Subject ${subject.id} needs a --date range on a business-date column (${businessDates.join(', ')}) to bound the result`, hint);
  }
  const selected = new Set(resolved.map(column => column.name));
  for (const order of plan.sort) {
    find(order.column, '--sort');
    if (!selected.has(order.column)) throw usage(`--sort: ${order.column} must also be in --columns`);
  }
  const body = {
    subjectName: subject.name,
    columns: resolved.map((column, index) => ({ name: column.name, index, ...(column.aggregate === undefined ? {} : { aggregate: column.aggregate }) })),
    filters: [{ index: 0, filters: plan.dates.map((date, index) => ({ filterName: 'dateRangeFilter', columnName: date.column, start: date.start, end: date.end, index })) }],
    ...(plan.sort.length ? { orders: plan.sort.map((order, index) => ({ name: order.column, index, direction: order.direction })) } : {}),
  };
  return { body: JSON.stringify(body), columns: columnLabels({ ...plan, columns: resolved }) };
}
