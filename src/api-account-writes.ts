import { Command } from 'commander';
import { StateStore, type State } from './state.js';
import { apiRequest, readBody, readJson, type BodyRead, type Options, type Session } from './execute.js';
import { CliError, Exit, tableResult } from './output.js';
import type { HttpRequest } from './transport.js';
import { cncCreateBody, cncRoleAsRead, cncUpdateBody, cncWantedRole, describeRole, type CncRole } from './api-account-cnc.js';
import { clientScopeValue, describeStsAccess, redirectAddresses, sameStsAccess, stsAccessAsRead, stsCreateBody, stsDifferences, stsName, stsUpdateBody, stsWantedAccess, type StsWanted } from './api-account-sts.js';
import { DEFINITIONS, PLACES, SCOPES, TOTALS, TYPES, accountName, accountOptions, accountReader, typeCommand, typeCommands, biAccess, findAccount, read, readAccount, readClientScope, readPermissions, readPlaces, readRoles, readUnits, record, root, shown, stsAccess, cncAccess, ROLES, UNITS,
  type SimphonyRole, type Unit, type Account, type AccountType, type Permissions, type Place, type Places, type Planned } from './api-accounts.js';

// The writes of API accounts. For Business Intelligence accounts: create, update and
// send-details, each a POST Oracle's own page was watched sending in a browser
// (research/api-accounts/browser-session.md). For every type: reset-password, the
// account page's reset button (clearPassword), watched for BI and STS. For CNC: update
// of the email address, watched once. Built from Oracle's page code alone, and not yet
// run for real: create and update for Transaction Services accounts (the rules are in
// api-account-sts.ts) and send-details for STS and CNC. A write is sent once, only with --confirm,
// only after every ID in it was found in Oracle's own lists, and it is never sent
// again: when no answer comes back, the outcome is unknown and the command says so.
// No password, token or link passes through here: Oracle mails those itself.
// docs/API-ACCOUNTS-NOTES.md says what was seen and what is still unknown.

const BI = TYPES.find(type => type.type === 'BI')!;
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The one place a write is built. Four addresses exist in a family: the family itself
// (create), an account (update), and send details and clear password for an account.
// All four are built for all three families; disable, enable and delete are updates.
// Nothing else: `retry` never.
const WRITES: Record<string, readonly string[]> = { biapiaccounts: ['create', 'update', 'send', 'clear'], apiaccounts: ['create', 'update', 'send', 'clear'], cncapiaccounts: ['create', 'update', 'send', 'clear'] };
export function write(state: State, relative: string, body: string, timeout?: number): HttpRequest {
  const [family = '', first, second, ...rest] = relative.split('/');
  const kind = rest.length ? undefined : first === undefined ? 'create' : second === undefined && USER_ID.test(first) ? 'update' : first === 'sendApiDetails' && second !== undefined && USER_ID.test(second) ? 'send' : first === 'clearPassword' && second !== undefined && USER_ID.test(second) ? 'clear' : undefined;
  if (!kind || !WRITES[family]?.includes(kind)) throw new CliError(1, 'Not a write this version knows; nothing was sent');
  return apiRequest(state, `${root(state)}/${relative}`, body, timeout);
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
export function ids(value: string, option: string, word = 'bi'): string[] {
  const parts = value.split(/[\s,]+/).filter(Boolean);
  if (!parts.length || !parts.every(part => /^\d{1,15}$/.test(part))) throw new CliError(Exit.usage, `${option} takes IDs separated by commas, as printed by ra api-accounts ${word} options`);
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
const HINT_OPTIONS = 'ra api-accounts bi options lists the levels and locations with their IDs.';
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
  if (group !== undefined) throw new CliError(Exit.usage, `${group} is a group of permissions, not a permission; nothing was sent`, 'ra api-accounts bi options lists the permissions of each group with their IDs.');
  const unknown = given.filter(id => !all.includes(id));
  if (unknown.length) throw new CliError(Exit.usage, `${unknown.join(', ')} ${unknown.length === 1 ? 'is not a permission' : 'are not permissions'} Oracle lists for BI accounts; nothing was sent`, 'ra api-accounts bi options lists the permissions with their IDs.');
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
// redirectURLs: absent means as the account has them (update) or none (create).
export interface Wanted { email: string; access: Access; scopes: string[]; redirectURLs?: string[] }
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
  if (wanted.redirectURLs !== undefined) body.redirectURLs = wanted.redirectURLs;
  body.isApiAccountDeleted = false;
  return body;
}
// The 14 fields the page sent when an account was created.
export function createBody(username: string, wanted: Wanted): Record<string, unknown> {
  const { isOrgAccessAllowed, orgLevelId, locationIdList } = modeFields(wanted.access);
  return { isUserDisabled: false, userId: '', username, clientId: '', email: wanted.email, type: BI.type, clientScopes: wanted.scopes, isOrgAccessAllowed, creationStatus: true, isApiAccountDeleted: false, clientScope: 'BOTH', locationIdList, orgLevelId, redirectURLs: wanted.redirectURLs ?? [] };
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
  if (asked.redirectURLs !== undefined) {
    const urls = Array.isArray(held.redirectURLs) ? held.redirectURLs.filter((url): url is string => typeof url === 'string') : [];
    if (urls.length !== asked.redirectURLs.length || !asked.redirectURLs.every(url => urls.includes(url))) found.push({ field: 'redirectURLs', asked: asked.redirectURLs, held: urls });
  }
  return found;
}

const an = (type: AccountType): string => `${type.type === 'STS' ? 'an' : 'a'} ${type.type}`;
// Whether a field reads differently after a write. Oracle was seen to hand back the same
// permission IDs in another order after a change of status; the order of these lists is
// not a change.
const UNORDERED = new Set(['clientScopes', 'locationIdList', 'locationRefList']);
export const differs = (field: string, before: unknown, after: unknown): boolean => UNORDERED.has(field) && Array.isArray(before) && Array.isArray(after)
  ? JSON.stringify(before.map(String).sort()) !== JSON.stringify(after.map(String).sort())
  : JSON.stringify(before) !== JSON.stringify(after);
type Afterwards = { said: string; details: Record<string, unknown> };
// What a refusal means, where it is known: added to the message, with its own hint.
type Explain = (refused: BodyRead) => { text: string; hint: string; details: Record<string, unknown> } | undefined;
// clearPassword answered 404 RESOURCE_NOT_FOUND on an environment reporting
// "EBO 20.4.1.0.00007.20260902064312" (x-server-version), for a BI and an STS account; it
// was watched working on EBO 20.4.2. The reset is not there in 20.4.1. Nothing else is
// sent in its place. Decided by the owner: on such a version the password is reset from the
// portal's login page ("Can't sign in?"), not through ra.
export function noReset(refused: BodyRead, username: string, org: string): ReturnType<Explain> {
  if (refused.status !== 404) return undefined;
  let code: unknown;
  try { const parsed: unknown = JSON.parse(refused.refusal?.toString('utf8') ?? ''); code = record(parsed) ? parsed.code : undefined; } catch { /* not that answer */ }
  if (code !== 'RESOURCE_NOT_FOUND') return undefined;
  const header = refused.headers?.['x-server-version'], version = typeof header === 'string' ? header : undefined;
  return {
    text: `That means this Oracle environment has no reset for API accounts: the request was seen working on EBO 20.4.2.0.00002.20261111172725 and answered 404 RESOURCE_NOT_FOUND on EBO 20.4.1.0.00007.20260902064312${version ? `, and this environment reports ${version}` : ''}. The account's password is untouched.`,
    hint: `On a version without this reset, the account's password is reset from the portal's login page ("Can't sign in?"), with the account name (${username}) and the enterprise short name (${org}), not through ra. Unlike this reset, that one leaves the present password working until the link is used.`,
    details: { serverVersion: version ?? null, reset: 'not in this Oracle version' },
  };
}
type Check = () => Promise<Afterwards>;
const NOT_SENT = 'Nothing was sent. This is what --confirm would send, once.';
const MAIL_DETAILS = 'The account name, the enterprise short name, the authentication server, the application server and the client ID, with a link to Oracle\'s documentation. No password and no link to set one.';
const MAIL_RESET = 'A link to set a new password for the account. ra does not see the link or the password.';
// What a reset does, by the warning of Oracle's page and by the owner; ra has tested neither.
const RESET_EFFECT = `What the reset does, by the warning Oracle's page shows before it sends it: the
account cannot sign in with its password from the moment the reset is accepted, until
a new password is set from the link Oracle mails to the account's address (with ra
password set, or in a browser). An integration that signs in again with the old
password fails until then. Tokens it already holds are reported to keep working (by
the owner; ra has not tested either statement).`;
const resetEffect = (email: string, change: string): Record<string, string> => ({
  signIn: 'By Oracle\'s page: the account cannot sign in with its password from the moment the reset is accepted, until a new password is set from the mailed link (ra password set, or a browser).',
  integrations: 'An integration that signs in again with the old password fails until then. Tokens it already holds are reported to keep working. ra has tested neither.',
  mailbox: `The link goes to ${email}. If nobody reads that mailbox, the account stays without a password: check the address first (${change}).`,
});
const NEXT_RESET = 'Whoever reads that mailbox sets the new password from the link: with ra password set, or by opening the link in a browser.';
const MAIL_PASSWORD = 'A link to set the account\'s password. ra does not see the link or the password.';

export function registerApiAccountWrites(root_: Command, store: StateStore, setExit: (code: number) => void): void {
  const subs = typeCommands(root_), bi = subs.get(BI)!;
  const reader = accountReader(store, setExit);
  const collect = (value: string, previous: string[] | undefined): string[] => [...(previous ?? []), value];
  const writeOptions = (command: Command): Command => accountOptions(command).option('--confirm', 'Send the request. Without it the command reads, checks and prints what it would send');
  type WriteOptions = Options & { confirm?: boolean };

  // Sends one write, once. Undefined when Oracle refused it: its answer is then printed
  // unchanged and the exit code is set. No answer at all means the outcome is unknown.
  // Sends one write, once. A refusal is printed unchanged on stdout; an answer that never
  // comes leaves the outcome unknown. In both cases Oracle may still have saved part of
  // the request (seen: a refused update that saved the new address), so the account, or
  // for a create or a delete the list, is read again and the command ends with what it
  // found: nothing changed, or these fields changed.
  const send = async (request: HttpRequest, operation: string, what: string, opts: Options, after: string, check: Check, explain?: Explain): Promise<{ status: number; body: Buffer }> => {
    let answer;
    try { answer = await readBody(request, operation, opts.quiet); }
    catch (error) {
      if (!(error instanceof CliError) || error.exitCode !== Exit.network) throw error;
      const found = await afterwards(check);
      throw new CliError(Exit.network, `The request to ${what} was sent and no answer came back: whether Oracle carried it out is not known. It was not sent again. Read afterwards: ${found.said}`, after, found.details);
    }
    if (answer.body === undefined) {
      const found = await afterwards(check);
      const why = explain?.(answer);
      throw new CliError(answer.exit, `Oracle refused the request to ${what} with HTTP ${answer.status}; its answer is printed unchanged on stdout. ${why ? `${why.text} ` : ''}It was not sent again. Read afterwards: ${found.said}`, why?.hint ?? after, { status: answer.status, ...why?.details, ...found.details });
    }
    return { status: answer.status!, body: answer.body };
  };
  const afterwards = async (check: Check): Promise<Afterwards> => {
    try { return await check(); }
    catch (error) { if (error instanceof CliError) return { said: `it could not be read (${error.message}), so whether part of the request was saved is not known.`, details: { readBack: error.message } }; throw error; }
  };
  // The account read again and compared with how it was read before the write. Fields that
  // change by themselves (activeTokens) are left out.
  const accountCheck = (session: Session, before: Record<string, unknown>, type: AccountType, operation: string, opts: Options): Check => async () => {
    const back = await readBack(session, String(before.userId), operation, opts, type);
    if (failed(back)) return { said: `the account could not be read (${back.failed}), so whether part of the request was saved is not known.`, details: { readBack: back.failed } };
    const changed: Record<string, { before: unknown; after: unknown }> = {};
    for (const field of new Set([...Object.keys(before), ...Object.keys(back)])) if (field !== 'activeTokens' && differs(field, before[field], back[field])) changed[field] = { before: before[field] ?? null, after: back[field] ?? null };
    const names = Object.keys(changed);
    return names.length ? { said: `Oracle refused or did not answer, but these fields of the account changed: ${names.join(', ')}. Read the account before anything else.`, details: { changed } }
      : { said: 'the account reads as before: nothing changed.', details: { changed: {} } };
  };
  // For a create: is there now an account with the name? For a delete: is the account still listed?
  const listCheck = (session: Session, type: AccountType, operation: string, opts: Options, find: (account: Account) => boolean, present: string, absent: string): Check => async () => {
    const accounts = await reader.listOf(session, type, `${operation} read back`, opts);
    if (!accounts) return { said: 'the list could not be read, so the outcome is not known.', details: { readBack: 'the list could not be read' } };
    const match = accounts.find(find);
    return match ? { said: present, details: { listed: true, userId: match.userId } } : { said: absent, details: { listed: false } };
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

  writeOptions(bi.command('create').description('[changes-oracle][network] Create a BI account; Oracle mails a link to set its password to the address given'))
    .option('--name <name>', 'Required. The account name: 1 to 25 characters, without @, <, > or a backslash')
    .option('--email <address>', 'Required. The email address Oracle mails the link to set the password to')
    .option('--level <id>', 'Limit the account to this level of the hierarchy: an id from the levels of ra api-accounts bi options')
    .option('--locations <ids>', 'Limit the account to these locations: ids from the locations of ra api-accounts bi options, separated by commas')
    .option('--permissions <ids>', 'Required. The account\'s permissions: ids from ra api-accounts bi options, separated by commas')
    .option('--redirect-url <address>', 'A redirect address beside the fixed default; give the option once per address, at most 3', collect)
    .addHelpText('after', `
Examples:
  ra api-accounts bi create --name Synthetic_Export --email integration@example.invalid --level 7001 --permissions 7002,7003
  ra api-accounts bi create --name Synthetic_Export --email integration@example.invalid --locations 70001,70002 --permissions 7009 --confirm
  ra api-accounts bi create --name Synthetic_Export --email integration@example.invalid --level 7001 --permissions 7002 --redirect-url https://example.invalid/callback

Every option but one of --level and --locations is required: an account is limited to
one level of the hierarchy or to selected locations. When any permission given is a
"totals and definitions" permission, both "definitions only" permissions are added, as
Oracle's page does; the output names them under "addedByRule".
Redirect addresses are optional. A redirect address starts with https://, has 5 to 256 characters, and at most three can
be given, beside the fixed default apiaccount://callback, which is not sent.
Built from Oracle's page code, and run for real once for a BI account (on an Oracle
reporting EBO 20.4.1): Oracle stored the address given.

Creating an account makes Oracle mail a link to set the account's password to the
address given, by itself. ra never sees that link or the password. Make sure the
address is the right one before adding --confirm: the mail cannot be called back.

Without --confirm nothing is sent. The command checks that no BI account has the name
and that Oracle lists every ID, and prints the request it would send: the method, the
address and the whole body. With --confirm the request is sent once, and the new
account is read and printed: its userId, its client ID, and "asAsked" and "differences"
as for ra api-accounts bi update.
If no answer comes back, whether the account exists is not known: look for the name in
ra api-accounts bi list before anything else. The request is never sent again
by itself, and sending it again by hand could make a second account.
`)
    .action(async (opts: WriteOptions & { name?: string; email?: string; level?: string; locations?: string; permissions?: string; redirectUrl?: string[] }) => {
      const operation = 'api-accounts bi create', redirects = opts.redirectUrl === undefined ? undefined : redirectAddresses(opts.redirectUrl);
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
      const wanted: Wanted = { email, access: wantedAccess(level, locations, lists.places)!, scopes: asked.ids, ...(redirects ? { redirectURLs: redirects } : {}) };
      const body = createBody(username, wanted), text = JSON.stringify(body);
      const request = { method: 'POST', url: write(session.state, BI.family, text, opts.timeout).url, bodyBytes: Buffer.byteLength(text), body };
      const head = { company: key, type: BI.type, create: { username, email, ...describeAccess(wanted.access, lists.places), permissions: wanted.scopes.map(id => lists.permissions.items.find(item => item.id === id)!), ...(asked.addedByRule.length ? { addedByRule: asked.addedByRule } : {}), ...(redirects ? { redirectURLs: redirects } : {}) } };
      const mail = { to: email, holds: MAIL_PASSWORD };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, request, mail, note: `${NOT_SENT} Oracle would then mail the link to set the password to ${email}.` }); setExit(Exit.ok); return; }
      const lookFor = `Look for the name before anything else: ra api-accounts bi list. Sending the request again could make a second account.`;
      const answer = await send(session.authorize(write(session.state, BI.family, text, opts.timeout)), operation, 'create the account', opts, lookFor, listCheck(session, BI, operation, opts, account => account.username.toLowerCase() === username.toLowerCase(), `an account named ${username} is now listed: Oracle made it. Do not create it again.`, `no account named ${username} is listed: Oracle did not make it.`));
      const sent = { ...head, sent: true, status: answer.status, answerFields: fieldNames(answer.body), mail };
      // The new account's ID comes from Oracle's answer. Nothing else of the answer is used or printed.
      let userId: string | undefined;
      try { const parsed: unknown = JSON.parse(answer.body.toString('utf8')); if (record(parsed) && typeof parsed.userId === 'string' && USER_ID.test(parsed.userId)) userId = parsed.userId; } catch { /* handled below */ }
      if (userId === undefined) { tableResult(operation, { ...sent, readBack: 'Oracle\'s answer named no userId', note: `Oracle accepted the request, but its answer does not say which account it made. Nothing was sent again. ${lookFor}` }); setExit(Exit.api); return; }
      const back = await readBack(session, userId, operation, opts);
      if (failed(back)) { tableResult(operation, { ...sent, userId, readBack: back.failed, note: `Oracle accepted the request. The new account could not be read; nothing was sent again. Read it: ra api-accounts bi show ${userId}` }); setExit(Exit.api); return; }
      const differ = differences(wanted, back, lists.places);
      if (back.username !== username) differ.unshift({ field: 'username', asked: username, held: typeof back.username === 'string' ? back.username : null });
      tableResult(operation, { ...sent, asAsked: differ.length === 0, differences: differ, ...held(back, userId, lists), note: `Oracle mails a link to set the account's password to ${email}.` });
      setExit(Exit.ok);
    });

  writeOptions(bi.command('update <account>').description('[changes-oracle][network] Change a BI account: its email address, the level or locations it is limited to, its permissions, its redirect addresses'))
    .option('--email <address>', 'The account\'s new email address')
    .option('--level <id>', 'Limit the account to this level of the hierarchy: an id from the levels of ra api-accounts bi options')
    .option('--locations <ids>', 'Limit the account to these locations: ids from the locations of ra api-accounts bi options, separated by commas')
    .option('--permissions <ids>', 'The permissions the account is to have, all of them: ids from ra api-accounts bi options, separated by commas')
    .option('--redirect-url <address>', 'The redirect addresses the account is to have, all of them: give the option once per address, at most 3', collect)
    .option('--clear-redirect-urls', 'Remove every redirect address but the fixed default')
    .addHelpText('after', `
Examples:
  ra api-accounts bi update Synthetic_Export --email integration@example.invalid
  ra api-accounts bi update Synthetic_Export --redirect-url https://example.invalid/callback
  ra api-accounts bi update Synthetic_Export --locations 70001,70002
  ra api-accounts bi update Synthetic_Export --level 7001 --permissions 7002,7003 --confirm

Give at least one of --email, --level, --locations, --permissions, --redirect-url and
--clear-redirect-urls. What is not given stays as it is. --level and --locations exclude
each other: an account is limited to one level or to selected locations. --locations,
--permissions and --redirect-url replace what the account has; they do not add to it.
A redirect address starts with https://, has 5 to 256 characters, and at most three can
be given, beside the fixed default apiaccount://callback, which is not sent.
Redirect addresses are built from Oracle's page code, and were run for real once for a
BI account (on an Oracle reporting EBO 20.4.1): replaced and cleared as asked.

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
ra api-accounts bi show before sending anything again. Nothing is ever sent twice.
`)
    .action(async (value: string, opts: WriteOptions & { email?: string; level?: string; locations?: string; permissions?: string; redirectUrl?: string[]; clearRedirectUrls?: boolean }) => {
      const given = accountName(value), operation = 'api-accounts bi update';
      if (opts.email === undefined && opts.level === undefined && opts.locations === undefined && opts.permissions === undefined && opts.redirectUrl === undefined && !opts.clearRedirectUrls) throw new CliError(Exit.usage, 'Give what to change: --email, --level, --locations, --permissions, --redirect-url or --clear-redirect-urls');
      if (opts.clearRedirectUrls && opts.redirectUrl !== undefined) throw new CliError(Exit.usage, 'Give --redirect-url or --clear-redirect-urls, not both');
      const redirects = opts.clearRedirectUrls ? [] : opts.redirectUrl === undefined ? undefined : redirectAddresses(opts.redirectUrl);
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
      const nowRedirects = Array.isArray(raw.redirectURLs) ? raw.redirectURLs.filter((url): url is string => typeof url === 'string') : [];
      const wanted: Wanted = { email: email ?? raw.email, access: wantedAccess(level, locations, lists.places) ?? now.access, scopes: asked?.ids ?? now.scopes.ids, ...(redirects ? { redirectURLs: redirects } : {}) };
      const changes: Record<string, unknown> = {};
      if (wanted.email !== raw.email) changes.email = { from: raw.email, to: wanted.email };
      if (!sameAccess(now.access, wanted.access)) changes.access = { from: describeAccess(now.access, lists.places), to: describeAccess(wanted.access, lists.places) };
      const added = wanted.scopes.filter(id => !now.scopes.ids.includes(id)), removed = now.scopes.ids.filter(id => !wanted.scopes.includes(id));
      if (added.length || removed.length) changes.permissions = { from: now.scopes.ids, to: wanted.scopes, added, removed, ...(asked?.addedByRule.length ? { addedByRule: asked.addedByRule } : {}) };
      if (redirects && (redirects.length !== nowRedirects.length || !redirects.every(url => nowRedirects.includes(url)))) changes.redirectURLs = { from: nowRedirects, to: redirects };
      if (now.scopes.duplicates) changes.duplicatesRemoved = now.scopes.duplicates;
      const head = { company: key, type: BI.type, account: { userId: detail.userId, username: detail.username, status: detail.status } };
      if (!Object.keys(changes).length) { tableResult(operation, { ...head, sent: false, changes, note: 'The account already is as asked. Nothing was sent.' }); setExit(Exit.ok); return; }
      const relative = `${BI.family}/${detail.userId}`, body = updateBody(raw, wanted), text = JSON.stringify(body);
      const request = { method: 'POST', url: write(session.state, relative, text, opts.timeout).url, bodyBytes: Buffer.byteLength(text), body };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, changes, request, note: NOT_SENT }); setExit(Exit.ok); return; }
      const answer = await send(session.authorize(write(session.state, relative, text, opts.timeout)), operation, 'change the account', opts, `Read the account before sending anything again: ra api-accounts bi show ${detail.userId}`, accountCheck(session, raw, BI, operation, opts));
      const sent = { ...head, sent: true, status: answer.status, answerFields: fieldNames(answer.body), changes };
      const back = await readBack(session, detail.userId, operation, opts);
      if (failed(back)) { tableResult(operation, { ...sent, readBack: back.failed, note: `Oracle accepted the request. The account could not be read afterwards; nothing was sent again. Read it: ra api-accounts bi show ${detail.userId}` }); setExit(Exit.api); return; }
      const differ = differences(wanted, back, lists.places);
      tableResult(operation, { ...sent, asAsked: differ.length === 0, differences: differ, ...held(back, detail.userId, lists) });
      setExit(Exit.ok);
    });

  // --- Transaction Services: create and update, built from Oracle's page code -----------
  const STS = TYPES.find(type => type.type === 'STS')!, sts = subs.get(STS)!;
  const STS_LISTS: Planned[] = [{ relative: SCOPES.STS, note: 'the client scope values, to check the one given' }, { relative: PLACES.STS, note: 'the locations, to check the IDs' }];
  const stsLists = async (session: Session, operation: string, opts: Options): Promise<{ scopes: string[]; places: Places } | undefined> => {
    const scopes = await reader.get(session, SCOPES.STS, `${operation} scope`, 'the client scope values', opts); if (scopes === undefined) return undefined;
    const places = await reader.get(session, PLACES.STS, `${operation} locations`, 'the locations', opts); if (places === undefined) return undefined;
    return { scopes: readClientScope(scopes), places: readPlaces(places) };
  };
  const stsHeld = (back: Record<string, unknown>, userId: string, places: Places): Record<string, unknown> => {
    const account = readAccount(back, STS, userId);
    return { account: shown(account), access: stsAccess(account, places) };
  };
  const FROM_CODE = 'Built from Oracle\'s page code; not yet sent to Oracle by ra.';
  const RAN = 'Built from Oracle\'s page code, and run for real once (on an Oracle reporting EBO 20.4.1).';

  writeOptions(sts.command('create').description('[changes-oracle][network] Create an STS account; Oracle mails a link to set its password to the address given'))
    .option('--name <name>', 'Required. The account name: 1 to 40 characters')
    .option('--email <address>', 'Required. The email address Oracle mails the link to set the password to')
    .option('--all-locations', 'The account may reach every location')
    .option('--locations <ids>', 'The account may reach only these locations: ids from ra api-accounts sts options, separated by commas')
    .option('--client-scope <value>', 'One of the client scope values ra api-accounts sts options lists; BOTH when not given, as on Oracle\'s page')
    .option('--redirect-url <address>', 'A redirect address beside the fixed default; give the option once per address, at most 3', collect)
    .addHelpText('after', `
Examples:
  ra api-accounts sts create --name Synthetic_Till --email integration@example.invalid --all-locations
  ra api-accounts sts create --name Synthetic_Till --email integration@example.invalid --locations 70001,70002 --client-scope CLOUD
  ra api-accounts sts create --name Synthetic_Till --email integration@example.invalid --all-locations --redirect-url https://example.invalid/callback --confirm

--name, --email and one of --all-locations and --locations are required. The client
scope is BOTH unless --client-scope says otherwise. Redirect addresses are optional:
the default, apiaccount://callback, is always there and cannot be changed. A redirect
address starts with https://, has 5 to 256 characters, and at most three can be given.

${RAN} The request is the one Oracle's page builds for a Transaction Services
account, and Oracle took it as built.

Creating an account makes Oracle mail a link to set the account's password to the
address given, by itself (seen for a BI account). ra never sees the link or the
password. Check the address before adding --confirm: the mail cannot be called back.

Without --confirm nothing is sent. The command checks that no STS account has the name
and that Oracle lists every ID and the client scope, and prints the request it would
send: the method, the address and the whole body. With --confirm the request is sent
once, and the new account is read and printed with "asAsked" and "differences".
If no answer comes back, whether the account exists is not known: look for the name in
ra api-accounts sts list before anything else. The request is never sent again by
itself, and sending it again by hand could make a second account.
`)
    .action(async (opts: WriteOptions & { name?: string; email?: string; allLocations?: boolean; locations?: string; clientScope?: string; redirectUrl?: string[] }) => {
      const operation = 'api-accounts sts create';
      if (opts.name === undefined || opts.email === undefined) throw new CliError(Exit.usage, 'create needs --name, --email and one of --all-locations and --locations');
      if (!!opts.allLocations === (opts.locations !== undefined)) throw new CliError(Exit.usage, 'Give one of --all-locations and --locations: an account may reach every location or selected ones');
      const username = stsName(opts.name), email = emailAddress(opts.email), locations = opts.locations === undefined ? undefined : ids(opts.locations, '--locations', 'sts');
      const redirects = redirectAddresses(opts.redirectUrl ?? []);
      if (opts.clientScope !== undefined && !opts.clientScope.trim()) throw new CliError(Exit.usage, '--client-scope needs a value');
      const started = await reader.begin(operation, STS, opts, [{ relative: STS.list, note: 'the STS accounts, to see that the name is free' }, ...STS_LISTS,
        { relative: STS.family, post: true, note: 'sent only with --confirm: the new account. Oracle then mails a link to set its password to the address given' }, { relative: STS.detail('{userId}'), note: 'sent only after the write: the new account as Oracle holds it' }],
      'The name, the client scope and the IDs are checked against Oracle\'s lists on a real run. Nothing was sent now.');
      if (!started) return;
      const { key, session } = started;
      const accounts = await reader.listOf(session, STS, `${operation} list`, opts);
      if (!accounts) return;
      const taken = accounts.filter(entry => entry.username.toLowerCase() === username.toLowerCase());
      if (taken.length) throw new CliError(Exit.usage, `An STS account named ${JSON.stringify(taken[0]!.username)} exists (userId ${taken[0]!.userId}); nothing was sent`, 'Choose another name, or change that account with ra api-accounts sts update.');
      const lists = await stsLists(session, operation, opts);
      if (!lists) return;
      const wanted: StsWanted = { email, access: stsWantedAccess(!!opts.allLocations, locations, lists.places)!, clientScope: clientScopeValue(opts.clientScope ?? 'BOTH', lists.scopes), redirectURLs: redirects };
      const body = stsCreateBody(username, wanted), text = JSON.stringify(body);
      const request = { method: 'POST', url: write(session.state, STS.family, text, opts.timeout).url, bodyBytes: Buffer.byteLength(text), body };
      const head = { company: key, type: STS.type, create: { username, email, ...describeStsAccess(wanted.access, lists.places), clientScope: wanted.clientScope, redirectURLs: wanted.redirectURLs } };
      const mail = { to: email, holds: MAIL_PASSWORD };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, request, mail, note: `${NOT_SENT} Oracle would then mail the link to set the password to ${email}.` }); setExit(Exit.ok); return; }
      const lookFor = 'Look for the name before anything else: ra api-accounts sts list. Sending the request again could make a second account.';
      const answer = await send(session.authorize(write(session.state, STS.family, text, opts.timeout)), operation, 'create the account', opts, lookFor, listCheck(session, STS, operation, opts, account => account.username.toLowerCase() === username.toLowerCase(), `an account named ${username} is now listed: Oracle made it. Do not create it again.`, `no account named ${username} is listed: Oracle did not make it.`));
      const sent = { ...head, sent: true, status: answer.status, answerFields: fieldNames(answer.body), mail };
      let userId: string | undefined;
      try { const parsed: unknown = JSON.parse(answer.body.toString('utf8')); if (record(parsed) && typeof parsed.userId === 'string' && USER_ID.test(parsed.userId)) userId = parsed.userId; } catch { /* handled below */ }
      if (userId === undefined) { tableResult(operation, { ...sent, readBack: 'Oracle\'s answer named no userId', note: `Oracle accepted the request, but its answer does not say which account it made. Nothing was sent again. ${lookFor}` }); setExit(Exit.api); return; }
      const back = await readBack(session, userId, operation, opts, STS);
      if (failed(back)) { tableResult(operation, { ...sent, userId, readBack: back.failed, note: `Oracle accepted the request. The new account could not be read; nothing was sent again. Read it: ra api-accounts sts show ${userId}` }); setExit(Exit.api); return; }
      const differ = stsDifferences(wanted, back, lists.places);
      if (back.username !== username) differ.unshift({ field: 'username', asked: username, held: typeof back.username === 'string' ? back.username : null });
      tableResult(operation, { ...sent, asAsked: differ.length === 0, differences: differ, ...stsHeld(back, userId, lists.places), note: `Oracle mails a link to set the account's password to ${email}.` });
      setExit(Exit.ok);
    });

  writeOptions(sts.command('update <account>').description('[changes-oracle][network] Change an STS account: its email address, locations, client scope, redirect addresses'))
    .option('--email <address>', 'The account\'s new email address')
    .option('--all-locations', 'Let the account reach every location')
    .option('--locations <ids>', 'Limit the account to these locations: ids from ra api-accounts sts options, separated by commas')
    .option('--client-scope <value>', 'The client scope: one of the values ra api-accounts sts options lists')
    .option('--redirect-url <address>', 'The redirect addresses the account is to have, all of them: give the option once per address, at most 3', collect)
    .option('--clear-redirect-urls', 'Remove every redirect address but the fixed default')
    .addHelpText('after', `
Examples:
  ra api-accounts sts update Synthetic_Till --email integration@example.invalid
  ra api-accounts sts update Synthetic_Till --locations 70001,70002
  ra api-accounts sts update Synthetic_Till --all-locations --client-scope BOTH --confirm
  ra api-accounts sts update Synthetic_Till --redirect-url https://example.invalid/callback

Give at least one of the options; what is not given stays as it is. --all-locations and
--locations exclude each other. --locations and --redirect-url replace what the account
has; they do not add to it. --clear-redirect-urls removes them all.

${RAN} The body is what Oracle's page posts: the whole account as Oracle answered it,
with the changes. A location that is not set up for Transaction Services is refused
(HTTP 500, locConfiguration.not.found), and the rest of the same update can be saved
all the same: the command then reads the account and says what changed.

Without --confirm nothing is sent: the command finds the account, reads it and Oracle's
lists, checks every value against them, and prints "changes" and the whole "request".
With --confirm the request is sent once, the account is read again and printed with
"asAsked" and "differences". If nothing would change, nothing is sent.
An account whose present locations cannot be told from Oracle's answer is refused, and
so is a disabled one. If no answer comes back, whether the account was changed is not
known: read it with ra api-accounts sts show before sending anything again. Nothing is
ever sent twice.
`)
    .action(async (value: string, opts: WriteOptions & { email?: string; allLocations?: boolean; locations?: string; clientScope?: string; redirectUrl?: string[]; clearRedirectUrls?: boolean }) => {
      const given = accountName(value), operation = 'api-accounts sts update';
      if (opts.email === undefined && !opts.allLocations && opts.locations === undefined && opts.clientScope === undefined && opts.redirectUrl === undefined && !opts.clearRedirectUrls) throw new CliError(Exit.usage, 'Give what to change: --email, --all-locations, --locations, --client-scope, --redirect-url or --clear-redirect-urls');
      if (opts.allLocations && opts.locations !== undefined) throw new CliError(Exit.usage, 'Give --all-locations or --locations, not both');
      if (opts.clearRedirectUrls && opts.redirectUrl !== undefined) throw new CliError(Exit.usage, 'Give --redirect-url or --clear-redirect-urls, not both');
      if (opts.clientScope !== undefined && !opts.clientScope.trim()) throw new CliError(Exit.usage, '--client-scope needs a value');
      const email = opts.email === undefined ? undefined : emailAddress(opts.email), locations = opts.locations === undefined ? undefined : ids(opts.locations, '--locations', 'sts');
      const redirects = opts.redirectUrl === undefined ? undefined : redirectAddresses(opts.redirectUrl);
      const opened = await open(operation, given, opts, [...STS_LISTS, { relative: `${STS.family}/{userId}`, post: true, note: 'sent only with --confirm: the whole account with the changes' },
        { relative: STS.detail('{userId}'), note: 'sent only after the write: the account as Oracle then holds it' }], STS);
      if (!opened) return;
      const { key, session, raw, detail } = opened;
      changeable(detail, 'it cannot be changed');
      const lists = await stsLists(session, operation, opts);
      if (!lists) return;
      if (typeof raw.email !== 'string') throw new CliError(Exit.api, 'Oracle\'s answer for the account has an unexpected shape; contents withheld');
      // The account as it is. A client scope Oracle does not list is not passed on.
      const nowScope = raw.clientScope === undefined ? 'BOTH' : typeof raw.clientScope === 'string' && lists.scopes.includes(raw.clientScope) ? raw.clientScope : undefined;
      if (nowScope === undefined && opts.clientScope === undefined) throw new CliError(Exit.api, 'The account\'s client scope is not one Oracle lists; nothing was sent', 'Give --client-scope with one of the values ra api-accounts sts options lists.');
      const nowRedirects = Array.isArray(raw.redirectURLs) ? raw.redirectURLs.filter((url): url is string => typeof url === 'string') : [];
      const now = { access: stsAccessAsRead(raw, lists.places), clientScope: nowScope, redirectURLs: nowRedirects };
      const wanted: StsWanted = { email: email ?? raw.email, access: stsWantedAccess(!!opts.allLocations, locations, lists.places) ?? now.access,
        clientScope: opts.clientScope === undefined ? now.clientScope! : clientScopeValue(opts.clientScope, lists.scopes), redirectURLs: opts.clearRedirectUrls ? [] : redirects ?? now.redirectURLs };
      const changes: Record<string, unknown> = {};
      if (wanted.email !== raw.email) changes.email = { from: raw.email, to: wanted.email };
      if (!sameStsAccess(now.access, wanted.access)) changes.access = { from: describeStsAccess(now.access, lists.places), to: describeStsAccess(wanted.access, lists.places) };
      if (wanted.clientScope !== now.clientScope) changes.clientScope = { from: now.clientScope ?? raw.clientScope ?? null, to: wanted.clientScope };
      if (wanted.redirectURLs.length !== now.redirectURLs.length || !wanted.redirectURLs.every(url => now.redirectURLs.includes(url))) changes.redirectURLs = { from: now.redirectURLs, to: wanted.redirectURLs };
      const head = { company: key, type: STS.type, account: { userId: detail.userId, username: detail.username, status: detail.status } };
      if (!Object.keys(changes).length) { tableResult(operation, { ...head, sent: false, changes, note: 'The account already is as asked. Nothing was sent.' }); setExit(Exit.ok); return; }
      const relative = `${STS.family}/${detail.userId}`, body = stsUpdateBody(raw, wanted), text = JSON.stringify(body);
      const request = { method: 'POST', url: write(session.state, relative, text, opts.timeout).url, bodyBytes: Buffer.byteLength(text), body };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, changes, request, note: NOT_SENT }); setExit(Exit.ok); return; }
      const answer = await send(session.authorize(write(session.state, relative, text, opts.timeout)), operation, 'change the account', opts, `Read the account before sending anything again: ra api-accounts sts show ${detail.userId}`, accountCheck(session, raw, STS, operation, opts));
      const sent = { ...head, sent: true, status: answer.status, answerFields: fieldNames(answer.body), changes };
      const back = await readBack(session, detail.userId, operation, opts, STS);
      if (failed(back)) { tableResult(operation, { ...sent, readBack: back.failed, note: `Oracle accepted the request. The account could not be read afterwards; nothing was sent again. Read it: ra api-accounts sts show ${detail.userId}` }); setExit(Exit.api); return; }
      const differ = stsDifferences(wanted, back, lists.places);
      tableResult(operation, { ...sent, asAsked: differ.length === 0, differences: differ, ...stsHeld(back, detail.userId, lists.places) });
      setExit(Exit.ok);
    });

  // send-details, under every type: the same request in each family, by the page code.
  for (const type of [BI, STS, TYPES.find(each => each.type === 'CNC')!]) {
    const command = typeCommand(type), operation = `api-accounts ${type.word} send-details`, seen = type === BI, fromCode = type.type === 'CNC';
    const holds = seen ? MAIL_DETAILS : `Not seen for ${type.type} accounts. For a BI account the mail held: ${MAIL_DETAILS}`;
    writeOptions(subs.get(type)!.command('send-details <account>').description(`[changes-oracle][network] Have Oracle mail ${an(type)} account's connection details to the account's email address${fromCode ? '. Built from Oracle\'s page code, not yet run for real' : ''}`))
      .addHelpText('after', `
Examples:
  ${command} send-details Synthetic_Export
  ${command} send-details Synthetic_Export --confirm

Oracle mails the account's connection details to the account's own email address.
${seen ? `The mail was seen to hold the account name, the enterprise short name, the
authentication server, the application server and the client ID, with a link to
Oracle's documentation.` : `${fromCode ? FROM_CODE : 'Run for real once for an STS account (on an Oracle reporting EBO 20.4.1): Oracle took it.'} It is the request Oracle's page sends for every
type; it was seen for a BI account, whose mail held the account name, the enterprise
short name, the authentication server, the application server and the client ID, with
a link to Oracle's documentation. What it mails for ${an(type)} account is not known.`}
It holds no password and no link to set one: this does not reset a password
(${command} reset-password does). The address cannot be chosen here; ${command} update --email
changes it.

Without --confirm nothing is sent: the command finds the account, reads it and prints
the request it would send and the address the mail would go to. With --confirm the
request is sent once and the account is read again.
<account> is the userId or the whole username, as for ${command} show.
A disabled account is refused: the portal does not send its details either.
If no answer comes back, whether the mail went out is not known, and reading the
account does not tell. The request is never sent again by itself.
`)
      .action(async (value: string, opts: WriteOptions) => {
        const given = accountName(value);
        const opened = await open(operation, given, opts, [{ relative: `${type.family}/sendApiDetails/{userId}`, post: true, note: 'sent only with --confirm: has Oracle mail the account\'s connection details' },
          { relative: type.detail('{userId}'), note: 'sent only after the write: the account as Oracle then holds it' }], type);
        if (!opened) return;
        const { key, session, detail } = opened;
        changeable(detail, 'its details cannot be sent');
        if (typeof detail.email !== 'string' || !detail.email) throw new CliError(Exit.api, 'Oracle gave no email address for the account; nothing was sent');
        const relative = `${type.family}/sendApiDetails/${detail.userId}`;
        const head = { company: key, type: type.type, ...(fromCode ? { builtFrom: 'page code' } : {}), account: { userId: detail.userId, username: detail.username, status: detail.status, email: detail.email } };
        const request = { method: 'POST', url: write(session.state, relative, '', opts.timeout).url, body: null }, mail = { to: detail.email, holds };
        if (!opts.confirm) { tableResult(operation, { ...head, sent: false, request, mail, note: fromCode ? `${NOT_SENT} ${FROM_CODE}` : NOT_SENT }); setExit(Exit.ok); return; }
        const answer = await send(session.authorize(write(session.state, relative, '', opts.timeout)), operation, 'send the account\'s details', opts, 'Whether the mail went out cannot be read from the account. Ask the owner of the address before sending again.', accountCheck(session, opened.raw, type, operation, opts));
        const back = await readBack(session, detail.userId, operation, opts, type);
        if (failed(back)) { tableResult(operation, { ...head, sent: true, status: answer.status, answerBytes: answer.body.length, mail, readBack: back.failed, note: 'Oracle accepted the request. The account could not be read afterwards; the request was not sent again.' }); setExit(Exit.api); return; }
        const after = readAccount(back, type, detail.userId);
        const changed = [...new Set([...Object.keys(detail), ...Object.keys(after)])].filter(field => differs(field, detail[field], after[field]));
        tableResult(operation, { ...head, sent: true, status: answer.status, answerBytes: answer.body.length, mail, changed, account: shown(after), note: `Oracle accepted the request. It mails the details to ${detail.email}. "changed" names the fields of the account that read differently afterwards.` });
        setExit(Exit.ok);
      });
  }

  // reset-password, under every type: the account page's own reset button (clearPassword).
  // Watched for BI and STS; for CNC the same address is assumed: not watched, and not in
  // the copy of the page code RaCli has, which is older than the button.
  for (const type of TYPES) {
    const command = typeCommand(type), operation = `api-accounts ${type.word} reset-password`, seen = type.type !== 'CNC';
    const emailChange = `${command} update --email`;
    writeOptions(subs.get(type)!.command('reset-password <account>').description(`[changes-oracle][network] Reset ${an(type)} account's password: it cannot sign in until a new one is set from the link Oracle mails${seen ? '' : '. Not yet run for real'}`))
      .addHelpText('after', `
Examples:
  ${command} reset-password Synthetic_Export
  ${command} reset-password Synthetic_Export --confirm

${RESET_EFFECT}
Check the address first: if nobody reads that mailbox, the account stays without a
password. ${emailChange} changes it.

This is the reset button of the account page in Oracle's portal: one request,
clearPassword, with the account's userId, sent with the saved login. ${seen ? `It was watched for
BI and STS accounts.` : `It was watched for
BI and STS accounts; for ${type.type} accounts the same request is assumed, and has not been
watched or sent.`} The new password is set from the link, with ra password set or in a
browser. ra never sees the link or the password.

Not every Oracle version has this reset. It was watched working on an Oracle reporting
EBO 20.4.2.0.00002.20261111172725; one reporting EBO 20.4.1.0.00007.20260902064312
answered it with 404 RESOURCE_NOT_FOUND and left the account as it was. The command then
says so, with the version Oracle reports. On such a version the password is reset from
the portal's login page ("Can't sign in?"), not through ra. ra api-accounts types shows
the version of the active company's Oracle as "serverVersion".

Without --confirm nothing is sent: the command finds the account, reads it and prints
what the reset does, the address the mail would go to and the request. With --confirm
the request is sent once and the account is read again. Oracle's answer says that it
accepted the request, not that a mail was delivered.
<account> is the userId or the whole username, as for ${command} show.
A disabled account is refused. If no answer comes back, whether the password was reset
is not known, and reading the account does not tell. The request is never sent again
by itself.
`)
      .action(async (value: string, opts: WriteOptions) => {
        const given = accountName(value);
        const opened = await open(operation, given, opts, [{ relative: `${type.family}/clearPassword/{userId}`, post: true, note: 'sent only with --confirm: resets the password; Oracle mails a link to set a new one' },
          { relative: type.detail('{userId}'), note: 'sent only after the request: the account, read again' }], type);
        if (!opened) return;
        const { key, session, detail } = opened;
        changeable(detail, 'its password cannot be reset');
        if (typeof detail.email !== 'string' || !detail.email) throw new CliError(Exit.api, 'Oracle gave no email address for the account; nothing was sent');
        const relative = `${type.family}/clearPassword/${detail.userId}`;
        const effect = resetEffect(detail.email, emailChange);
        const head = { effect, company: key, type: type.type, account: { userId: detail.userId, username: detail.username, status: detail.status, email: detail.email }, ...(seen ? {} : { builtFrom: 'the request watched for BI and STS; not watched for CNC' }) };
        const request = { method: 'POST', url: write(session.state, relative, '', opts.timeout).url, body: null }, mail = { to: detail.email, holds: MAIL_RESET };
        if (!opts.confirm) { tableResult(operation, { ...head, sent: false, request, mail, next: NEXT_RESET, note: NOT_SENT }); setExit(Exit.ok); return; }
        const answer = await send(session.authorize(write(session.state, relative, '', opts.timeout)), operation, 'reset the password', opts, 'Whether the password was reset cannot be read from the account. Ask the owner of the address whether a mail came before sending anything again.', accountCheck(session, opened.raw, type, operation, opts),
          refused => noReset(refused, detail.username, String(detail.orgShortName ?? session.state.auth.orgName ?? '')));
        const sent = { ...head, sent: true, status: answer.status, answerBytes: answer.body.length, mail, next: NEXT_RESET };
        const said = `Oracle accepted the request. By Oracle's page, the account cannot sign in with a password from now until a new one is set from the link mailed to ${detail.email}. That the mail was delivered is not known.`;
        const back = await readBack(session, detail.userId, operation, opts, type);
        if (failed(back)) { tableResult(operation, { ...sent, readBack: back.failed, note: `${said} The account could not be read afterwards; the request was not sent again.` }); setExit(Exit.api); return; }
        const after = readAccount(back, type, detail.userId);
        const changed = [...new Set([...Object.keys(detail), ...Object.keys(after)])].filter(field => differs(field, detail[field], after[field]));
        tableResult(operation, { ...sent, changed, account: shown(after), note: `${said} "changed" names the fields of the account that read differently afterwards.` });
        setExit(Exit.ok);
      });
  }

  // --- Configuration and Content: create and update ----------------------------------------
  // The email update was watched; a new role or unit, and create, are from the page code.
  const CNC = TYPES.find(type => type.type === 'CNC')!, cc = subs.get(CNC)!;
  const CNC_LISTS: Planned[] = [{ relative: ROLES, note: 'the roles, to check the role' }, { relative: UNITS, note: 'the units, to check the unit' }];
  const cncLists = async (session: Session, operation: string, opts: Options): Promise<{ roles: SimphonyRole[]; units: Unit[] } | undefined> => {
    const rolesAnswer = await reader.get(session, ROLES, `${operation} roles`, 'the roles', opts); if (rolesAnswer === undefined) return undefined;
    const unitsAnswer = await reader.get(session, UNITS, `${operation} units`, 'the units', opts); if (unitsAnswer === undefined) return undefined;
    return { roles: readRoles(rolesAnswer), units: readUnits(unitsAnswer) };
  };
  const cncDifferences = (email: string, role: CncRole, back: Record<string, unknown>, lists: { roles: SimphonyRole[]; units: Unit[] }, redirects?: string[]) => {
    const differ: { field: string; asked: unknown; held: unknown }[] = [];
    if (redirects !== undefined) {
      const urls = Array.isArray(back.redirectURLs) ? back.redirectURLs.filter((url): url is string => typeof url === 'string') : [];
      if (urls.length !== redirects.length || !redirects.every(url => urls.includes(url))) differ.push({ field: 'redirectURLs', asked: redirects, held: urls });
    }
    if (back.email !== email) differ.push({ field: 'email', asked: email, held: typeof back.email === 'string' ? back.email : null });
    let heldRole: CncRole | undefined;
    try { heldRole = cncRoleAsRead(back, lists.roles, lists.units); } catch (error) { if (!(error instanceof CliError)) throw error; }
    if (!heldRole || heldRole.objectNum !== role.objectNum || heldRole.hierUnitId !== role.hierUnitId) differ.push({ field: 'roles', asked: [role], held: Array.isArray(back.roles) ? back.roles : null });
    return differ;
  };

  writeOptions(cc.command('update <account>').description('[changes-oracle][network] Change a CC account: its email address (watched), its role, unit or redirect addresses (built from Oracle\'s page code, not yet run for real)'))
    .option('--email <address>', 'The account\'s new email address')
    .option('--role <objectNum>', 'The account\'s new Simphony role: an objectNum from ra api-accounts cc options')
    .option('--unit <hierUnitId>', 'The unit of the hierarchy the role is given at: a hierUnitId from ra api-accounts cc options')
    .option('--redirect-url <address>', 'The redirect addresses the account is to have, all of them: give the option once per address, at most 3', collect)
    .option('--clear-redirect-urls', 'Remove every redirect address but the fixed default')
    .addHelpText('after', `
Examples:
  ra api-accounts cc update Synthetic_Menus --email integration@example.invalid
  ra api-accounts cc update Synthetic_Menus --redirect-url https://example.invalid/callback
  ra api-accounts cc update Synthetic_Menus --role 20 --unit 9002
  ra api-accounts cc update Synthetic_Menus --email integration@example.invalid --confirm

Give at least one of the options; what is not given stays as it is. An account has one
role at one unit; --role and --unit replace them. --redirect-url replaces the account's
redirect addresses. A redirect address starts with https://, has 5 to 256 characters, and at most three can
be given, beside the fixed default apiaccount://callback, which is not sent.
Redirect addresses are built from Oracle's page code (the same field as for STS accounts,
which were run for real); for a CC account they have not been sent.

A change of the email address alone was watched in Oracle's page: the body is the whole
account as Oracle answered it, with the one role and unit sent back as they are. A new
role or unit is built from Oracle's page code and has not yet been sent by ra: the
page writes them in the same place, but it has not been watched doing so. Such an
account can change Simphony's configuration: check the role and unit in the preview
before adding --confirm.

Without --confirm nothing is sent: the command finds the account, reads it with the
roles and units Oracle lists, and prints "changes" and the whole "request". With
--confirm the request is sent once, the account is read again and printed with
"asAsked" and "differences". If nothing would change, nothing is sent.
An account with no role or more than one is refused: the page sends one role back, so
the others could be lost. So is a disabled account. If no answer comes back, whether
the account was changed is not known: read it with ra api-accounts cc show before
sending anything again. Nothing is ever sent twice.
`)
    .action(async (value: string, opts: WriteOptions & { email?: string; role?: string; unit?: string; redirectUrl?: string[]; clearRedirectUrls?: boolean }) => {
      const given = accountName(value), operation = 'api-accounts cc update';
      if (opts.email === undefined && opts.role === undefined && opts.unit === undefined && opts.redirectUrl === undefined && !opts.clearRedirectUrls) throw new CliError(Exit.usage, 'Give what to change: --email, --role, --unit, --redirect-url or --clear-redirect-urls');
      if (opts.clearRedirectUrls && opts.redirectUrl !== undefined) throw new CliError(Exit.usage, 'Give --redirect-url or --clear-redirect-urls, not both');
      const redirects = opts.clearRedirectUrls ? [] : opts.redirectUrl === undefined ? undefined : redirectAddresses(opts.redirectUrl);
      const email = opts.email === undefined ? undefined : emailAddress(opts.email);
      for (const [option, text] of [['--role', opts.role], ['--unit', opts.unit]] as const) if (text !== undefined && !/^\d{1,9}$/.test(text.trim())) throw new CliError(Exit.usage, `${option} takes one number, as printed by ra api-accounts cc options`);
      const opened = await open(operation, given, opts, [...CNC_LISTS, { relative: `${CNC.family}/{userId}`, post: true, note: 'sent only with --confirm: the whole account with the changes' }, { relative: CNC.detail('{userId}'), note: 'sent only after the write: the account as Oracle then holds it' }], CNC);
      if (!opened) return;
      const { key, session, raw, detail } = opened;
      changeable(detail, 'it cannot be changed');
      if (typeof raw.email !== 'string') throw new CliError(Exit.api, 'Oracle\'s answer for the account has an unexpected shape; contents withheld');
      const lists = await cncLists(session, operation, opts);
      if (!lists) return;
      const now = cncRoleAsRead(raw, lists.roles, lists.units);
      const role = cncWantedRole(opts.role, opts.unit, now, lists.roles, lists.units), wantedEmail = email ?? raw.email;
      const changes: Record<string, unknown> = {};
      if (wantedEmail !== raw.email) changes.email = { from: raw.email, to: wantedEmail };
      if (role.objectNum !== now.objectNum || role.hierUnitId !== now.hierUnitId) changes.role = { from: describeRole(now, lists.roles, lists.units), to: describeRole(role, lists.roles, lists.units) };
      const nowRedirects = Array.isArray(raw.redirectURLs) ? raw.redirectURLs.filter((url): url is string => typeof url === 'string') : [];
      if (redirects && (redirects.length !== nowRedirects.length || !redirects.every(url => nowRedirects.includes(url)))) changes.redirectURLs = { from: nowRedirects, to: redirects };
      const fromCode = 'role' in changes || 'redirectURLs' in changes;
      const head = { company: key, type: CNC.type, ...(fromCode ? { builtFrom: 'page code' } : {}), account: { userId: detail.userId, username: detail.username, status: detail.status }, role: describeRole(now, lists.roles, lists.units) };
      if (!Object.keys(changes).length) { tableResult(operation, { ...head, sent: false, changes, note: 'The account already is as asked. Nothing was sent.' }); setExit(Exit.ok); return; }
      const relative = `${CNC.family}/${detail.userId}`, body = cncUpdateBody(raw, role, wantedEmail, redirects), text = JSON.stringify(body);
      const request = { method: 'POST', url: write(session.state, relative, text, opts.timeout).url, bodyBytes: Buffer.byteLength(text), body };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, changes, request, note: fromCode ? `${NOT_SENT} A new role, unit or redirect address is built from Oracle's page code and has not yet been sent to Oracle by ra for a CC account.` : NOT_SENT }); setExit(Exit.ok); return; }
      const answer = await send(session.authorize(write(session.state, relative, text, opts.timeout)), operation, 'change the account', opts, `Read the account before sending anything again: ra api-accounts cc show ${detail.userId}`, accountCheck(session, raw, CNC, operation, opts));
      const sent = { ...head, sent: true, status: answer.status, answerFields: fieldNames(answer.body), changes };
      const back = await readBack(session, detail.userId, operation, opts, CNC);
      if (failed(back)) { tableResult(operation, { ...sent, readBack: back.failed, note: `Oracle accepted the request. The account could not be read afterwards; nothing was sent again. Read it: ra api-accounts cc show ${detail.userId}` }); setExit(Exit.api); return; }
      const differ = cncDifferences(wantedEmail, role, back, lists, redirects);
      const after = readAccount(back, CNC, detail.userId);
      tableResult(operation, { ...sent, asAsked: differ.length === 0, differences: differ, account: shown(after), access: cncAccess(after, lists.roles, lists.units) });
      setExit(Exit.ok);
    });

  writeOptions(cc.command('create').description('[changes-oracle][network] Create a CC account with one role at one unit; Oracle mails a link to set its password. Built from Oracle\'s page code, not yet run for real'))
    .option('--name <name>', 'Required. The account name: 1 to 40 characters')
    .option('--email <address>', 'Required. The email address Oracle mails the link to set the password to')
    .option('--role <objectNum>', 'Required. The Simphony role: an objectNum from ra api-accounts cc options')
    .option('--unit <hierUnitId>', 'Required. The unit of the hierarchy the role is given at: a hierUnitId from ra api-accounts cc options')
    .option('--redirect-url <address>', 'A redirect address beside the fixed default; give the option once per address, at most 3', collect)
    .addHelpText('after', `
Examples:
  ra api-accounts cc create --name Synthetic_Menus --email integration@example.invalid --role 20 --unit 9002
  ra api-accounts cc create --name Synthetic_Menus --email integration@example.invalid --role 20 --unit 9002 --confirm

Every option is required but --redirect-url. The unit can be any unit ra api-accounts
cc options lists: the enterprise, a zone, a location or a revenue centre.
A redirect address starts with https://, has 5 to 256 characters, and at most three can
be given, beside the fixed default apiaccount://callback, which is not sent.

${FROM_CODE} No create of this type has been watched, and none can be run by ra's
makers for now. Such an account can change Simphony's configuration: check the role
and unit in the preview before adding --confirm.

Creating an account makes Oracle mail a link to set the account's password to the
address given, by itself (seen for a BI account). ra never sees the link or the
password. Check the address before adding --confirm: the mail cannot be called back.

Without --confirm nothing is sent. The command checks that no CC account has the name
and that Oracle lists the role and the unit, and prints the request it would send.
With --confirm the request is sent once, and the new account is read and printed with
"asAsked" and "differences". If no answer comes back, whether the account exists is
not known: look for the name in ra api-accounts cc list before anything else. The
request is never sent again by itself, and sending it again by hand could make a
second account.
`)
    .action(async (opts: WriteOptions & { name?: string; email?: string; role?: string; unit?: string; redirectUrl?: string[] }) => {
      const operation = 'api-accounts cc create', redirects = redirectAddresses(opts.redirectUrl ?? []);
      if (opts.name === undefined || opts.email === undefined || opts.role === undefined || opts.unit === undefined) throw new CliError(Exit.usage, 'create needs --name, --email, --role and --unit');
      const username = stsName(opts.name), email = emailAddress(opts.email);
      for (const [option, text] of [['--role', opts.role], ['--unit', opts.unit]] as const) if (!/^\d{1,9}$/.test(text.trim())) throw new CliError(Exit.usage, `${option} takes one number, as printed by ra api-accounts cc options`);
      const started = await reader.begin(operation, CNC, opts, [{ relative: CNC.list, note: 'the CC accounts, to see that the name is free' }, ...CNC_LISTS,
        { relative: CNC.family, post: true, note: 'sent only with --confirm: the new account. Oracle then mails a link to set its password to the address given' }, { relative: CNC.detail('{userId}'), note: 'sent only after the write: the new account as Oracle holds it' }],
      'The name, the role and the unit are checked against Oracle\'s lists on a real run. Nothing was sent now.');
      if (!started) return;
      const { key, session } = started;
      const accounts = await reader.listOf(session, CNC, `${operation} list`, opts);
      if (!accounts) return;
      const taken = accounts.filter(entry => entry.username.toLowerCase() === username.toLowerCase());
      if (taken.length) throw new CliError(Exit.usage, `A CNC account named ${JSON.stringify(taken[0]!.username)} exists (userId ${taken[0]!.userId}); nothing was sent`, 'Choose another name, or change that account with ra api-accounts cc update.');
      const lists = await cncLists(session, operation, opts);
      if (!lists) return;
      const role = cncWantedRole(opts.role, opts.unit, undefined, lists.roles, lists.units);
      const body = cncCreateBody(username, email, role, redirects), text = JSON.stringify(body);
      const request = { method: 'POST', url: write(session.state, CNC.family, text, opts.timeout).url, bodyBytes: Buffer.byteLength(text), body };
      const head = { company: key, type: CNC.type, builtFrom: 'page code', create: { username, email, role: describeRole(role, lists.roles, lists.units), redirectURLs: redirects } };
      const mail = { to: email, holds: MAIL_PASSWORD };
      if (!opts.confirm) { tableResult(operation, { ...head, sent: false, request, mail, note: `${NOT_SENT} ${FROM_CODE} Oracle would then mail the link to set the password to ${email}.` }); setExit(Exit.ok); return; }
      const lookFor = 'Look for the name before anything else: ra api-accounts cc list. Sending the request again could make a second account.';
      const answer = await send(session.authorize(write(session.state, CNC.family, text, opts.timeout)), operation, 'create the account', opts, lookFor, listCheck(session, CNC, operation, opts, account => account.username.toLowerCase() === username.toLowerCase(), `an account named ${username} is now listed: Oracle made it. Do not create it again.`, `no account named ${username} is listed: Oracle did not make it.`));
      const sent = { ...head, sent: true, status: answer.status, answerFields: fieldNames(answer.body), mail };
      let userId: string | undefined;
      try { const parsed: unknown = JSON.parse(answer.body.toString('utf8')); if (record(parsed) && typeof parsed.userId === 'string' && USER_ID.test(parsed.userId)) userId = parsed.userId; } catch { /* handled below */ }
      if (userId === undefined) { tableResult(operation, { ...sent, readBack: 'Oracle\'s answer named no userId', note: `Oracle accepted the request, but its answer does not say which account it made. Nothing was sent again. ${lookFor}` }); setExit(Exit.api); return; }
      const back = await readBack(session, userId, operation, opts, CNC);
      if (failed(back)) { tableResult(operation, { ...sent, userId, readBack: back.failed, note: `Oracle accepted the request. The new account could not be read; nothing was sent again. Read it: ra api-accounts cc show ${userId}` }); setExit(Exit.api); return; }
      const differ = cncDifferences(email, role, back, lists, redirects);
      if (back.username !== username) differ.unshift({ field: 'username', asked: username, held: typeof back.username === 'string' ? back.username : null });
      const after = readAccount(back, CNC, userId);
      tableResult(operation, { ...sent, asAsked: differ.length === 0, differences: differ, account: shown(after), access: cncAccess(after, lists.roles, lists.units), note: `Oracle mails a link to set the account's password to ${email}.` });
      setExit(Exit.ok);
    });

  // --- disable, enable, delete: every type, from the page code ----------------------------
  // The page saves the status like any change: the whole account posted back to the
  // account's address, with isUserDisabled true or false. Delete is the same request with
  // isApiAccountDeleted true, offered by the page only for a disabled account. Each needs
  // the account named twice: --confirm-name must be the account name exactly as Oracle
  // gives it, so that a slip in <account> cannot reach another account.
  const STATUS = {
    disable: { to: 'inactive', what: 'Disable', effect: (type: AccountType) => [
      'The account is disabled: Oracle\'s portal then shows it as inactive and locks it against changes.',
      `What that does to an integration using it has not been seen. Assume the integration stops: it may no longer sign in or call the ${type.api}. Whether tokens it already holds keep working is not known.`,
      `ra api-accounts ${type.word} enable undoes it (built from the same page code).`] },
    enable: { to: 'active', what: 'Enable', effect: (type: AccountType) => [
      'The account is enabled again: Oracle\'s portal then shows it as active.',
      `Whether an integration using it works again at once, with its old password and tokens, has not been seen.`,
      `ra api-accounts ${type.word} disable undoes it.`] },
    delete: { to: 'deleted', what: 'Delete', effect: (type: AccountType) => [
      'The account is deleted. Oracle\'s page code has no way to bring a deleted account back: it holds no restore or undelete request.',
      'An integration using the account stops for good. A new account would get its own client ID from Oracle, and the integration would have to be set up with it.',
      `Only a disabled account can be deleted, as in the portal: disable it first with ra api-accounts ${type.word} disable. The portal shows a warning before it deletes; its wording is not in the copy of the page code ra has.`] },
  } as const;
  type StatusVerb = keyof typeof STATUS;
  const STATUS_FROM_CODE = 'Built from Oracle\'s page code; not yet run for real.';
  const STATUS_RAN = 'Built from Oracle\'s page code, and run for real once (on an Oracle reporting EBO 20.4.1): Oracle changed only the status, and a deleted account was gone from the list.';
  // Help paragraphs built from parts, wrapped to the width of the rest of the help.
  const wrap = (text: string, width = 86): string => text.split(/\n\n/).map(paragraph => paragraph.replace(/\s+/g, ' ').trim().split(' ').reduce<string[]>((lines, word) => {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= width) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
    return lines;
  }, []).join('\n')).join('\n\n');
  // The whole account as the type's update posts it, unchanged, for a status change.
  const asIs = async (type: AccountType, raw: Record<string, unknown>, session: Session, operation: string, opts: Options): Promise<Record<string, unknown> | undefined> => {
    if (typeof raw.email !== 'string') throw new CliError(Exit.api, 'Oracle\'s answer for the account has an unexpected shape; contents withheld');
    if (type === BI) {
      const lists = await names(session, operation, opts); if (!lists) return undefined;
      return updateBody(raw, { email: raw.email, access: accessAsRead(raw, lists.places), scopes: heldScopes(raw, lists.permissions).ids });
    }
    if (type === STS) {
      const lists = await stsLists(session, operation, opts); if (!lists) return undefined;
      const scope = raw.clientScope === undefined ? 'BOTH' : typeof raw.clientScope === 'string' && lists.scopes.includes(raw.clientScope) ? raw.clientScope : undefined;
      if (scope === undefined) throw new CliError(Exit.api, 'The account\'s client scope is not one Oracle lists; nothing was sent');
      return stsUpdateBody(raw, { email: raw.email, access: stsAccessAsRead(raw, lists.places), clientScope: scope, redirectURLs: Array.isArray(raw.redirectURLs) ? raw.redirectURLs.filter((url): url is string => typeof url === 'string') : [] });
    }
    const lists = await cncLists(session, operation, opts); if (!lists) return undefined;
    return cncUpdateBody(raw, cncRoleAsRead(raw, lists.roles, lists.units), raw.email);
  };
  const LISTS_OF = (type: AccountType): Planned[] => type === BI ? NAMES : type === STS ? STS_LISTS : CNC_LISTS;
  for (const verb of ['disable', 'enable', 'delete'] as const satisfies readonly StatusVerb[]) for (const type of [BI, STS, CNC]) {
    const command = typeCommand(type), operation = `api-accounts ${type.word} ${verb}`, info = STATUS[verb];
    writeOptions(subs.get(type)!.command(`${verb} <account>`).description(`[changes-oracle][network] ${info.what} ${an(type)} account${verb === 'delete' ? ' for good' : ''}; needs --confirm-name${type.type === 'CNC' ? '. Built from Oracle\'s page code, not yet run for real' : ''}`))
      .option('--confirm-name <name>', 'With --confirm, required: the account name exactly as Oracle gives it, upper and lower case included')
      .addHelpText('after', `
Examples:
  ${command} ${verb} Synthetic_Export
  ${command} ${verb} Synthetic_Export --confirm --confirm-name Synthetic_Export

${wrap(`${info.effect(type).join(' ')}

${type.type === 'CNC' ? STATUS_FROM_CODE : STATUS_RAN} Oracle's page saves this like any other change: the whole account, as Oracle answered it, posted back to the account's address with ${verb === 'delete' ? 'isApiAccountDeleted true' : `isUserDisabled ${verb === 'disable'}`}.

The account is named twice. <account> finds it, as for ${command} show; with --confirm, --confirm-name must also be given and must be the account name exactly as Oracle gives it (the preview prints it). If the two do not name the same account, nothing is sent.

Without --confirm nothing is sent: the command finds the account, reads it with Oracle's lists, and prints what ${verb} does, then the whole request. With --confirm the request is sent once and ${verb === 'delete' ? 'the list of accounts is read again to see that the account is gone' : 'the account is read again'}. An account whose creation did not finish is refused${verb === 'delete' ? ', and so is one that is not disabled' : ''}. If no answer comes back, whether the account was ${verb === 'delete' ? 'deleted' : `${verb}d`} is not known: read it with ${command} show before sending anything again. Nothing is ever sent twice.`)}
`)
      .action(async (value: string, opts: WriteOptions & { confirmName?: string }) => {
        const given = accountName(value);
        if (opts.confirm && opts.confirmName === undefined) throw new CliError(Exit.usage, `${verb} with --confirm needs --confirm-name with the account name exactly as Oracle gives it; nothing was sent`, `Run it without --confirm first: the preview prints the name.`);
        const after: Planned = verb === 'delete' ? { relative: type.list, note: 'sent only after the write: the accounts, to see that this one is gone' } : { relative: type.detail('{userId}'), note: 'sent only after the write: the account as Oracle then holds it' };
        const opened = await open(operation, given, opts, [...LISTS_OF(type), { relative: `${type.family}/{userId}`, post: true, note: `sent only with --confirm and --confirm-name: the whole account, ${verb === 'delete' ? 'marked deleted' : verb + 'd'}` }, after], type);
        if (!opened) return;
        const { key, session, raw, detail } = opened;
        if (opts.confirmName !== undefined && opts.confirmName !== detail.username) throw new CliError(Exit.usage, `--confirm-name ${JSON.stringify(opts.confirmName)} is not the account's name as Oracle gives it, ${JSON.stringify(detail.username)}; nothing was sent`, 'Give the name exactly, upper and lower case included.');
        if (detail.creationStatus !== true) throw new CliError(Exit.usage, `Oracle did not finish creating this account (status failed); it cannot be ${verb === 'delete' ? 'deleted' : `${verb}d`} here, and nothing was sent`, 'The portal offers only "Try again" for such an account. That is not built.');
        const effect = info.effect(type);
        const head = { effect, company: key, type: type.type, ...(type.type === 'CNC' ? { builtFrom: 'page code' } : {}), account: { userId: detail.userId, username: detail.username, status: detail.status, email: detail.email } };
        if (verb === 'delete' && detail.isUserDisabled !== true) throw new CliError(Exit.usage, `The account is ${detail.status}; only a disabled account can be deleted, as in the portal. Nothing was sent`, `Disable it first: ${command} disable ${detail.username}`);
        if (verb !== 'delete' && detail.isUserDisabled === (verb === 'disable')) { tableResult(operation, { ...head, sent: false, note: `The account already is ${info.to}. Nothing was sent.` }); setExit(Exit.ok); return; }
        const whole = await asIs(type, raw, session, operation, opts);
        if (!whole) return;
        const body = verb === 'delete' ? { ...whole, isUserDisabled: true, isApiAccountDeleted: true } : { ...whole, isUserDisabled: verb === 'disable' };
        const relative = `${type.family}/${detail.userId}`, text = JSON.stringify(body);
        const request = { method: 'POST', url: write(session.state, relative, text, opts.timeout).url, bodyBytes: Buffer.byteLength(text), body };
        if (!opts.confirm) { tableResult(operation, { ...head, sent: false, request, confirmName: detail.username, note: `${NOT_SENT} ${type.type === 'CNC' ? `${STATUS_FROM_CODE} ` : ''}To send it: add --confirm --confirm-name ${detail.username}` }); setExit(Exit.ok); return; }
        const answer = await send(session.authorize(write(session.state, relative, text, opts.timeout)), operation, `${verb} the account`, opts, `Read the account before sending anything again: ${command} show ${detail.userId}`, verb === 'delete' ? listCheck(session, type, operation, opts, account => account.userId === detail.userId, 'the account is still listed.', 'the account is no longer listed: Oracle deleted it.') : accountCheck(session, raw, type, operation, opts));
        const sent = { ...head, sent: true, status: answer.status, answerFields: fieldNames(answer.body) };
        if (verb === 'delete') {
          // The page takes an answer naming the account as a delete done, and one without a userId as failed.
          let named = false;
          try { const parsed: unknown = JSON.parse(answer.body.toString('utf8')); named = record(parsed) && parsed.userId === detail.userId; } catch { /* named stays false */ }
          let listed: Account[] | undefined;
          try { listed = await reader.listOf(session, type, `${operation} read back`, opts); } catch (error) { if (!(error instanceof CliError)) throw error; }
          const gone = listed === undefined ? null : !listed.some(entry => entry.userId === detail.userId);
          const said = gone === true ? 'The account is no longer in Oracle\'s list.' : gone === false ? 'The account is still in Oracle\'s list.' : 'The list could not be read afterwards.';
          tableResult(operation, { ...sent, answerNamesAccount: named, gone, note: `Oracle accepted the request. ${said}${named ? '' : ' Its answer did not name the account, which Oracle\'s page takes as a failed delete.'} Nothing was sent again.` });
          setExit(gone === true && named ? Exit.ok : Exit.api); return;
        }
        const back = await readBack(session, detail.userId, operation, opts, type);
        if (failed(back)) { tableResult(operation, { ...sent, readBack: back.failed, note: `Oracle accepted the request. The account could not be read afterwards; nothing was sent again. Read it: ${command} show ${detail.userId}` }); setExit(Exit.api); return; }
        const now = readAccount(back, type, detail.userId);
        const changed = [...new Set([...Object.keys(detail), ...Object.keys(now)])].filter(field => differs(field, detail[field], now[field]));
        tableResult(operation, { ...sent, asAsked: now.status === info.to, changed, account: shown(now) });
        setExit(Exit.ok);
      });
  }

}
