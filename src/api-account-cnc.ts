import { CliError, Exit } from './output.js';
import { record, type SimphonyRole, type Unit } from './api-accounts.js';

// Configuration and Content accounts (CNC): what update sends when only the email address
// changes. Watched once in a browser (research/api-accounts/browser-session.md, the last
// section): the page posted the account as read with the role and unit unchanged. The
// rest comes from the page code (apiaccount.js):
// - Opening an account sets simphonyRole to roles[0].objectNum and the selected unit to
//   roles[0].hierUnitId, for an account whose creation finished.
// - submit() rebuilds roles as [{ objectNum: simphonyRole, hierUnitId }]: one role, and
//   no name. So an account with more than one role would lose the others; it is refused.
// - clientScope BOTH when absent; isOrgAccessAllowed true and locationIdList [] (the
//   location choice of a type that is not BI stays on "all"); isApiAccountDeleted false.
// Changing the role or the unit, and creating an account, are not built: never watched.

export interface CncRole { objectNum: number; hierUnitId: number }
// The one role of the account as Oracle answered it. Anything but exactly one role with a
// whole objectNum and hierUnitId, both in Oracle's lists, is refused.
export function cncRoleAsRead(detail: Record<string, unknown>, roles: readonly SimphonyRole[], units: readonly Unit[]): CncRole {
  const list = detail.roles;
  const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  if (!Array.isArray(list) || list.length !== 1) throw new CliError(Exit.api, `The account holds ${Array.isArray(list) ? `${list.length} roles` : 'no list of roles'}; Oracle's page sends exactly one back, so nothing was sent`,
    'Oracle\'s page posts back only the first role of an account. An account without exactly one role has not been seen, and changing it here could drop a role.');
  const [role] = list;
  if (!record(role) || !whole(role.objectNum) || !whole(role.hierUnitId)) throw new CliError(Exit.api, 'Oracle\'s answer for the account\'s role has an unexpected shape; nothing was sent');
  if (!roles.some(entry => entry.objectNum === role.objectNum)) throw new CliError(Exit.api, `The account's role ${role.objectNum} is not one Oracle lists; nothing was sent`, 'ra api-accounts cc options lists the roles.');
  if (!units.some(entry => entry.hierUnitId === role.hierUnitId)) throw new CliError(Exit.api, `The account's unit ${role.hierUnitId} is not one Oracle lists; nothing was sent`, 'ra api-accounts cc options lists the units.');
  return { objectNum: role.objectNum, hierUnitId: role.hierUnitId };
}
// The account as read, as the page posts it back: lastSignIn removed; simphonyRole the
// role's number; clientScope BOTH and isUserDisabled false where absent; roles without
// the name; isOrgAccessAllowed true, locationIdList [], isApiAccountDeleted false.
// redirectURLs, when given, replace the account's (page code: the same field as for STS).
export function cncUpdateBody(detail: Record<string, unknown>, role: CncRole, email: string, redirectURLs?: string[]): Record<string, unknown> {
  const body: Record<string, unknown> = { ...detail, simphonyRole: role.objectNum };
  delete body.lastSignIn;
  if (body.clientScope === undefined) body.clientScope = 'BOTH';
  if (body.isUserDisabled === undefined) body.isUserDisabled = false;
  if (!Array.isArray(body.redirectURLs)) body.redirectURLs = [];
  if (redirectURLs !== undefined) body.redirectURLs = redirectURLs;
  Object.assign(body, { email, roles: [{ objectNum: role.objectNum, hierUnitId: role.hierUnitId }], isOrgAccessAllowed: true, locationIdList: [], isApiAccountDeleted: false });
  return body;
}
export function describeRole(role: CncRole, roles: readonly SimphonyRole[], units: readonly Unit[]): Record<string, unknown> {
  const unit = units.find(entry => entry.hierUnitId === role.hierUnitId);
  return { objectNum: role.objectNum, role: roles.find(entry => entry.objectNum === role.objectNum)?.name ?? null, hierUnitId: role.hierUnitId, hierType: unit?.hierType ?? null, unit: unit?.name ?? null };
}

// A role and unit asked for: an objectNum from Oracle's roles and a hierUnitId from its
// units. Any unit of the tree can be chosen, from the enterprise down to a revenue centre:
// the page's tree selects one item of any kind.
export function cncWantedRole(role: string | undefined, unit: string | undefined, now: CncRole | undefined, roles: readonly SimphonyRole[], units: readonly Unit[]): CncRole {
  const number = (value: string, option: string): number => {
    if (!/^\d{1,9}$/.test(value.trim())) throw new CliError(Exit.usage, `${option} takes one number, as printed by ra api-accounts cc options`);
    return Number(value.trim());
  };
  const objectNum = role === undefined ? now?.objectNum : number(role, '--role'), hierUnitId = unit === undefined ? now?.hierUnitId : number(unit, '--unit');
  if (objectNum === undefined || hierUnitId === undefined) throw new CliError(Exit.usage, 'Give --role and --unit');
  if (!roles.some(entry => entry.objectNum === objectNum)) throw new CliError(Exit.usage, `${objectNum} is not a role Oracle lists for CC accounts; nothing was sent`, 'ra api-accounts cc options lists the roles with their objectNum.');
  if (!units.some(entry => entry.hierUnitId === hierUnitId)) throw new CliError(Exit.usage, `${hierUnitId} is not a unit Oracle lists for CC accounts; nothing was sent`, 'ra api-accounts cc options lists the units with their hierUnitId.');
  return { objectNum, hierUnitId };
}
// The page's empty account (its working data D) with the choices, as submit() sends it
// for a CNC create: clientName and lastSignIn removed; hierType, roleId and simphonyRole
// kept, because the page removes them only for the other types; simphonyRole the role
// chosen; roles one entry; the location choice of a type that is not BI on "all".
export function cncCreateBody(username: string, email: string, role: CncRole, redirectURLs: string[] = []): Record<string, unknown> {
  return { isUserDisabled: false, userId: '', username, clientId: '', email, type: 'CNC', clientScopes: [], isOrgAccessAllowed: true, creationStatus: true, isApiAccountDeleted: false,
    clientScope: 'BOTH', locationIdList: [], orgLevelId: '', hierType: '', roleId: '', simphonyRole: role.objectNum, redirectURLs, roles: [{ objectNum: role.objectNum, hierUnitId: role.hierUnitId }] };
}
