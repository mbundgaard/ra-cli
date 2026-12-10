import { Command } from 'commander';
import { StateStore, type State } from './state.js';
import { apiRequest, openSession, pinCompany, readJson, type Options, type Session } from './execute.js';
import { CliError, Exit, localResult, tableResult } from './output.js';
import type { HttpRequest } from './transport.js';

// Hierarchy: the customer's organisational hierarchy (levels and locations, in the portal
// Portal Admin > Organizational Structure) and what a portal user is given of it. This
// module only reads. Every request here was sent to Oracle and judged by the answer
// before it was built (docs/HIERARCHY-NOTES.md): GET requests under enterprise/v1 and the
// iQuery list of locations, and one POST that is a read, the portal's People search,
// used only to find a user by user name.

export const HIERARCHY = 'biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy';
export const LOCATIONS = 'locations';
export const PROFILE = 'profile';
export const SEARCH = 'users/globalsearch';
export const REPORTING = '/query-service/v1/locations';
export const detailPath = (id: string): string => `locations/${id}`;
export const userPath = (opUserId: string): string => `users/getUserByOpUserId/${opUserId}`;

const ID = /^\d{1,15}$/, OP_USER = /^[A-Za-z0-9-]{8,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function root(state: State): string {
  if (!state.auth.orgName || !/^[A-Za-z0-9_-]+$/.test(state.auth.orgName)) throw new CliError(Exit.usage, 'Enterprise shortname must contain only letters, numbers, underscores or hyphens');
  return `/${state.auth.orgName}/enterprise/v1`;
}
// The one place a request of this module is built. Only the forms named here are sent.
export function read(state: State, relative: string, timeout?: number): HttpRequest {
  if (relative === REPORTING) return apiRequest(state, REPORTING, undefined, timeout);
  const known = relative === HIERARCHY || relative === LOCATIONS || relative === PROFILE
    || /^locations\/\d{1,15}$/.test(relative) || /^users\/getUserByOpUserId\/[A-Za-z0-9-]{8,64}$/.test(relative);
  if (!known) throw new CliError(1, 'Not a read this noun knows; nothing was sent');
  return apiRequest(state, `${root(state)}/${relative}`, undefined, timeout);
}
// The People search is a POST but only reads; the body is the portal's own, with the user
// name as the search text. Status 1 is the portal's default filter (active people).
export function searchBody(userName: string): string {
  return JSON.stringify({ search: userName, status: 1, federationFilter: 0, applicationAccess: {}, sortBy: 'firstName.asc', limit: 24, offset: 0 });
}
export function search(state: State, userName: string, timeout?: number): HttpRequest {
  return apiRequest(state, `${root(state)}/${SEARCH}`, searchBody(userName), timeout);
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string';
const idOf = (value: unknown): string | undefined => (text(value) && ID.test(value)) || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ? String(value) : undefined;
function unexpected(what: string): CliError {
  return new CliError(Exit.api, `Oracle's answer for ${what} has an unexpected shape; contents withheld`);
}
export const norm = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ');

// --- Oracle's answers -----------------------------------------------------------------
// A unit of the hierarchy. parentId is absent for a unit without a parent (Oracle sends
// none, or 0).
export interface Unit { id: string; name: string; locRef: string; level: boolean; parentId?: string }
/** `GET biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy`: every level and location. */
export function readHierarchy(answer: unknown): Unit[] {
  if (!Array.isArray(answer)) throw unexpected('the hierarchy');
  const units = answer.map(entry => {
    const id = record(entry) ? idOf(entry.id) : undefined;
    if (!record(entry) || id === undefined || !text(entry.locationName) || typeof entry.type !== 'number') throw unexpected('the hierarchy');
    const parent = idOf(entry.parentId);
    return { id, name: entry.locationName, locRef: text(entry.locRef) ? entry.locRef : '', level: entry.type !== 0, ...(parent !== undefined && parent !== '0' ? { parentId: parent } : {}) };
  });
  if (new Set(units.map(unit => unit.id)).size !== units.length) throw unexpected('the hierarchy');
  return units;
}
// A location of `GET enterprise/v1/locations`: status and parent beside ID, name, reference.
export interface Listed { id: string; name: string; locRef: string; status: string; type: string; parentId?: string }
export function readLocations(answer: unknown): Listed[] {
  if (!record(answer) || !Array.isArray(answer.items)) throw unexpected('the locations');
  return answer.items.map(entry => {
    const id = record(entry) ? idOf(entry.orgLevelId) : undefined;
    if (!record(entry) || id === undefined || !text(entry.orgLevelName) || !text(entry.status)) throw unexpected('the locations');
    const parent = idOf(entry.parentOrgLevelId);
    return { id, name: entry.orgLevelName, locRef: text(entry.orgLocationRef) ? entry.orgLocationRef : '', status: entry.status, type: text(entry.orgLevelType) ? entry.orgLevelType : '',
      ...(parent !== undefined && parent !== '0' ? { parentId: parent } : {}) };
  });
}
// One location or level, `GET enterprise/v1/locations/{id}`. Only the fields named here are
// passed on, each in the form it was seen in.
const DETAIL: Record<string, 'string' | 'number' | 'boolean'> = {
  orgLevelId: 'number', orgLevelName: 'string', orgLocationRef: 'string', orgLevelType: 'string', status: 'string', parentOrgLevelId: 'number', locationId: 'number', organizationId: 'number',
  sourceName: 'string', sourceVersion: 'string', compLocation: 'boolean', numUws: 'number', timeZoneId: 'string', countryId: 'number', country: 'string', regionId: 'number', region: 'string',
  currencyId: 'number', financialCalendarId: 'number', costTierId: 'number', masterGroupId: 'number', orgTaxTypeOverride: 'number', agentLanguage: 'string',
  enableEnterpriseLabor: 'boolean', enableInventory: 'boolean', enableICareOLTPOverride: 'boolean', enableConfigurationMode: 'number',
  addressLine1: 'string', addressLine2: 'string', addressLine3: 'string', postalCode: 'string', municipality: 'string', phone: 'string',
  autoTermEmp: 'boolean', daysInactiveToTerm: 'number', termReasonCode: 'number', autoTermEmpOnLOA: 'boolean', inheritLaborProp: 'boolean', franchiseParentOrgLevelId: 'number',
};
export function readDetail(answer: unknown, id: string): Record<string, unknown> {
  if (!record(answer) || idOf(answer.orgLevelId) !== id || !text(answer.orgLevelName)) throw unexpected('the location');
  const result: Record<string, unknown> = {};
  for (const [field, kind] of Object.entries(DETAIL)) if (typeof answer[field] === kind) result[field] = answer[field];
  return result;
}
// A portal user (`profile`, `users/getUserByOpUserId`). Only what names the user and what
// decides their access; no first or last name, e-mail address or other personal field.
const USER: Record<string, 'string' | 'number' | 'boolean' | 'numbers'> = {
  opUserId: 'string', userName: 'string', active: 'boolean', lockedFlag: 'boolean', orgLevelId: 'number', orgLevelName: 'string', roleId: 'number', roleName: 'string',
  hierarchyAdminRoleFlag: 'boolean', funcAdminRoleFlag: 'boolean', revCenterSelect: 'string', revenueCenterIds: 'numbers', reportingHierarchyId: 'number', isFederated: 'boolean',
};
export function readUser(answer: unknown): Record<string, unknown> & { opUserId: string; orgLevelId: number } {
  if (!record(answer) || !text(answer.opUserId) || typeof answer.orgLevelId !== 'number') throw unexpected('the user');
  const result: Record<string, unknown> = {};
  for (const [field, kind] of Object.entries(USER)) {
    const value = answer[field];
    if (kind === 'numbers') { if (Array.isArray(value)) result[field] = value.filter(item => typeof item === 'number'); }
    else if (typeof value === kind) result[field] = value;
  }
  return result as Record<string, unknown> & { opUserId: string; orgLevelId: number };
}
/** The People search: the opUserId of the one user whose user name is the one given. */
export function findUser(answer: unknown, userName: string): string {
  if (!record(answer) || !Array.isArray(answer.items)) throw unexpected('the People search');
  const found = answer.items.filter(item => record(item) && text(item.userName) && item.userName.toLowerCase() === userName.toLowerCase());
  if (found.length !== 1 || !text((found[0] as Record<string, unknown>).opUserId) || !OP_USER.test((found[0] as Record<string, string>).opUserId!))
    throw new CliError(Exit.usage, found.length > 1 ? `${found.length} people have the user name ${JSON.stringify(userName)}; nothing more was read` : `No active person has the user name ${JSON.stringify(userName)}; nothing more was read`,
      'Give the whole user name the person signs in with, or the opUserId. The search finds active people only.');
  return (found[0] as Record<string, string>).opUserId!;
}
/** The iQuery list of locations: what this login can read data for, by reporting ID. */
export interface Reporting { id: string; name: string }
export function readReporting(answer: unknown): Reporting[] {
  if (!record(answer) || !Array.isArray(answer.items)) throw unexpected('the reporting locations');
  return answer.items.map(entry => {
    const id = record(entry) ? idOf(entry.id) : undefined;
    if (!record(entry) || id === undefined || !text(entry.name)) throw unexpected('the reporting locations');
    return { id, name: entry.name };
  });
}

// --- The model --------------------------------------------------------------------------
export interface Model { units: Map<string, Unit>; listed: Map<string, Listed>; children: Map<string, Unit[]> }
export function model(hierarchy: Unit[], listed: Listed[] = []): Model {
  const units = new Map(hierarchy.map(unit => [unit.id, unit]));
  // A location the list of locations holds and the hierarchy does not is still a location.
  for (const entry of listed) if (!units.has(entry.id)) units.set(entry.id, { id: entry.id, name: entry.name, locRef: entry.locRef, level: false, ...(entry.parentId ? { parentId: entry.parentId } : {}) });
  const children = new Map<string, Unit[]>();
  for (const unit of units.values()) if (unit.parentId !== undefined && units.has(unit.parentId)) children.set(unit.parentId, [...(children.get(unit.parentId) ?? []), unit]);
  return { units, listed: new Map(listed.map(entry => [entry.id, entry])), children };
}
/** The levels above a unit, from its top level down to its parent. A parent missing from the hierarchy ends the path. */
export function ancestors(m: Model, id: string): Unit[] {
  const path: Unit[] = [];
  let current = m.units.get(id);
  while (current?.parentId !== undefined && path.length < 100) {
    const parent = m.units.get(current.parentId);
    if (!parent || path.includes(parent)) break;
    path.unshift(parent); current = parent;
  }
  return path;
}
export const topOf = (m: Model, id: string): Unit | undefined => ancestors(m, id)[0] ?? m.units.get(id);
export function locationsUnder(m: Model, id: string): Unit[] {
  const start = m.units.get(id);
  if (!start) return [];
  if (!start.level) return [start];
  const found: Unit[] = [], seen = new Set<string>(), walk = (unit: Unit): void => {
    if (seen.has(unit.id)) return; seen.add(unit.id);
    for (const child of m.children.get(unit.id) ?? []) child.level ? walk(child) : found.push(child);
  };
  walk(start);
  return found;
}
export const locationsOf = (m: Model): Unit[] => [...m.units.values()].filter(unit => !unit.level);
export const topLevels = (m: Model): Unit[] => [...m.units.values()].filter(unit => unit.level && (unit.parentId === undefined || !m.units.has(unit.parentId)))
  .sort((a, b) => locationsUnder(m, b.id).length - locationsUnder(m, a.id).length || Number(a.id) - Number(b.id));
export const parentless = (m: Model): Unit[] => locationsOf(m).filter(unit => unit.parentId === undefined || !m.units.has(unit.parentId));
const statusOf = (m: Model, id: string): string | undefined => m.listed.get(id)?.status;
const inactive = (m: Model, id: string): boolean => { const status = statusOf(m, id); return status !== undefined && status.toLowerCase() !== 'active'; };
const brief = (unit: Unit): { id: string; name: string } => ({ id: unit.id, name: unit.name });
// Each name of the reporting list paired with the location of the same name, when the
// name belongs to exactly one location and one reporting entry.
export function pairByName(m: Model, reporting: Reporting[]): Map<string, string> {
  const count = (names: string[]): Map<string, number> => names.reduce((map, name) => map.set(name, (map.get(name) ?? 0) + 1), new Map<string, number>());
  const ours = count(locationsOf(m).map(unit => norm(unit.name))), theirs = count(reporting.map(entry => norm(entry.name)));
  const pairs = new Map<string, string>();
  for (const unit of locationsOf(m)) {
    const name = norm(unit.name);
    if (ours.get(name) === 1 && theirs.get(name) === 1) pairs.set(unit.id, reporting.find(entry => norm(entry.name) === name)!.id);
  }
  return pairs;
}

export const PARENTLESS_WARNING = (count: number): string => `${count} location${count === 1 ? ' has' : 's have'} no parent level. By Oracle's guide every location must be placed under a level (Portal Admin > Organizational Structure > Relationships); a location without one is under no user's level.`;
export const TOP_WARNING = (count: number): string => `${count} levels have no parent. By Oracle's guide there should be one top level, the enterprise, with every other level and location under it; locations under another top level are outside a user who is at the enterprise level.`;
function warnings(m: Model): string[] {
  const tops = topLevels(m).length, orphans = parentless(m).length;
  return [...(tops > 1 ? [TOP_WARNING(tops)] : []), ...(orphans ? [PARENTLESS_WARNING(orphans)] : [])];
}

// --- list -------------------------------------------------------------------------------
export interface ListFilter { outside?: string; name?: string; ref?: string }
export function listRows(m: Model, pairs: Map<string, string> | undefined, filter: ListFilter = {}): Record<string, unknown>[] {
  const under = filter.outside === undefined ? undefined : new Set(locationsUnder(m, filter.outside).map(unit => unit.id));
  return locationsOf(m).filter(unit => (under === undefined || !under.has(unit.id))
    && (filter.name === undefined || unit.name.toLowerCase().includes(filter.name.toLowerCase()))
    && (filter.ref === undefined || unit.locRef.toLowerCase() === filter.ref.toLowerCase()))
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map(unit => {
      const path = ancestors(m, unit.id), parent = unit.parentId === undefined ? undefined : m.units.get(unit.parentId);
      return { id: unit.id, name: unit.name, locRef: unit.locRef, ...(pairs ? { reportingId: pairs.get(unit.id) ?? null } : {}), status: statusOf(m, unit.id) ?? null,
        parentId: unit.parentId ?? null, parentName: parent?.name ?? null, topLevelId: path[0]?.id ?? null, path: path.map(level => level.name) };
    });
}

// --- tree -------------------------------------------------------------------------------
export function treeOf(m: Model, withLocations = false): Record<string, unknown> {
  const node = (level: Unit, seen: Set<string>): Record<string, unknown> => {
    seen.add(level.id);
    const kids = m.children.get(level.id) ?? [], direct = kids.filter(kid => !kid.level), all = locationsUnder(m, level.id);
    const levels = kids.filter(kid => kid.level && !seen.has(kid.id)).sort((a, b) => a.name.localeCompare(b.name));
    return { id: level.id, name: level.name, locRef: level.locRef, locations: all.length, direct: direct.length, inactive: all.filter(unit => inactive(m, unit.id)).length,
      ...(withLocations ? { items: direct.sort((a, b) => a.name.localeCompare(b.name)).map(unit => ({ id: unit.id, name: unit.name, locRef: unit.locRef, status: statusOf(m, unit.id) ?? null })) } : {}),
      levels: levels.map(child => node(child, seen)) };
  };
  const tops = topLevels(m), orphans = parentless(m), seen = new Set<string>();
  return {
    counts: { levels: [...m.units.values()].filter(unit => unit.level).length, locations: locationsOf(m).length, topLevels: tops.length, parentlessLocations: orphans.length,
      inactive: locationsOf(m).filter(unit => inactive(m, unit.id)).length },
    warnings: warnings(m),
    tree: tops.map((top, index) => ({ ...node(top, seen), ...(index > 0 ? { flag: `another top level beside ${tops[0]!.name} (${tops[0]!.id}); its locations are outside a user at that level` } : {}) })),
    parentlessLocations: orphans.sort((a, b) => Number(a.id) - Number(b.id)).map(unit => ({ id: unit.id, name: unit.name, locRef: unit.locRef, status: statusOf(m, unit.id) ?? null })),
  };
}

// --- access -----------------------------------------------------------------------------
/** Why a location is not under a level, in the words of the guide. */
export function reasons(m: Model, id: string, levelId: string): string[] {
  const unit = m.units.get(id)!, result: string[] = [];
  if (unit.parentId === undefined || !m.units.has(unit.parentId)) result.push('no parent');
  else {
    const top = topOf(m, id), own = topOf(m, levelId);
    result.push(top && own && top.id !== own.id ? 'under another top level' : 'under another branch');
  }
  if (inactive(m, id)) result.push('inactive');
  return result;
}
export function accessOf(m: Model, user: Record<string, unknown> & { orgLevelId: number }, reporting?: Reporting[]): Record<string, unknown> {
  const levelId = String(user.orgLevelId), level = m.units.get(levelId);
  const all = locationsOf(m), under = locationsUnder(m, levelId), underIds = new Set(under.map(unit => unit.id));
  const pairs = reporting ? pairByName(m, reporting) : undefined, visible = new Set(pairs ? [...pairs.keys()] : []);
  const row = (unit: Unit): Record<string, unknown> => {
    const parent = unit.parentId === undefined ? undefined : m.units.get(unit.parentId), top = topOf(m, unit.id);
    return { id: unit.id, name: unit.name, locRef: unit.locRef, status: statusOf(m, unit.id) ?? null, parentId: unit.parentId ?? null, parentName: parent?.name ?? null,
      topLevel: top && top.id !== unit.id ? brief(top) : null, ...(pairs ? { inReportingList: visible.has(unit.id) } : {}) };
  };
  const outside = all.filter(unit => !underIds.has(unit.id)).sort((a, b) => Number(a.id) - Number(b.id)).map(unit => ({ ...row(unit), reasons: reasons(m, unit.id, levelId) }));
  const tally = (list: { reasons: string[] }[]): Record<string, number> => list.flatMap(item => item.reasons).reduce((map, reason) => ({ ...map, [reason]: (map[reason] ?? 0) + 1 }), {} as Record<string, number>);
  const result: Record<string, unknown> = {
    user,
    level: level ? { id: level.id, name: level.name, type: level.level ? 'level' : 'location', path: ancestors(m, level.id).map(unit => unit.name), topLevel: level.parentId === undefined ? null : brief(topOf(m, level.id)!) }
      : { id: levelId, name: user.orgLevelName ?? null, inHierarchy: false },
    counts: { locations: all.length, underLevel: under.length, outsideLevel: outside.length, ...(reporting ? { reportingList: reporting.length, underLevelNotInReportingList: under.filter(unit => !visible.has(unit.id)).length } : {}) },
    outsideReasons: tally(outside),
  };
  if (!level) result.note = `The user's level ${levelId} is not in the hierarchy Oracle lists, so no location is counted under it.`;
  result.outside = outside;
  if (pairs) {
    const unpaired = reporting!.filter(entry => ![...pairs.values()].includes(entry.id));
    result.underLevelNotInReportingList = under.filter(unit => !visible.has(unit.id)).sort((a, b) => Number(a.id) - Number(b.id))
      .map(unit => ({ ...row(unit), reasons: inactive(m, unit.id) ? ['inactive'] : ['not known'] }));
    result.outsideButInReportingList = all.filter(unit => !underIds.has(unit.id) && visible.has(unit.id)).map(brief);
    result.reportingListUnmatched = unpaired.map(entry => ({ reportingId: entry.id, name: entry.name }));
  }
  result.hierarchy = { topLevels: topLevels(m).map(unit => ({ ...brief(unit), locations: locationsUnder(m, unit.id).length })), parentlessLocations: parentless(m).length, warnings: warnings(m) };
  result.summary = summary(level ? level.name : levelId, all.length, under.length, tally(outside));
  return result;
}
function summary(levelName: string, total: number, under: number, reasons_: Record<string, number>): string {
  const outside = total - under;
  if (!outside) return `All ${total} locations are under the user's level ${levelName}.`;
  const parts = Object.entries(reasons_).map(([reason, count]) => `${count} ${reason}`);
  return `${outside} of ${total} locations are not under the user's level ${levelName}, so the user does not see them: ${parts.join(', ')}. A location is seen by the users at its level and at every level above it; place it under a level in Portal Admin > Organizational Structure > Relationships.`;
}

// --- The commands -----------------------------------------------------------------------
interface Planned { method: 'GET' | 'POST'; url: string; note: string }
const HELP = `
The customer's organisational hierarchy, as the portal's Portal Admin > Organizational
Structure holds it: levels (a district, a region, the enterprise) and locations (the
restaurants), each placed under a parent level. A portal user is given one level, or
one location, and sees the locations under it. Everything here only reads.

  ra hierarchy list                     every location: IDs, reference, status, parent, path
  ra hierarchy list --outside <levelId> the locations that are not under a level
  ra hierarchy tree                     the levels with their counts; top levels and
                                        locations without a parent are flagged
  ra hierarchy show <id>                one location or level, with the reporting ID
  ra hierarchy access [--user <user>]   a user's level and role, and every location
                                        the user does not get, with the reason

Three IDs: "id" is the hierarchy's (orgLevelId), the one these commands and API accounts
take; "reportingId" is the one ra reports, ra subjects and ra checks take; "locRef" is
the location reference the customer sets, logged by the Transaction Services API.
`;
export function registerHierarchy(root_: Command, store: StateStore, setExit: (code: number) => void): void {
  const noun = root_.command('hierarchy').description('The organisational hierarchy (levels and locations) and a portal user\'s location access; reads only');
  noun.addHelpText('after', HELP);
  const options = (command: Command): Command => command.option('--dry-run', 'Validate and show the requests without network or renewal')
    .option('--quiet', 'Suppress HTTP diagnostics')
    .option('--timeout <seconds>', 'Positive timeout for each request, at most 300 seconds', value => {
      const seconds = Number(value);
      if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new CliError(Exit.usage, 'Timeout must be greater than zero and at most 300');
      return seconds;
    }, 30);

  // Shared steps: pin the company, answer a dry run offline, then read one answer at a time.
  const begin = async (operation: string, opts: Options, plan: (state: State) => Planned[], note?: string): Promise<{ key: string; session: Session } | undefined> => {
    let planned: Planned[] = [];
    const { key } = await pinCompany(store, state => { planned = plan(state); return read(state, LOCATIONS, opts.timeout); });
    if (opts.dryRun) { localResult(operation, { dryRun: true, company: key, networkSent: false, requests: planned, ...(note ? { note } : {}) }); setExit(Exit.ok); return undefined; }
    return { key, session: await openSession(store, key, opts) };
  };
  const get = async (session: Session, request: HttpRequest, operation: string, what: string, opts: Options): Promise<unknown> => {
    let answer;
    try { answer = await readJson(session.authorize(request), operation, opts.quiet, false); }
    catch (error) {
      if (error instanceof CliError && error.exitCode === Exit.network) throw new CliError(Exit.network, `Oracle did not deliver ${what}; no retry was made`, 'Check connectivity and try again.');
      throw error;
    }
    if (answer.value !== undefined) return answer.value;
    if (answer.exit === Exit.auth) throw new CliError(Exit.auth, `Oracle refused the saved login when reading ${what}; nothing else was sent`, 'Run ra auth login.');
    let code: string | undefined;
    try { const parsed = JSON.parse(answer.refusal?.toString('utf8') ?? '') as Record<string, unknown>; if (text(parsed.message) && /^[A-Z_]{3,60}$/.test(parsed.message)) code = parsed.message; } catch { /* not JSON */ }
    throw new CliError(answer.exit, `Oracle refused ${what} with HTTP ${answer.status}${code ? ` (${code})` : ''}; nothing else was sent`,
      answer.status === 403 ? 'The login\'s role may not read this. The whole hierarchy is read from the list Oracle offers for Business Intelligence API accounts; see ra docs hierarchy, "When Oracle refuses".' : undefined,
      { httpStatus: answer.status, ...(code ? { oracleMessage: code } : {}) });
  };
  const plan = (state: State, opts: Options, relative: string, note: string): Planned => ({ method: 'GET', url: read(state, relative, opts.timeout).url, note });
  const base = (state: State, opts: Options): Planned[] => [plan(state, opts, HIERARCHY, 'the hierarchy: every level and location with its parent'), plan(state, opts, LOCATIONS, 'every location with its status')];
  const readModel = async (session: Session, operation: string, opts: Options): Promise<Model> => {
    const hierarchy = readHierarchy(await get(session, read(session.state, HIERARCHY, opts.timeout), `${operation} hierarchy`, 'the hierarchy', opts));
    const listed = readLocations(await get(session, read(session.state, LOCATIONS, opts.timeout), `${operation} locations`, 'the list of locations', opts));
    return model(hierarchy, listed);
  };
  const levelId = (value: string, flag: string): string => {
    if (!ID.test(value.trim())) throw new CliError(Exit.usage, `${flag} takes the hierarchy ID of a level or location, a number such as 1001`, 'ra hierarchy tree lists the levels with their IDs.');
    return value.trim();
  };

  options(noun.command('list').description('[read-only][network] Every location with its hierarchy ID, reporting ID, location reference, status, parent level and path'))
    .option('--outside <levelId>', 'Only the locations that are not under this level')
    .option('--name <text>', 'Only locations whose name contains the text; case is ignored')
    .option('--ref <locRef>', 'Only the location with this location reference; case is ignored')
    .addHelpText('after', `
Examples:
  ra hierarchy list
  ra hierarchy list --outside 1001
  ra hierarchy list --ref 101

One location per line:
  id           the hierarchy ID (orgLevelId): what ra hierarchy show and API accounts take
  name         the location's name
  locRef       the location reference the customer sets (the stsg2 API log shows it)
  reportingId  the ID ra reports, ra subjects and ra checks take; null when this login's
               reporting list has no location of that name (one it may not see)
  status       Active or Inactive
  parentId, parentName   the level it is placed under; null when it has none
  topLevelId   the top level it is under; null when it has no parent
  path         the levels from the top level down to its parent
Three requests: the hierarchy, the list of locations, and this login's reporting list.
`)
    .action(async (opts: Options & { outside?: string; name?: string; ref?: string }) => {
      const filter: ListFilter = {};
      if (opts.outside !== undefined) filter.outside = levelId(opts.outside, '--outside');
      if (opts.name !== undefined) { if (!opts.name.trim()) throw new CliError(Exit.usage, '--name needs a text'); filter.name = opts.name.trim(); }
      if (opts.ref !== undefined) { if (!opts.ref.trim()) throw new CliError(Exit.usage, '--ref needs a location reference'); filter.ref = opts.ref.trim(); }
      const operation = 'hierarchy list';
      const started = await begin(operation, opts, state => [...base(state, opts), plan(state, opts, REPORTING, 'the locations this login can read data for, for the reporting IDs')]);
      if (!started) return;
      const m = await readModel(started.session, operation, opts);
      if (filter.outside !== undefined && !m.units.has(filter.outside)) throw new CliError(Exit.usage, `${filter.outside} is not a level or location in the hierarchy; nothing more was read`, 'ra hierarchy tree lists the levels with their IDs.');
      const reporting = readReporting(await get(started.session, read(started.session.state, REPORTING, opts.timeout), `${operation} reporting`, 'the reporting list of locations', opts));
      const locations = listRows(m, pairByName(m, reporting), filter);
      tableResult(operation, { company: started.key, ...(filter.outside ? { outside: brief(m.units.get(filter.outside)!) } : {}), ...(filter.name ? { name: filter.name } : {}), ...(filter.ref ? { ref: filter.ref } : {}),
        count: locations.length, of: locationsOf(m).length, warnings: warnings(m), locations });
      setExit(Exit.ok);
    });

  options(noun.command('tree').description('[read-only][network] The levels with their locations counted; extra top levels and locations without a parent are flagged'))
    .option('--locations', 'List each level\'s own locations too')
    .addHelpText('after', `
Examples:
  ra hierarchy tree
  ra hierarchy tree --locations

counts      levels, locations, top levels, locations without a parent, inactive locations
warnings    what does not follow Oracle's guide: more than one top level, locations
            without a parent level
tree        the top levels, the one with the most locations first, each with
            id, name, locRef, locations (all under it), direct (its own), inactive,
            items (its own locations, with --locations) and levels (its child levels).
            Every top level after the first carries a "flag".
parentlessLocations   the locations without a parent level: under no level, so under
            no user's level.
Two requests: the hierarchy and the list of locations.
`)
    .action(async (opts: Options & { locations?: boolean }) => {
      const operation = 'hierarchy tree';
      const started = await begin(operation, opts, state => base(state, opts));
      if (!started) return;
      const m = await readModel(started.session, operation, opts);
      tableResult(operation, { company: started.key, ...treeOf(m, opts.locations === true) });
      setExit(Exit.ok);
    });

  options(noun.command('show <id>').description('[read-only][network] One location or level: its fields, the reporting ID, its path and, for a level, its counts'))
    .addHelpText('after', `
Examples:
  ra hierarchy show 1001

<id> is the hierarchy ID (orgLevelId), as ra hierarchy list and tree print it. It is
checked against the hierarchy first; a reporting ID or a location reference is refused,
with the location it may stand for.

"unit" holds Oracle's fields: orgLevelId, orgLevelName, orgLocationRef (the location
reference), orgLevelType (Location or Level), status, parentOrgLevelId (0: none), and
for a location locationId (the reporting ID), sourceName and sourceVersion (the POS it
comes from), timeZoneId, the address, and Oracle's IDs for country, currency, calendar
and the rest. "path" is the levels above it, from the top level down. For a level,
"locations" counts the locations under it.
Two requests: the hierarchy, then the unit.
`)
    .action(async (value: string, opts: Options) => {
      const id = levelId(value, '<id>'), operation = 'hierarchy show';
      const started = await begin(operation, opts, state => [plan(state, opts, HIERARCHY, 'the hierarchy, to check the ID and give the path'), plan(state, opts, detailPath(id), 'the location or level')]);
      if (!started) return;
      const { session } = started;
      const m = model(readHierarchy(await get(session, read(session.state, HIERARCHY, opts.timeout), `${operation} hierarchy`, 'the hierarchy', opts)));
      const unit = m.units.get(id);
      if (!unit) {
        const byRef = locationsOf(m).filter(entry => entry.locRef.toLowerCase() === id.toLowerCase());
        throw new CliError(Exit.usage, `${id} is not the hierarchy ID of a level or location; nothing more was read`,
          `${byRef.length === 1 ? `It is the location reference of ${byRef[0]!.id} (${byRef[0]!.name}). ` : ''}The hierarchy ID is the "id" of ra hierarchy list or tree; a reporting ID can be looked up there as "reportingId".`);
      }
      const detail = readDetail(await get(session, read(session.state, detailPath(id), opts.timeout), `${operation} unit`, 'the location or level', opts), id);
      const under = locationsUnder(m, id);
      tableResult(operation, { company: started.key, id, type: unit.level ? 'level' : 'location', unit: detail, path: ancestors(m, id).map(brief),
        ...(unit.level ? { locations: under.length, levels: (m.children.get(id) ?? []).filter(child => child.level).map(brief) } : {}),
        ...(unit.parentId === undefined ? { warning: unit.level ? 'This level has no parent: it is a top level.' : PARENTLESS_WARNING(1) } : {}) });
      setExit(Exit.ok);
    });

  options(noun.command('access').description('[read-only][network] A user\'s level, role and admin flags, and every location the user does not get, with the reason'))
    .option('--user <user>', 'Another portal user, by the user name they sign in with or by opUserId; default the logged-in user')
    .addHelpText('after', `
Examples:
  ra hierarchy access
  ra hierarchy access --user Synthetic_User

Answers "this user is at the enterprise level, so why can they not see these locations?"
  user        the user's user name, opUserId, active, lockedFlag, role (roleId, roleName),
              hierarchyAdminRoleFlag and funcAdminRoleFlag, the level they are given
              (orgLevelId, orgLevelName), revCenterSelect and revenueCenterIds (their
              revenue centres) and reportingHierarchyId (0: the organisation's default).
              No name, e-mail address or other personal field.
  level       that level in the hierarchy: its type, path and top level
  counts      all locations, those under the level, those outside it
  outsideReasons   how many locations are outside for each reason
  outside     every location not under the level, with reasons:
                "no parent"                the location is placed under no level
                "under another top level"  it hangs under a top level other than the user's
                "under another branch"     it is under the same top level, not under the user's level
                "inactive"                 Oracle lists it as Inactive (said beside the others)
  hierarchy   the top levels with their counts, and warnings
  summary     the answer in one sentence
For the logged-in user, the locations are also compared with the list this login can
actually read data for (the iQuery list behind ra subjects), paired by name:
inReportingList on each location, underLevelNotInReportingList (under the level and
still not seen), outsideButInReportingList, and reportingListUnmatched. Another user's
own lists cannot be read, so with --user this comparison is left out.
Four requests for the logged-in user; with --user a user name, one more (the People
search, a POST that only reads); with an opUserId, three.
`)
    .action(async (opts: Options & { user?: string }) => {
      const operation = 'hierarchy access';
      const given = opts.user?.trim();
      if (opts.user !== undefined && (!given || given.length > 100 || /[\u0000-\u001f\u007f]/.test(given))) throw new CliError(Exit.usage, '--user takes the user name a person signs in with, or their opUserId');
      const byId = given !== undefined && UUID.test(given);
      const started = await begin(operation, opts, state => [
        ...(given === undefined ? [plan(state, opts, PROFILE, 'the logged-in user')]
          : [...(byId ? [] : [{ method: 'POST' as const, url: search(state, given).url, note: 'the People search, a read: the opUserId of the user name' }]),
            byId ? plan(state, opts, userPath(given), 'the user') : { method: 'GET' as const, url: read(state, PROFILE).url.replace(/profile$/, userPath('{opUserId}')), note: 'the user found by the search' }]),
        ...base(state, opts), ...(given === undefined ? [plan(state, opts, REPORTING, 'the locations this login can read data for')] : [])]);
      if (!started) return;
      const { key, session } = started;
      let opUserId: string | undefined;
      if (given !== undefined) opUserId = byId ? given : findUser(await get(session, search(session.state, given, opts.timeout), `${operation} search`, 'the People search', opts), given);
      const user = readUser(await get(session, read(session.state, opUserId === undefined ? PROFILE : userPath(opUserId), opts.timeout), `${operation} user`, 'the user', opts));
      const m = await readModel(session, operation, opts);
      const reporting = given === undefined ? readReporting(await get(session, read(session.state, REPORTING, opts.timeout), `${operation} reporting`, 'the reporting list of locations', opts)) : undefined;
      tableResult(operation, { company: key, ...(given === undefined ? { who: 'the logged-in user' } : { who: 'another user; the reporting list is not compared' }), ...accessOf(m, user, reporting) });
      setExit(Exit.ok);
    });
}
