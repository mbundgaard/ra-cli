import { Command } from 'commander';
import { StateStore, baseUrl, type State } from './state.js';
import { apiRequest, readBody, readJson, type Options, type Session } from './execute.js';
import { CliError, Exit, tableResult } from './output.js';
import type { HttpRequest } from './transport.js';
import { DEFINITIONS, PLACES, SCOPES, TOTALS, TYPES, accountName, accountOptions, accountReader, accountType, biAccess, findAccount, read, readAccount, readPermissions, readPlaces, record, root, shown,
  type Account, type AccountType, type Permissions, type Place, type Places, type Planned } from './api-accounts.js';

// The writes of API accounts: send-details, update and create, for Business Intelligence
// accounts only, and reset-password. Each is a POST that Oracle's own page was watched sending in a browser
// (research/api-accounts/browser-session.md); nothing here is built from page code
// alone, except where a comment says so. A write is sent once, only with --confirm,
// only after every ID in it was found in Oracle's own lists, and it is never sent
// again: when no answer comes back, the outcome is unknown and the command says so.
// No password, token or link passes through here: Oracle mails those itself.
// docs/API-ACCOUNTS-NOTES.md says what was seen and what is still unknown.

const BI = TYPES.find(type => type.type === 'BI')!;
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The one place a write is built. Three addresses exist: the family (create), an account
// (update), and send details for an account. Nothing else, and no other family.
export function write(state: State, relative: string, body: string, timeout?: number): HttpRequest {
  const [family, first, second, ...rest] = relative.split('/');
  const known = family === BI.family && rest.length === 0 && (first === undefined || (second === undefined && USER_ID.test(first)) || (first === 'sendApiDetails' && second !== undefined && USER_ID.test(second)));
  if (!known) throw new CliError(1, 'Not a write this version knows; nothing was sent');
  return apiRequest(state, `${root(state)}/${relative}`, body, timeout);
}
// Asking for a password reset is the login page's own "forgot password": one request to
// the login service, which takes no login. It names the account and the enterprise and
// nothing else. Oracle then mails a link to the account's address.
export function forgotPassword(state: State, userName: string, orgName: string, timeout = 30): HttpRequest {
  if (!state.auth.authUrl) throw new CliError(Exit.notConfigured, 'Configure --auth-url first');
  return { url: `${baseUrl(state.auth.authUrl)}/oidc-provider/v1/user/forgotPassword`, method: 'POST', body: JSON.stringify({ userName, orgName }),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, timeoutMs: timeout * 1000 };
}
export function watchedType(value: string | undefined, verb: string): AccountType {
  const type = accountType(value)!;
  if (type !== BI) throw new CliError(Exit.usage, `${verb} is built for BI accounts only; nothing was sent`, `No write to ${type.type} accounts has been watched in Oracle's portal, so none is built.`);
  return type;
}

// --- What the command line gives -------------------------------------------------------
// Oracle's page accepts an address of 5 to 59 characters in this form, and a Business
// Intelligence account name of at most 25 characters without @ < > and backslash.
export function emailAddress(value: string): string {
  if (value.length < 5 || value.length > 59 || !/^[A-Z0-9a-z._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value)) throw new CliError(Exit.usage, '--email takes one email address of 5 to 59 characters');
  return value;
}
export function newName(value: string): string {
  if (!value || value !== value.trim() || value.length > 25 || /[@<>\\\u0000-\u001f\u007f]/.test(value)) throw new CliError(Exit.usage, '--name takes an account name of 1 to 25 characters, without @, <, > or a backslash');
  return value;
}
export function ids(value: string, option: string): string[] {
  const parts = value.split(/[\s,]+/).filter(Boolean);
  if (!parts.length || !parts.every(part => /^\d{1,15}$/.test(part))) throw new CliError(Exit.usage, `${option} takes IDs separated by commas, as printed by ra api-accounts options --type BI`);
  return [...new Set(parts)];
}
function oneId(value: string, option: string): string {
  const found = ids(value, option);
  if (found.length !== 1) throw new CliError(Exit.usage, `${option} takes one ID`);
  return found[0]!;
}

// --- What an account is limited to -----------------------------------------------------
// A Business Intelligence account is limited either to one level of the hierarchy or to
// selected locations.
export type Access = { mode: 'level'; level: string } | { mode: 'locations'; locations: string[] };
const HINT_OPTIONS = 'ra api-accounts options --type BI lists the levels and locations with their IDs.';
export function wantedAccess(level: string | undefined, locations: string[] | undefined, places: Places): Access | undefined {
  const isLevel = (id: string): boolean => places.levels.some(place => place.id === id), isLocation = (id: string): boolean => places.locations.some(place => place.id === id);
  if (level !== undefined) {
    if (!isLevel(level)) throw new CliError(Exit.usage, `${level} is not a level Oracle lists for BI accounts${isLocation(level) ? ': it is a location, which --locations takes' : ''}; nothing was sent`, HINT_OPTIONS);
    return { mode: 'level', level };
  }
  if (locations === undefined) return undefined;
  const unknown = locations.filter(id => !isLocation(id));
  if (unknown.length) throw new CliError(Exit.usage, `${unknown.length === 1 ? `${unknown[0]} is not a location` : `${unknown.length} of the IDs are not locations`} Oracle lists for BI accounts${unknown.some(isLevel) ? ` (${unknown.filter(isLevel).join(', ')} ${unknown.filter(isLevel).length === 1 ? 'is a level' : 'are levels'}, which --level takes)` : ''}; nothing was sent`,
    `${unknown.length > 1 ? `Not listed as locations: ${unknown.slice(0, 10).join(', ')}${unknown.length > 10 ? ', ...' : ''}. ` : ''}${HINT_OPTIONS}`);
  return { mode: 'locations', locations };
}
// The mode of an account as Oracle answers it. isOrgAccessAllowed does not tell it: it
// was false on every account read. islocationLevel does, together with which of
// orgLevelId and locationIdList is there. Anything but the two clear cases is refused.
export function accessAsRead(detail: Record<string, unknown>, places: Places): Access {
  const id = (value: unknown): string | undefined => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : typeof value === 'string' && /^\d{1,15}$/.test(value) ? value : undefined;
  const list = detail.locationIdList, level = detail.orgLevelId;
  const noLevel = level === undefined || level === null, noList = list === undefined || list === null || (Array.isArray(list) && list.length === 0);
  const levelId = id(level), listed = Array.isArray(list) ? list.map(id) : [];
  if (detail.islocationLevel === true && levelId !== undefined && noList && places.levels.some(place => place.id === levelId)) return { mode: 'level', level: levelId };
  if (detail.islocationLevel === false && noLevel && listed.length > 0 && new Set(listed).size === listed.length && listed.every(entry => entry !== undefined && places.locations.some(place => place.id === entry))) return { mode: 'locations', locations: listed as string[] };
  const seen = [`islocationLevel ${typeof detail.islocationLevel === 'boolean' ? detail.islocationLevel : 'absent'}`,
    `orgLevelId ${noLevel ? 'absent' : levelId !== undefined && places.levels.some(place => place.id === levelId) ? 'a level Oracle lists' : 'not a level Oracle lists'}`,
    `locationIdList ${noList ? 'absent or empty' : !Array.isArray(list) ? 'not a list' : `${list.length} entries, ${listed.filter(entry => entry === undefined || !places.locations.some(place => place.id === entry)).length} of them not locations Oracle lists`}`];
  throw new CliError(Exit.api, 'Oracle\'s answer does not say with certainty whether the account is limited to a level or to locations; nothing was sent', `Seen: ${seen.join('; ')}. A by-level account reads islocationLevel true with orgLevelId; a by-locations account reads false with locationIdList.`);
}
const sameAccess = (a: Access, b: Access): boolean => a.mode === 'level' ? b.mode === 'level' && a.level === b.level
  : b.mode === 'locations' && a.locations.length === b.locations.length && a.locations.every(id => b.locations.includes(id));
const brief = ({ id, locationName, locRef }: Place): Record<string, string> => ({ id, locationName, locRef });
export function describeAccess(access: Access, places: Places): Record<string, unknown> {
  if (access.mode === 'level') return { locationScope: 'level', level: places.levels.find(place => place.id === access.level) ?? { id: access.level, listed: false } };
  return { locationScope: 'locations', count: access.locations.length, locations: access.locations.map(id => { const place = places.locations.find(entry => entry.id === id); return place ? brief(place) : { id, listed: false }; }) };
}
const plainAccess = (access: Access): Record<string, unknown> => access.mode === 'level' ? { locationScope: 'level', orgLevelId: access.level } : { locationScope: 'locations', locationIdList: access.locations };

// --- Permissions -----------------------------------------------------------------------
// Each permission is sent once. Oracle's page sends both "definitions only" permissions
// with any "totals" permission, on every save, and every account read that had a totals
// permission held both; so they are added when a totals permission is asked for.
export interface Scopes { ids: string[]; addedByRule: string[] }
function groupsOf(permissions: Permissions): { totals: string[]; definitions: string[] } {
  const of = (pattern: RegExp): string[] => permissions.items.filter(item => pattern.test(item.group)).map(item => item.id);
  const totals = of(TOTALS), definitions = of(DEFINITIONS);
  if (!totals.length || !definitions.length || totals.length + definitions.length !== permissions.items.length) throw new CliError(Exit.api, 'Oracle\'s list of permissions is not the two groups this version knows; nothing was sent');
  return { totals, definitions };
}
export function wantedScopes(given: readonly string[], permissions: Permissions): Scopes {
  const { totals, definitions } = groupsOf(permissions), all = permissions.items.map(item => item.id);
  const group = given.find(id => permissions.groups.some(entry => entry.id === id) && !all.includes(id));
  if (group !== undefined) throw new CliError(Exit.usage, `${group} is a group of permissions, not a permission; nothing was sent`, 'ra api-accounts options --type BI lists the permissions of each group with their IDs.');
  const unknown = given.filter(id => !all.includes(id));
  if (unknown.length) throw new CliError(Exit.usage, `${unknown.join(', ')} ${unknown.length === 1 ? 'is not a permission' : 'are not permissions'} Oracle lists for BI accounts; nothing was sent`, 'ra api-accounts options --type BI lists the permissions with their IDs.');
  const addedByRule = given.some(id => totals.includes(id)) ? definitions.filter(id => !given.includes(id)) : [];
  return { ids: all.filter(id => given.includes(id) || addedByRule.includes(id)), addedByRule };
}
// The permissions an account holds, each once. Oracle stores an ID as often as it is sent.
export function heldScopes(detail: Record<string, unknown>, permissions: Permissions): { ids: string[]; duplicates: number } {
  const held = detail.clientScopes;
  if (!Array.isArray(held) || !held.every((id): id is string => typeof id === 'string')) throw new CliError(Exit.api, 'Oracle\'s answer for the account has an unexpected shape; contents withheld');
  const distinct = [...new Set(held)], unknown = distinct.filter(id => !permissions.items.some(item => item.id === id));
  if (unknown.length) throw new CliError(Exit.api, `The account holds ${unknown.length === 1 ? 'a permission' : 'permissions'} Oracle does not list for BI accounts (${unknown.join(', ')}); nothing was sent`, 'Give --permissions with the permissions the account is to have.');
  return { ids: distinct, duplicates: held.length - distinct.length };
}

// --- The bodies ------------------------------------------------------------------------
// How the page writes the two modes. A level: isOrgAccessAllowed true, the level's ID as a
// number, an empty list. Locations: false, the IDs as strings, orgLevelId null.
const modeFields = (access: Access): Record<string, unknown> => access.mode === 'level'
  ? { isOrgAccessAllowed: true, orgLevelId: Number(access.level), locationIdList: [] }
  : { isOrgAccessAllowed: false, orgLevelId: null, locationIdList: access.locations };
export interface Wanted { email: string; access: Access; scopes: string[] }
// An account can only be posted back when re-reading its numbers changes none of them.
export function postable(detail: unknown): asserts detail is Record<string, unknown> {
  const sound = (value: unknown): boolean => typeof value === 'number' ? Number.isSafeInteger(value) : Array.isArray(value) ? value.every(sound) : record(value) ? Object.values(value).every(sound) : true;
  if (!record(detail) || !sound(detail)) throw new CliError(Exit.api, 'Oracle\'s answer for the account cannot be posted back unchanged; nothing was sent');
}
// The whole account as Oracle answered it, every field, with the changes and the fields
// Oracle's page adds. islocationLevel is written to match the mode: the page posts it
// back as read, which after a change of mode is the old value, and whether Oracle takes
// it from the body is not known. The value that matches is what the page itself sends
// for any account whose mode is not changed.
export function updateBody(detail: Record<string, unknown>, wanted: Wanted): Record<string, unknown> {
  const body: Record<string, unknown> = { ...detail };
  for (const field of ['lastSignIn', 'hierType', 'simphonyRole', 'roleId']) delete body[field];
  Object.assign(body, { email: wanted.email, clientScopes: wanted.scopes }, modeFields(wanted.access), { islocationLevel: wanted.access.mode === 'level' });
  if (body.clientScope === undefined) body.clientScope = 'BOTH';
  if (body.isUserDisabled === undefined) body.isUserDisabled = false;
  if (!Array.isArray(body.redirectURLs)) body.redirectURLs = [];
  body.isApiAccountDeleted = false;
  return body;
}
// The 14 fields the page sent when an account was created.
export function createBody(username: string, wanted: Wanted): Record<string, unknown> {
  const { isOrgAccessAllowed, orgLevelId, locationIdList } = modeFields(wanted.access);
  return { isUserDisabled: false, userId: '', username, clientId: '', email: wanted.email, type: BI.type, clientScopes: wanted.scopes, isOrgAccessAllowed, creationStatus: true, isApiAccountDeleted: false, clientScope: 'BOTH', locationIdList, orgLevelId, redirectURLs: [] };
}
// What Oracle holds after a write, against what was asked for.
export interface Difference { field: string; asked: unknown; held: unknown }
export function differences(asked: Wanted, held: Record<string, unknown>, places: Places): Difference[] {
  const found: Difference[] = [];
  if (held.email !== asked.email) found.push({ field: 'email', asked: asked.email, held: typeof held.email === 'string' ? held.email : null });
  let access: Access | undefined;
  try { access = accessAsRead(held, places); } catch (error) { if (!(error instanceof CliError)) throw error; }
  if (!access || !sameAccess(asked.access, access)) found.push({ field: 'access', asked: plainAccess(asked.access), held: access ? plainAccess(access) : 'not clear from Oracle\'s answer' });
  const scopes = Array.isArray(held.clientScopes) ? held.clientScopes.filter((id): id is string => typeof id === 'string') : [];
  if (scopes.length !== asked.scopes.length || !asked.scopes.every(id => scopes.includes(id))) found.push({ field: 'clientScopes', asked: asked.scopes, held: scopes });
  return found;
}

const NOT_SENT = 'Nothing was sent. This is what --confirm would send, once.';
const MAIL_DETAILS = 'The account name, the enterprise short name, the authentication server, the application server and the client ID, with a link to Oracle\'s documentation. No password and no link to set one.';
const MAIL_RESET = 'A link to reset the account\'s password. ra does not see the link or the password.';
const NEXT_RESET = 'Whoever reads that mailbox sets the new password from the link: with ra password set, or by opening the link in a browser.';
const MAIL_PASSWORD = 'A link to set the account\'s password. ra does not see the link or the password.';

export function registerApiAccountWrites(root_: Command, store: StateStore, setExit: (code: number) => void): void {
  const noun = root_.commands.find(command => command.name() === 'api-accounts');
  if (!noun) throw new Error('The api-accounts noun is not registered');
  const reader = accountReader(store, setExit);
  const writeOptions = (command: Command): Command => accountOptions(command).option('--confirm', 'Send the request. Without it the command reads, checks and prints what it would send');
  type WriteOptions = Options & { type?: string; confirm?: boolean };

  // Sends one write, once. Undefined when Oracle refused it: its answer is then printed
  // unchanged and the exit code is set. No answer at all means the outcome is unknown.
  const send = async (request: HttpRequest, operation: string, what: string, opts: Options, after: string): Promise<{ status: number; body: Buffer } | undefined> => {
    let answer;
    try { answer = await readBody(request, operation, opts.quiet); }
    catch (error) {
      if (error instanceof CliError && error.exitCode === Exit.network) throw new CliError(Exit.network, `The request to ${what} was sent and no answer came back: whether Oracle carried it out is not known. It was not sent again`, after);
      throw error;
    }
    if (answer.body === undefined) {
      process.stderr.write(`[ra ${operation}] Oracle answered HTTP ${answer.status} to the request to ${what}; its answer is printed unchanged. It was not sent again. ${after}\n`);
      setExit(answer.exit); return undefined;
    }
    return { status: answer.status!, body: answer.body };
  };
  // Reads an account after a write. A failure here is reported, not thrown: the write is done.
  const readBack = async (session: Session, userId: string, operation: string, opts: Options, type: AccountType = BI): Promise<Record<string, unknown> | { failed: string }> => {
    try {
      const answer = await readJson(session.authorize(read(session.state, type.detail(encodeURIComponent(userId)), opts.timeout)), `${operation} read back`, opts.quiet, false);
      return answer.value === undefined ? { failed: `Oracle answered HTTP ${answer.status}` } : record(answer.value) && answer.value.userId === userId ? answer.value : { failed: 'Oracle\'s answer has an unexpected shape' };
    } catch (error) { if (error instanceof CliError) return { failed: error.message }; throw error; }
  };
  const failed = (back: Record<string, unknown> | { failed: string }): back is { failed: string } => typeof (back as { failed?: unknown }).failed === 'string' && !('userId' in back);
  const fieldNames = (body: Buffer): string[] | null => { try { const parsed: unknown = JSON.parse(body.toString('utf8')); return record(parsed) ? Object.keys(parsed).filter(key => /^[A-Za-z0-9_]{1,40}$/.test(key)) : null; } catch { return null; } };
  // The account as it is, found by name or ID in Oracle's list and read whole.
  const open = async (operation: string, given: string, opts: Options, planned: Planned[], type: AccountType = BI) => {
    const started = await reader.begin(operation, type, opts, [{ relative: type.list, note: `the ${type.type} accounts, to find the account` }, { relative: type.detail('{userId}'), note: 'the account as it is' }, ...planned],
      'The account is looked up in Oracle\'s list on a real run, and the request to send is built from it then. Nothing was sent now.');
    if (!started) return undefined;
    const { key, session } = started;
    const accounts = await reader.listOf(session, type, `${operation} list`, opts);
    if (!accounts) return undefined;
    const row = findAccount(accounts, given, type);
    if (!USER_ID.test(row.userId)) throw new CliError(Exit.api, `Oracle's answer for the list of ${type.type} accounts has an unexpected shape; contents withheld`);
    const raw = await reader.get(session, type.detail(encodeURIComponent(row.userId)), `${operation} account`, 'the account', opts);
    if (raw === undefined) return undefined;
    const detail = readAccount(raw, type, row.userId);
    postable(raw);
    return { key, session, raw, detail };
  };
  // What the portal's page will not do to an account is not done here either.
  const changeable = (detail: Account, what: string): void => {
    if (detail.creationStatus !== true) throw new CliError(Exit.usage, `Oracle did not finish creating this account (status failed); ${what}, and nothing was sent`, 'The portal offers only "Try again" for such an account. That has not been watched and is not built.');
    if (detail.isUserDisabled === true) throw new CliError(Exit.usage, `The account is disabled (status inactive); ${what}, and nothing was sent`, 'The portal locks a disabled account. Enabling an account has not been watched and is not built: do it in the portal.');
  };
  const names = async (session: Session, operation: string, opts: Options): Promise<{ places: Places; permissions: Permissions } | undefined> => {
    const places = await reader.get(session, PLACES.BI, `${operation} locations`, 'the locations and levels', opts); if (places === undefined) return undefined;
    const scopes = await reader.get(session, SCOPES.BI, `${operation} permissions`, 'the permissions', opts); if (scopes === undefined) return undefined;
    return { places: readPlaces(places), permissions: readPermissions(scopes) };
  };
  const NAMES: Planned[] = [{ relative: PLACES.BI, note: 'the locations and levels, to check the IDs' }, { relative: SCOPES.BI, note: 'the permissions, to check the IDs' }];
  const BACK: Planned = { relative: BI.detail('{userId}'), note: 'sent only after the write: the account as Oracle then holds it' };
  const held = (back: Record<string, unknown>, userId: string, lists?: { places: Places; permissions: Permissions }): Record<string, unknown> => {
    const account = readAccount(back, BI, userId);
    return { account: shown(account), ...(lists ? { access: biAccess(account, lists.places, lists.permissions) } : {}) };
  };

  writeOptions(noun.command('reset-password <account>').description('[changes-oracle][network] Ask Oracle to mail a link to reset an API account\'s password to the account\'s email address'))
    .option('--type <type>', `Required. The account's type: ${TYPES.map(type => type.type).join(', ')}. Tried for BI only`)
    .addHelpText('after', `
Examples:
  ra api-accounts reset-password Synthetic_Export --type BI
  ra api-accounts reset-password Synthetic_Export --type BI --confirm

This is the "forgot password" of Oracle's login page, asked for an API account. Oracle
mails a link titled "Reset your password" to the account's own email address. The
address cannot be chosen here; ra api-accounts update changes it for a BI account.
Whoever reads that mailbox sets the new password from the link, with ra password set
or by opening the link in a browser. ra never sees the link or the password.

Without --confirm nothing is sent: the command finds the account, reads it and prints
the request it would send and the address the mail would go to. With --confirm the
request is sent once and the account is read again.
<account> is the userId or the whole username, as for ra api-accounts show.
The request goes to the login service of the active company and names the account and
the enterprise short name, nothing else. Oracle's answer says that it accepted the
request, not that a mail was delivered.
It was tried for a BI account. The request does not name a type, so STS and CNC
accounts are accepted too; nobody has tried one. A disabled account is refused.
If no answer comes back, whether Oracle mailed the link is not known, and reading the
account does not tell. The request is never sent again by itself.
`)
    .action(async (value: string, opts: WriteOptions) => {
      const type = accountType(opts.type)!, given = accountName(value), operation = 'api-accounts reset-password';
      const opened = await open(operation, given, opts, [{ relative: '', post: true, address: state => forgotPassword(state, '', '').url, note: 'sent only with --confirm, to the login service and without the login: asks Oracle to mail a link to reset the password' },
        { relative: type.detail('{userId}'), note: 'sent only after the request: the account, read again' }], type);
      if (!opened) return;
      const { key, session, detail } = opened;
      changeable(detail, 'a reset of its password has not been tried');
      if (typeof detail.email !== 'string' || !detail.email) throw new CliError(Exit.api, 'Oracle gave no email address for the account; nothing was sent');
      // The enterprise short name as Oracle gives it for the account. It is the one the login is for.
      const org = detail.orgShortName;
      if (typeof org !== 'string' || !org || org.toLowerCase() !== String(session.state.auth.orgName).toLowerCase()) throw new CliError(Exit.api, 'The enterprise short name Oracle gives for the account is not the one of the saved login; nothing was sent');
      const built = forgotPassword(session.state, detail.username, org, opts.timeout);
      const head = { company: key, type: type.type, account: { userId: detail.userId, username: detail.username, status: detail.status, email: detail.email } };
      const request = { method: built.method, url: built.url, body: JSON.parse(built.body!) as unknown }, mail = { to: detail.email, holds: MAIL_RESET };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, request, mail, next: NEXT_RESET, note: NOT_SENT }); setExit(Exit.ok); return; }
      const answer = await send(built, operation, 'ask for a password reset', opts, 'Whether Oracle mailed the link cannot be read from the account. Ask the owner of the address before asking again.');
      if (!answer) return;
      // Oracle answers {"status": true}. Nothing else of the answer is used or printed.
      let accepted: boolean | null = null;
      try { const parsed: unknown = JSON.parse(answer.body.toString('utf8')); if (record(parsed) && typeof parsed.status === 'boolean') accepted = parsed.status; } catch { /* reported as null */ }
      const sent = { ...head, sent: true, status: answer.status, accepted, mail, next: NEXT_RESET };
      const said = accepted === true ? `Oracle accepted the request. That says a reset was asked for, not that a mail was delivered. The link goes to ${detail.email}.`
        : 'Oracle answered, but not with the acceptance that was seen before ("status": true). Whether a link was mailed is not known. The request was not sent again.';
      const back = await readBack(session, detail.userId, operation, opts, type);
      if (failed(back)) { tableResult(operation, { ...sent, readBack: back.failed, note: `${said} The account could not be read afterwards.` }); setExit(Exit.api); return; }
      const after = readAccount(back, type, detail.userId);
      const changed = [...new Set([...Object.keys(detail), ...Object.keys(after)])].filter(field => JSON.stringify(detail[field]) !== JSON.stringify(after[field]));
      tableResult(operation, { ...sent, changed, account: shown(after), note: `${said} "changed" names the fields of the account that read differently afterwards.` });
      setExit(accepted === true ? Exit.ok : Exit.api);
    });

  writeOptions(noun.command('send-details <account>').description('[changes-oracle][network] Have Oracle mail a BI account\'s connection details to the account\'s email address'))
    .option('--type <type>', 'Required. BI: the only type this is built for')
    .addHelpText('after', `
Examples:
  ra api-accounts send-details Synthetic_Export --type BI
  ra api-accounts send-details Synthetic_Export --type BI --confirm

Oracle mails the account's connection details to the account's own email address. The
mail was seen to hold the account name, the enterprise short name, the authentication
server, the application server and the client ID, with a link to Oracle's
documentation. It holds no password and no link to set one: this does not reset a
password. The address cannot be chosen here; ra api-accounts update changes it.

Without --confirm nothing is sent: the command finds the account, reads it and prints
the request it would send and the address the mail would go to. With --confirm the
request is sent once and the account is read again.
<account> is the userId or the whole username, as for ra api-accounts show.
A disabled account is refused: the portal does not send its details either.
If no answer comes back, whether the mail went out is not known, and reading the
account does not tell. The request is never sent again by itself.
`)
    .action(async (value: string, opts: WriteOptions) => {
      watchedType(opts.type, 'send-details');
      const given = accountName(value), operation = 'api-accounts send-details';
      const opened = await open(operation, given, opts, [{ relative: `${BI.family}/sendApiDetails/{userId}`, post: true, note: 'sent only with --confirm: has Oracle mail the account\'s connection details' }, BACK]);
      if (!opened) return;
      const { key, session, detail } = opened;
      changeable(detail, 'its details cannot be sent');
      if (typeof detail.email !== 'string' || !detail.email) throw new CliError(Exit.api, 'Oracle gave no email address for the account; nothing was sent');
      const relative = `${BI.family}/sendApiDetails/${detail.userId}`;
      const head = { company: key, type: BI.type, account: { userId: detail.userId, username: detail.username, status: detail.status, email: detail.email } };
      const request = { method: 'POST', url: write(session.state, relative, '', opts.timeout).url, body: null }, mail = { to: detail.email, holds: MAIL_DETAILS };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, request, mail, note: NOT_SENT }); setExit(Exit.ok); return; }
      const answer = await send(session.authorize(write(session.state, relative, '', opts.timeout)), operation, 'send the account\'s details', opts, 'Whether the mail went out cannot be read from the account. Ask the owner of the address before sending again.');
      if (!answer) return;
      const back = await readBack(session, detail.userId, operation, opts);
      if (failed(back)) { tableResult(operation, { ...head, sent: true, status: answer.status, answerBytes: answer.body.length, mail, readBack: back.failed, note: 'Oracle accepted the request. The account could not be read afterwards; the request was not sent again.' }); setExit(Exit.api); return; }
      const after = readAccount(back, BI, detail.userId);
      const changed = [...new Set([...Object.keys(detail), ...Object.keys(after)])].filter(field => JSON.stringify(detail[field]) !== JSON.stringify(after[field]));
      tableResult(operation, { ...head, sent: true, status: answer.status, answerBytes: answer.body.length, mail, changed, account: shown(after), note: `Oracle accepted the request. It mails the details to ${detail.email}. "changed" names the fields of the account that read differently afterwards.` });
      setExit(Exit.ok);
    });

  writeOptions(noun.command('update <account>').description('[changes-oracle][network] Change a BI account: its email address, the level or locations it is limited to, its permissions'))
    .option('--type <type>', 'Required. BI: the only type this is built for')
    .option('--email <address>', 'The account\'s new email address')
    .option('--level <id>', 'Limit the account to this level of the hierarchy: an id from the levels of ra api-accounts options --type BI')
    .option('--locations <ids>', 'Limit the account to these locations: ids from the locations of ra api-accounts options --type BI, separated by commas')
    .option('--permissions <ids>', 'The permissions the account is to have, all of them: ids from ra api-accounts options --type BI, separated by commas')
    .addHelpText('after', `
Examples:
  ra api-accounts update Synthetic_Export --type BI --email integration@example.invalid
  ra api-accounts update Synthetic_Export --type BI --locations 70001,70002
  ra api-accounts update Synthetic_Export --type BI --level 7001 --permissions 7002,7003 --confirm

Give at least one of --email, --level, --locations and --permissions. What is not given
stays as it is. --level and --locations exclude each other: an account is limited to
one level or to selected locations. --locations and --permissions replace what the
account has; they do not add to it.

Permissions: give every permission the account is to have. When any of them is a
"totals and definitions" permission, both "definitions only" permissions are added, as
Oracle's page does; the output names them under "addedByRule". An account that holds a
permission twice is sent with it once; the output counts those under "duplicatesRemoved".

Without --confirm nothing is sent. The command finds the account, reads it and Oracle's
lists, checks every ID against them, and prints:
  changes   what would change, from what to what
  request   the method, the address and the whole body
With --confirm the request is sent once, the account is read again, and the output
holds the account as Oracle then has it, with:
  asAsked       true when Oracle holds what was asked for
  differences   where it does not: the field, what was asked, what Oracle holds
The body is the whole account as Oracle answered it, with the changes: Oracle's page
sends it that way. An ID Oracle does not list is refused, never sent. A disabled
account is refused: the portal locks it.
If no answer comes back, whether the account was changed is not known: read it with
ra api-accounts show before sending anything again. Nothing is ever sent twice.
`)
    .action(async (value: string, opts: WriteOptions & { email?: string; level?: string; locations?: string; permissions?: string }) => {
      watchedType(opts.type, 'update');
      const given = accountName(value), operation = 'api-accounts update';
      if (opts.email === undefined && opts.level === undefined && opts.locations === undefined && opts.permissions === undefined) throw new CliError(Exit.usage, 'Give what to change: --email, --level, --locations or --permissions');
      if (opts.level !== undefined && opts.locations !== undefined) throw new CliError(Exit.usage, 'Give --level or --locations, not both: an account is limited to one level or to selected locations');
      const email = opts.email === undefined ? undefined : emailAddress(opts.email), level = opts.level === undefined ? undefined : oneId(opts.level, '--level');
      const locations = opts.locations === undefined ? undefined : ids(opts.locations, '--locations'), permissions = opts.permissions === undefined ? undefined : ids(opts.permissions, '--permissions');
      const opened = await open(operation, given, opts, [...NAMES, { relative: `${BI.family}/{userId}`, post: true, note: 'sent only with --confirm: the whole account with the changes' }, BACK]);
      if (!opened) return;
      const { key, session, raw, detail } = opened;
      changeable(detail, 'it cannot be changed');
      const lists = await names(session, operation, opts);
      if (!lists) return;
      // The account as it is, then what is asked for on top of it.
      const now = { access: accessAsRead(raw, lists.places), scopes: heldScopes(raw, lists.permissions) };
      if (typeof raw.email !== 'string') throw new CliError(Exit.api, 'Oracle\'s answer for the account has an unexpected shape; contents withheld');
      const asked = permissions === undefined ? undefined : wantedScopes(permissions, lists.permissions);
      const wanted: Wanted = { email: email ?? raw.email, access: wantedAccess(level, locations, lists.places) ?? now.access, scopes: asked?.ids ?? now.scopes.ids };
      const changes: Record<string, unknown> = {};
      if (wanted.email !== raw.email) changes.email = { from: raw.email, to: wanted.email };
      if (!sameAccess(now.access, wanted.access)) changes.access = { from: describeAccess(now.access, lists.places), to: describeAccess(wanted.access, lists.places) };
      const added = wanted.scopes.filter(id => !now.scopes.ids.includes(id)), removed = now.scopes.ids.filter(id => !wanted.scopes.includes(id));
      if (added.length || removed.length) changes.permissions = { from: now.scopes.ids, to: wanted.scopes, added, removed, ...(asked?.addedByRule.length ? { addedByRule: asked.addedByRule } : {}) };
      if (now.scopes.duplicates) changes.duplicatesRemoved = now.scopes.duplicates;
      const head = { company: key, type: BI.type, account: { userId: detail.userId, username: detail.username, status: detail.status } };
      if (!Object.keys(changes).length) { tableResult(operation, { ...head, sent: false, changes, note: 'The account already is as asked. Nothing was sent.' }); setExit(Exit.ok); return; }
      const relative = `${BI.family}/${detail.userId}`, body = updateBody(raw, wanted), text = JSON.stringify(body);
      const request = { method: 'POST', url: write(session.state, relative, text, opts.timeout).url, bodyBytes: Buffer.byteLength(text), body };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, changes, request, note: NOT_SENT }); setExit(Exit.ok); return; }
      const answer = await send(session.authorize(write(session.state, relative, text, opts.timeout)), operation, 'change the account', opts, `Read the account before sending anything again: ra api-accounts show ${detail.userId} --type BI`);
      if (!answer) return;
      const sent = { ...head, sent: true, status: answer.status, answerFields: fieldNames(answer.body), changes };
      const back = await readBack(session, detail.userId, operation, opts);
      if (failed(back)) { tableResult(operation, { ...sent, readBack: back.failed, note: `Oracle accepted the request. The account could not be read afterwards; nothing was sent again. Read it: ra api-accounts show ${detail.userId} --type BI` }); setExit(Exit.api); return; }
      const differ = differences(wanted, back, lists.places);
      tableResult(operation, { ...sent, asAsked: differ.length === 0, differences: differ, ...held(back, detail.userId, lists) });
      setExit(Exit.ok);
    });

  writeOptions(noun.command('create').description('[changes-oracle][network] Create a BI account; Oracle mails a link to set its password to the address given'))
    .option('--type <type>', 'Required. BI: the only type this is built for')
    .option('--name <name>', 'Required. The account name: 1 to 25 characters, without @, <, > or a backslash')
    .option('--email <address>', 'Required. The email address Oracle mails the link to set the password to')
    .option('--level <id>', 'Limit the account to this level of the hierarchy: an id from the levels of ra api-accounts options --type BI')
    .option('--locations <ids>', 'Limit the account to these locations: ids from the locations of ra api-accounts options --type BI, separated by commas')
    .option('--permissions <ids>', 'Required. The account\'s permissions: ids from ra api-accounts options --type BI, separated by commas')
    .addHelpText('after', `
Examples:
  ra api-accounts create --type BI --name Synthetic_Export --email integration@example.invalid --level 7001 --permissions 7002,7003
  ra api-accounts create --type BI --name Synthetic_Export --email integration@example.invalid --locations 70001,70002 --permissions 7009 --confirm

Every option but one of --level and --locations is required: an account is limited to
one level of the hierarchy or to selected locations. When any permission given is a
"totals and definitions" permission, both "definitions only" permissions are added, as
Oracle's page does; the output names them under "addedByRule".

Creating an account makes Oracle mail a link to set the account's password to the
address given, by itself. ra never sees that link or the password. Make sure the
address is the right one before adding --confirm: the mail cannot be called back.

Without --confirm nothing is sent. The command checks that no BI account has the name
and that Oracle lists every ID, and prints the request it would send: the method, the
address and the whole body. With --confirm the request is sent once, and the new
account is read and printed: its userId, its client ID, and "asAsked" and "differences"
as for ra api-accounts update.
If no answer comes back, whether the account exists is not known: look for the name in
ra api-accounts list --type BI before anything else. The request is never sent again
by itself, and sending it again by hand could make a second account.
`)
    .action(async (opts: WriteOptions & { name?: string; email?: string; level?: string; locations?: string; permissions?: string }) => {
      watchedType(opts.type, 'create');
      const operation = 'api-accounts create';
      if (opts.name === undefined || opts.email === undefined || opts.permissions === undefined) throw new CliError(Exit.usage, 'create needs --name, --email, --permissions and one of --level and --locations');
      if ((opts.level === undefined) === (opts.locations === undefined)) throw new CliError(Exit.usage, 'Give one of --level and --locations: an account is limited to one level or to selected locations');
      const username = newName(opts.name), email = emailAddress(opts.email), level = opts.level === undefined ? undefined : oneId(opts.level, '--level');
      const locations = opts.locations === undefined ? undefined : ids(opts.locations, '--locations'), permissions = ids(opts.permissions, '--permissions');
      const started = await reader.begin(operation, BI, opts, [{ relative: BI.list, note: 'the BI accounts, to see that the name is free' }, ...NAMES,
        { relative: BI.family, post: true, note: 'sent only with --confirm: the new account. Oracle then mails a link to set its password to the address given' }, { relative: BI.detail('{userId}'), note: 'sent only after the write: the new account as Oracle holds it' }],
      'The name and the IDs are checked against Oracle\'s lists on a real run. Nothing was sent now.');
      if (!started) return;
      const { key, session } = started;
      const accounts = await reader.listOf(session, BI, `${operation} list`, opts);
      if (!accounts) return;
      const taken = accounts.filter(entry => entry.username.toLowerCase() === username.toLowerCase());
      if (taken.length) throw new CliError(Exit.usage, `A BI account named ${JSON.stringify(taken[0]!.username)} exists (userId ${taken[0]!.userId}); nothing was sent`, 'Choose another name, or change that account with ra api-accounts update.');
      const lists = await names(session, operation, opts);
      if (!lists) return;
      const asked = wantedScopes(permissions, lists.permissions);
      const wanted: Wanted = { email, access: wantedAccess(level, locations, lists.places)!, scopes: asked.ids };
      const body = createBody(username, wanted), text = JSON.stringify(body);
      const request = { method: 'POST', url: write(session.state, BI.family, text, opts.timeout).url, bodyBytes: Buffer.byteLength(text), body };
      const head = { company: key, type: BI.type, create: { username, email, ...describeAccess(wanted.access, lists.places), permissions: wanted.scopes.map(id => lists.permissions.items.find(item => item.id === id)!), ...(asked.addedByRule.length ? { addedByRule: asked.addedByRule } : {}) } };
      const mail = { to: email, holds: MAIL_PASSWORD };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, request, mail, note: `${NOT_SENT} Oracle would then mail the link to set the password to ${email}.` }); setExit(Exit.ok); return; }
      const lookFor = `Look for the name before anything else: ra api-accounts list --type BI. Sending the request again could make a second account.`;
      const answer = await send(session.authorize(write(session.state, BI.family, text, opts.timeout)), operation, 'create the account', opts, lookFor);
      if (!answer) return;
      const sent = { ...head, sent: true, status: answer.status, answerFields: fieldNames(answer.body), mail };
      // The new account's ID comes from Oracle's answer. Nothing else of the answer is used or printed.
      let userId: string | undefined;
      try { const parsed: unknown = JSON.parse(answer.body.toString('utf8')); if (record(parsed) && typeof parsed.userId === 'string' && USER_ID.test(parsed.userId)) userId = parsed.userId; } catch { /* handled below */ }
      if (userId === undefined) { tableResult(operation, { ...sent, readBack: 'Oracle\'s answer named no userId', note: `Oracle accepted the request, but its answer does not say which account it made. Nothing was sent again. ${lookFor}` }); setExit(Exit.api); return; }
      const back = await readBack(session, userId, operation, opts);
      if (failed(back)) { tableResult(operation, { ...sent, userId, readBack: back.failed, note: `Oracle accepted the request. The new account could not be read; nothing was sent again. Read it: ra api-accounts show ${userId} --type BI` }); setExit(Exit.api); return; }
      const differ = differences(wanted, back, lists.places);
      if (back.username !== username) differ.unshift({ field: 'username', asked: username, held: typeof back.username === 'string' ? back.username : null });
      tableResult(operation, { ...sent, asAsked: differ.length === 0, differences: differ, ...held(back, userId, lists), note: `Oracle mails a link to set the account's password to ${email}.` });
      setExit(Exit.ok);
    });
}
