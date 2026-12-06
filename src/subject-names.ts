import type { State } from './state.js';
import { apiRequest } from './execute.js';
import type { HttpRequest } from './transport.js';

// Readable names for subjects and their columns, read from Oracle at run time (owner
// decision, 2026-12-06: nothing of Oracle's documentation is kept in this repository).
//
// iQuery's metadata has no display names. The portal's report builder reads the same
// subjects as "subject areas" from the reports service, and that answer gives each
// column's display name (columnName) beside the iQuery column name (columnAlias). The
// subject area IDs are iQuery's subject IDs. See SUBJECTS-NOTES.md, "Column names".
export const NAMES_PATH = 'reports/v1/selfServiceReports/subjectAreas';

// Throws when the shortname cannot go into a path; the caller then goes on without names.
export function namesRequest(state: State, timeout?: number): HttpRequest {
  const org = state.auth.orgName;
  if (!org || !/^[A-Za-z0-9_-]+$/.test(org)) throw new Error('The enterprise shortname cannot be used in a path');
  return apiRequest(state, `/${org}/${NAMES_PATH}`, undefined, timeout);
}

export interface SubjectNames { names: string[]; displayName: string; columns: Map<string, string> }
export type NameIndex = Map<number, SubjectNames>;

export class NamesShapeError extends Error {
  constructor() { super('Oracle\'s subject area list has an unexpected shape'); }
}
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

// Read strictly: a shape this code does not know gives no names at all rather than
// names that might belong elsewhere. Fields other than the IDs and names are ignored.
// A column name that two entries of one subject area give differently is left out.
export function parseNames(answer: unknown): NameIndex {
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) throw new NamesShapeError();
  const { items } = answer as Record<string, unknown>;
  if (!Array.isArray(items)) throw new NamesShapeError();
  const index: NameIndex = new Map();
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new NamesShapeError();
    const { subjectAreaId: id, subjectAreaName: name, subjectAreaAlias: alias, columns } = item as Record<string, unknown>;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || !text(name)) throw new NamesShapeError();
    if (alias !== undefined && alias !== null && typeof alias !== 'string') throw new NamesShapeError();
    if (!Array.isArray(columns) || index.has(id)) throw new NamesShapeError();
    const names = new Map<string, string>(), clashes = new Set<string>();
    for (const column of columns) {
      if (!column || typeof column !== 'object' || Array.isArray(column)) throw new NamesShapeError();
      const { columnAlias, columnName } = column as Record<string, unknown>;
      if (!text(columnAlias)) throw new NamesShapeError();
      if (columnName !== undefined && columnName !== null && typeof columnName !== 'string') throw new NamesShapeError();
      if (!text(columnName)) continue;
      const known = names.get(columnAlias);
      if (known !== undefined && known !== columnName.trim()) clashes.add(columnAlias);
      names.set(columnAlias, columnName.trim());
    }
    for (const clash of clashes) names.delete(clash);
    index.set(id, { names: [name, ...(text(alias) ? [alias] : [])], displayName: name.trim(), columns: names });
  }
  return index;
}

// The names of one iQuery subject: the subject area with the same ID, and only when its
// name or alias is the subject's name (case aside). Otherwise none: never guessed.
export function namesFor(index: NameIndex | undefined, id: number, subject: string): SubjectNames | undefined {
  const entry = index?.get(id);
  if (!entry) return undefined;
  const wanted = subject.toLowerCase();
  return entry.names.some(name => name.trim().toLowerCase() === wanted) ? entry : undefined;
}
