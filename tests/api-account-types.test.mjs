import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, tokens } from './helpers.mjs';
import { readPlaces, readRoles, readUnits } from '../dist/api-accounts.js';
import { clientScopeValue, redirectAddresses, stsAccessAsRead, stsCreateBody, stsName, stsUpdateBody, stsWantedAccess } from '../dist/api-account-sts.js';
import { cncRoleAsRead, cncUpdateBody } from '../dist/api-account-cnc.js';

// The writes of Transaction Services (STS) and Configuration and Content (CNC) accounts,
// against a synthetic Oracle. Built from Oracle's page code, except the CNC email update,
// which was watched: see docs/API-ACCOUNTS-NOTES.md.
const BASE = '/test-enterprise/enterprise/v1/';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const flags = on => ({ simphonyEnabled: false, biApiEnabled: false, cncapiEnabled: false, ctapiEnabled: false, ...(on ? { [on]: true } : {}) });
const place = (n, name, ref) => ({ id: String(n), locationName: name, parentId: '7001', parentLabel: 'Synthetic North', locRef: ref, type: 0, numTotalLocations: 1, selectedLocations: 0, selectedState: [] });
const stsPlaces = [place(70001, 'Synthetic Harbour', '101'), place(70002, 'Synthetic Station', '102'), place(70003, 'Synthetic Depot', '103')];
const places = readPlaces(stsPlaces);
const scopes = { string: ['BOTH', 'LOCAL', 'CLOUD'] };
const name = text => ({ 'en-US': text, defaultLang: '' });
const cncRoles = [{ objectNum: 1, name: name('Synthetic Reader') }, { objectNum: 20, name: name('Synthetic Editor') }];
const unit = (n, label, type, parent, nodes) => ({ name: name(label), hierType: type, hierUnitId: n, hierUnitObjNum: n % 100, parentHierUnitId: parent, ...(nodes ? { nodes } : {}) });
const cncTree = { items: [unit(9000, 'Synthetic Enterprise', 'Enterprise', 0, [unit(9001, 'Synthetic North', 'Zone', 9000, [unit(9002, 'Synthetic Harbour', 'Location', 9001, [unit(9101, 'Synthetic Bar', 'RVC', 9002)])])])], limit: 100, count: 1, hasMore: false, offset: 0, totalResults: 1 };
const roles = readRoles(cncRoles), units = readUnits(cncTree);
const shared = { clientId: 'c3ludGhldGljLWNsaWVudA==', isUserDisabled: false, activeTokens: 2, creationStatus: true, authZRole: 0, orgShortName: 'test-enterprise', authenticationServer: 'https://auth.example.invalid', redirectURLs: [] };
// Accounts as Oracle answers them (stage 1): STS for every location without locationIdList,
// STS for selected locations with it; CNC with one role, its name an empty object.
const stsAll = () => ({ userId: id(1), username: 'Synthetic_Till', email: 'till@example.invalid', clientName: 'SYN_Synthetic_Till', ...shared, type: 'STS', clientScope: 'BOTH', isOrgAccessAllowed: true });
const stsSome = () => ({ userId: id(2), username: 'Synthetic_Kiosk', email: 'kiosk@example.invalid', clientName: 'SYN_Synthetic_Kiosk', ...shared, type: 'STS', clientScope: 'CLOUD', isOrgAccessAllowed: false, locationIdList: [70001], redirectURLs: ['https://example.invalid/back'] });
const cncOne = () => ({ userId: id(21), username: 'Synthetic_Menus', email: 'menus@example.invalid', clientName: 'SYN_Synthetic_Menus', ...shared, isClientDisabled: false, type: 'CNC', applicationServer: 'https://config.example.invalid', roles: [{ objectNum: 1, name: {}, hierUnitId: 9002 }] });
const rowOf = detail => { const { email, orgShortName, authenticationServer, applicationServer, redirectURLs, ...row } = detail; return { ...row, lastSignIn: '2026-01-31T08:30:22' }; };

// A synthetic Oracle for the STS and CNC families that keeps what it is sent, in the
// shapes read before: STS without locationIdList when every location is allowed; CNC
// without the fields the page adds, and roles with an empty name again.
async function oracle(t, overrides = {}) {
  const sts = new Map([[id(1), stsAll()], [id(2), stsSome()]]), cnc = new Map([[id(21), cncOne()]]), sent = [];
  const s = await setup(t, async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    assert.equal(req.headers.cookie, undefined); assert.equal(req.headers.authorization, 'Bearer synthetic-id'); assert.ok(req.url.startsWith(BASE));
    const route = req.url.slice(BASE.length);
    sent.push({ method: req.method, route, body: text });
    const send = (value, status = 200, type = 'application/json', extra = {}) => { res.writeHead(status, { ...(type ? { 'Content-Type': type } : {}), ...extra }); res.end(value === undefined ? undefined : typeof value === 'string' ? value : JSON.stringify(value)); };
    const key = `${req.method} ${route}`;
    if (overrides[key]) return overrides[key](send, text);
    if (req.method === 'GET') {
      const routes = { 'apiaccounts/getAvailableFeatures': flags('simphonyEnabled'), 'cncapiaccounts/getAvailableFeatures': flags('cncapiEnabled'), 'biapiaccounts/getAvailableFeatures': flags('biApiEnabled'),
        'apiaccounts?type=STS': [...sts.values()].map(rowOf), cncapiaccounts: [...cnc.values()].map(rowOf),
        'apiaccounts/clientScope?type=STS': scopes, 'apiaccounts/getAllLocationsAndHierarchies?type=locations': stsPlaces, 'cncapiaccounts/getCnCRoles': cncRoles, 'cncapiaccounts/getAllLocationsAndHierarchies': cncTree };
      if (route in routes) return send(routes[route]);
      const one = /^apiaccounts\/([0-9a-f-]+)\?type=STS$/.exec(route), two = /^cncapiaccounts\/([0-9a-f-]+)$/.exec(route);
      if (one && sts.has(one[1])) return send(sts.get(one[1]));
      if (two && cnc.has(two[1])) return send(cnc.get(two[1]));
      return send({ status: 400, code: 'VALIDATION_ERRORS' }, 400);
    }
    assert.equal(req.method, 'POST');
    if (/^(apiaccounts|cncapiaccounts)\/(sendApiDetails|clearPassword)\/[0-9a-f-]+$/.test(route)) { assert.equal(text, ''); return send(undefined, 200, null); }
    assert.equal(req.headers['content-type'], 'application/json');
    const body = JSON.parse(text);
    // A delete: the account goes, and the answer names it (the page's sign of success).
    const deleting = /^(apiaccounts|cncapiaccounts)\/([0-9a-f-]+)$/.exec(route);
    if (body.isApiAccountDeleted === true && deleting) { const map = deleting[1] === 'apiaccounts' ? sts : cnc; if (!map.has(deleting[2])) return send({ code: 'SYNTHETIC_UNKNOWN' }, 404); map.delete(deleting[2]); return send({ userId: deleting[2], username: body.username }); }
    if (route === 'apiaccounts' || /^apiaccounts\/[0-9a-f-]+$/.test(route)) {
      const { isApiAccountDeleted, locationIdList, orgLevelId, clientScopes, ...kept } = body;
      const stored = { ...kept, ...(body.isOrgAccessAllowed ? {} : { locationIdList: locationIdList.map(Number) }) };
      if (route === 'apiaccounts') { const fresh = { ...shared, ...stored, userId: id(3), clientId: 'bmV3LWNsaWVudA==', clientName: `SYN_${body.username}` }; sts.set(id(3), fresh); return send(fresh); }
      const target = route.split('/')[1]; if (!sts.has(target)) return send({ code: 'SYNTHETIC_UNKNOWN' }, 404);
      const before = sts.get(target); delete before.locationIdList; sts.set(target, { ...before, ...stored }); return send(sts.get(target));
    }
    if (route === 'cncapiaccounts' || /^cncapiaccounts\/[0-9a-f-]+$/.test(route)) {
      const { simphonyRole, clientScope, isOrgAccessAllowed, locationIdList, isApiAccountDeleted, orgLevelId, hierType, roleId, clientScopes, ...kept } = body;
      const stored = { ...kept, roles: body.roles.map(role => ({ objectNum: role.objectNum, name: {}, hierUnitId: role.hierUnitId })) };
      if (route === 'cncapiaccounts') { const fresh = { ...shared, ...stored, userId: id(22), clientId: 'bmV3LWNsaWVudA==', isClientDisabled: false, applicationServer: 'https://config.example.invalid', clientName: `SYN_${body.username}` }; cnc.set(id(22), fresh); return send(fresh); }
      const target = route.split('/')[1]; if (!cnc.has(target)) return send({ code: 'SYNTHETIC_UNKNOWN' }, 404);
      cnc.set(target, { ...cnc.get(target), ...stored }); return send(cnc.get(target));
    }
    send({ code: 'SYNTHETIC_UNKNOWN' }, 404);
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return { ...s, sent, posts: () => sent.filter(entry => entry.method === 'POST'), sts, cnc };
}
const data = result => JSON.parse(result.stdout).data;
const run = async (s, args) => { const result = await s.run(['api-accounts', ...args]); return result; };
// The error a command ended with, its message and hint, as written: stderr holds it as JSON.
const err = result => { const { error } = JSON.parse(result.stderr.trim().split('\n').at(-1)); return `${error.message} ${error.hint ?? ''}`; };

test('the STS rules are the page\'s: name, client scope, redirect addresses, locations', () => {
  assert.equal(stsName('S'.repeat(40)), 'S'.repeat(40));
  for (const bad of ['', ' Synthetic', 'Synthetic ', 'S'.repeat(41), 'a\nb']) assert.throws(() => stsName(bad), { exitCode: 6 }, bad);
  assert.equal(stsName('a@b<c>'), 'a@b<c>'); // the STS name check is length only, unlike BI
  assert.equal(clientScopeValue('cloud', ['BOTH', 'LOCAL', 'CLOUD']), 'CLOUD');
  assert.throws(() => clientScopeValue('SOME', ['BOTH', 'LOCAL', 'CLOUD']), error => error.exitCode === 6 && /one of the values Oracle lists: BOTH, LOCAL, CLOUD/.test(error.message));
  assert.deepEqual(redirectAddresses(['https://example.invalid/a', 'https://example.invalid/b?x=1#y']), ['https://example.invalid/a', 'https://example.invalid/b?x=1#y']);
  for (const bad of [['http://example.invalid'], ['https://'], ['https://#x'], ['https://example.invalid/a b'], [`https://${'a'.repeat(250)}`], ['apiaccount://callback']]) assert.throws(() => redirectAddresses(bad), { exitCode: 6 }, bad[0]);
  assert.throws(() => redirectAddresses(['https://example.invalid/a', 'https://example.invalid/a']), /twice/);
  assert.throws(() => redirectAddresses(['https://a.invalid', 'https://b.invalid', 'https://c.invalid', 'https://d.invalid']), /At most 3/);
  assert.deepEqual(redirectAddresses(['https://example.invalid/A', 'https://example.invalid/a']).length, 2); // case-sensitive, as the page
  assert.deepEqual(stsWantedAccess(true, undefined, places), { mode: 'all' });
  assert.deepEqual(stsWantedAccess(false, ['70002'], places), { mode: 'locations', locations: ['70002'] });
  assert.throws(() => stsWantedAccess(false, ['70002', '7001'], places), error => error.exitCode === 6 && /7001 is not a location/.test(error.message));
  assert.deepEqual(stsAccessAsRead(stsAll(), places), { mode: 'all' });
  assert.deepEqual(stsAccessAsRead(stsSome(), places), { mode: 'locations', locations: ['70001'] });
  for (const unclear of [{ ...stsAll(), isOrgAccessAllowed: undefined }, { ...stsAll(), locationIdList: [70001] }, { ...stsSome(), isOrgAccessAllowed: true }, { ...stsSome(), locationIdList: [] }, { ...stsSome(), locationIdList: [70099] }, { ...stsSome(), locationIdList: [70001, 70001] }])
    assert.throws(() => stsAccessAsRead(unclear, places), error => error.exitCode === 11 && /does not say with certainty/.test(error.message));
});

test('the STS bodies are the page\'s: fourteen fields for a create, the whole account for an update', () => {
  const all = { email: 'new@example.invalid', access: { mode: 'all' }, clientScope: 'BOTH', redirectURLs: [] };
  // The research's synthetic create body (portal-code-followup.md, section 7), less its redirect address.
  assert.deepEqual(stsCreateBody('SYNTHETIC_ACCOUNT', { ...all, email: 'owner@example.invalid' }), { isUserDisabled: false, userId: '', username: 'SYNTHETIC_ACCOUNT', clientId: '', email: 'owner@example.invalid', type: 'STS', clientScopes: [],
    isOrgAccessAllowed: true, creationStatus: true, isApiAccountDeleted: false, clientScope: 'BOTH', locationIdList: [], orgLevelId: '', redirectURLs: [] });
  const some = stsCreateBody('S', { ...all, access: { mode: 'locations', locations: ['70002', '70001'] }, clientScope: 'LOCAL', redirectURLs: ['https://example.invalid/x'] });
  assert.equal(some.isOrgAccessAllowed, false); assert.deepEqual(some.locationIdList, ['70002', '70001']); assert.equal(some.orgLevelId, null); assert.equal(some.clientScope, 'LOCAL'); assert.equal(Object.keys(some).length, 14);
  const update = stsUpdateBody({ ...stsAll(), lastSignIn: 'x', hierType: 'x', unknownField: 1 }, { ...all, access: { mode: 'locations', locations: ['70003'] } });
  assert.deepEqual(update, { userId: id(1), username: 'Synthetic_Till', email: 'new@example.invalid', clientName: 'SYN_Synthetic_Till', ...shared, type: 'STS', clientScope: 'BOTH', isOrgAccessAllowed: false, unknownField: 1, redirectURLs: [], orgLevelId: null, locationIdList: ['70003'], isApiAccountDeleted: false });
  const back = stsUpdateBody(stsSome(), { ...all, clientScope: 'CLOUD', redirectURLs: ['https://example.invalid/back'] });
  assert.equal(back.isOrgAccessAllowed, true); assert.deepEqual(back.locationIdList, []); assert.ok(!('orgLevelId' in back));
});

test('the CNC email update is the watched body: the account as read, one role without its name, five fields added', () => {
  const role = cncRoleAsRead(cncOne(), roles, units);
  assert.deepEqual(role, { objectNum: 1, hierUnitId: 9002 });
  const body = cncUpdateBody(cncOne(), role, 'new@example.invalid');
  const { roles: _roles, email: _email, ...rest } = cncOne();
  assert.deepEqual(body, { ...rest, email: 'new@example.invalid', roles: [{ objectNum: 1, hierUnitId: 9002 }], simphonyRole: 1, clientScope: 'BOTH', isOrgAccessAllowed: true, locationIdList: [], isApiAccountDeleted: false });
  assert.ok(!('hierType' in body) && !('roleId' in body));
  // simphonyRole is the role's own number (the page sets it from roles[0].objectNum), not a constant.
  assert.equal(cncUpdateBody({ ...cncOne(), roles: [{ objectNum: 20, name: {}, hierUnitId: 9101 }] }, { objectNum: 20, hierUnitId: 9101 }, 'a@example.invalid').simphonyRole, 20);
  for (const [detail, text] of [[{ ...cncOne(), roles: [] }, /holds 0 roles/], [{ ...cncOne(), roles: [cncOne().roles[0], { objectNum: 20, name: {}, hierUnitId: 9001 }] }, /holds 2 roles/], [{ ...cncOne(), roles: undefined }, /no list of roles/],
    [{ ...cncOne(), roles: [{ objectNum: 99, hierUnitId: 9002 }] }, /role 99 is not one Oracle lists/], [{ ...cncOne(), roles: [{ objectNum: 1, hierUnitId: 9999 }] }, /unit 9999 is not one Oracle lists/], [{ ...cncOne(), roles: [{ objectNum: '1', hierUnitId: 9002 }] }, /unexpected shape/]])
    assert.throws(() => cncRoleAsRead(detail, roles, units), error => error.exitCode === 11 && text.test(error.message), String(text));
});

test('sts create checks the name, the scope and the IDs, posts the page\'s body once, and reads the new account', async t => {
  const s = await oracle(t);
  const args = ['sts', 'create', '--name', 'Synthetic_New', '--email', 'new@example.invalid', '--locations', '70002,70001', '--client-scope', 'local', '--redirect-url', 'https://example.invalid/cb'];
  const preview = await run(s, args);
  assert.equal(preview.code, 0, preview.stderr);
  const shown = data(preview);
  assert.equal(shown.sent, false); assert.ok(!('builtFrom' in shown)); assert.match(shown.note, /^Nothing was sent\. This is what --confirm would send, once\. Oracle would then mail/); // run for real since
  assert.deepEqual(shown.create, { username: 'Synthetic_New', email: 'new@example.invalid', locationScope: 'selected', count: 2, locations: [{ id: '70002', locationName: 'Synthetic Station', locRef: '102' }, { id: '70001', locationName: 'Synthetic Harbour', locRef: '101' }], clientScope: 'LOCAL', redirectURLs: ['https://example.invalid/cb'] });
  assert.deepEqual(shown.request.body, { isUserDisabled: false, userId: '', username: 'Synthetic_New', clientId: '', email: 'new@example.invalid', type: 'STS', clientScopes: [], isOrgAccessAllowed: false, creationStatus: true, isApiAccountDeleted: false, clientScope: 'LOCAL', locationIdList: ['70002', '70001'], orgLevelId: null, redirectURLs: ['https://example.invalid/cb'] });
  assert.deepEqual(s.posts(), []);
  const result = await run(s, [...args, '--confirm']);
  assert.equal(result.code, 0, result.stderr);
  const [post] = s.posts();
  assert.equal(post.route, 'apiaccounts'); assert.deepEqual(JSON.parse(post.body), shown.request.body);
  const out = data(result);
  assert.equal(out.asAsked, true, JSON.stringify(out.differences)); assert.equal(out.account.userId, id(3)); assert.equal(out.access.locationScope, 'selected');
  assert.equal(s.sent.at(-1).route, `apiaccounts/${id(3)}?type=STS`);
  assert.equal((await run(s, [...args, '--confirm'])).code, 6); assert.equal(s.posts().length, 1); // the name is taken now
  // All locations, the scope BOTH unless given.
  const all = data(await run(s, ['sts', 'create', '--name', 'Synthetic_All', '--email', 'all@example.invalid', '--all-locations']));
  assert.equal(all.request.body.isOrgAccessAllowed, true); assert.deepEqual(all.request.body.locationIdList, []); assert.equal(all.request.body.orgLevelId, ''); assert.equal(all.request.body.clientScope, 'BOTH');
});

test('sts update posts the whole account back with the changes, and only when something changes', async t => {
  const s = await oracle(t);
  const preview = data(await run(s, ['sts', 'update', 'Synthetic_Till', '--locations', '70003', '--client-scope', 'CLOUD']));
  assert.deepEqual(preview.changes, { access: { from: { locationScope: 'all' }, to: { locationScope: 'selected', count: 1, locations: [{ id: '70003', locationName: 'Synthetic Depot', locRef: '103' }] } }, clientScope: { from: 'BOTH', to: 'CLOUD' } });
  assert.deepEqual(preview.request.body, stsUpdateBody(stsAll(), { email: 'till@example.invalid', access: { mode: 'locations', locations: ['70003'] }, clientScope: 'CLOUD', redirectURLs: [] }));
  assert.equal(preview.request.url, `${s.url}${BASE}apiaccounts/${id(1)}`);
  const result = await run(s, ['sts', 'update', 'Synthetic_Till', '--locations', '70003', '--client-scope', 'CLOUD', '--confirm']);
  assert.equal(result.code, 0, result.stderr);
  const out = data(result);
  assert.equal(out.asAsked, true, JSON.stringify(out.differences)); assert.equal(out.access.locationScope, 'selected');
  // Back to every location, and the redirect addresses replaced and then cleared.
  const back = await run(s, ['sts', 'update', id(1), '--all-locations', '--redirect-url', 'https://example.invalid/one', '--confirm']);
  assert.equal(back.code, 0, back.stderr); assert.equal(data(back).asAsked, true, JSON.stringify(data(back).differences));
  assert.deepEqual(JSON.parse(s.posts().at(-1).body).locationIdList, []); assert.equal(JSON.parse(s.posts().at(-1).body).isOrgAccessAllowed, true);
  const cleared = data(await run(s, ['sts', 'update', 'Synthetic_Kiosk', '--clear-redirect-urls']));
  assert.deepEqual(cleared.changes, { redirectURLs: { from: ['https://example.invalid/back'], to: [] } });
  const same = await run(s, ['sts', 'update', 'Synthetic_Kiosk', '--email', 'kiosk@example.invalid', '--locations', '70001', '--confirm']);
  assert.equal(same.code, 0); assert.match(data(same).note, /already is as asked\. Nothing was sent/);
  assert.equal(s.posts().length, 2);
});

test('nothing is sent for an STS or CNC write that cannot be checked', async t => {
  const s = await oracle(t);
  s.sts.set(id(5), { ...stsAll(), userId: id(5), username: 'Synthetic_Odd', isOrgAccessAllowed: false });
  s.sts.set(id(6), { ...stsAll(), userId: id(6), username: 'Synthetic_Off', isUserDisabled: true });
  s.cnc.set(id(23), { ...cncOne(), userId: id(23), username: 'Synthetic_Two', roles: [cncOne().roles[0], { objectNum: 20, name: {}, hierUnitId: 9001 }] });
  const cases = [
    [['sts', 'update', 'Synthetic_Odd', '--email', 'a@example.invalid', '--confirm'], 11, /does not say with certainty whether the account may reach every location or selected ones/],
    [['sts', 'update', 'Synthetic_Off', '--email', 'a@example.invalid', '--confirm'], 6, /The account is disabled/],
    [['sts', 'update', 'Synthetic_Till', '--client-scope', 'SOME', '--confirm'], 6, /--client-scope takes one of the values Oracle lists: BOTH, LOCAL, CLOUD/],
    [['sts', 'update', 'Synthetic_Till', '--locations', '70099', '--confirm'], 6, /70099 is not a location/],
    [['sts', 'update', 'Synthetic_Till', '--all-locations', '--locations', '70001'], 6, /not both/],
    [['sts', 'update', 'Synthetic_Till', '--redirect-url', 'http://example.invalid'], 6, /is not a redirect address Oracle's page accepts/],
    [['sts', 'update', 'Synthetic_Till'], 6, /Give what to change/],
    [['sts', 'create', '--name', 'synthetic_till', '--email', 'a@example.invalid', '--all-locations', '--confirm'], 6, /An STS account named "Synthetic_Till" exists/],
    [['sts', 'create', '--name', 'Synthetic_New', '--email', 'a@example.invalid', '--confirm'], 6, /Give one of --all-locations and --locations/],
    [['sts', 'create', '--name', 'Synthetic_New', '--email', 'a@example.invalid', '--all-locations', '--locations', '70001'], 6, /Give one of --all-locations and --locations/],
    [['sts', 'create', '--name', 'S'.repeat(41), '--email', 'a@example.invalid', '--all-locations'], 6, /1 to 40 characters/],
    [['cc', 'update', 'Synthetic_Two', '--email', 'a@example.invalid', '--confirm'], 11, /holds 2 roles; Oracle's page sends exactly one back/],
    [['cc', 'send-details', 'Synthetic_Nobody', '--confirm'], 6, /No CNC account has the name/],
  ];
  for (const [args, code, message] of cases) {
    const result = await run(s, args);
    assert.equal(result.code, code, `${args.join(' ')}\n${result.stderr}`); assert.equal(result.stdout, '', args.join(' ')); assert.match(err(result), message, args.join(' '));
  }
  assert.deepEqual(s.posts(), []);
});

test('cc update changes the email address only, sending the role and unit back as read', async t => {
  const s = await oracle(t);
  const preview = data(await run(s, ['cc', 'update', 'synthetic_menus', '--email', 'new@example.invalid']));
  assert.deepEqual(preview.role, { objectNum: 1, role: 'Synthetic Reader', hierUnitId: 9002, hierType: 'Location', unit: 'Synthetic Harbour' });
  assert.deepEqual(preview.changes, { email: { from: 'menus@example.invalid', to: 'new@example.invalid' } });
  assert.deepEqual(preview.request.body, cncUpdateBody(cncOne(), { objectNum: 1, hierUnitId: 9002 }, 'new@example.invalid'));
  assert.deepEqual(s.posts(), []);
  const result = await run(s, ['cc', 'update', 'Synthetic_Menus', '--email', 'new@example.invalid', '--confirm']);
  assert.equal(result.code, 0, result.stderr);
  const [post] = s.posts();
  assert.equal(post.route, `cncapiaccounts/${id(21)}`); assert.deepEqual(JSON.parse(post.body), preview.request.body);
  const out = data(result);
  assert.equal(out.asAsked, true, JSON.stringify(out.differences)); assert.equal(out.account.email, 'new@example.invalid');
  assert.equal(s.sent.at(-1).route, `cncapiaccounts/${id(21)}`);
  const same = data(await run(s, ['cc', 'update', 'Synthetic_Menus', '--email', 'new@example.invalid', '--confirm']));
  assert.equal(same.sent, false); assert.equal(s.posts().length, 1);
});

test('send-details and reset-password post to the account\'s own family, once, with no body', async t => {
  const s = await oracle(t);
  for (const [word, family, account, userId, detail] of [['sts', 'apiaccounts', 'Synthetic_Till', id(1), `apiaccounts/${id(1)}?type=STS`], ['cc', 'cncapiaccounts', 'Synthetic_Menus', id(21), `cncapiaccounts/${id(21)}`]]) {
    const details = data(await run(s, [word, 'send-details', account]));
    assert.deepEqual(details.request, { method: 'POST', url: `${s.url}${BASE}${family}/sendApiDetails/${userId}`, body: null }); assert.equal(details.builtFrom, word === 'cc' ? 'page code' : undefined); assert.match(details.mail.holds, /Not seen for/);
    const reset = data(await run(s, [word, 'reset-password', account]));
    assert.deepEqual(reset.request, { method: 'POST', url: `${s.url}${BASE}${family}/clearPassword/${userId}`, body: null }); assert.equal(Object.keys(reset)[0], 'effect');
    assert.equal('builtFrom' in reset, word === 'cc');
    for (const verb of ['send-details', 'reset-password']) {
      const result = await run(s, [word, verb, account, '--confirm']);
      assert.equal(result.code, 0, result.stderr); assert.equal(s.sent.at(-1).route, detail);
    }
  }
  assert.deepEqual(s.posts().map(post => post.route), [`apiaccounts/sendApiDetails/${id(1)}`, `apiaccounts/clearPassword/${id(1)}`, `cncapiaccounts/sendApiDetails/${id(21)}`, `cncapiaccounts/clearPassword/${id(21)}`]);
  assert.ok(s.posts().every(post => post.body === ''));
});

test('a type answers a verb it does not have, or none, with the verbs it has', async t => {
  const s = await oracle(t);
  const none = await run(s, []);
  assert.equal(none.code, 6); assert.match(err(none), /Give a type after ra api-accounts: bi, sts or cc, or the verb types/);
  const bare = await run(s, ['list']);
  assert.match(err(bare), /"list" needs a type first: ra api-accounts bi list, ra api-accounts sts list, ra api-accounts cc list/);
  const upper = await run(s, ['CNC', 'list']);
  assert.match(err(upper), /The type is written cc, in lower case: ra api-accounts cc <verb>/);
  const typed = await run(s, ['cc']);
  assert.match(err(typed), /Give a verb after ra api-accounts cc: list, show, options/);
  const wrong = await run(s, ['sts', 'frob']);
  assert.match(err(wrong), /ra api-accounts sts has no verb "frob"; its verbs are list, show, options/); assert.match(err(wrong), /ra api-accounts sts --help/);
  const other = await run(s, ['nope']);
  assert.match(err(other), /"nope" is not a type of API account: give bi, sts or cc/);
  // A verb keeps refusing words it does not take, before anything is sent.
  const extra = await run(s, ['sts', 'list', 'extra']);
  assert.equal(extra.code, 6); assert.match(extra.stderr, /Invalid command or arguments/);
  assert.deepEqual(s.sent, []);
});

test('cc create posts the page\'s body with one role at one unit, and cc update writes a new role or unit the same way', async t => {
  const s = await oracle(t);
  const args = ['cc', 'create', '--name', 'Synthetic_Config', '--email', 'config@example.invalid', '--role', '20', '--unit', '9101'];
  const preview = data(await run(s, args));
  assert.equal(preview.builtFrom, 'page code'); assert.deepEqual(preview.create.role, { objectNum: 20, role: 'Synthetic Editor', hierUnitId: 9101, hierType: 'RVC', unit: 'Synthetic Bar' });
  assert.deepEqual(preview.request.body, { isUserDisabled: false, userId: '', username: 'Synthetic_Config', clientId: '', email: 'config@example.invalid', type: 'CNC', clientScopes: [], isOrgAccessAllowed: true, creationStatus: true, isApiAccountDeleted: false,
    clientScope: 'BOTH', locationIdList: [], orgLevelId: '', hierType: '', roleId: '', simphonyRole: 20, redirectURLs: [], roles: [{ objectNum: 20, hierUnitId: 9101 }] });
  assert.deepEqual(s.posts(), []);
  const created = await run(s, [...args, '--confirm']);
  assert.equal(created.code, 0, created.stderr);
  assert.equal(s.posts()[0].route, 'cncapiaccounts'); assert.equal(data(created).asAsked, true, JSON.stringify(data(created).differences)); assert.equal(data(created).account.userId, id(22));
  const role = data(await run(s, ['cc', 'update', 'Synthetic_Menus', '--role', '20']));
  assert.equal(role.builtFrom, 'page code'); assert.match(role.note, /A new role, unit or redirect address is built from Oracle's page code/);
  assert.deepEqual(role.changes, { role: { from: { objectNum: 1, role: 'Synthetic Reader', hierUnitId: 9002, hierType: 'Location', unit: 'Synthetic Harbour' }, to: { objectNum: 20, role: 'Synthetic Editor', hierUnitId: 9002, hierType: 'Location', unit: 'Synthetic Harbour' } } });
  assert.deepEqual(role.request.body.roles, [{ objectNum: 20, hierUnitId: 9002 }]); assert.equal(role.request.body.simphonyRole, 20);
  const unit = await run(s, ['cc', 'update', 'Synthetic_Menus', '--unit', '9000', '--confirm']);
  assert.equal(unit.code, 0, unit.stderr); assert.equal(data(unit).asAsked, true); assert.deepEqual(JSON.parse(s.posts().at(-1).body).roles, [{ objectNum: 1, hierUnitId: 9000 }]);
  for (const [bad, text] of [[['cc', 'update', 'Synthetic_Menus', '--role', '99'], /99 is not a role Oracle lists/], [['cc', 'update', 'Synthetic_Menus', '--unit', 'x'], /--unit takes one number/], [['cc', 'create', '--name', 'Synthetic_X', '--email', 'x@example.invalid', '--role', '20'], /create needs --name, --email, --role and --unit/],
    [['cc', 'create', '--name', 'synthetic_menus', '--email', 'x@example.invalid', '--role', '20', '--unit', '9002', '--confirm'], /A CNC account named "Synthetic_Menus" exists/]]) {
    const result = await run(s, bad);
    assert.equal(result.code, 6, bad.join(' ')); assert.match(err(result), text);
  }
  assert.equal(s.posts().length, 2);
});

test('disable, enable and delete post the whole account with the status, lead with the consequence, and need the name twice', async t => {
  const s = await oracle(t);
  const preview = data(await run(s, ['sts', 'disable', id(1)]));
  assert.equal(Object.keys(preview)[0], 'effect'); assert.match(preview.effect[0], /The account is disabled/); assert.match(preview.effect[1], /Assume the integration stops/);
  assert.equal(preview.confirmName, 'Synthetic_Till'); assert.match(preview.note, /To send it: add --confirm --confirm-name Synthetic_Till/);
  assert.deepEqual(preview.request.body, { ...stsUpdateBody(stsAll(), { email: 'till@example.invalid', access: { mode: 'all' }, clientScope: 'BOTH', redirectURLs: [] }), isUserDisabled: true });
  // Without the second name, or with another spelling of it, nothing is sent.
  for (const [args, text] of [[['sts', 'disable', 'Synthetic_Till', '--confirm'], /needs --confirm-name/], [['sts', 'disable', 'Synthetic_Till', '--confirm', '--confirm-name', 'synthetic_till'], /is not the account's name as Oracle gives it, "Synthetic_Till"/],
    [['sts', 'disable', 'Synthetic_Till', '--confirm', '--confirm-name', 'Synthetic_Kiosk'], /is not the account's name/], [['sts', 'delete', 'Synthetic_Till', '--confirm', '--confirm-name', 'Synthetic_Till'], /only a disabled account can be deleted/]]) {
    const result = await run(s, args);
    assert.equal(result.code, 6, args.join(' ')); assert.match(err(result), text, args.join(' '));
  }
  assert.deepEqual(s.posts(), []);
  const off = await run(s, ['sts', 'disable', 'Synthetic_Till', '--confirm', '--confirm-name', 'Synthetic_Till']);
  assert.equal(off.code, 0, off.stderr); assert.equal(data(off).asAsked, true); assert.deepEqual([...data(off).changed].sort(), ['isUserDisabled', 'status']);
  assert.equal(s.posts()[0].route, `apiaccounts/${id(1)}`);
  const again = data(await run(s, ['sts', 'disable', 'Synthetic_Till', '--confirm', '--confirm-name', 'Synthetic_Till']));
  assert.equal(again.sent, false); assert.match(again.note, /already is inactive/);
  const del = data(await run(s, ['sts', 'delete', 'Synthetic_Till']));
  assert.match(del.effect[0], /no way to bring a deleted account back/); assert.equal(del.request.body.isApiAccountDeleted, true); assert.equal(del.request.body.isUserDisabled, true);
  const gone = await run(s, ['sts', 'delete', 'Synthetic_Till', '--confirm', '--confirm-name', 'Synthetic_Till']);
  assert.equal(gone.code, 0, gone.stderr); assert.equal(data(gone).gone, true); assert.equal(data(gone).answerNamesAccount, true);
  assert.equal(s.sent.at(-1).route, 'apiaccounts?type=STS');
  // A CC account: the role goes back as read; enable undoes disable.
  const ccOff = await run(s, ['cc', 'disable', 'Synthetic_Menus', '--confirm', '--confirm-name', 'Synthetic_Menus']);
  assert.equal(ccOff.code, 0, ccOff.stderr); assert.deepEqual(JSON.parse(s.posts().at(-1).body), { ...cncUpdateBody(cncOne(), { objectNum: 1, hierUnitId: 9002 }, 'menus@example.invalid'), isUserDisabled: true });
  const ccOn = await run(s, ['cc', 'enable', 'Synthetic_Menus', '--confirm', '--confirm-name', 'Synthetic_Menus']);
  assert.equal(ccOn.code, 0, ccOn.stderr); assert.equal(data(ccOn).account.status, 'active');
  assert.equal(s.posts().length, 4);
});

test('a company whose login may not see a type gets a plain refusal, not Oracle\'s raw 403', async t => {
  const s = await oracle(t, { 'GET cncapiaccounts/getAvailableFeatures': send => send('{"status":403,"code":"FORBIDDEN"}', 403) });
  const result = await run(s, ['cc', 'list']);
  assert.equal(result.code, 6); assert.equal(result.stdout, '');
  assert.match(err(result), /Oracle refused this login CNC accounts \(Configuration and Content API\) for this company: it answered HTTP 403 when asked whether the company has them\. Either the company has no such accounts, or the login's role may not administer them\. Nothing else was read/);
  assert.deepEqual(s.sent.map(entry => entry.route), ['cncapiaccounts/getAvailableFeatures']);
  // Another refusal is still printed unchanged.
  const other = await oracle(t, { 'GET apiaccounts/getAvailableFeatures': send => send('{"status":500,"code":"SYNTHETIC"}', 500) });
  const raw = await run(other, ['sts', 'list']);
  assert.equal(raw.code, 11); assert.equal(raw.stdout, '{"status":500,"code":"SYNTHETIC"}'); assert.match(raw.stderr, /did not deliver the STS features; its answer is printed unchanged/);
});

test('types shows the version Oracle reports for itself, as Oracle sends it, and nothing when it sends none', async t => {
  const version = 'EBO 20.4.1.0.00007.20260902064312';
  const flag = { apiaccounts: 'simphonyEnabled', biapiaccounts: 'biApiEnabled', cncapiaccounts: 'cncapiEnabled' };
  const s = await oracle(t, Object.fromEntries(Object.entries(flag).map(([family, on]) => [`GET ${family}/getAvailableFeatures`, send => send(flags(on), 200, 'application/json', { 'x-server-version': version })])));
  const out = data(await run(s, ['types']));
  assert.equal(out.serverVersion, version); assert.deepEqual(Object.keys(out).slice(0, 3), ['company', 'serverVersion', 'count']);
  const none = await oracle(t);
  assert.ok(!('serverVersion' in data(await run(none, ['types']))));
});

test('cc create and update carry redirect addresses as the page code writes them', async t => {
  const s = await oracle(t);
  const create = data(await run(s, ['cc', 'create', '--name', 'Synthetic_Config', '--email', 'config@example.invalid', '--role', '20', '--unit', '9002', '--redirect-url', 'https://example.invalid/cb']));
  assert.deepEqual(create.request.body.redirectURLs, ['https://example.invalid/cb']); assert.equal(Object.keys(create.request.body).length, 18);
  const update = await run(s, ['cc', 'update', 'Synthetic_Menus', '--redirect-url', 'https://example.invalid/cb', '--confirm']);
  assert.equal(update.code, 0, update.stderr);
  assert.equal(data(update).builtFrom, 'page code'); assert.deepEqual(data(update).changes, { redirectURLs: { from: [], to: ['https://example.invalid/cb'] } }); assert.equal(data(update).asAsked, true);
  assert.deepEqual(JSON.parse(s.posts().at(-1).body), cncUpdateBody(cncOne(), { objectNum: 1, hierUnitId: 9002 }, 'menus@example.invalid', ['https://example.invalid/cb']));
});
