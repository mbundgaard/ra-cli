import { CliError, Exit } from './output.js';
import type { Place, Places } from './api-accounts.js';

// Transaction Services accounts (STS): what create and update send, and the checks before.
// Built from Oracle's page code (apiaccount.js and its templates, the research's C1 to
// C3), not from a watched request: the Business Intelligence create that was watched
// matched that code field for field, so the same code is trusted for STS until the first
// real run shows otherwise. docs/API-ACCOUNTS-NOTES.md says where each rule comes from.

// The account name. The page checks STS names with its shared min1CharacterValidators:
// a length of 1 to 40, nothing else. Spaces at either end and control characters are
// refused here as well.
export function stsName(value: string): string {
  if (!value || value !== value.trim() || value.length > 40 || /[\u0000-\u001f\u007f]/.test(value)) throw new CliError(Exit.usage, '--name takes an account name of 1 to 40 characters, without spaces at either end');
  return value;
}
// The client scope: one of the values Oracle lists for STS (BOTH, LOCAL, CLOUD were read).
export function clientScopeValue(value: string, offered: readonly string[]): string {
  const found = offered.find(entry => entry.toLowerCase() === value.trim().toLowerCase());
  if (!found) throw new CliError(Exit.usage, `--client-scope takes one of the values Oracle lists: ${offered.join(', ') || '(Oracle lists none)'}; nothing was sent`, 'ra api-accounts sts options lists them.');
  return found;
}
// Redirect addresses, by the page's own rules (redirectUrlValidation in the portal's
// shared validators, and apiaccount.js): https:// and the characters below, 5 to 256
// characters, no address twice, at most three. The default address the page shows,
// apiaccount://callback, is fixed, cannot be changed and is not sent: the watched BI
// create had redirectURLs [].
export const REDIRECT = /^https:\/\/[A-Za-z0-9\-;:&=+$,!'().*@_`~][-;:&=+$,!#'().*/?@_`~A-Za-z0-9]*$/;
export const MAX_REDIRECTS = 3;
export function redirectAddresses(values: readonly string[]): string[] {
  for (const value of values) if (value.length < 5 || value.length > 256 || !REDIRECT.test(value)) throw new CliError(Exit.usage, `${JSON.stringify(value.slice(0, 80))} is not a redirect address Oracle's page accepts`, 'A redirect address starts with https:// and has 5 to 256 characters: letters, digits and - ; : & = + $ , ! # \' ( ) . * / ? @ _ ` ~ only.');
  if (new Set(values).size !== values.length) throw new CliError(Exit.usage, 'The same redirect address is given twice');
  if (values.length > MAX_REDIRECTS) throw new CliError(Exit.usage, `At most ${MAX_REDIRECTS} redirect addresses can be given, beside the fixed default apiaccount://callback`);
  return [...values];
}

// What an STS account may reach: every location, or the selected ones.
export type StsAccess = { mode: 'all' } | { mode: 'locations'; locations: string[] };
const HINT_OPTIONS = 'ra api-accounts sts options lists the locations with their IDs.';
export function stsWantedAccess(all: boolean, locations: string[] | undefined, places: Places): StsAccess | undefined {
  if (all) return { mode: 'all' };
  if (locations === undefined) return undefined;
  const unknown = locations.filter(id => !places.locations.some(place => place.id === id));
  if (unknown.length) throw new CliError(Exit.usage, `${unknown.length === 1 ? `${unknown[0]} is not a location` : `${unknown.length} of the IDs are not locations`} Oracle lists for STS accounts; nothing was sent`,
    `${unknown.length > 1 ? `Not listed: ${unknown.slice(0, 10).join(', ')}${unknown.length > 10 ? ', ...' : ''}. ` : ''}${HINT_OPTIONS}`);
  return { mode: 'locations', locations };
}
// The mode as Oracle answers it. For STS, unlike BI, isOrgAccessAllowed was seen to tell
// it: true and no locationIdList on the account that may reach every location, false and
// a list on the one limited to a location (stage 1), and the page reads it the same way
// (initialLocationSelection). Anything else is refused.
export function stsAccessAsRead(detail: Record<string, unknown>, places: Places): StsAccess {
  const list = detail.locationIdList;
  const noList = list === undefined || list === null || (Array.isArray(list) && list.length === 0);
  const id = (value: unknown): string | undefined => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : typeof value === 'string' && /^\d{1,15}$/.test(value) ? value : undefined;
  const listed = Array.isArray(list) ? list.map(id) : [];
  if (detail.isOrgAccessAllowed === true && noList) return { mode: 'all' };
  if (detail.isOrgAccessAllowed === false && listed.length > 0 && new Set(listed).size === listed.length && listed.every(entry => entry !== undefined && places.locations.some(place => place.id === entry))) return { mode: 'locations', locations: listed as string[] };
  const seen = [`isOrgAccessAllowed ${typeof detail.isOrgAccessAllowed === 'boolean' ? detail.isOrgAccessAllowed : 'absent'}`,
    `locationIdList ${noList ? 'absent or empty' : !Array.isArray(list) ? 'not a list' : `${list.length} entries, ${listed.filter(entry => entry === undefined || !places.locations.some(place => place.id === entry)).length} of them not locations Oracle lists`}`];
  throw new CliError(Exit.api, 'Oracle\'s answer does not say with certainty whether the account may reach every location or selected ones; nothing was sent', `Seen: ${seen.join('; ')}. An account for every location reads isOrgAccessAllowed true without locationIdList; one for selected locations reads false with them.`);
}
export const sameStsAccess = (a: StsAccess, b: StsAccess): boolean => a.mode === 'all' ? b.mode === 'all'
  : b.mode === 'locations' && a.locations.length === b.locations.length && a.locations.every(id => b.locations.includes(id));
const brief = ({ id, locationName, locRef }: Place): Record<string, string> => ({ id, locationName, locRef });
export function describeStsAccess(access: StsAccess, places: Places): Record<string, unknown> {
  if (access.mode === 'all') return { locationScope: 'all' };
  return { locationScope: 'selected', count: access.locations.length, locations: access.locations.map(id => { const place = places.locations.find(entry => entry.id === id); return place ? brief(place) : { id, listed: false }; }) };
}
const plainAccess = (access: StsAccess): Record<string, unknown> => access.mode === 'all' ? { locationScope: 'all' } : { locationScope: 'selected', locationIdList: access.locations };

// --- The bodies, as the page's submit() builds them ------------------------------------
// Every location: isOrgAccessAllowed true and an empty list; orgLevelId is not touched,
// so a create keeps the page's default "" and an update what the account has. Selected
// locations: false, the IDs, orgLevelId null. The page sends the IDs it holds: strings
// from the location list, numbers as read when the selection was not opened. RaCli sends
// strings, as for BI, the form the watched BI change sent and Oracle took.
const modeFields = (access: StsAccess): Record<string, unknown> => access.mode === 'all'
  ? { isOrgAccessAllowed: true, locationIdList: [] }
  : { isOrgAccessAllowed: false, orgLevelId: null, locationIdList: access.locations };
export interface StsWanted { email: string; access: StsAccess; clientScope: string; redirectURLs: string[] }
// The whole account as Oracle answered it, with the changes, as the page posts it back:
// lastSignIn, hierType, simphonyRole and roleId removed; clientScope BOTH and
// isUserDisabled false where the account has none; isApiAccountDeleted false.
export function stsUpdateBody(detail: Record<string, unknown>, wanted: StsWanted): Record<string, unknown> {
  const body: Record<string, unknown> = { ...detail };
  for (const field of ['lastSignIn', 'hierType', 'simphonyRole', 'roleId']) delete body[field];
  if (body.isUserDisabled === undefined) body.isUserDisabled = false;
  Object.assign(body, { email: wanted.email, clientScope: wanted.clientScope, redirectURLs: wanted.redirectURLs }, modeFields(wanted.access));
  body.isApiAccountDeleted = false;
  return body;
}
// The page's empty account (its working data D) with the type's choices, in its order;
// clientName and lastSignIn removed on create, and hierType, roleId and simphonyRole for
// a type that is not CNC. The same 14 fields the watched BI create had.
export function stsCreateBody(username: string, wanted: StsWanted): Record<string, unknown> {
  const mode = modeFields(wanted.access);
  return { isUserDisabled: false, userId: '', username, clientId: '', email: wanted.email, type: 'STS', clientScopes: [], isOrgAccessAllowed: mode.isOrgAccessAllowed, creationStatus: true, isApiAccountDeleted: false,
    clientScope: wanted.clientScope, locationIdList: mode.locationIdList, orgLevelId: wanted.access.mode === 'all' ? '' : null, redirectURLs: wanted.redirectURLs };
}
export interface Difference { field: string; asked: unknown; held: unknown }
export function stsDifferences(asked: StsWanted, held: Record<string, unknown>, places: Places): Difference[] {
  const found: Difference[] = [];
  if (held.email !== asked.email) found.push({ field: 'email', asked: asked.email, held: typeof held.email === 'string' ? held.email : null });
  let access: StsAccess | undefined;
  try { access = stsAccessAsRead(held, places); } catch (error) { if (!(error instanceof CliError)) throw error; }
  if (!access || !sameStsAccess(asked.access, access)) found.push({ field: 'access', asked: plainAccess(asked.access), held: access ? plainAccess(access) : 'not clear from Oracle\'s answer' });
  if (held.clientScope !== asked.clientScope) found.push({ field: 'clientScope', asked: asked.clientScope, held: typeof held.clientScope === 'string' ? held.clientScope : null });
  const urls = Array.isArray(held.redirectURLs) ? held.redirectURLs.filter((url): url is string => typeof url === 'string') : [];
  if (urls.length !== asked.redirectURLs.length || !asked.redirectURLs.every(url => urls.includes(url))) found.push({ field: 'redirectURLs', asked: asked.redirectURLs, held: urls });
  return found;
}
