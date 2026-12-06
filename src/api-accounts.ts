import { Command, Help } from 'commander';
import { StateStore, type State } from './state.js';
import { apiRequest, openSession, pinCompany, readJson, type Options, type Session } from './execute.js';
import { CliError, Exit, localResult, tableResult } from './output.js';
import { GUIDE_HINT } from './docs.js';
import type { HttpRequest } from './transport.js';

// API accounts: the accounts integrations use to call the customer's Simphony APIs. In
// the portal this is Administration, API Accounts. This module reads: it sends GET
// requests under enterprise/v1/apiaccounts, biapiaccounts and cncapiaccounts and
// nothing else. Every form of request here was first sent to Oracle and judged by the
// answer; the evidence is in docs/API-ACCOUNTS-NOTES.md. The verbs that change
// something are in api-account-writes.ts, with their own request builder.

// The account types. Oracle has no list of them: its page holds these three, each with
// its own family of paths and its own flag that says whether the company has that API.
// `word` is the type on the command line (owner decision, 2026-12-05): the noun reads
// `ra api-accounts <type> <verb>`. `type` is Oracle's own value, kept in the output.
export interface AccountType { type: 'STS' | 'BI' | 'CNC'; word: 'sts' | 'bi' | 'cc'; api: string; family: string; flag: string; list: string; detail(userId: string): string }
export const TYPES: readonly AccountType[] = [
  { type: 'STS', word: 'sts', api: 'Simphony Transaction Services', family: 'apiaccounts', flag: 'simphonyEnabled', list: 'apiaccounts?type=STS', detail: id => `apiaccounts/${id}?type=STS` },
  { type: 'BI', word: 'bi', api: 'Business Intelligence API', family: 'biapiaccounts', flag: 'biApiEnabled', list: 'biapiaccounts?type=BI', detail: id => `biapiaccounts/${id}?type=BI` },
  { type: 'CNC', word: 'cc', api: 'Configuration and Content API', family: 'cncapiaccounts', flag: 'cncapiEnabled', list: 'cncapiaccounts', detail: id => `cncapiaccounts/${id}` },
];
export const typeCommand = (type: AccountType): string => `ra api-accounts ${type.word}`;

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
    `${partial.length ? `${partial.length} of the ${accounts.length} ${type.type} accounts have it in their name${partial.length > 5 ? ', among them' : ''}: ${partial.slice(0, 5).map(entry => entry.username).join(', ')}. Give the whole name.` : `Oracle lists ${accounts.length} ${type.type} accounts: ${typeCommand(type)} list.`} An account belongs to one type; the others are listed by ${TYPES.filter(other => other !== type).map(other => `${typeCommand(other)} list`).join(' and ')}.`);
}
export function accountName(value: string): string {
  if (!value.trim() || value.length > 100 || /[\u0000-\u001f\u007f]/.test(value)) throw new CliError(Exit.usage, 'The account is its userId or its whole account name, as printed by the list of its type, such as ra api-accounts bi list');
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
export const ROLES = 'cncapiaccounts/getCnCRoles', UNITS = 'cncapiaccounts/getAllLocationsAndHierarchies';
const connection = (type: AccountType): string => `${type.family}/getConnectionValues`, features = (type: AccountType): string => `${type.family}/getAvailableFeatures`;
export interface Planned { relative: string; note: string; label?: string; post?: boolean }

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
belongs to one type, and each type is one API. The type is the word after the noun,
and the verb comes after the type:

  ra api-accounts types        which of the three types Oracle offers for the company
  ra api-accounts bi <verb>    Business Intelligence API accounts
  ra api-accounts sts <verb>   Simphony Transaction Services accounts
  ra api-accounts cc <verb>    Configuration and Content API accounts (Oracle's type CNC)

Every type has list, show, options, create, update, send-details, reset-password,
disable, enable and delete. ra api-accounts <type> --help says what each does for that
type. What has only been built from Oracle's page code, and not yet run for real, says
so in its help; ra docs api-accounts has a table of it.
The verbs that change something or make Oracle send a mail send nothing without
--confirm, and never send anything twice. reset-password stops the account signing in
with its password until a new one is set from the mailed link. disable, enable and
delete need the account's name a second time, and delete cannot be undone.
An account's output holds its client ID and email address, never a password or a
secret: Oracle does not send one, and mails every password link itself.
`;
const RESET = `reset-password: by the warning of Oracle's page, the account cannot sign in with its
password from the moment of the reset until a new one is set from the mailed link.`;
const CHANGES = (word: string): string => `  ra api-accounts ${word} send-details <account>   Oracle mails the account its connection details
  ra api-accounts ${word} reset-password <account> reset the password; Oracle mails a link to set a new one
  ra api-accounts ${word} disable <account>        disable the account (needs --confirm-name)
  ra api-accounts ${word} enable <account>         enable it again (needs --confirm-name)
  ra api-accounts ${word} delete <account>         delete a disabled account for good (needs --confirm-name)`;
const RULES = `list, show and options only read. The others change an account or make Oracle send a
mail: without --confirm they read, check and print the request they would send; with
it they send it once and read the account back. Each says in its help whether it was
watched in Oracle's page or is built from Oracle's page code and not yet run for real;
ra docs api-accounts has a table of it.`;
const TYPE_HELP: Record<AccountType['word'], string> = {
  bi: `
A Business Intelligence API account is what an integration signs in with to call
Oracle's Business Intelligence API for the customer. Oracle's type value: BI. An account
is limited to one level of the hierarchy or to selected locations, and has data access
permissions.

  ra api-accounts bi list                     the accounts, with status and client ID
  ra api-accounts bi show <account>           one account: email, client ID, what it may reach
  ra api-accounts bi options                  the levels, locations and permissions Oracle offers
  ra api-accounts bi create --name <name> --email <address> (--level <id> | --locations <ids>) --permissions <ids>
  ra api-accounts bi update <account> [--email <address>] [--level <id> | --locations <ids>] [--permissions <ids>]
${CHANGES('bi')}

${RULES}
Run for real once (on an Oracle reporting EBO 20.4.1): create, update, send-details,
disable, enable and delete. reset-password was watched on EBO 20.4.2; on 20.4.1 Oracle
answers it with 404, and the command says so.
Changing an account's name or redirect URLs is not possible yet.
${RESET}
`,
  sts: `
A Simphony Transaction Services account is what an integration (a till, an ordering or
a payment system) signs in with to call the Transaction Services API. Oracle's type
value: STS. An account may reach every location or selected ones, and has a client
scope (BOTH, LOCAL or CLOUD).

  ra api-accounts sts list                     the accounts, with status and client ID
  ra api-accounts sts show <account>           one account: email, client ID, what it may reach
  ra api-accounts sts options                  the locations and client scope values Oracle offers
  ra api-accounts sts create --name <name> --email <address> (--all-locations | --locations <ids>) [--client-scope <value>] [--redirect-url <address>]
  ra api-accounts sts update <account> [--email <address>] [--all-locations | --locations <ids>] [--client-scope <value>] [--redirect-url <address> | --clear-redirect-urls]
${CHANGES('sts')}

options lists every location with its name and its location reference: that is where
a reference from ra api-activity is translated into a name.
${RULES}
Run for real once (on an Oracle reporting EBO 20.4.1): create, update, send-details,
disable, enable and delete. reset-password was watched on EBO 20.4.2; on 20.4.1 Oracle
answers it with 404, and the command says so.
Changing an account's name is not possible yet.
${RESET}
`,
  cc: `
A Configuration and Content API account is what a tool signs in with to read or change
the customer's Simphony configuration through Oracle's Configuration and Content API.
Oracle's own value for this type is CNC, and the output says "CNC". An account has one
Simphony role at one unit of the hierarchy (the enterprise, a zone, a location or a
revenue centre).

  ra api-accounts cc list                      the accounts, with status and client ID
  ra api-accounts cc show <account>            one account: email, client ID, its role and unit
  ra api-accounts cc options                   the roles and the units of the hierarchy Oracle offers
  ra api-accounts cc create --name <name> --email <address> --role <objectNum> --unit <hierUnitId>
  ra api-accounts cc update <account> [--email <address>] [--role <objectNum>] [--unit <hierUnitId>]
${CHANGES('cc')}

${RULES}
Watched: update of the address only. reset-password sends the request watched for BI
and STS accounts; for CC accounts it is assumed. Such an account can change Simphony's
configuration: check the role and unit in every preview. Changing an account's name is
not possible yet.
${RESET}
`,
};
// The type commands, for the verbs that are registered elsewhere.
export function typeCommands(root_: Command): Map<AccountType, Command> {
  const noun = root_.commands.find(command => command.name() === 'api-accounts');
  if (!noun) throw new Error('The api-accounts noun is not registered');
  return new Map(TYPES.map(type => [type, noun.commands.find(command => command.name() === type.word)!]));
}
// What list, show and options print, per type.
const LIST_FIELDS_HELP: Record<AccountType['word'], string> = {
  bi: `  clientScopes    the IDs of its data access permissions
  orgLevelId, locationIdList   the ID of the level or location it is limited to; show says which`,
  sts: '  clientScope     BOTH, LOCAL or CLOUD',
  cc: '  isClientDisabled   what it stands for beside isUserDisabled is not known',
};
const SHOW_HELP: Record<AccountType['word'], string> = {
  bi: `and what limits it: clientScopes (permission IDs); islocationLevel, orgLevelId,
locationIdList, locationRefList (the location reference of each).
"access" says the same in words, with the names Oracle's own lists give those IDs:
  locationScope   "level" or "locations"
  level           the level of the hierarchy, with the number of locations under it
  locations       each with id, locationName and locRef (the location reference)
  dataAccess      "totalsAndDefinitions" or "definitionsOnly"
  permissions     each permission's id, title and group`,
  sts: `and what limits it: clientScope; isOrgAccessAllowed (true: every location) and
locationIdList.
"access" says the same in words, with the names Oracle's own lists give those IDs:
  locationScope   "all" or "selected"
  locations       each with id, locationName and locRef (the location reference)`,
  cc: `isClientDisabled, and what limits it: roles, a Simphony role (objectNum) at a unit of
the hierarchy (hierUnitId).
"access" says the same in words: the role's name, and the unit's type and name.`,
};
const OPTIONS_HELP: Record<AccountType['word'], string> = {
  bi: `  permissions  the data access permissions, each with id, title and group
  levels       the levels of the hierarchy an account can be limited to, each with
               id, locationName, locRef and numTotalLocations
  locations    the locations an account can be limited to, each with id,
               locationName, locRef (the location reference) and its parent level`,
  sts: `  clientScope  the client scope values
  locations    the locations an account can be limited to, each with id,
               locationName, locRef (the location reference) and its parent level`,
  cc: `  roles        the Simphony roles, each with objectNum and name
  units        the enterprise, zones and locations a role can be given at, each with
               hierUnitId, hierType, name, hierUnitObjNum and the units it sits under.
               Revenue centres are counted, and listed with --revenue-centers.`,
};

// The reading steps every command of the noun shares, the write verbs included.
export type AccountReader = ReturnType<typeof accountReader>;
export function accountReader(store: StateStore, setExit: (code: number) => void) {
  // A planned POST is only ever printed here, by a dry run; it is built for sending elsewhere.
  const url = (state: State, request: Planned, opts: Options): string => request.post ? apiRequest(state, `${root(state)}/${request.relative}`, '', opts.timeout).url : read(state, request.relative, opts.timeout).url;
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
    // A 403 to this question was seen on a company without the type: said plainly, rather
    // than with Oracle's raw answer. Any other refusal is printed unchanged, as before.
    let offered;
    try { offered = await readJson(session.authorize(read(session.state, first.relative, opts.timeout)), `${operation} features`, opts.quiet, false); }
    catch (error) {
      if (error instanceof CliError && error.exitCode === Exit.network) throw new CliError(Exit.network, `Oracle did not deliver the ${type.type} features; no retry was made`, 'Check connectivity.');
      throw error;
    }
    if (offered.value === undefined) {
      if (offered.status === 403) throw new CliError(Exit.usage, `Oracle refused this login ${type.type} accounts (${type.api}) for this company: it answered HTTP 403 when asked whether the company has them. Either the company has no such accounts, or the login's role may not administer them. Nothing else was read`, 'ra api-accounts types shows which types Oracle answers for. By Oracle\'s guide, the right to administer API accounts is given per type: Roles, Privileges, API Accounts.');
      if (offered.refusal) process.stdout.write(offered.refusal);
      process.stderr.write(`[ra ${operation} features] Oracle did not deliver the ${type.type} features; its answer is printed unchanged. Nothing else was sent.\n`);
      setExit(offered.exit); return undefined;
    }
    const answer = offered.value;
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
  const noun = root_.command('api-accounts').description('The accounts integrations use to call the customer\'s Simphony APIs: list and read them, see what Oracle offers, create, change, disable, enable and delete them');
  // The type commands take a hidden word (see below); the list of commands shows "<verb>" for it.
  noun.configureHelp({ subcommandTerm: command => command.registeredArguments[0]?.name() === 'word' ? `${command.name()} <verb>` : new Help().subcommandTerm(command) });
  noun.addHelpText('after', HELP);
  // A word that is not a type, or none: say what the noun takes, rather than Commander's
  // general "invalid command". The verbs of each type are read from the commands, so
  // the verbs added by api-account-writes.ts are named too.
  const ORDER = [TYPES[1]!, TYPES[0]!, TYPES[2]!];
  const verbsOf = (type: AccountType): string[] => noun.commands.find(command => command.name() === type.word)!.commands.map(command => command.name()).filter(name => name !== 'help');
  // A hidden argument, not allowExcessArguments: that setting would pass to every verb.
  noun.argument('[word...]').usage('<type> <verb> [options] | types').action((given: string[]) => {
    const word = given[0], words = 'bi, sts or cc';
    if (word === undefined) throw new CliError(Exit.usage, `Give a type after ra api-accounts: ${words}, or the verb types`, 'ra api-accounts --help says what each type is; ra api-accounts <type> --help lists its verbs.');
    const asType = ORDER.find(type => type.word === word.toLowerCase() || type.type.toLowerCase() === word.toLowerCase());
    if (asType) throw new CliError(Exit.usage, `The type is written ${asType.word}, in lower case: ${typeCommand(asType)} <verb>`, `${typeCommand(asType)} --help lists its verbs: ${verbsOf(asType).join(', ')}.`);
    const having = ORDER.filter(type => verbsOf(type).includes(word));
    if (having.length) throw new CliError(Exit.usage, `${JSON.stringify(word)} needs a type first: ${having.map(type => `${typeCommand(type)} ${word}`).join(', ')}`, `The types are ${words}; ra api-accounts <type> --help lists the verbs of each.`);
    throw new CliError(Exit.usage, `${JSON.stringify(word)} is not a type of API account: give ${words}, or the verb types`, 'ra api-accounts --help says what each type is; ra api-accounts <type> --help lists its verbs.');
  });
  const { dry, get, begin, listOf } = accountReader(store, setExit);
  // Oracle's flag for every type. A family that refuses the question is reported as not
  // offered, with the status, the way the portal's page hides such a type.
  interface Offered { type: string; command: string; api: string; flag: string; enabled: boolean; http?: number }
  // serverVersion: the x-server-version header of Oracle's answers, as Oracle sends it.
  // What an environment offers depends on it (the reset was seen on 20.4.2, not on 20.4.1).
  const offered = async (session: Session, operation: string, opts: Options): Promise<{ types: Offered[]; unknown: string[]; serverVersion?: string }> => {
    const types: Offered[] = [], unknown = new Set<string>();
    let serverVersion: string | undefined;
    for (const type of TYPES) {
      const answer = await readJson(session.authorize(read(session.state, features(type), opts.timeout)), `${operation} ${type.word} features`, opts.quiet, false);
      if (answer.exit === Exit.auth) throw new CliError(Exit.auth, 'Oracle no longer accepts the saved login; nothing else was sent', 'Run ra auth login.');
      const version = answer.headers?.['x-server-version'];
      if (serverVersion === undefined && typeof version === 'string' && version.trim()) serverVersion = version.trim();
      const head = { type: type.type, command: typeCommand(type), api: type.api, flag: type.flag };
      if (answer.value === undefined) { types.push({ ...head, enabled: false, http: answer.status ?? 0 }); continue; }
      const read_ = readFeatures(answer.value, type);
      types.push({ ...head, enabled: read_.enabled });
      for (const flag of read_.unknown) unknown.add(flag);
    }
    return { types, unknown: [...unknown], ...(serverVersion ? { serverVersion } : {}) };
  };
  const notes = (found: { types: Offered[]; unknown: string[] }): string[] => [
    ...found.types.filter(type => type.http !== undefined).map(type => `Oracle answered HTTP ${type.http} when asked whether the company has ${type.type} accounts; the type is shown as not offered.${type.http === 403 ? ' Either the company has no such accounts, or the login\'s role may not administer them (by Oracle\'s guide, the right is given per type).' : ''}`),
    ...(found.unknown.length ? [`Oracle reports ${found.unknown.join(', ')} as true. This version knows no account type for it.`] : [])];
  const featurePlan: Planned[] = TYPES.map(type => ({ relative: features(type), note: `whether Oracle offers ${type.type} accounts for the company` }));

  accountOptions(noun.command('types').description('[read-only][network] The account types, and which of them Oracle offers for the company'))
    .addHelpText('after', `
One line per type: Oracle's value for it, the command for its accounts, the API it gives
access to, and "enabled": whether Oracle offers accounts of that type for the active
company. "flag" is the name of Oracle's own field behind it. Three requests, one per
type. The accounts are listed per type: ra api-accounts bi list, sts list, cc list.
"serverVersion" is the version Oracle reports for itself (its x-server-version header),
as Oracle sends it; absent when it sends none. What Oracle offers can depend on it:
reset-password was seen working on EBO 20.4.2 and missing on 20.4.1.
`)
    .action(async (opts: Options) => {
      let state: State | undefined;
      const { key } = await pinCompany(store, pinned => { state = pinned; return read(pinned, featurePlan[0]!.relative, opts.timeout); });
      if (opts.dryRun) { dry('api-accounts types', key, state!, opts, featurePlan); return; }
      const found = await offered(await openSession(store, key, opts), 'api-accounts types', opts), remarks = notes(found);
      tableResult('api-accounts types', { company: key, ...(found.serverVersion ? { serverVersion: found.serverVersion } : {}), count: found.types.length, types: found.types, ...(remarks.length ? { notes: remarks } : {}) });
      setExit(Exit.ok);
    });

  // In the order the owner names them: bi, sts, cc.
  for (const type of [TYPES[1]!, TYPES[0]!, TYPES[2]!]) {
    const sub = noun.command(type.word).description(`${type.api} accounts (${type.type}): list, show, options, create, update, send-details, reset-password, disable, enable, delete`);
    sub.addHelpText('after', `${TYPE_HELP[type.word]}\n${GUIDE_HINT('api-accounts')}\n`);
    // A verb this type does not have, or none: name the verbs it has.
    sub.argument('[word...]').usage('<verb> [options]').action((words: string[]) => {
      const word = words[0], own = verbsOf(type), hint = `${typeCommand(type)} --help says what each verb does.`;
      if (word === undefined) throw new CliError(Exit.usage, `Give a verb after ${typeCommand(type)}: ${own.join(', ')}`, hint);
      const elsewhere = ORDER.filter(other => other !== type && verbsOf(other).includes(word));
      throw new CliError(Exit.usage, `${typeCommand(type)} has no verb ${JSON.stringify(word)}; its verbs are ${own.join(', ')}`,
        `${elsewhere.length ? `${word} exists for ${elsewhere.map(other => other.word).join(' and ')} only: it has not been built for ${type.word}, see ra docs api-accounts. ` : ''}${hint}`);
    });
    const command = typeCommand(type), prefix = `api-accounts ${type.word}`;

    accountOptions(sub.command('list').description(`[read-only][network] List the ${type.type} accounts`))
      .addHelpText('after', `
Example:
  ${command} list

One account per line, under Oracle's names:
  userId          the account's ID. ${command} show takes it, or the username.
  username        the account name
  type            ${type.type}, Oracle's value for this type
  status          active, inactive (disabled) or failed (Oracle could not finish creating it).
                  Worked out from creationStatus and isUserDisabled, as the portal does.
  activeTokens    how many tokens of the account are valid now
  lastSignIn      when the account last signed in; absent when it never did
  clientId        the client ID the integration signs in with. Not a secret.
${LIST_FIELDS_HELP[type.word]}
A list can take Oracle more than half a minute. Names are not searched at Oracle: read
the list. No password or secret is in the list; Oracle does not send one.
`)
      .action(async (opts: Options) => {
        const operation = `${prefix} list`;
        const started = await begin(operation, type, opts, [{ relative: type.list, note: `the ${type.type} accounts` }]);
        if (!started) return;
        const accounts = await listOf(started.session, type, operation, opts);
        if (!accounts) return;
        tableResult(operation, { company: started.key, type: type.type, count: accounts.length, accounts });
        setExit(Exit.ok);
      });

    accountOptions(sub.command('show <account>').description(`[read-only][network] Show one ${type.type} account: status, client ID, email, and what it may reach`))
      .addHelpText('after', `
Examples:
  ${command} show Synthetic_Account
  ${command} show 11111111-1111-4111-8111-111111111111

<account> is the account's userId or its whole username, as printed by ${command} list;
upper and lower case are treated alike. A part of a name is refused, and so is a name
that two accounts share: give the userId then.

"account" holds Oracle's fields: userId, username, type, status (as in the list),
email, clientId, clientName, activeTokens, lastSignIn, orgShortName (the enterprise
short name), authenticationServer, applicationServer, redirectURLs, ${SHOW_HELP[type.word]}
An ID that Oracle's lists do not hold is shown with "listed": false.
The command asks whether the company has the type, reads the list of accounts to find
the account, then the account, then the lists that name its IDs: three to five
requests in all. No password or secret is shown: Oracle does not send one.
`)
      .action(async (value: string, opts: Options) => {
        const given = accountName(value), operation = `${prefix} show`;
        const names: Planned[] = type.type === 'STS' ? [{ relative: PLACES.STS, note: 'the locations, sent only when the account is limited to selected locations' }]
          : type.type === 'BI' ? [{ relative: PLACES.BI, note: 'the locations and levels' }, { relative: SCOPES.BI, note: 'the permissions' }]
            : [{ relative: ROLES, note: 'the Simphony roles' }, { relative: UNITS, note: 'the hierarchy' }];
        const started = await begin(operation, type, opts, [{ relative: type.list, note: `the ${type.type} accounts, to find the account` }, { relative: type.detail('{userId}'), note: 'the account' }, ...names],
          'The account is looked up in Oracle\'s list on a real run. Nothing was sent now.');
        if (!started) return;
        const { key, session } = started;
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

    const options = accountOptions(sub.command('options').description(`[read-only][network] What Oracle offers for ${type.type} accounts: connection values, ${type.type === 'BI' ? 'permissions, levels, locations' : type.type === 'STS' ? 'client scope, locations' : 'roles, units of the hierarchy'}`))
      .option('--name <text>', `Only ${type.type === 'BI' ? 'levels and locations' : type.type === 'STS' ? 'locations' : 'units'} whose name contains the text; case is ignored`);
    if (type.type === 'CNC') options.option('--revenue-centers', 'List the revenue centres too');
    options.addHelpText('after', `
Examples:
  ${command} options
  ${command} options --name harbour

What an account of the type can be given, with Oracle's own IDs and values:
  connection   enterpriseShortName, authenticationServer and applicationServer, the
               values an integration needs beside the account. An empty
               applicationServer means Oracle shows none for the type.
${OPTIONS_HELP[type.word]}
The IDs here are the ones an account holds: ${command} show uses the same lists.${type.type === 'CNC' ? '' : `
A location's id here is not the location ID that ra reports, ra subjects and ra checks
take; the name is the same in both.`}
`)
      .action(async (opts: Options & { name?: string; revenueCenters?: boolean }) => {
        const wanted = opts.name?.trim().toLowerCase();
        if (opts.name !== undefined && !wanted) throw new CliError(Exit.usage, '--name needs a text');
        const operation = `${prefix} options`;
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
}
