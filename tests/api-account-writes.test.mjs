import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setup, tokens } from './helpers.mjs';
import { guideFile } from '../dist/docs.js';
import { TYPES, readPermissions, readPlaces } from '../dist/api-accounts.js';
import { accessAsRead, createBody, differences, emailAddress, forgotPassword, heldScopes, ids, newName, postable, updateBody, wantedAccess, wantedScopes, watchedType, write } from '../dist/api-account-writes.js';

const BASE = '/test-enterprise/enterprise/v1/';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const flags = on => ({ simphonyEnabled: false, biApiEnabled: false, cncapiEnabled: false, ctapiEnabled: false, ...(on ? { [on]: true } : {}) });
const place = (n, name, ref, type = 0, parent) => ({ id: String(n), locationName: name, locRef: ref, type, numTotalLocations: type ? 2 : 1, selectedLocations: 0, selectedState: [], ...(parent ? { parentId: parent, parentLabel: 'Synthetic North' } : {}) });
const hierarchy = [place(7001, 'Synthetic North', 'NORTH', 1), place(7002, 'Synthetic South', 'SOUTH', 1), place(70001, 'Synthetic Harbour', '101', 0, '7001'), place(70002, 'Synthetic Station', '102', 0, '7001'), place(70003, 'Synthetic Depot', '103', 0, '7002')];
const scope = { items: [
  { title: 'biapi.totalsAndDefinitions', attr: { id: '7000' }, children: [{ title: 'biapi.salesAndOperations', attr: { id: '7002' } }, { title: 'biapi.fiscal', attr: { id: '7007' } }] },
  { title: 'biapi.definitionsOnly', attr: { id: '7001' }, children: [{ title: 'biapi.pointOfSaleDefinitions', attr: { id: '7009' } }, { title: 'biapi.personalIdentifiableInformation', attr: { id: '7010' } }] }] };
const places = readPlaces(hierarchy), permissions = readPermissions(scope);
const common = { clientName: 'SYN_x', clientId: 'c3ludGhldGljLWNsaWVudA==', isUserDisabled: false, type: 'BI', isOrgAccessAllowed: false, activeTokens: 2, orgShortName: 'test-enterprise', creationStatus: true, authenticationServer: 'https://auth.example.invalid', applicationServer: 'https://bi.example.invalid', authZRole: 0, redirectURLs: [] };
// Two accounts as Oracle answers them: one by level, holding a permission twice, one by locations.
const byLevel = () => ({ userId: id(1), username: 'Synthetic_Export', email: 'export@example.invalid', ...common, locationRefList: ['NORTH'], clientScopes: ['7002', '7009', '7010', '7009', '7010'], orgLevelId: 7001, islocationLevel: true });
const byLocations = () => ({ userId: id(2), username: 'Synthetic_Ledger', email: 'ledger@example.invalid', ...common, locationIdList: [70001, 70002], locationRefList: ['101', '102'], clientScopes: ['7009'], islocationLevel: false });
const row = detail => ({ userId: detail.userId, username: detail.username, clientId: detail.clientId, isUserDisabled: detail.isUserDisabled, type: 'BI', isOrgAccessAllowed: false, locationIdList: detail.locationIdList ?? [detail.orgLevelId], clientScopes: detail.clientScopes, activeTokens: 2, orgLevelId: detail.orgLevelId ?? detail.locationIdList[0], creationStatus: detail.creationStatus, authZRole: 0, lastSignIn: '2026-01-31T08:30:22' });

// A synthetic Oracle that accepts the writes and keeps what it was sent, the way the
// browser session showed: it stores the body, answers by level with isOrgAccessAllowed
// false, and fills locationRefList. Every request is recorded with its method and body.
async function oracle(t, overrides = {}) {
  const accounts = new Map([[id(1), byLevel()], [id(2), byLocations()]]), sent = [];
  const s = await setup(t, async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    assert.equal(req.headers.cookie, undefined);
    const route = req.url.startsWith(BASE) ? req.url.slice(BASE.length) : req.url;
    sent.push({ method: req.method, route, body: text, headers: req.headers });
    const send = (value, status = 200, type = 'application/json') => { res.writeHead(status, type ? { 'Content-Type': type } : {}); res.end(value === undefined ? undefined : typeof value === 'string' ? value : JSON.stringify(value)); };
    const key = `${req.method} ${route}`;
    if (overrides[key]) return overrides[key](send, text);
    if (req.method === 'POST' && route === '/oidc-provider/v1/user/forgotPassword') { assert.equal(req.headers.authorization, undefined); return send({ status: true }); }
    assert.equal(req.headers.authorization, 'Bearer synthetic-id');
    if (req.method === 'GET') {
      const routes = { 'apiaccounts/getAvailableFeatures': flags('simphonyEnabled'), 'biapiaccounts/getAvailableFeatures': flags('biApiEnabled'), 'cncapiaccounts/getAvailableFeatures': flags('cncapiEnabled'),
        'biapiaccounts?type=BI': [...accounts.values()].map(row), 'biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy': hierarchy, 'biapiaccounts/clientScope?type=BI': scope,
        'apiaccounts?type=STS': [{ ...row(byLevel()), userId: id(9), username: 'Synthetic_Till', type: 'STS', clientScope: 'BOTH' }] };
      if (route in routes) return send(routes[route]);
      const one = /^(biapiaccounts|apiaccounts)\/([0-9a-f-]+)\?type=(BI|STS)$/.exec(route);
      if (one && one[3] === 'STS' && one[2] === id(9)) return send({ ...byLevel(), userId: id(9), username: 'Synthetic_Till', type: 'STS', clientScope: 'BOTH', islocationLevel: undefined, isOrgAccessAllowed: true });
      if (one && accounts.has(one[2])) return send(accounts.get(one[2]));
      return send({ status: 400, code: 'VALIDATION_ERRORS' }, 400);
    }
    assert.equal(req.method, 'POST'); assert.equal(req.headers['content-type'], 'application/json');
    if (/^biapiaccounts\/sendApiDetails\/[0-9a-f-]+$/.test(route)) { assert.equal(text, ''); return send(undefined, 200, null); }
    const body = JSON.parse(text);
    const stored = { ...body, ...(body.isOrgAccessAllowed ? { islocationLevel: true, orgLevelId: body.orgLevelId, locationIdList: undefined } : { islocationLevel: false, orgLevelId: undefined, locationIdList: body.locationIdList.map(Number) }), isOrgAccessAllowed: false,
      locationRefList: body.isOrgAccessAllowed ? [hierarchy.find(p => p.id === String(body.orgLevelId)).locRef] : body.locationIdList.map(l => hierarchy.find(p => p.id === String(l)).locRef), isApiAccountDeleted: undefined };
    if (route === 'biapiaccounts') { const fresh = { ...common, ...stored, userId: id(3), clientId: 'bmV3LWNsaWVudA==', clientName: `SYN_${body.username}`, orgShortName: 'test-enterprise' }; accounts.set(id(3), fresh); return send({ ...fresh, isClientDisabled: false }); }
    const target = /^biapiaccounts\/([0-9a-f-]+)$/.exec(route);
    if (target && accounts.has(target[1])) { accounts.set(target[1], { ...accounts.get(target[1]), ...stored }); return send({ ...accounts.get(target[1]), isClientDisabled: false }); }
    send({ code: 'SYNTHETIC_UNKNOWN' }, 404);
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  const posts = () => sent.filter(entry => entry.method === 'POST');
  return { ...s, sent, posts, accounts };
}
const data = result => JSON.parse(result.stdout).data;

test('a write is built only for the three watched addresses of the BI family', () => {
  const state = { schemaVersion: 1, auth: { apiUrl: 'https://ra.example.invalid', orgName: 'SYN' } };
  assert.equal(write(state, 'biapiaccounts', '{}').url, 'https://ra.example.invalid/SYN/enterprise/v1/biapiaccounts');
  assert.equal(write(state, `biapiaccounts/${id(1)}`, '{}').method, 'POST'); assert.equal(write(state, `biapiaccounts/sendApiDetails/${id(1)}`, '').body, '');
  for (const bad of ['apiaccounts', `apiaccounts/${id(1)}`, 'cncapiaccounts', `biapiaccounts/retry/${id(1)}`, 'biapiaccounts/sendApiDetails', `biapiaccounts/${id(1)}/x`, 'biapiaccounts/x', 'biapiaccounts?type=BI', `biapiaccounts/sendApiDetails/${id(1)}/x`, `biapiaccounts/${id(1)}?x=1`, ''])
    assert.throws(() => write(state, bad, '{}'), { exitCode: 1 }, bad);
  const reset = forgotPassword({ schemaVersion: 1, auth: { authUrl: 'https://login.example.invalid/' } }, 'Synthetic_Export', 'SYN');
  assert.deepEqual({ ...reset, timeoutMs: undefined }, { url: 'https://login.example.invalid/oidc-provider/v1/user/forgotPassword', method: 'POST', body: '{"userName":"Synthetic_Export","orgName":"SYN"}',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, timeoutMs: undefined });
  assert.equal(watchedType('bi', 'x').type, 'BI');
  for (const type of ['STS', 'CNC']) assert.throws(() => watchedType(type, 'update'), error => error.exitCode === 6 && /update is built for BI accounts only/.test(error.message) && /No write to .* accounts has been watched/.test(error.hint));
});

test('what the command line gives is checked offline', () => {
  assert.equal(emailAddress('a.b+c@example.invalid'), 'a.b+c@example.invalid');
  for (const bad of ['', 'a@b', 'not an address', ' a@example.invalid', 'a@example.invalid ', 'a@@example.invalid', `${'a'.repeat(50)}@example.invalid`]) assert.throws(() => emailAddress(bad), { exitCode: 6 }, bad);
  assert.equal(newName('Synthetic_Export'), 'Synthetic_Export');
  for (const bad of ['', ' Synthetic', 'a@b', 'a<b', 'a\\b', 'x'.repeat(26), 'a\nb']) assert.throws(() => newName(bad), { exitCode: 6 }, bad);
  assert.deepEqual(ids('70001, 70002,70001', '--locations'), ['70001', '70002']);
  for (const bad of ['', ',', 'a', '70001;70002', '-1', '1.5']) assert.throws(() => ids(bad, '--locations'), { exitCode: 6 }, bad);
});

test('the mode an account has is worked out from the read, and an unclear one is refused', () => {
  assert.deepEqual(accessAsRead(byLevel(), places), { mode: 'level', level: '7001' });
  assert.deepEqual(accessAsRead(byLocations(), places), { mode: 'locations', locations: ['70001', '70002'] });
  // isOrgAccessAllowed is not read: it is false on both above, and true here changes nothing.
  assert.deepEqual(accessAsRead({ ...byLevel(), isOrgAccessAllowed: true }, places), { mode: 'level', level: '7001' });
  for (const unclear of [{ ...byLevel(), islocationLevel: undefined }, { ...byLevel(), islocationLevel: false }, { ...byLevel(), locationIdList: [70001] }, { ...byLevel(), orgLevelId: 70001 }, { ...byLevel(), orgLevelId: 7999 },
    { ...byLocations(), islocationLevel: true }, { ...byLocations(), orgLevelId: 7001 }, { ...byLocations(), locationIdList: [] }, { ...byLocations(), locationIdList: [70001, 7001] }, { ...byLocations(), locationIdList: [70001, 70001] }, { ...byLocations(), locationIdList: [70099] }])
    assert.throws(() => accessAsRead(unclear, places), error => error.exitCode === 11 && /does not say with certainty/.test(error.message) && /^Seen: islocationLevel/.test(error.hint));
  assert.deepEqual(wantedAccess('7002', undefined, places), { mode: 'level', level: '7002' }); assert.deepEqual(wantedAccess(undefined, ['70003'], places), { mode: 'locations', locations: ['70003'] });
  assert.equal(wantedAccess(undefined, undefined, places), undefined);
  assert.throws(() => wantedAccess('70001', undefined, places), error => /70001 is not a level .*: it is a location, which --locations takes/.test(error.message));
  assert.throws(() => wantedAccess(undefined, ['70001', '7001', '1'], places), error => error.exitCode === 6 && /2 of the IDs are not locations .*\(7001 is a level, which --level takes\); nothing was sent/.test(error.message) && /Not listed as locations: 7001, 1\./.test(error.hint));
});

test('permissions are sent once each, and a totals permission brings both definitions permissions', () => {
  assert.deepEqual(wantedScopes(['7007'], permissions), { ids: ['7007', '7009', '7010'], addedByRule: ['7009', '7010'] });
  assert.deepEqual(wantedScopes(['7010', '7002', '7009'], permissions), { ids: ['7002', '7009', '7010'], addedByRule: [] });
  assert.deepEqual(wantedScopes(['7009'], permissions), { ids: ['7009'], addedByRule: [] });
  assert.throws(() => wantedScopes(['7000'], permissions), error => error.exitCode === 6 && /7000 is a group of permissions, not a permission/.test(error.message));
  assert.throws(() => wantedScopes(['7002', '7999', '1'], permissions), error => /7999, 1 are not permissions Oracle lists/.test(error.message));
  assert.throws(() => wantedScopes(['7002'], readPermissions({ items: [scope.items[0]] })), { exitCode: 11 });
  assert.deepEqual(heldScopes(byLevel(), permissions), { ids: ['7002', '7009', '7010'], duplicates: 2 });
  assert.throws(() => heldScopes({ clientScopes: ['7002', '8000'] }, permissions), error => error.exitCode === 11 && /\(8000\)/.test(error.message));
  assert.throws(() => heldScopes({ clientScopes: '7002' }, permissions), { exitCode: 11 });
});

test('the bodies are the page\'s: the whole account for an update, fourteen fields for a create', () => {
  const level = { email: 'new@example.invalid', access: { mode: 'level', level: '7002' }, scopes: ['7002', '7009', '7010'] };
  const body = updateBody({ ...byLocations(), lastSignIn: 'x', unknownField: { kept: true } }, level);
  assert.deepEqual(body, { userId: id(2), username: 'Synthetic_Ledger', email: 'new@example.invalid', ...common, isOrgAccessAllowed: true, locationIdList: [], locationRefList: ['101', '102'], clientScopes: ['7002', '7009', '7010'], islocationLevel: true,
    unknownField: { kept: true }, orgLevelId: 7002, clientScope: 'BOTH', isApiAccountDeleted: false });
  assert.ok(!('lastSignIn' in body));
  const locations = updateBody(byLevel(), { ...level, access: { mode: 'locations', locations: ['70001', '70003'] } });
  assert.equal(locations.isOrgAccessAllowed, false); assert.equal(locations.orgLevelId, null); assert.deepEqual(locations.locationIdList, ['70001', '70003']); assert.equal(locations.islocationLevel, false);
  assert.deepEqual(createBody('Synthetic_New', level), { isUserDisabled: false, userId: '', username: 'Synthetic_New', clientId: '', email: 'new@example.invalid', type: 'BI', clientScopes: ['7002', '7009', '7010'], isOrgAccessAllowed: true, creationStatus: true,
    isApiAccountDeleted: false, clientScope: 'BOTH', locationIdList: [], orgLevelId: 7002, redirectURLs: [] });
  assert.equal(Object.keys(createBody('x', level)).length, 14);
  assert.deepEqual(Object.entries(createBody('x', { ...level, access: { mode: 'locations', locations: ['70001'] } })).filter(([key]) => /Org|org|location/.test(key)), [['isOrgAccessAllowed', false], ['locationIdList', ['70001']], ['orgLevelId', null]]);
  postable(byLevel());
  for (const bad of [null, [], { a: 2 ** 60 }, { a: [1.5] }, { a: { b: 9007199254740993 } }]) assert.throws(() => postable(bad), { exitCode: 11 });
  // What Oracle holds against what was asked.
  assert.deepEqual(differences({ email: 'export@example.invalid', access: { mode: 'level', level: '7001' }, scopes: ['7002', '7009', '7010'] }, { ...byLevel(), clientScopes: ['7010', '7002', '7009'] }, places), []);
  // An ID held twice is a difference: Oracle holds something else than was asked.
  assert.deepEqual(differences({ email: 'export@example.invalid', access: { mode: 'level', level: '7001' }, scopes: ['7002', '7009', '7010'] }, byLevel(), places).map(entry => entry.field), ['clientScopes']);
  assert.deepEqual(differences({ email: 'other@example.invalid', access: { mode: 'locations', locations: ['70001'] }, scopes: ['7009'] }, byLevel(), places).map(entry => entry.field), ['email', 'access', 'clientScopes']);
  assert.deepEqual(differences(level, { ...byLevel(), islocationLevel: undefined, email: 'new@example.invalid' }, places)[0], { field: 'access', asked: { locationScope: 'level', orgLevelId: '7002' }, held: 'not clear from Oracle\'s answer' });
});

test('update without --confirm reads, checks and prints the request, and sends nothing', async t => {
  const s = await oracle(t);
  const result = await s.run(['api-accounts', 'update', 'synthetic_export', '--type', 'BI', '--email', 'new@example.invalid', '--locations', '70001,70003']);
  assert.equal(result.code, 0, result.stderr);
  const out = data(result);
  assert.equal(out.sent, false); assert.match(out.note, /^Nothing was sent\./); assert.deepEqual(out.account, { userId: id(1), username: 'Synthetic_Export', status: 'active' });
  assert.deepEqual(out.changes.email, { from: 'export@example.invalid', to: 'new@example.invalid' });
  assert.deepEqual(out.changes.access, { from: { locationScope: 'level', level: { id: '7001', locationName: 'Synthetic North', locRef: 'NORTH', numTotalLocations: 2 } },
    to: { locationScope: 'locations', count: 2, locations: [{ id: '70001', locationName: 'Synthetic Harbour', locRef: '101' }, { id: '70003', locationName: 'Synthetic Depot', locRef: '103' }] } });
  assert.equal(out.changes.duplicatesRemoved, 2); assert.ok(!('permissions' in out.changes));
  assert.equal(out.request.method, 'POST'); assert.equal(out.request.url, `${s.url}${BASE}biapiaccounts/${id(1)}`);
  assert.deepEqual(out.request.body.clientScopes, ['7002', '7009', '7010']); assert.equal(out.request.body.isOrgAccessAllowed, false); assert.deepEqual(out.request.body.locationIdList, ['70001', '70003']); assert.equal(out.request.body.orgLevelId, null);
  assert.equal(out.request.bodyBytes, Buffer.byteLength(JSON.stringify(out.request.body)));
  assert.deepEqual(s.posts(), []);
  assert.deepEqual(s.sent.map(entry => entry.route), ['biapiaccounts/getAvailableFeatures', 'biapiaccounts?type=BI', `biapiaccounts/${id(1)}?type=BI`, 'biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy', 'biapiaccounts/clientScope?type=BI']);
  // An account that already is as asked: nothing to send, and it says so.
  const same = data(await s.run(['api-accounts', 'update', id(2), '--type', 'BI', '--locations', '70002,70001', '--confirm']));
  assert.equal(same.sent, false); assert.deepEqual(same.changes, {}); assert.match(same.note, /already is as asked/); assert.deepEqual(s.posts(), []);
  const dry = data(await s.run(['api-accounts', 'update', 'x', '--type', 'BI', '--email', 'new@example.invalid', '--dry-run', '--confirm']));
  assert.equal(dry.networkSent, false); assert.deepEqual(dry.requests.map(request => request.method), ['GET', 'GET', 'GET', 'GET', 'GET', 'POST', 'GET']);
  assert.equal(dry.requests[5].url, `${s.url}${BASE}biapiaccounts/{userId}`); assert.match(dry.requests[5].note, /^sent only with --confirm/);
});

test('update --confirm posts the whole account once, reads it back and says whether Oracle holds what was asked', async t => {
  const s = await oracle(t);
  const result = await s.run(['api-accounts', 'update', 'Synthetic_Export', '--type', 'BI', '--level', '7002', '--permissions', '7007', '--confirm']);
  assert.equal(result.code, 0, result.stderr);
  const [post] = s.posts();
  assert.equal(s.posts().length, 1); assert.equal(post.route, `biapiaccounts/${id(1)}`); assert.equal(post.headers['content-type'], 'application/json'); assert.equal(post.headers.authorization, 'Bearer synthetic-id');
  const body = JSON.parse(post.body);
  assert.deepEqual(body, { ...byLevel(), clientScopes: ['7007', '7009', '7010'], isOrgAccessAllowed: true, orgLevelId: 7002, locationIdList: [], islocationLevel: true, clientScope: 'BOTH', isApiAccountDeleted: false });
  const out = data(result);
  assert.equal(out.sent, true); assert.equal(out.status, 200); assert.ok(out.answerFields.includes('isClientDisabled')); assert.equal(out.asAsked, true); assert.deepEqual(out.differences, []);
  assert.deepEqual(out.changes.permissions, { from: ['7002', '7009', '7010'], to: ['7007', '7009', '7010'], added: ['7007'], removed: ['7002'], addedByRule: ['7009', '7010'] });
  assert.equal(out.account.orgLevelId, 7002); assert.equal(out.access.locationScope, 'level'); assert.equal(out.access.level.id, '7002');
  assert.match(result.stderr, /\[ra api-accounts update\] HTTP 200\n\[ra api-accounts update read back\] HTTP 200\n$/);
  assert.equal(s.sent.at(-1).route, `biapiaccounts/${id(1)}?type=BI`);
  // From locations to a level and back: Oracle's own answer decides what is read next time.
  const back = data(await s.run(['api-accounts', 'update', 'Synthetic_Export', '--type', 'BI', '--locations', '70001', '--confirm', '--quiet']));
  assert.equal(back.asAsked, true); assert.deepEqual(back.account.locationIdList, [70001]); assert.deepEqual(back.account.locationRefList, ['101']);
  assert.deepEqual(JSON.parse(s.posts()[1].body).locationIdList, ['70001']);
});

test('update says where Oracle holds something else than was asked', async t => {
  const s = await oracle(t, { [`POST biapiaccounts/${id(2)}`]: send => send({}) });
  const result = await s.run(['api-accounts', 'update', 'Synthetic_Ledger', '--type', 'BI', '--email', 'new@example.invalid', '--confirm']);
  assert.equal(result.code, 0, result.stderr);
  const out = data(result);
  assert.equal(out.asAsked, false); assert.deepEqual(out.differences, [{ field: 'email', asked: 'new@example.invalid', held: 'ledger@example.invalid' }]); assert.deepEqual(out.answerFields, []);
});

test('nothing is sent for what cannot be checked: unknown IDs, other types, unclear modes, disabled accounts', async t => {
  const s = await oracle(t);
  s.accounts.set(id(4), { ...byLevel(), userId: id(4), username: 'Synthetic_Off', isUserDisabled: true });
  s.accounts.set(id(5), { ...byLevel(), userId: id(5), username: 'Synthetic_Odd', islocationLevel: undefined });
  s.accounts.set(id(6), { ...byLevel(), userId: id(6), username: 'Synthetic_Failed', creationStatus: false });
  s.accounts.set(id(7), { ...byLevel(), userId: id(7), username: 'Synthetic_Big', activeTokens: 2 ** 60 });
  const cases = [
    [['update', 'Synthetic_Export', '--type', 'BI', '--level', '70001', '--confirm'], 6, /70001 is not a level/],
    [['update', 'Synthetic_Export', '--type', 'BI', '--locations', '70001,7001', '--confirm'], 6, /7001 is not a location Oracle lists .*a level, which --level takes/],
    [['update', 'Synthetic_Export', '--type', 'BI', '--permissions', '7000', '--confirm'], 6, /is a group of permissions/],
    [['update', 'Synthetic_Export', '--type', 'BI', '--permissions', '7999', '--confirm'], 6, /7999 is not a permission/],
    [['update', 'Synthetic_Off', '--type', 'BI', '--email', 'new@example.invalid', '--confirm'], 6, /The account is disabled .*it cannot be changed, and nothing was sent/],
    [['update', 'Synthetic_Failed', '--type', 'BI', '--email', 'new@example.invalid', '--confirm'], 6, /did not finish creating this account/],
    [['update', 'Synthetic_Odd', '--type', 'BI', '--email', 'new@example.invalid', '--confirm'], 11, /does not say with certainty whether the account is limited to a level or to locations; nothing was sent.*Seen: islocationLevel absent/],
    [['update', 'Synthetic_Big', '--type', 'BI', '--email', 'new@example.invalid', '--confirm'], 11, /cannot be posted back unchanged/],
    [['update', 'Synthetic', '--type', 'BI', '--email', 'new@example.invalid', '--confirm'], 6, /No BI account has the name/],
    [['update', 'Synthetic_Till', '--type', 'STS', '--email', 'new@example.invalid', '--confirm'], 6, /update is built for BI accounts only/],
    [['update', 'Synthetic_Export', '--type', 'BI', '--confirm'], 6, /Give what to change/],
    [['update', 'Synthetic_Export', '--type', 'BI', '--level', '7001', '--locations', '70001', '--confirm'], 6, /not both/],
    [['update', 'Synthetic_Export', '--type', 'BI', '--email', 'nope', '--confirm'], 6, /--email takes one email address/],
    [['update', 'Synthetic_Export', '--type', 'BI', '--level', '7001,7002', '--confirm'], 6, /--level takes one ID/],
    [['update', 'Synthetic_Export', '--email', 'new@example.invalid', '--confirm'], 6, /--type is required/],
    [['send-details', 'Synthetic_Off', '--type', 'BI', '--confirm'], 6, /its details cannot be sent/],
    [['send-details', 'Synthetic_Till', '--type', 'STS', '--confirm'], 6, /send-details is built for BI accounts only/],
    [['reset-password', 'Synthetic_Off', '--type', 'BI', '--confirm'], 6, /a reset of its password has not been tried/],
    [['create', '--type', 'BI', '--name', 'synthetic_export', '--email', 'a@example.invalid', '--level', '7001', '--permissions', '7002', '--confirm'], 6, /A BI account named \\"Synthetic_Export\\" exists/],
    [['create', '--type', 'BI', '--name', 'Synthetic_New', '--email', 'a@example.invalid', '--level', '7001', '--locations', '70001', '--permissions', '7002', '--confirm'], 6, /Give one of --level and --locations/],
    [['create', '--type', 'BI', '--name', 'Synthetic_New', '--email', 'a@example.invalid', '--level', '7001', '--confirm'], 6, /create needs --name, --email, --permissions/],
    [['create', '--type', 'BI', '--name', 'Synthetic_New', '--email', 'a@example.invalid', '--locations', '70099', '--permissions', '7002', '--confirm'], 6, /70099 is not a location/],
    [['create', '--type', 'BI', '--name', 'Synthetic@New', '--email', 'a@example.invalid', '--level', '7001', '--permissions', '7002', '--confirm'], 6, /--name takes an account name/],
    [['create', '--type', 'CNC', '--name', 'Synthetic_New', '--email', 'a@example.invalid', '--level', '7001', '--permissions', '7002', '--confirm'], 6, /create is built for BI accounts only/],
  ];
  for (const [args, code, message] of cases) {
    const result = await s.run(['api-accounts', ...args]);
    assert.equal(result.code, code, `${args.join(' ')}\n${result.stderr}`); assert.equal(result.stdout, '', args.join(' ')); assert.match(result.stderr, message, args.join(' '));
  }
  assert.deepEqual(s.posts(), []);
});

test('a write Oracle refuses is printed unchanged, and one that gets no answer is called unknown; neither is sent again', async t => {
  let answer = send => send('{"status":400,"code":"VALIDATION_ERRORS"}', 400);
  const s = await oracle(t, { [`POST biapiaccounts/${id(1)}`]: send => answer(send), 'POST biapiaccounts': send => answer(send), [`POST biapiaccounts/sendApiDetails/${id(1)}`]: send => answer(send), 'POST /oidc-provider/v1/user/forgotPassword': send => answer(send) });
  const refused = await s.run(['api-accounts', 'update', 'Synthetic_Export', '--type', 'BI', '--email', 'new@example.invalid', '--confirm']);
  assert.equal(refused.code, 11); assert.equal(refused.stdout, '{"status":400,"code":"VALIDATION_ERRORS"}');
  assert.match(refused.stderr, /Oracle answered HTTP 400 to the request to change the account; its answer is printed unchanged\. It was not sent again\. Read the account before sending anything again: ra api-accounts show/);
  answer = () => {}; // Oracle takes the request and never answers
  const late = await s.run(['api-accounts', 'update', 'Synthetic_Export', '--type', 'BI', '--email', 'new@example.invalid', '--confirm', '--timeout', '1']);
  assert.equal(late.code, 10); assert.equal(late.stdout, '');
  assert.match(late.stderr, /The request to change the account was sent and no answer came back: whether Oracle carried it out is not known\. It was not sent again.*Read the account before sending anything again/);
  const create = await s.run(['api-accounts', 'create', '--type', 'BI', '--name', 'Synthetic_New', '--email', 'a@example.invalid', '--level', '7001', '--permissions', '7002', '--confirm', '--timeout', '1']);
  assert.equal(create.code, 10); assert.match(create.stderr, /create the account was sent and no answer came back.*Look for the name before anything else: ra api-accounts list --type BI\. Sending the request again could make a second account\./);
  const details = await s.run(['api-accounts', 'send-details', 'Synthetic_Export', '--type', 'BI', '--confirm', '--timeout', '1']);
  assert.equal(details.code, 10); assert.match(details.stderr, /whether Oracle carried it out is not known/);
  const reset = await s.run(['api-accounts', 'reset-password', 'Synthetic_Export', '--type', 'BI', '--confirm', '--timeout', '1']);
  assert.equal(reset.code, 10); assert.match(reset.stderr, /ask for a password reset was sent and no answer came back.*Ask the owner of the address before asking again/);
  assert.equal(s.posts().length, 5); // one each, never twice
  assert.deepEqual(s.posts().map(post => post.route), [`biapiaccounts/${id(1)}`, `biapiaccounts/${id(1)}`, 'biapiaccounts', `biapiaccounts/sendApiDetails/${id(1)}`, '/oidc-provider/v1/user/forgotPassword']);
});

test('a write Oracle accepted is reported even when the account cannot be read afterwards', async t => {
  let readBack = 0;
  const s = await oracle(t, { [`GET biapiaccounts/${id(1)}?type=BI`]: send => (readBack++ ? send('{"code":"SYNTHETIC_DOWN"}', 503) : send(byLevel())) });
  const result = await s.run(['api-accounts', 'update', 'Synthetic_Export', '--type', 'BI', '--email', 'new@example.invalid', '--confirm']);
  assert.equal(result.code, 11); const out = data(result);
  assert.equal(out.sent, true); assert.equal(out.status, 200); assert.equal(out.readBack, 'Oracle answered HTTP 503'); assert.match(out.note, /Oracle accepted the request\. The account could not be read afterwards; nothing was sent again/);
  assert.doesNotMatch(result.stdout, /SYNTHETIC_DOWN/); assert.equal(s.posts().length, 1);
});

test('send-details has Oracle mail the connection details, says to whom, and is no password reset', async t => {
  const s = await oracle(t);
  const preview = data(await s.run(['api-accounts', 'send-details', 'Synthetic_Export', '--type', 'BI']));
  assert.deepEqual(preview.request, { method: 'POST', url: `${s.url}${BASE}biapiaccounts/sendApiDetails/${id(1)}`, body: null });
  assert.equal(preview.mail.to, 'export@example.invalid'); assert.match(preview.mail.holds, /client ID.*No password and no link to set one/); assert.equal(preview.sent, false);
  assert.deepEqual(s.posts(), []);
  const result = await s.run(['api-accounts', 'send-details', id(1), '--type', 'bi', '--confirm']);
  assert.equal(result.code, 0, result.stderr);
  const [post] = s.posts();
  assert.equal(post.route, `biapiaccounts/sendApiDetails/${id(1)}`); assert.equal(post.body, ''); assert.equal(post.headers['content-length'], '0'); assert.equal(post.headers.authorization, 'Bearer synthetic-id');
  const out = data(result);
  assert.equal(out.sent, true); assert.equal(out.status, 200); assert.equal(out.answerBytes, 0); assert.deepEqual(out.changed, []); assert.match(out.note, /It mails the details to export@example\.invalid/);
  assert.equal(s.sent.at(-1).route, `biapiaccounts/${id(1)}?type=BI`);
});

test('reset-password asks the login service, without the login, for the account Oracle just named', async t => {
  const s = await oracle(t);
  const preview = await s.run(['api-accounts', 'reset-password', 'synthetic_export', '--type', 'BI']);
  assert.equal(preview.code, 0, preview.stderr);
  const shown = data(preview);
  assert.deepEqual(shown.request, { method: 'POST', url: `${s.url}/oidc-provider/v1/user/forgotPassword`, body: { userName: 'Synthetic_Export', orgName: 'test-enterprise' } });
  assert.deepEqual(shown.mail, { to: 'export@example.invalid', holds: 'A link to reset the account\'s password. ra does not see the link or the password.' }); assert.match(shown.next, /ra password set, or by opening the link in a browser/);
  assert.deepEqual(s.posts(), []);
  const result = await s.run(['api-accounts', 'reset-password', 'Synthetic_Export', '--type', 'BI', '--confirm']);
  assert.equal(result.code, 0, result.stderr);
  const [post] = s.posts();
  assert.equal(post.route, '/oidc-provider/v1/user/forgotPassword'); assert.equal(post.headers.authorization, undefined); assert.equal(post.headers['x-requested-with'], 'XMLHttpRequest');
  assert.deepEqual(JSON.parse(post.body), { userName: 'Synthetic_Export', orgName: 'test-enterprise' });
  const out = data(result);
  assert.equal(out.accepted, true); assert.match(out.note, /^Oracle accepted the request\. That says a reset was asked for, not that a mail was delivered\. The link goes to export@example\.invalid\./);
  // Another type is accepted, because the request names none; the account is read from its own family.
  const sts = data(await s.run(['api-accounts', 'reset-password', 'Synthetic_Till', '--type', 'STS']));
  assert.equal(sts.type, 'STS'); assert.equal(sts.request.body.userName, 'Synthetic_Till'); assert.equal(s.posts().length, 1);
  const dry = data(await s.run(['api-accounts', 'reset-password', 'x', '--type', 'BI', '--dry-run']));
  assert.deepEqual(dry.requests.map(request => `${request.method} ${request.url.slice(s.url.length)}`), [`GET ${BASE}biapiaccounts/getAvailableFeatures`, `GET ${BASE}biapiaccounts?type=BI`, `GET ${BASE}biapiaccounts/{userId}?type=BI`, 'POST /oidc-provider/v1/user/forgotPassword', `GET ${BASE}biapiaccounts/{userId}?type=BI`]);
});

test('reset-password refuses an account of another enterprise, and an answer that is not the acceptance is not called one', async t => {
  const s = await oracle(t, { 'POST /oidc-provider/v1/user/forgotPassword': send => send({ status: false }) });
  s.accounts.set(id(4), { ...byLevel(), userId: id(4), username: 'Synthetic_Elsewhere', orgShortName: 'OTHER' });
  const other = await s.run(['api-accounts', 'reset-password', 'Synthetic_Elsewhere', '--type', 'BI', '--confirm']);
  assert.equal(other.code, 11); assert.match(other.stderr, /not the one of the saved login; nothing was sent/); assert.deepEqual(s.posts(), []);
  const odd = await s.run(['api-accounts', 'reset-password', 'Synthetic_Export', '--type', 'BI', '--confirm']);
  assert.equal(odd.code, 11); assert.equal(data(odd).accepted, false); assert.match(data(odd).note, /not with the acceptance that was seen before.*not known.*not sent again/);
  assert.equal(s.posts().length, 1);
});

test('create checks the name and every ID, posts the page\'s fourteen fields once, and reads the new account', async t => {
  const s = await oracle(t);
  const args = ['api-accounts', 'create', '--type', 'BI', '--name', 'Synthetic_New', '--email', 'new@example.invalid', '--locations', '70003,70001', '--permissions', '7002'];
  const preview = data(await s.run(args));
  assert.equal(preview.sent, false); assert.match(preview.note, /Oracle would then mail the link to set the password to new@example\.invalid/);
  assert.deepEqual(preview.create, { username: 'Synthetic_New', email: 'new@example.invalid', locationScope: 'locations', count: 2, locations: [{ id: '70003', locationName: 'Synthetic Depot', locRef: '103' }, { id: '70001', locationName: 'Synthetic Harbour', locRef: '101' }],
    permissions: [{ id: '7002', title: 'biapi.salesAndOperations', group: 'biapi.totalsAndDefinitions' }, { id: '7009', title: 'biapi.pointOfSaleDefinitions', group: 'biapi.definitionsOnly' }, { id: '7010', title: 'biapi.personalIdentifiableInformation', group: 'biapi.definitionsOnly' }], addedByRule: ['7009', '7010'] });
  assert.deepEqual(preview.request.body, { isUserDisabled: false, userId: '', username: 'Synthetic_New', clientId: '', email: 'new@example.invalid', type: 'BI', clientScopes: ['7002', '7009', '7010'], isOrgAccessAllowed: false, creationStatus: true, isApiAccountDeleted: false, clientScope: 'BOTH', locationIdList: ['70003', '70001'], orgLevelId: null, redirectURLs: [] });
  assert.deepEqual(s.posts(), []);
  const result = await s.run([...args, '--confirm']);
  assert.equal(result.code, 0, result.stderr);
  const [post] = s.posts();
  assert.equal(post.route, 'biapiaccounts'); assert.deepEqual(JSON.parse(post.body), preview.request.body);
  const out = data(result);
  assert.equal(out.asAsked, true); assert.equal(out.account.userId, id(3)); assert.equal(out.account.clientId, 'bmV3LWNsaWVudA=='); assert.match(out.note, /Oracle mails a link to set the account's password to new@example\.invalid/);
  assert.equal(out.access.locationScope, 'locations'); assert.deepEqual(out.mail, { to: 'new@example.invalid', holds: 'A link to set the account\'s password. ra does not see the link or the password.' });
  assert.equal(s.sent.at(-1).route, `biapiaccounts/${id(3)}?type=BI`);
  // The new account now has the name: a second create is refused before anything is sent.
  assert.equal((await s.run([...args, '--confirm'])).code, 6); assert.equal(s.posts().length, 1);
});

test('a create whose answer names no account is reported, not repeated', async t => {
  const s = await oracle(t, { 'POST biapiaccounts': send => send('', 200, null) });
  const result = await s.run(['api-accounts', 'create', '--type', 'BI', '--name', 'Synthetic_New', '--email', 'new@example.invalid', '--level', '7001', '--permissions', '7009', '--confirm']);
  assert.equal(result.code, 11); const out = data(result);
  assert.equal(out.sent, true); assert.equal(out.answerFields, null); assert.equal(out.readBack, 'Oracle\'s answer named no userId'); assert.match(out.note, /does not say which account it made\. Nothing was sent again\. Look for the name/);
  assert.equal(s.posts().length, 1);
});

test('every write in the guide is accepted offline, and the guide says what is not possible', async t => {
  const s = await oracle(t);
  const guide = await fs.readFile(guideFile('api-accounts'), 'utf8');
  const writes = guide.split('\n').filter(line => /^ra api-accounts (create|update|send-details|reset-password) /.test(line) && !line.includes('<')).map(line => line.replace(/\s+#.*$/, ''));
  assert.ok(writes.length >= 6, `only ${writes.length} examples found`);
  for (const command of writes) { const result = await s.run([...command.split(/\s+/).slice(1), '--dry-run']); assert.equal(result.code, 0, `${command}\n${result.stderr}`); }
  assert.deepEqual(s.sent, []);
  for (const text of [/Disabling, enabling and deleting/, /send-details[^\n]*is not a password reset|is not a password reset/, /tried for BI accounts only|only BI was tried|tried for a BI account/i]) assert.match(guide, text);
  for (const verb of ['create', 'update', 'send-details', 'reset-password']) {
    const help = (await s.run(['api-accounts', verb, '--help'])).stdout;
    assert.match(help, /--confirm/, verb); assert.match(help, /never sent again|sent twice|sends anything twice/i, verb); assert.doesNotMatch(help, /docs\/[A-Z-]+\.md/, verb);
  }
});
