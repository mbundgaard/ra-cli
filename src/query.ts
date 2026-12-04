import { CliError, Exit } from './output.js';
import { compileFilters, parseFilter, type FilterInput } from './filters.js';
import type { SubjectDetail } from './subjects.js';

// A subject query: chosen columns with optional aggregates, filters, and sorting on
// selected columns. See docs/SUBJECTS.md for use and docs/SUBJECTS-NOTES.md for the
// evidence behind the request shape. Nothing here adds a column, aggregate, filter or
// value the caller did not ask for.
export interface QueryPlan {
  columns: { name: string; aggregate?: string }[];
  filters: FilterInput[];
  sort: { column: string; direction: 'ASC' | 'DESC' }[];
}
export interface QueryInput { columns: string; filter?: string[]; sort?: string }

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
const label = (column: { name: string; aggregate?: string }): string =>
  column.aggregate === undefined ? column.name : `${column.name}:${column.aggregate}`;

// Syntax only, so it runs before any network use. Names, operators and values are
// checked against the subject's metadata later.
export function parseQuery(input: QueryInput): QueryPlan {
  const columns = tokens(input.columns, '--columns').map(token => {
    const [name, aggregate, ...rest] = token.split(':');
    if (!name || !NAME.test(name) || rest.length || (aggregate !== undefined && !NAME.test(aggregate))) throw usage(`--columns entry "${token}" must be name or name:aggregate`);
    return aggregate === undefined ? { name } : { name, aggregate };
  });
  // A column may appear once plain and once per aggregate, for example amount:sum,amount:count.
  unique(columns.map(column => label({ name: column.name, aggregate: column.aggregate?.toLowerCase() })), '--columns');
  const filters = (input.filter ?? []).map(parseFilter);
  const sort = input.sort === undefined ? [] : tokens(input.sort, '--sort').map(token => {
    const [column, direction = 'asc', ...rest] = token.split(':');
    if (!column || !NAME.test(column) || rest.length || !/^(asc|desc)$/i.test(direction)) throw usage(`--sort entry "${token}" must be name, name:asc or name:desc`);
    return { column, direction: direction.toUpperCase() as 'ASC' | 'DESC' };
  });
  unique(sort.map(order => order.column), '--sort');
  return { columns, filters, sort };
}

// The column labels in output order, exactly as they are added to the result.
export const columnLabels = (plan: QueryPlan): string[] => plan.columns.map(label);

// Checks the plan against the curated subject and builds Oracle's request body.
// Aggregates are sent in the subject's own spelling of the name.
export function buildQuery(subject: SubjectDetail, plan: QueryPlan): { body: string; columns: string[] } {
  const hint = `Run ra subjects show ${subject.id} to see this subject's columns and their filters.`;
  const known = new Map(subject.columns.map(column => [column.name, column]));
  const missing = (flag: string) => (name: string) => subject.omitted?.includes(name)
    ? usage(`${flag}: column ${name} is never queried and cannot be used`, hint)
    : usage(`${flag}: subject ${subject.id} has no column ${name}`, hint);
  const find = (name: string, flag: string) => known.get(name) ?? (() => { throw missing(flag)(name); })();
  const resolved = plan.columns.map(selection => {
    const column = find(selection.name, '--columns');
    if (selection.aggregate === undefined) return { name: column.name };
    const wanted = selection.aggregate.toLowerCase();
    const aggregate = subject.aggregates.find(name => name.toLowerCase() === wanted);
    const allowed = aggregate !== undefined && (column.aggregatable === true || column.aggregates?.includes(aggregate));
    if (!allowed) throw usage(`--columns: ${selection.aggregate} cannot be applied to ${column.name}`, hint);
    return { name: column.name, aggregate };
  });
  const { regular, relational } = compileFilters(known, plan.filters, hint, missing('--filter'));
  for (const requirement of subject.requires ?? []) {
    const [column, op] = requirement.split(' ');
    if (!plan.filters.some(filter => filter.column === column && filter.op === op)) {
      throw usage(`Subject ${subject.id} needs --filter "${requirement} ..."`, hint);
    }
  }
  const selected = new Set(resolved.map(column => column.name));
  for (const order of plan.sort) {
    find(order.column, '--sort');
    if (!selected.has(order.column)) throw usage(`--sort: ${order.column} must also be in --columns`);
  }
  const body = {
    subjectName: subject.name,
    columns: resolved.map((column, index) => ({ name: column.name, index, ...(column.aggregate === undefined ? {} : { aggregate: column.aggregate }) })),
    filters: [{ index: 0, filters: regular }, ...(relational.length ? [{ index: 100, filters: relational }] : [])],
    ...(plan.sort.length ? { orders: plan.sort.map((order, index) => ({ name: order.column, index, direction: order.direction })) } : {}),
  };
  return { body: JSON.stringify(body), columns: resolved.map(label) };
}
