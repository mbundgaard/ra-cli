import { Command } from 'commander';
import { StateStore, type State } from './state.js';
import { apiRequest, openSession, pinCompany, readJson, type Options, type Session } from './execute.js';
import { CliError, Exit, localResult, tableResult } from './output.js';
import type { HttpRequest } from './transport.js';

// API accounts: the accounts integrations use to call the customer's Simphony APIs. In
// the portal this is Administration, API Accounts. This module reads: it sends GET
// requests under enterprise/v1/apiaccounts, biapiaccounts and cncapiaccounts and
// nothing else. Every form of request here was first sent to Oracle and judged by the
// answer; the evidence is in docs/API-ACCOUNTS-NOTES.md. The verbs that change
// something are in api-account-writes.ts, with their own request builder.

// The account types. Oracle has no list of them: its page holds these three, each with
// its own family of paths and its own flag that says whether the company has that API.
export interface AccountType { type: 'STS' | 'BI' | 'CNC'; api: string; family: string; flag: string; list: string; detail(userId: string): string }
export const TYPES: readonly AccountType[] = [
  { type: 'STS', api: 'Simphony Transaction Services', family: 'apiaccounts', flag: 'simphonyEnabled', list: 'apiaccounts?type=STS', detail: id => `apiaccounts/${id}?type=STS` },
  { type: 'BI', api: 'Business Intelligence API', family: 'biapiaccounts', flag: 'biApiEnabled', list: 'biapiaccounts?type=BI', detail: id => `biapiaccounts/${id}?type=BI` },
  { type: 'CNC', api: 'Configuration and Content API', family: 'cncapiaccounts', flag: 'cncapiEnabled', list: 'cncapiaccounts', detail: id => `cncapiaccounts/${id}` },
];
const TYPE_VALUES = TYPES.map(type => type.type).join(', ');
export function accountType(value: string | undefined, required = true): AccountType | undefined {
  if (value === undefined) {
    if (required) throw new CliError(Exit.usage, `--type is required: one of ${TYPE_VALUES}`, 'ra api-accounts types says which of them Oracle offers for the company.');
    return undefined;
  }
  const found = TYPES.find(type => type.type === value.trim().toUpperCase());
  if (!found) throw new CliError(Exit.usage, `--type takes one of: ${TYPE_VALUES}`, 'ra api-accounts types says which of them Oracle offers for the company.');
  return found;
}

export function root(state: State): string {
  if (!state.auth.orgName || !/^[A-Za-z0-9_-]+$/.test(state.auth.orgName)) throw new CliError(Exit.usage, 'Enterprise shortname must contain only letters, numbers, underscores or hyphens');
  return `/${state.auth.orgName}/enterprise/v1`;
}
// The one place a request of this module is built. It has no body, so it is a GET, and
// it stays inside the three account families and off their two action routes.
export function read(state: State, relative: string, timeout?: number): HttpRequest {
  if (!/^(apiaccounts|biapiaccounts|cncapiaccounts)(?=[/?]|$)/.test(relative) || /sendApiDetails|retry/i.test(relative)) throw new CliError(1, 'Not a read of the API account families; nothing was sent');
  return apiRequest(state, `${root(state)}/${relative}`, undefined, timeout);
}
function unexpected(what: string): CliError {
  return new CliError(Exit.api, `Oracle's answer for ${what} has an unexpected shape; contents withheld`);
}
export const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string';

// --- Which types the company has -------------------------------------------------------
// Each family answers getAvailableFeatures with the same four flags, and only its own was
// seen true. A flag that is true and belongs to no type known here is reported by name.
export interface Features { enabled: boolean; unknown: string[] }
export function readFeatures(answer: unknown, type: AccountType): Features {
  if (!record(answer) || typeof answer[type.flag] !== 'boolean') throw unexpected(`the ${type.type} features`);
  return { enabled: answer[type.flag] as boolean, unknown: Object.keys(answer).filter(key => answer[key] === true && !TYPES.some(known => known.flag === key) && /^[A-Za-z0-9_]{1,40}$/.test(key)) };
}

// --- Accounts --------------------------------------------------------------------------
// One account, under Oracle's names. Only the fields named here are passed on, each only
// in the form it was seen in, so nothing unknown is printed should Oracle ever add a
// field. No answer read so far held a password, a secret or a token.
type Kind = 'string' | 'boolean' | 'number' | 'strings' | 'ids' | 'roles';
const FIELDS: Record<string, Kind> = { userId: 'string', username: 'string', type: 'string', isUserDisabled: 'boolean', creationStatus: 'boolean', isClientDisabled: 'boolean', activeTokens: 'number', lastSignIn: 'string',
  email: 'string', clientId: 'string', clientName: 'string', clientScope: 'string', clientScopes: 'strings', orgShortName: 'string', authenticationServer: 'string', applicationServer: 'string', redirectURLs: 'strings',
  isOrgAccessAllowed: 'boolean', islocationLevel: 'boolean', orgLevelId: 'number', locationIdList: 'ids', locationRefList: 'strings', roles: 'roles' };
// What a line of the list holds. The detail holds every field above.
const LIST_FIELDS = ['userId', 'username', 'type', 'isUserDisabled', 'creationStatus', 'isClientDisabled', 'activeTokens', 'lastSignIn', 'clientId', 'clientScope', 'clientScopes', 'orgLevelId', 'locationIdList'];
export interface Role { objectNum: number; hierUnitId: number }
export type Account = Record<string, unknown> & { userId: string; username: string; type: string; status: Status };
export type Status = 'active' | 'inactive' | 'failed';
// The status the portal's page shows. Oracle does not send it: the page works it out
// from two fields, and so does this.
export const accountStatus = (account: Record<string, unknown>): Status => account.creationStatus === true ? (account.isUserDisabled === true ? 'inactive' : 'active') : 'failed';
function pick(value: unknown, kind: Kind): unknown {
  if (kind === 'string') return text(value) ? value : undefined;
  if (kind === 'boolean') return typeof value === 'boolean' ? value : undefined;
  if (kind === 'number') return typeof value === 'number' ? value : undefined;
  if (!Array.isArray(value)) return undefined;
  if (kind === 'strings') return value.filter(text);
  if (kind === 'ids') return value.filter(item => typeof item === 'number' || text(item));
  return value.filter((item): item is Record<string, unknown> => record(item) && typeof item.objectNum === 'number' && typeof item.hierUnitId === 'number').map((item): Role => ({ objectNum: item.objectNum as number, hierUnitId: item.hierUnitId as number }));
}
function account(entry: unknown, type: AccountType, fields: readonly string[], what: string): Account {
  // The user ID goes into the path of the detail request, so its form is checked.
  if (!record(entry) || !text(entry.userId) || !/^[A-Za-z0-9-]{1,64}$/.test(entry.userId) || !text(entry.username) || entry.type !== type.type) throw unexpected(what);
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    const value = pick(entry[field], FIELDS[field]!);
    if (value !== undefined) result[field] = value;
    if (field === 'type') result.status = accountStatus(entry);
  }
  return result as Account;
}
export function readAccounts(answer: unknown, type: AccountType): Account[] {
  if (!Array.isArray(answer)) throw unexpected(`the list of ${type.type} accounts`);
  return answer.map(entry => account(entry, type, LIST_FIELDS, `the list of ${type.type} accounts`));
}
export function readAccount(answer: unknown, type: AccountType, userId: string): Account {
  const read = account(answer, type, Object.keys(FIELDS), `the ${type.type} account`);
  if (read.userId !== userId) throw unexpected(`the ${type.type} account`);
  return read;
}
// An account is named by its user ID or by its account name. Oracle's page finds accounts
// by a part of the name; here the name must be whole, so one command means one account.
export function findAccount(accounts: readonly Account[], given: string, type: AccountType): Account {
  const lower = given.toLowerCase();
  const byId = accounts.filter(entry => entry.userId.toLowerCase() === lower);
  if (byId.length === 1) return byId[0]!;
  const exact = accounts.filter(entry => entry.username === given), named = exact.length === 1 ? exact : accounts.filter(entry => entry.username.toLowerCase() === lower);
  if (named.length === 1) return named[0]!;
  if (named.length > 1) throw new CliError(Exit.usage, `${named.length} ${type.type} accounts are named ${JSON.stringify(given)}; nothing more was read`, `Give the userId instead: ${named.map(entry => entry.userId).join(', ')}.`);
  const partial = accounts.filter(entry => entry.username.toLowerCase().includes(lower));
  throw new CliError(Exit.usage, `No ${type.type} account has the name or userId ${JSON.stringify(given)}; nothing more was read`,
    `${partial.length ? `${partial.length} of the ${accounts.length} ${type.type} accounts have it in their name${partial.length > 5 ? ', among them' : ''}: ${partial.slice(0, 5).map(entry => entry.username).join(', ')}. Give the whole name.` : `Oracle lists ${accounts.length} ${type.type} accounts: ra api-accounts list --type ${type.type}.`} An account belongs to one type; the others are ${TYPES.filter(other => other !== type).map(other => other.type).join(' and ')}.`);
}
export function accountName(value: string): string {
  if (!value.trim() || value.length > 100 || /[\u0000-\u001f\u007f]/.test(value)) throw new CliError(Exit.usage, 'The account is its userId or its whole account name, as printed by ra api-accounts list');
  return value.trim();
}

// An account's fields in the order they are printed.
const SHOWN = ['userId', 'username', 'type', 'status', 'isUserDisabled', 'creationStatus', 'isClientDisabled', 'activeTokens', 'lastSignIn', 'email', 'clientId', 'clientName', 'orgShortName', 'authenticationServer', 'applicationServer', 'redirectURLs',
  'clientScope', 'clientScopes', 'isOrgAccessAllowed', 'islocationLevel', 'orgLevelId', 'locationIdList', 'locationRefList', 'roles'];
export const shown = (detail: Account): Record<string, unknown> => Object.fromEntries(SHOWN.filter(field => detail[field] !== undefined).map(field => [field, detail[field]]));

// --- What Oracle offers for a type -----------------------------------------------------
export interface Connection { enterpriseShortName?: string; authenticationServer?: string; applicationServer?: string }
export function readConnection(answer: unknown): Connection {
  if (!record(answer)) throw unexpected('the connection values');
  const result: Connection = {};
  for (const field of ['enterpriseShortName', 'authenticationServer', 'applicationServer'] as const) if (text(answer[field])) result[field] = answer[field];
  return result;
}
// The client scope of a Transaction Services account: Oracle's values, in its order.
export function readClientScope(answer: unknown): string[] {
  if (!record(answer) || !Array.isArray(answer.string) || !answer.string.every(text)) throw unexpected('the client scope values');
  return answer.string;
}
// The data access permissions of a Business Intelligence account: two groups, each with
// its permissions. Oracle sends keys of its own texts as titles, not the texts.
export interface Permission { id: string; title: string; group: string }
export interface Permissions { groups: { id: string; title: string }[]; items: Permission[] }
export function readPermissions(answer: unknown): Permissions {
  const named = (value: unknown): value is { title: string; attr: { id: string } } => record(value) && text(value.title) && record(value.attr) && text(value.attr.id);
  if (!record(answer) || !Array.isArray(answer.items)) throw unexpected('the permissions');
  const result: Permissions = { groups: [], items: [] };
  for (const group of answer.items) {
    if (!named(group) || !Array.isArray((group as Record<string, unknown>).children)) throw unexpected('the permissions');
    result.groups.push({ id: group.attr.id, title: group.title });
    for (const child of (group as unknown as { children: unknown[] }).children) {
      if (!named(child)) throw unexpected('the permissions');
      result.items.push({ id: child.attr.id, title: child.title, group: group.title });
    }
  }
  return result;
}
// Which of the two groups an account's permissions amount to, as the portal's page
// decides it: any permission of the totals group means totals and definitions.
export const TOTALS = /\.totalsAndDefinitions$/, DEFINITIONS = /\.definitionsOnly$/;
export function dataAccess(scopes: readonly string[], permissions: Permissions): string | null {
  const group = (pattern: RegExp): Permission[] => permissions.items.filter(item => pattern.test(item.group));
  if (group(TOTALS).some(item => scopes.includes(item.id))) return 'totalsAndDefinitions';
  return group(DEFINITIONS).some(item => scopes.includes(item.id)) ? 'definitionsOnly' : null;
}
// A location or a level of the customer's hierarchy, as the account families list them.
// type 0 is a location, anything else a level. One entry holds the ID an account is
// limited by, the name and the location reference together.
export interface Place { id: string; locationName: string; locRef: string; numTotalLocations?: number; parentId?: string; parentLabel?: string }
export interface Places { locations: Place[]; levels: Place[] }
export function readPlaces(answer: unknown): Places {
  if (!Array.isArray(answer)) throw unexpected('the locations');
  const result: Places = { locations: [], levels: [] };
  for (const entry of answer) {
    if (!record(entry) || !(text(entry.id) || typeof entry.id === 'number') || !text(entry.locationName) || typeof entry.type !== 'number') throw unexpected('the locations');
    const level = entry.type !== 0;
    (level ? result.levels : result.locations).push({ id: String(entry.id), locationName: entry.locationName, locRef: text(entry.locRef) ? entry.locRef : '',
      ...(level && typeof entry.numTotalLocations === 'number' ? { numTotalLocations: entry.numTotalLocations } : {}),
      ...(text(entry.parentId) || typeof entry.parentId === 'number' ? { parentId: String(entry.parentId) } : {}), ...(text(entry.parentLabel) ? { parentLabel: entry.parentLabel } : {}) });
  }
  return result;
}
// A name of Simphony's configuration comes as one text per language.
function translated(value: unknown): string {
  if (!record(value)) return '';
  const texts = [value['en-US'], ...Object.values(value)].filter((item): item is string => text(item) && item.trim() !== '');
  return texts[0] ?? '';
}
export interface SimphonyRole { objectNum: number; name: string }
export function readRoles(answer: unknown): SimphonyRole[] {
  if (!Array.isArray(answer)) throw unexpected('the roles');
  return answer.map(entry => {
    if (!record(entry) || typeof entry.objectNum !== 'number') throw unexpected('the roles');
    return { objectNum: entry.objectNum, name: translated(entry.name) };
  });
}
// The units of Simphony's hierarchy a Configuration and Content account can be given a
// role at. Oracle sends a tree in which a location is repeated under every zone it
// belongs to; here each unit is listed once, with every unit it sits under.
export interface Unit { hierUnitId: number; hierType: string; name: string; hierUnitObjNum?: number; parentHierUnitIds: number[] }
export function readUnits(answer: unknown): Unit[] {
  if (!record(answer) || !Array.isArray(answer.items)) throw unexpected('the hierarchy');
  const units = new Map<number, Unit>();
  let seen = 0;
  const walk = (node: unknown, depth: number): void => {
    if (!record(node) || typeof node.hierUnitId !== 'number' || !text(node.hierType) || depth > 40 || ++seen > 500_000) throw unexpected('the hierarchy');
    let unit = units.get(node.hierUnitId);
    if (!unit) { unit = { hierUnitId: node.hierUnitId, hierType: node.hierType, name: translated(node.name), ...(typeof node.hierUnitObjNum === 'number' ? { hierUnitObjNum: node.hierUnitObjNum } : {}), parentHierUnitIds: [] }; units.set(unit.hierUnitId, unit); }
    if (typeof node.parentHierUnitId === 'number' && node.parentHierUnitId !== 0 && !unit.parentHierUnitIds.includes(node.parentHierUnitId)) unit.parentHierUnitIds.push(node.parentHierUnitId);
    if (node.nodes !== undefined) { if (!Array.isArray(node.nodes)) throw unexpected('the hierarchy'); for (const child of node.nodes) walk(child, depth + 1); }
  };
  for (const item of answer.items) walk(item, 0);
  return [...units.values()];
}
const isRevenueCenter = (unit: Unit): boolean => unit.hierType.toLowerCase() === 'rvc';

// The requests of options, and of the names show adds to an account.
export const PLACES: Record<'STS' | 'BI', string> = { STS: 'apiaccounts/getAllLocationsAndHierarchies?type=locations', BI: 'biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy' };
export const SCOPES: Record<'STS' | 'BI', string> = { STS: 'apiaccounts/clientScope?type=STS', BI: 'biapiaccounts/clientScope?type=BI' };
const ROLES = 'cncapiaccounts/getCnCRoles', UNITS = 'cncapiaccounts/getAllLocationsAndHierarchies';
const connection = (type: AccountType): string => `${type.family}/getConnectionValues`, features = (type: AccountType): string => `${type.family}/getAvailableFeatures`;
export interface Planned { relative: string; note: string; label?: string; post?: boolean; address?: (state: State) => string }

// A list of accounts was seen to take Oracle 36 seconds, and every command for one
// account reads a list first. So this noun waits longer for an answer than the others.
export const DEFAULT_TIMEOUT = 120;
export function accountOptions(command: Command): Command {
  return command.option('--dry-run', 'Validate and show the requests without network or renewal')
    .option('--quiet', 'Suppress HTTP diagnostics')
    .option('--timeout <seconds>', 'Positive timeout for each request, at most 300 seconds', value => {
      const seconds = Number(value);
      if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new CliError(Exit.usage, 'Invalid timeout');
      return seconds;
    }, DEFAULT_TIMEOUT);
}

// What an account may reach, with the names Oracle's lists give its IDs.
export function stsAccess(detail: Account, places?: Places): Record<string, unknown> {
  if (detail.isOrgAccessAllowed !== false) return { locationScope: 'all' };
  const ids = (detail.locationIdList as (string | number)[] | undefined ?? []).map(String);
  return { locationScope: 'selected', locations: ids.map(id => places?.locations.find(place => place.id === id) ?? { id, listed: false }) };
}
export function biAccess(detail: Account, places: Places, permissions: Permissions): Record<string, unknown> {
  const scopes = detail.clientScopes as string[] | undefined ?? [];
  const granted = scopes.map(id => permissions.items.find(item => item.id === id) ?? { id, listed: false });
  const head = { dataAccess: dataAccess(scopes, permissions), permissions: granted };
  if (detail.islocationLevel === true) {
    const id = detail.orgLevelId === undefined ? undefined : String(detail.orgLevelId);
    return { locationScope: 'level', level: id === undefined ? null : places.levels.find(place => place.id === id) ?? places.locations.find(place => place.id === id) ?? { id, listed: false }, ...head };
  }
  const ids = (detail.locationIdList as (string | number)[] | undefined ?? []).map(String);
  return { locationScope: 'locations', locations: ids.map(id => places.locations.find(place => place.id === id) ?? places.levels.find(place => place.id === id) ?? { id, listed: false }), ...head };
}
export function cncAccess(detail: Account, roles: readonly SimphonyRole[], units: readonly Unit[]): Record<string, unknown> {
  return { roles: (detail.roles as Role[] | undefined ?? []).map(role => {
    const unit = units.find(entry => entry.hierUnitId === role.hierUnitId), named = roles.find(entry => entry.objectNum === role.objectNum);
    return { objectNum: role.objectNum, role: named?.name ?? null, hierUnitId: role.hierUnitId, hierType: unit?.hierType ?? null, unit: unit?.name ?? null };
  }) };
}

const HELP = `
An API account is what an integration signs in with to call one of the customer's
Simphony APIs. The portal shows them under Administration, API Accounts. An account
belongs to one type, and each type is one API:

  STS   Simphony Transaction Services
  BI    Business Intelligence API
  CNC   Configuration and Content API

  ra api-accounts types                          which of the types Oracle offers for the company
  ra api-accounts list [--type <type>]           the accounts, of one type or of every type offered
  ra api-accounts show <account> --type <type>   one account: status, client ID, email, what it may reach
  ra api-accounts options --type <type>          what Oracle offers for that type: permissions, locations

Those four only read. These change something, and send nothing without --confirm:

  ra api-accounts create --type BI ...               a new Business Intelligence account
  ra api-accounts update <account> --type BI ...     its email address, level or locations, permissions
  ra api-accounts send-details <account> --type BI   Oracle mails the account's connection details
  ra api-accounts reset-password <account> --type <type>   Oracle mails a link to reset the password

Without --confirm each of them reads, checks and prints the request it would send.
Creating and changing work for BI accounts only. Disabling, enabling and deleting an
account are not possible yet.
An account's output holds its client ID and email address, never a password or a
secret: Oracle does not send one, and mails every password link itself.
`;

// The reading steps every command of the noun shares, the write verbs included.
export type AccountReader = ReturnType<typeof accountReader>;
export function accountReader(store: StateStore, setExit: (code: number) => void) {
  // A planned POST is only ever printed here, by a dry run; it is built for sending elsewhere.
  const url = (state: State, request: Planned, opts: Options): string => request.address ? request.address(state) : request.post ? apiRequest(state, `${root(state)}/${request.relative}`, '', opts.timeout).url : read(state, request.relative, opts.timeout).url;
  const dry = (operation: string, key: string, state: State, opts: Options, planned: Planned[], note?: string): void => {
    localResult(operation, { dryRun: true, company: key, networkSent: false, requests: planned.map(request => ({ method: request.post ? 'POST' : 'GET', url: url(state, request, opts), note: request.note })), ...(note ? { note } : {}) });
    setExit(Exit.ok);
  };
  // Reads one answer. Undefined when Oracle did not deliver it: its answer is then printed
  // unchanged, a line on stderr says what was being read, and the exit code is set.
  const get = async (session: Session, relative: string, operation: string, what: string, opts: Options, hint = ''): Promise<unknown> => {
    let answer;
    try { answer = await readJson(session.authorize(read(session.state, relative, opts.timeout)), operation, opts.quiet); }
    catch (error) {
      if (error instanceof CliError && error.exitCode === Exit.network) throw new CliError(Exit.network, `Oracle did not deliver ${what}; no retry was made`, 'Check connectivity. A list of accounts was seen to take Oracle more than half a minute: raise --timeout (at most 300) if the connection is fine.');
      throw error;
    }
    if (answer.value === undefined) { process.stderr.write(`[ra ${operation}] Oracle did not deliver ${what}; its answer is printed unchanged. Nothing else was sent.${hint ? ` ${hint}` : ''}\n`); setExit(answer.exit); return undefined; }
    return answer.value;
  };
  // The shared start of list, show and options for one type: pin the company, answer a
  // dry run offline, then ask Oracle whether the company has that type at all.
  const begin = async (operation: string, type: AccountType, opts: Options, planned: Planned[], note?: string): Promise<{ key: string; session: Session } | undefined> => {
    const first: Planned = { relative: features(type), note: `whether Oracle offers ${type.type} accounts for the company` };
    let state: State | undefined;
    const { key } = await pinCompany(store, pinned => { state = pinned; return read(pinned, first.relative, opts.timeout); });
    if (opts.dryRun) { dry(operation, key, state!, opts, [first, ...planned], note); return undefined; }
    const session = await openSession(store, key, opts);
    const answer = await get(session, first.relative, `${operation} features`, `the ${type.type} features`, opts);
    if (answer === undefined) return undefined;
    if (!readFeatures(answer, type).enabled) throw new CliError(Exit.usage, `Oracle does not offer ${type.type} accounts (${type.api}) for this company: ${type.flag} is false; nothing else was read`, 'ra api-accounts types says which types it offers.');
    return { key, session };
  };
  const listOf = async (session: Session, type: AccountType, label: string, opts: Options): Promise<Account[] | undefined> => {
    const answer = await get(session, type.list, label, `the list of ${type.type} accounts`, opts);
    return answer === undefined ? undefined : readAccounts(answer, type);
  };
  return { dry, get, begin, listOf };
}

export function registerApiAccounts(root_: Command, store: StateStore, setExit: (code: number) => void): void {
  const noun = root_.command('api-accounts').description('The accounts integrations use to call the customer\'s Simphony APIs: list and read them, see what Oracle offers, create and change Business Intelligence accounts');
  noun.addHelpText('after', HELP);
  const { dry, get, begin, listOf } = accountReader(store, setExit);
  // Oracle's flag for every type. A family that refuses the question is reported as not
  // offered, with the status, the way the portal's page hides such a type.
  interface Offered { type: string; api: string; flag: string; enabled: boolean; http?: number }
  const offered = async (session: Session, operation: string, opts: Options): Promise<{ types: Offered[]; unknown: string[] }> => {
    const types: Offered[] = [], unknown = new Set<string>();
    for (const type of TYPES) {
      const answer = await readJson(session.authorize(read(session.state, features(type), opts.timeout)), `${operation} ${type.type} features`, opts.quiet, false);
      if (answer.exit === Exit.auth) throw new CliError(Exit.auth, 'Oracle no longer accepts the saved login; nothing else was sent', 'Run ra auth login.');
      if (answer.value === undefined) { types.push({ type: type.type, api: type.api, flag: type.flag, enabled: false, http: answer.status ?? 0 }); continue; }
      const read_ = readFeatures(answer.value, type);
      types.push({ type: type.type, api: type.api, flag: type.flag, enabled: read_.enabled });
      for (const flag of read_.unknown) unknown.add(flag);
    }
    return { types, unknown: [...unknown] };
  };
  const notes = (found: { types: Offered[]; unknown: string[] }): string[] => [
    ...found.types.filter(type => type.http !== undefined).map(type => `Oracle answered HTTP ${type.http} when asked whether the company has ${type.type} accounts; the type is shown as not offered. The login may lack the right to see it.`),
    ...(found.unknown.length ? [`Oracle reports ${found.unknown.join(', ')} as true. This version knows no account type for it.`] : [])];
  const featurePlan: Planned[] = TYPES.map(type => ({ relative: features(type), note: `whether Oracle offers ${type.type} accounts for the company` }));

  accountOptions(noun.command('types').description('[read-only][network] The account types, and which of them Oracle offers for the company'))
    .addHelpText('after', `
One line per type: the value --type takes, the API it gives access to, and "enabled":
whether Oracle offers accounts of that type for the active company. "flag" is the name
of Oracle's own field behind it. Three requests, one per type.
`)
    .action(async (opts: Options) => {
      let state: State | undefined;
      const { key } = await pinCompany(store, pinned => { state = pinned; return read(pinned, featurePlan[0]!.relative, opts.timeout); });
      if (opts.dryRun) { dry('api-accounts types', key, state!, opts, featurePlan); return; }
      const found = await offered(await openSession(store, key, opts), 'api-accounts types', opts), remarks = notes(found);
      tableResult('api-accounts types', { company: key, count: found.types.length, types: found.types, ...(remarks.length ? { notes: remarks } : {}) });
      setExit(Exit.ok);
    });

  accountOptions(noun.command('list').description('[read-only][network] List the API accounts of one type, or of every type Oracle offers for the company'))
    .option('--type <type>', `Only accounts of this type: ${TYPE_VALUES}`)
    .addHelpText('after', `
Examples:
  ra api-accounts list
  ra api-accounts list --type BI

One account per line, under Oracle's names:
  userId          the account's ID. ra api-accounts show takes it, or the username.
  username        the account name
  type            STS, BI or CNC
  status          active, inactive (disabled) or failed (Oracle could not finish creating it).
                  Worked out from creationStatus and isUserDisabled, as the portal does.
  activeTokens    how many tokens of the account are valid now
  lastSignIn      when the account last signed in; absent when it never did
  clientId        the client ID the integration signs in with. Not a secret.
  clientScope     STS only: BOTH, LOCAL or CLOUD
  clientScopes    BI only: the IDs of its data access permissions
  orgLevelId, locationIdList   BI only: the ID of the level or location it is limited to
Without --type the command first asks Oracle which types the company has (three
requests) and then reads the list of each; "notOffered" names the others. A list can
take Oracle ten to twenty seconds. Names are not searched at Oracle: read the list.
No password or secret is in the list; Oracle does not send one.
`)
    .action(async (opts: Options & { type?: string }) => {
      const type = accountType(opts.type, false);
      if (type) {
        const started = await begin('api-accounts list', type, opts, [{ relative: type.list, note: `the ${type.type} accounts` }]);
        if (!started) return;
        const accounts = await listOf(started.session, type, 'api-accounts list', opts);
        if (!accounts) return;
        tableResult('api-accounts list', { company: started.key, type: type.type, count: accounts.length, accounts });
        setExit(Exit.ok); return;
      }
      let state: State | undefined;
      const { key } = await pinCompany(store, pinned => { state = pinned; return read(pinned, featurePlan[0]!.relative, opts.timeout); });
      if (opts.dryRun) { dry('api-accounts list', key, state!, opts, [...featurePlan, ...TYPES.map(each => ({ relative: each.list, note: `the ${each.type} accounts, sent only when Oracle offers the type` }))]); return; }
      const session = await openSession(store, key, opts);
      const found = await offered(session, 'api-accounts list', opts), remarks = notes(found), accounts: Account[] = [];
      const enabled = TYPES.filter(each => found.types.find(entry => entry.type === each.type)?.enabled);
      for (const each of enabled) {
        const part = await listOf(session, each, `api-accounts list ${each.type}`, opts);
        if (!part) return;
        accounts.push(...part);
      }
      tableResult('api-accounts list', { company: key, types: enabled.map(each => each.type), notOffered: TYPES.filter(each => !enabled.includes(each)).map(each => each.type), ...(remarks.length ? { notes: remarks } : {}),
        count: accounts.length, accounts });
      setExit(Exit.ok);
    });

  accountOptions(noun.command('show <account>').description('[read-only][network] Show one API account: status, client ID, email, and what it may reach'))
    .option('--type <type>', `Required. The account's type: ${TYPE_VALUES}`)
    .addHelpText('after', `
Examples:
  ra api-accounts show Synthetic_Account --type STS
  ra api-accounts show 11111111-1111-4111-8111-111111111111 --type BI

<account> is the account's userId or its whole username, as printed by ra api-accounts
list; upper and lower case are treated alike. A part of a name is refused, and so is a
name that two accounts share: give the userId then. The type is required because Oracle
keeps each type apart; the list gives every account's type.

"account" holds Oracle's fields: userId, username, type, status (as in the list),
email, clientId, clientName, activeTokens, lastSignIn, orgShortName (the enterprise
short name), authenticationServer, applicationServer, redirectURLs, and what limits it:
  STS   clientScope; isOrgAccessAllowed (true: every location) and locationIdList
  BI    clientScopes (permission IDs); islocationLevel, orgLevelId, locationIdList,
        locationRefList
  CNC   roles: a Simphony role (objectNum) at a unit of the hierarchy (hierUnitId)
"access" says the same in words, with the names Oracle's own lists give those IDs:
  locationScope   STS: "all" or "selected".  BI: "level" or "locations".
  locations       each with id, locationName and locRef (the location reference)
  level           BI: the level of the hierarchy, with the number of locations under it
  dataAccess      BI: "totalsAndDefinitions" or "definitionsOnly"
  permissions     BI: each permission's id, title and group
  roles           CNC: the role's name, and the unit's type and name
An ID that Oracle's lists do not hold is shown with "listed": false.
The command asks whether the company has the type, reads the type's list of accounts
to find the account, then the account, then the lists that name its IDs: three to
five requests in all.
No password or secret is shown: Oracle does not send one.
`)
    .action(async (value: string, opts: Options & { type?: string }) => {
      const type = accountType(opts.type)!, given = accountName(value);
      const names: Planned[] = type.type === 'STS' ? [{ relative: PLACES.STS, note: 'the locations, sent only when the account is limited to selected locations' }]
        : type.type === 'BI' ? [{ relative: PLACES.BI, note: 'the locations and levels' }, { relative: SCOPES.BI, note: 'the permissions' }]
          : [{ relative: ROLES, note: 'the Simphony roles' }, { relative: UNITS, note: 'the hierarchy' }];
      const started = await begin('api-accounts show', type, opts, [{ relative: type.list, note: `the ${type.type} accounts, to find the account` }, { relative: type.detail('{userId}'), note: 'the account' }, ...names],
        'The account is looked up in Oracle\'s list on a real run. Nothing was sent now.');
      if (!started) return;
      const { key, session } = started, operation = 'api-accounts show';
      const accounts = await listOf(session, type, `${operation} list`, opts);
      if (!accounts) return;
      const row = findAccount(accounts, given, type);
      const answer = await get(session, type.detail(encodeURIComponent(row.userId)), `${operation} account`, 'the account', opts);
      if (answer === undefined) return;
      const detail = readAccount(answer, type, row.userId);
      // Oracle gives the last sign-in in the list only.
      if (detail.lastSignIn === undefined && row.lastSignIn !== undefined) detail.lastSignIn = row.lastSignIn;
      let access: Record<string, unknown>;
      if (type.type === 'STS') {
        let places: Places | undefined;
        if (detail.isOrgAccessAllowed === false) { const read_ = await get(session, PLACES.STS, `${operation} locations`, 'the locations', opts); if (read_ === undefined) return; places = readPlaces(read_); }
        access = stsAccess(detail, places);
      } else if (type.type === 'BI') {
        const places = await get(session, PLACES.BI, `${operation} locations`, 'the locations and levels', opts); if (places === undefined) return;
        const scopes = await get(session, SCOPES.BI, `${operation} permissions`, 'the permissions', opts); if (scopes === undefined) return;
        access = biAccess(detail, readPlaces(places), readPermissions(scopes));
      } else {
        const roles = await get(session, ROLES, `${operation} roles`, 'the Simphony roles', opts); if (roles === undefined) return;
        const units = await get(session, UNITS, `${operation} hierarchy`, 'the hierarchy', opts); if (units === undefined) return;
        access = cncAccess(detail, readRoles(roles), readUnits(units));
      }
      tableResult(operation, { company: key, type: type.type, account: shown(detail), access });
      setExit(Exit.ok);
    });

  accountOptions(noun.command('options').description('[read-only][network] What Oracle offers for accounts of one type: connection values, permissions, locations'))
    .option('--type <type>', `Required. The account type: ${TYPE_VALUES}`)
    .option('--name <text>', 'Only locations, levels and units whose name contains the text; case is ignored')
    .option('--revenue-centers', 'CNC: list the revenue centres too')
    .addHelpText('after', `
Examples:
  ra api-accounts options --type STS
  ra api-accounts options --type BI --name harbour

What an account of the type can be given, with Oracle's own IDs and values:
  connection   every type: enterpriseShortName, authenticationServer and applicationServer,
               the values an integration needs beside the account. An empty
               applicationServer means Oracle shows none for the type.
  clientScope  STS: the client scope values
  locations    STS and BI: the locations an account can be limited to, each with id,
               locationName, locRef (the location reference) and its parent level
  permissions  BI: the data access permissions, each with id, title and group
  levels       BI: the levels of the hierarchy an account can be limited to, each with
               id, locationName, locRef and numTotalLocations
  roles        CNC: the Simphony roles, each with objectNum and name
  units        CNC: the enterprise, zones and locations a role can be given at, each with
               hierUnitId, hierType, name, hierUnitObjNum and the units it sits under.
               Revenue centres are counted, and listed with --revenue-centers.
The IDs here are the ones an account holds: ra api-accounts show uses the same lists.
A location's id here is not the location ID that ra reports, ra subjects and ra checks
take; the name is the same in both.
`)
    .action(async (opts: Options & { type?: string; name?: string; revenueCenters?: boolean }) => {
      const type = accountType(opts.type)!, wanted = opts.name?.trim().toLowerCase();
      if (opts.name !== undefined && !wanted) throw new CliError(Exit.usage, '--name needs a text');
      if (opts.revenueCenters && type.type !== 'CNC') throw new CliError(Exit.usage, '--revenue-centers goes with --type CNC');
      const operation = 'api-accounts options';
      const plan: Planned[] = [{ relative: connection(type), note: 'the connection values', label: 'connection' },
        ...(type.type === 'STS' ? [{ relative: SCOPES.STS, note: 'the client scope values', label: 'scope' }, { relative: PLACES.STS, note: 'the locations', label: 'locations' }]
          : type.type === 'BI' ? [{ relative: SCOPES.BI, note: 'the permissions', label: 'permissions' }, { relative: PLACES.BI, note: 'the locations and levels', label: 'locations' }]
            : [{ relative: ROLES, note: 'the Simphony roles', label: 'roles' }, { relative: UNITS, note: 'the hierarchy', label: 'hierarchy' }])];
      const started = await begin(operation, type, opts, plan);
      if (!started) return;
      const { key, session } = started, answers: unknown[] = [];
      for (const request of plan) { const answer = await get(session, request.relative, `${operation} ${request.label}`, request.note, opts); if (answer === undefined) return; answers.push(answer); }
      const match = (name: string): boolean => wanted === undefined || name.toLowerCase().includes(wanted);
      const listed = <T>(items: T[]): { count: number; items: T[] } => ({ count: items.length, items });
      const head = { company: key, type: type.type, api: type.api, ...(wanted === undefined ? {} : { name: opts.name!.trim() }), connection: readConnection(answers[0]) };
      if (type.type === 'STS') {
        const places = readPlaces(answers[2]);
        tableResult(operation, { ...head, clientScope: readClientScope(answers[1]), locations: listed(places.locations.filter(place => match(place.locationName))) });
      } else if (type.type === 'BI') {
        const permissions = readPermissions(answers[1]), places = readPlaces(answers[2]);
        tableResult(operation, { ...head, permissions: { groups: permissions.groups, ...listed(permissions.items) }, levels: listed(places.levels.filter(place => match(place.locationName))), locations: listed(places.locations.filter(place => match(place.locationName))) });
      } else {
        const units = readUnits(answers[2]).filter(unit => match(unit.name)), centers = units.filter(isRevenueCenter);
        tableResult(operation, { ...head, roles: listed(readRoles(answers[1])), units: { ...listed(opts.revenueCenters ? units : units.filter(unit => !isRevenueCenter(unit))), revenueCenters: centers.length,
          ...(centers.length && !opts.revenueCenters ? { note: 'Revenue centres are counted, not listed. Add --revenue-centers to list them.' } : {}) } });
      }
      setExit(Exit.ok);
    });
}
