import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setup, tokens } from './helpers.mjs';
import { guideFile } from '../dist/docs.js';
import { TYPES, accountStatus, accountType, biAccess, cncAccess, dataAccess, findAccount, readAccount, readAccounts, readClientScope, readConnection, readFeatures, readPermissions, readPlaces, readRoles, readUnits, stsAccess } from '../dist/api-accounts.js';

const BASE = '/test-enterprise/enterprise/v1/';
const [STS, BI, CNC] = TYPES;
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const flags = on => ({ simphonyEnabled: false, biApiEnabled: false, cncapiEnabled: false, ctapiEnabled: false, ...(on ? { [on]: true } : {}) });

// Invented accounts in the forms Oracle sends: a list row holds less than the account itself.
const stsRows = [
  { userId: id(1), username: 'Synthetic_Till', clientId: 'c3ludGhldGljLWNsaWVudC0x', clientScope: 'BOTH', isUserDisabled: false, lastSignIn: '2026-01-31T08:30:22', type: 'STS', activeTokens: 3, creationStatus: true, authZRole: 0 },
  { userId: id(2), username: 'Synthetic_Kiosk', clientId: 'c3ludGhldGljLWNsaWVudC0y', clientScope: 'CLOUD', isUserDisabled: true, type: 'STS', activeTokens: 0, creationStatus: true, authZRole: 0 },
  { userId: id(3), username: 'Synthetic_Broken', clientId: 'c3ludGhldGljLWNsaWVudC0z', clientScope: 'BOTH', isUserDisabled: false, type: 'STS', activeTokens: 0, creationStatus: false, authZRole: 0 },
];
const biRows = [
  { userId: id(11), username: 'Synthetic_Warehouse', clientId: 'c3ludGhldGljLWNsaWVudC0xMQ==', isUserDisabled: false, lastSignIn: '2026-01-30T23:59:59', type: 'BI', isOrgAccessAllowed: false, locationIdList: [7001], clientScopes: ['7002', '7009', '7010'], activeTokens: 12, orgLevelId: 7001, creationStatus: true, authZRole: 0 },
  { userId: id(12), username: 'Synthetic_Ledger', clientId: 'c3ludGhldGljLWNsaWVudC0xMg==', isUserDisabled: false, type: 'BI', isOrgAccessAllowed: false, locationIdList: [70001], clientScopes: ['7009'], activeTokens: 0, orgLevelId: 70001, creationStatus: true, authZRole: 0 },
];
const cncRows = [
  { userId: id(21), username: 'Synthetic_Menus', clientName: 'SYN_Synthetic_Menus', clientId: 'c3ludGhldGljLWNsaWVudC0yMQ==', isUserDisabled: false, isClientDisabled: false, lastSignIn: '2026-01-29T10:00:00', type: 'CNC', activeTokens: 1, creationStatus: true, authZRole: 0, roles: [{ objectNum: 20, name: {}, hierUnitId: 9002 }] },
];
const common = row => ({ ...Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'lastSignIn')), email: `${row.username.toLowerCase()}@example.invalid`, clientName: `SYN_${row.username}`, orgShortName: 'SYN', authenticationServer: 'https://auth.example.invalid', redirectURLs: [] });
const details = {
  [id(1)]: { ...common(stsRows[0]), isOrgAccessAllowed: false, locationIdList: [70001, 70099] },
  [id(2)]: { ...common(stsRows[1]), isOrgAccessAllowed: true },
  [id(11)]: { ...common(biRows[0]), locationIdList: undefined, locationRefList: ['NORTH'], applicationServer: 'https://bi.example.invalid', islocationLevel: true },
  [id(12)]: { ...common(biRows[1]), orgLevelId: undefined, locationRefList: ['101'], applicationServer: 'https://bi.example.invalid', islocationLevel: false, redirectURLs: ['https://example.invalid/callback'] },
  [id(21)]: { ...common(cncRows[0]), applicationServer: 'https://config.example.invalid' },
};
const place = (n, name, ref, parent) => ({ id: String(n), locationName: name, parentId: parent, parentLabel: parent && 'Synthetic North', locRef: ref, type: 0, numTotalLocations: 1, selectedLocations: 0, selectedState: [] });
const stsPlaces = [place(70001, 'Synthetic Harbour', '101', '7001'), place(70002, 'Synthetic Station', 'ST-2', '7001')];
const biPlaces = [{ id: '7001', locationName: 'Synthetic North', locRef: 'NORTH', type: 1, numTotalLocations: 2, selectedLocations: 0, selectedState: [] }, ...stsPlaces, { id: '70003', locationName: 'Synthetic Depot', locRef: '103', type: 0, numTotalLocations: 1, selectedLocations: 0, selectedState: [] }];
const stsScope = { string: ['BOTH', 'LOCAL', 'CLOUD'] };
const biScope = { items: [
  { title: 'biapi.totalsAndDefinitions', attr: { id: '7000' }, children: [{ title: 'biapi.salesAndOperations', attr: { id: '7002' } }, { title: 'biapi.fiscal', attr: { id: '7007' } }] },
  { title: 'biapi.definitionsOnly', attr: { id: '7001' }, children: [{ title: 'biapi.pointOfSaleDefinitions', attr: { id: '7009' } }, { title: 'biapi.personalIdentifiableInformation', attr: { id: '7010' } }] }] };
const connection = { authenticationServer: 'https://auth.example.invalid', enterpriseShortName: 'SYN', applicationServer: '' };
const cncRoles = [{ objectNum: 10, name: { 'en-US': 'Synthetic Reader', defaultLang: '' } }, { objectNum: 20, name: { 'en-US': '', defaultLang: 'Synthetic Editor' } }];
const name = text => ({ 'en-US': text, defaultLang: '' });
const rvc = (n, parent) => ({ name: name('Synthetic Bar'), hierType: 'RVC', hierUnitId: n, hierUnitObjNum: 1, parentHierUnitId: parent });
const harbour = { name: name('Synthetic Harbour'), hierType: 'Location', hierUnitId: 9002, hierUnitObjNum: 101, nodes: [rvc(9101, 9002)] };
const cncTree = { items: [{ name: name('Synthetic Enterprise'), hierType: 'Enterprise', hierUnitId: 9000, hierUnitObjNum: 1, parentHierUnitId: 0, nodes: [
  { ...harbour, parentHierUnitId: 9000 },
  { name: name('Synthetic North'), hierType: 'Zone', hierUnitId: 9001, hierUnitObjNum: 5, parentHierUnitId: 9000, nodes: [{ ...harbour, parentHierUnitId: 9001 }] }] }], limit: 100, count: 1, hasMore: false, offset: 0, totalResults: 1 };

// Serves the three account families. Only the read routes exist: anything else, anything
// but GET, and the two action routes fail the test.
async function server(t, overrides = {}) {
  const sent = [];
  const s = await setup(t, async (req, res) => {
    assert.equal(req.method, 'GET'); assert.equal(req.headers.authorization, 'Bearer synthetic-id'); assert.equal(req.headers.cookie, undefined);
    assert.ok(req.url.startsWith(BASE)); assert.doesNotMatch(req.url, /sendApiDetails|retry/i);
    const route = req.url.slice(BASE.length);
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(typeof value === 'string' ? value : JSON.stringify(value)); };
    sent.push(route);
    if (overrides[route]) return overrides[route](send);
    const routes = {
      'apiaccounts/getAvailableFeatures': flags('simphonyEnabled'), 'biapiaccounts/getAvailableFeatures': flags('biApiEnabled'), 'cncapiaccounts/getAvailableFeatures': flags('cncapiEnabled'),
      'apiaccounts?type=STS': stsRows, 'biapiaccounts?type=BI': biRows, cncapiaccounts: cncRows,
      'apiaccounts/getConnectionValues': connection, 'biapiaccounts/getConnectionValues': { ...connection, applicationServer: 'https://bi.example.invalid' }, 'cncapiaccounts/getConnectionValues': { ...connection, applicationServer: 'https://config.example.invalid' },
      'apiaccounts/clientScope?type=STS': stsScope, 'biapiaccounts/clientScope?type=BI': biScope,
      'apiaccounts/getAllLocationsAndHierarchies?type=locations': stsPlaces, 'biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy': biPlaces,
      'cncapiaccounts/getCnCRoles': cncRoles, 'cncapiaccounts/getAllLocationsAndHierarchies': cncTree,
    };
    if (route in routes) return send(routes[route]);
    const one = /^(apiaccounts\/([0-9a-f-]+)\?type=STS|biapiaccounts\/([0-9a-f-]+)\?type=BI|cncapiaccounts\/([0-9a-f-]+))$/.exec(route);
    if (one && details[one[2] ?? one[3] ?? one[4]]) return send(details[one[2] ?? one[3] ?? one[4]]);
    send({ status: 400, code: 'VALIDATION_ERRORS' }, 400);
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return { ...s, sent };
}
const data = result => JSON.parse(result.stdout).data;
const COMPANY = 'test-enterprise@127.0.0.1';

test('the three types, their families and flags, and how --type is read', () => {
  assert.deepEqual(TYPES.map(type => [type.type, type.family, type.flag, type.list, type.detail('x')]), [
    ['STS', 'apiaccounts', 'simphonyEnabled', 'apiaccounts?type=STS', 'apiaccounts/x?type=STS'],
    ['BI', 'biapiaccounts', 'biApiEnabled', 'biapiaccounts?type=BI', 'biapiaccounts/x?type=BI'],
    ['CNC', 'cncapiaccounts', 'cncapiEnabled', 'cncapiaccounts', 'cncapiaccounts/x']]);
  assert.equal(accountType(' bi '), BI); assert.equal(accountType('CNC'), CNC); assert.equal(accountType(undefined, false), undefined);
  for (const bad of [undefined, '', 'CT', 'STS,BI', 'all']) assert.throws(() => accountType(bad), { exitCode: 6 }, String(bad));
  assert.deepEqual(readFeatures(flags('biApiEnabled'), BI), { enabled: true, unknown: [] });
  assert.deepEqual(readFeatures(flags('biApiEnabled'), STS), { enabled: false, unknown: [] });
  assert.deepEqual(readFeatures({ ...flags('simphonyEnabled'), ctapiEnabled: true, other: 'x' }, STS), { enabled: true, unknown: ['ctapiEnabled'] });
  for (const bad of [null, [], {}, { simphonyEnabled: 'true' }]) assert.throws(() => readFeatures(bad, STS), { exitCode: 11 });
});

test('an account passes on only the known fields, and the status is worked out as the portal does', () => {
  assert.equal(accountStatus({ creationStatus: true, isUserDisabled: false }), 'active'); assert.equal(accountStatus({ creationStatus: true, isUserDisabled: true }), 'inactive');
  assert.equal(accountStatus({ creationStatus: false, isUserDisabled: true }), 'failed'); assert.equal(accountStatus({}), 'failed');
  const extra = { ...stsRows[0], password: 'SYNTHETIC-PRIVATE', clientSecret: 'SYNTHETIC-PRIVATE', accessToken: { value: 'SYNTHETIC-PRIVATE' }, activeTokens: '3', nested: { a: 1 } };
  assert.deepEqual(readAccounts([extra], STS), [{ userId: id(1), username: 'Synthetic_Till', type: 'STS', status: 'active', isUserDisabled: false, creationStatus: true, lastSignIn: '2026-01-31T08:30:22', clientId: 'c3ludGhldGljLWNsaWVudC0x', clientScope: 'BOTH' }]);
  assert.deepEqual(readAccounts(biRows, BI)[0], { userId: id(11), username: 'Synthetic_Warehouse', type: 'BI', status: 'active', isUserDisabled: false, creationStatus: true, activeTokens: 12, lastSignIn: '2026-01-30T23:59:59', clientId: 'c3ludGhldGljLWNsaWVudC0xMQ==',
    clientScopes: ['7002', '7009', '7010'], orgLevelId: 7001, locationIdList: [7001] });
  assert.ok(!('roles' in readAccounts(cncRows, CNC)[0])); assert.equal(readAccounts(cncRows, CNC)[0].isClientDisabled, false);
  assert.deepEqual(readAccounts([], CNC), []);
  for (const bad of [null, {}, { items: [] }, [null], [{ ...stsRows[0], userId: 7 }], [{ ...stsRows[0], userId: '../x' }], [{ ...stsRows[0], username: undefined }], [{ ...stsRows[0], type: 'BI' }]]) assert.throws(() => readAccounts(bad, STS), { exitCode: 11 });
  const detail = readAccount({ ...details[id(21)], secret: 'SYNTHETIC-PRIVATE', roles: [{ objectNum: 20, name: { 'en-US': 'x' }, hierUnitId: 9002, other: 1 }, { objectNum: 'x' }] }, CNC, id(21));
  assert.deepEqual(detail.roles, [{ objectNum: 20, hierUnitId: 9002 }]); assert.equal(detail.email, 'synthetic_menus@example.invalid'); assert.doesNotMatch(JSON.stringify(detail), /SYNTHETIC-PRIVATE|authZRole/);
  assert.throws(() => readAccount(details[id(21)], CNC, id(22)), { exitCode: 11 }); // Oracle answered another account
  assert.throws(() => readAccount(details[id(21)], BI, id(21)), { exitCode: 11 });
});

test('an account is found by its user ID or its whole name, and nothing else', () => {
  const accounts = readAccounts([...stsRows, { ...stsRows[0], userId: id(4), username: 'SYNTHETIC_KIOSK' }, { ...stsRows[0], userId: id(5), username: 'Synthetic_Twin' }, { ...stsRows[0], userId: id(6), username: 'synthetic_twin' }, { ...stsRows[0], userId: id(7), username: 'SYNTHETIC_TWIN' }], STS);
  assert.equal(findAccount(accounts, id(3).toUpperCase(), STS).username, 'Synthetic_Broken');
  assert.equal(findAccount(accounts, 'synthetic_till', STS).userId, id(1));
  assert.equal(findAccount(accounts, 'Synthetic_Kiosk', STS).userId, id(2)); assert.equal(findAccount(accounts, 'SYNTHETIC_KIOSK', STS).userId, id(4)); // the exact spelling wins
  assert.throws(() => findAccount(accounts, 'synthetic_kiosk', STS), error => error.exitCode === 6 && /2 STS accounts are named/.test(error.message) && error.hint.includes(`${id(2)}, ${id(4)}`));
  assert.throws(() => findAccount(accounts, 'Synthetic_TWIN', STS), error => error.exitCode === 6 && /3 STS accounts are named/.test(error.message));
  assert.throws(() => findAccount(accounts, 'till', STS), error => error.exitCode === 6 && /No STS account has the name or userId "till"; nothing more was read/.test(error.message) && /1 of the 7 STS accounts have it in their name: Synthetic_Till\. Give the whole name\. An account belongs to one type; the others are BI and CNC\./.test(error.hint));
  assert.throws(() => findAccount(accounts, 'synthetic', STS), error => /7 of the 7 STS accounts have it in their name, among them: /.test(error.hint) && error.hint.split(', ').length === 6);
  assert.throws(() => findAccount(accounts, 'nobody', STS), error => /Oracle lists 7 STS accounts: ra api-accounts list --type STS\./.test(error.hint));
});

test('Oracle\'s lists of choices are read strictly', () => {
  assert.deepEqual(readClientScope(stsScope), ['BOTH', 'LOCAL', 'CLOUD']);
  for (const bad of [null, [], {}, { string: 'BOTH' }, { string: [1] }]) assert.throws(() => readClientScope(bad), { exitCode: 11 });
  const permissions = readPermissions(biScope);
  assert.deepEqual(permissions.groups, [{ id: '7000', title: 'biapi.totalsAndDefinitions' }, { id: '7001', title: 'biapi.definitionsOnly' }]);
  assert.deepEqual(permissions.items[3], { id: '7010', title: 'biapi.personalIdentifiableInformation', group: 'biapi.definitionsOnly' }); assert.equal(permissions.items.length, 4);
  for (const bad of [null, {}, { items: [{}] }, { items: [{ title: 'a', attr: { id: 1 }, children: [] }] }, { items: [{ title: 'a', attr: { id: '1' } }] }, { items: [{ title: 'a', attr: { id: '1' }, children: [{ title: 'b' }] }] }]) assert.throws(() => readPermissions(bad), { exitCode: 11 });
  assert.equal(dataAccess(['7002', '7009', '7010'], permissions), 'totalsAndDefinitions'); assert.equal(dataAccess(['7009'], permissions), 'definitionsOnly'); assert.equal(dataAccess([], permissions), null); assert.equal(dataAccess(['9999'], permissions), null);
  assert.deepEqual(readConnection({ ...connection, other: 'SYNTHETIC-PRIVATE', applicationServer: null }), { enterpriseShortName: 'SYN', authenticationServer: 'https://auth.example.invalid' });
  assert.throws(() => readConnection([]), { exitCode: 11 });
  const places = readPlaces(biPlaces);
  assert.deepEqual(places.levels, [{ id: '7001', locationName: 'Synthetic North', locRef: 'NORTH', numTotalLocations: 2 }]);
  assert.deepEqual(places.locations[0], { id: '70001', locationName: 'Synthetic Harbour', locRef: '101', parentId: '7001', parentLabel: 'Synthetic North' }); assert.equal(places.locations.length, 3);
  assert.deepEqual(readPlaces([{ id: 5, locationName: 'Synthetic', type: 0 }]).locations, [{ id: '5', locationName: 'Synthetic', locRef: '' }]);
  for (const bad of [null, {}, [{}], [{ id: '1', locationName: 'a' }], [{ id: '1', type: 0 }]]) assert.throws(() => readPlaces(bad), { exitCode: 11 });
  assert.deepEqual(readRoles(cncRoles), [{ objectNum: 10, name: 'Synthetic Reader' }, { objectNum: 20, name: 'Synthetic Editor' }]);
  for (const bad of [null, {}, [{}], [{ objectNum: '1' }]]) assert.throws(() => readRoles(bad), { exitCode: 11 });
  // A location that sits under the enterprise and under a zone is one unit with two parents.
  assert.deepEqual(readUnits(cncTree), [{ hierUnitId: 9000, hierType: 'Enterprise', name: 'Synthetic Enterprise', hierUnitObjNum: 1, parentHierUnitIds: [] }, { hierUnitId: 9002, hierType: 'Location', name: 'Synthetic Harbour', hierUnitObjNum: 101, parentHierUnitIds: [9000, 9001] },
    { hierUnitId: 9101, hierType: 'RVC', name: 'Synthetic Bar', hierUnitObjNum: 1, parentHierUnitIds: [9002] }, { hierUnitId: 9001, hierType: 'Zone', name: 'Synthetic North', hierUnitObjNum: 5, parentHierUnitIds: [9000] }]);
  for (const bad of [null, [], {}, { items: [{}] }, { items: [{ hierUnitId: 1, hierType: 'Zone', nodes: {} }] }, { items: [{ hierUnitId: 1, hierType: 'Zone', nodes: [{ hierUnitId: 'x' }] }] }]) assert.throws(() => readUnits(bad), { exitCode: 11 });
});

test('what an account may reach is said with the names of Oracle\'s lists', () => {
  const places = readPlaces(biPlaces), permissions = readPermissions(biScope);
  assert.deepEqual(stsAccess(readAccount(details[id(2)], STS, id(2))), { locationScope: 'all' });
  assert.deepEqual(stsAccess(readAccount(details[id(1)], STS, id(1)), readPlaces(stsPlaces)), { locationScope: 'selected', locations: [{ id: '70001', locationName: 'Synthetic Harbour', locRef: '101', parentId: '7001', parentLabel: 'Synthetic North' }, { id: '70099', listed: false }] });
  const level = biAccess(readAccount(details[id(11)], BI, id(11)), places, permissions);
  assert.deepEqual(level, { locationScope: 'level', level: { id: '7001', locationName: 'Synthetic North', locRef: 'NORTH', numTotalLocations: 2 }, dataAccess: 'totalsAndDefinitions',
    permissions: [{ id: '7002', title: 'biapi.salesAndOperations', group: 'biapi.totalsAndDefinitions' }, { id: '7009', title: 'biapi.pointOfSaleDefinitions', group: 'biapi.definitionsOnly' }, { id: '7010', title: 'biapi.personalIdentifiableInformation', group: 'biapi.definitionsOnly' }] });
  const some = biAccess(readAccount({ ...details[id(12)], clientScopes: ['7009', '7999'] }, BI, id(12)), places, permissions);
  assert.equal(some.locationScope, 'locations'); assert.equal(some.locations[0].locRef, '101'); assert.equal(some.dataAccess, 'definitionsOnly'); assert.deepEqual(some.permissions[1], { id: '7999', listed: false });
  assert.deepEqual(cncAccess(readAccount(details[id(21)], CNC, id(21)), readRoles(cncRoles), readUnits(cncTree)), { roles: [{ objectNum: 20, role: 'Synthetic Editor', hierUnitId: 9002, hierType: 'Location', unit: 'Synthetic Harbour' }] });
  assert.deepEqual(cncAccess(readAccount(details[id(21)], CNC, id(21)), [], []), { roles: [{ objectNum: 20, role: null, hierUnitId: 9002, hierType: null, unit: null }] });
});

test('types asks each family, and a family that refuses is shown as not offered', async t => {
  const s = await server(t, { 'cncapiaccounts/getAvailableFeatures': send => send('{"status":403,"code":"FORBIDDEN"}', 403), 'biapiaccounts/getAvailableFeatures': send => send({ ...flags(), ctapiEnabled: true }) });
  const result = await s.run(['api-accounts', 'types']);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(data(result), { company: COMPANY, count: 3, types: [
    { type: 'STS', api: 'Simphony Transaction Services', flag: 'simphonyEnabled', enabled: true }, { type: 'BI', api: 'Business Intelligence API', flag: 'biApiEnabled', enabled: false },
    { type: 'CNC', api: 'Configuration and Content API', flag: 'cncapiEnabled', enabled: false, http: 403 }],
  notes: ['Oracle answered HTTP 403 when asked whether the company has CNC accounts; the type is shown as not offered. The login may lack the right to see it.', 'Oracle reports ctapiEnabled as true. This version knows no account type for it.'] });
  assert.doesNotMatch(result.stdout, /FORBIDDEN/); // the refused answer is not mixed into the output
  assert.ok(result.stdout.split('\n').includes('      { "type": "STS", "api": "Simphony Transaction Services", "flag": "simphonyEnabled", "enabled": true },'));
  assert.match(result.stderr, /\[ra api-accounts types STS features\] HTTP 200\n\[ra api-accounts types BI features\] HTTP 200\n\[ra api-accounts types CNC features\] HTTP 403\n$/);
  assert.deepEqual(s.sent.splice(0), ['apiaccounts/getAvailableFeatures', 'biapiaccounts/getAvailableFeatures', 'cncapiaccounts/getAvailableFeatures']);
  const dry = data(await s.run(['api-accounts', 'types', '--dry-run']));
  assert.equal(dry.networkSent, false); assert.deepEqual(dry.requests.map(request => `${request.method} ${request.url}`), TYPES.map(type => `GET ${s.url}${BASE}${type.family}/getAvailableFeatures`));
  assert.equal(s.sent.length, 0);
});

test('a login Oracle no longer accepts, or an answer that cannot be read, stops types', async t => {
  let answer = send => send({ code: 'AUTHENTICATION_INVALID' }, 401);
  const s = await server(t, { 'apiaccounts/getAvailableFeatures': send => answer(send) });
  const refused = await s.run(['api-accounts', 'types']);
  assert.equal(refused.code, 9); assert.equal(refused.stdout, ''); assert.match(refused.stderr, /no longer accepts the saved login.*ra auth login/); assert.equal(s.sent.length, 1);
  answer = send => send({ simphonyEnabled: 'SYNTHETIC-PRIVATE' });
  const odd = await s.run(['api-accounts', 'list']);
  assert.equal(odd.code, 11); assert.equal(odd.stdout, ''); assert.match(odd.stderr, /unexpected shape; contents withheld/); assert.doesNotMatch(odd.stderr, /SYNTHETIC-PRIVATE/);
});

test('list reads one type after asking whether the company has it', async t => {
  const s = await server(t, { 'biapiaccounts/getAvailableFeatures': send => send(flags()) });
  const sts = await s.run(['api-accounts', 'list', '--type', 'sts']);
  assert.equal(sts.code, 0, sts.stderr);
  assert.deepEqual(Object.keys(data(sts)), ['company', 'type', 'count', 'accounts']); assert.equal(data(sts).type, 'STS'); assert.equal(data(sts).count, 3);
  assert.deepEqual(data(sts).accounts.map(account => [account.username, account.status]), [['Synthetic_Till', 'active'], ['Synthetic_Kiosk', 'inactive'], ['Synthetic_Broken', 'failed']]);
  assert.ok(sts.stdout.split('\n').includes(`      { "userId": "${id(2)}", "username": "Synthetic_Kiosk", "type": "STS", "status": "inactive", "isUserDisabled": true, "creationStatus": true, "activeTokens": 0, "clientId": "c3ludGhldGljLWNsaWVudC0y", "clientScope": "CLOUD" },`));
  assert.doesNotMatch(sts.stdout, /authZRole/);
  assert.match(sts.stderr, /\[ra api-accounts list features\] HTTP 200\n\[ra api-accounts list\] HTTP 200\n$/);
  assert.deepEqual(s.sent.splice(0), ['apiaccounts/getAvailableFeatures', 'apiaccounts?type=STS']);
  // A type the company does not have is refused before its list is asked for.
  const bi = await s.run(['api-accounts', 'list', '--type', 'BI', '--quiet']);
  assert.equal(bi.code, 6); assert.equal(bi.stdout, ''); assert.match(bi.stderr, /^\{"ok":false.*Oracle does not offer BI accounts \(Business Intelligence API\) for this company: biApiEnabled is false; nothing else was read.*ra api-accounts types/);
  assert.deepEqual(s.sent.splice(0), ['biapiaccounts/getAvailableFeatures']);
  for (const bad of [['--type', 'CT'], ['--type', ''], ['--timeout', '0'], ['extra']]) { const result = await s.run(['api-accounts', 'list', ...bad]); assert.equal(result.code, 6, bad.join(' ')); assert.equal(result.stdout, ''); }
  const dry = data(await s.run(['api-accounts', 'list', '--type', 'CNC', '--dry-run']));
  assert.deepEqual(dry.requests.map(request => request.url.slice(s.url.length + BASE.length)), ['cncapiaccounts/getAvailableFeatures', 'cncapiaccounts']);
  assert.equal(s.sent.length, 0);
});

test('list without a type reads every type Oracle offers, and names the others', async t => {
  let cnc = send => send(cncRows);
  const s = await server(t, { 'biapiaccounts/getAvailableFeatures': send => send(flags()), cncapiaccounts: send => cnc(send) });
  const all = await s.run(['api-accounts', 'list']);
  assert.equal(all.code, 0, all.stderr);
  const { accounts, ...head } = data(all);
  assert.deepEqual(head, { company: COMPANY, types: ['STS', 'CNC'], notOffered: ['BI'], count: 4 });
  assert.deepEqual(accounts.map(account => account.type), ['STS', 'STS', 'STS', 'CNC']); assert.equal(accounts[3].isClientDisabled, false);
  assert.deepEqual(s.sent.splice(0), ['apiaccounts/getAvailableFeatures', 'biapiaccounts/getAvailableFeatures', 'cncapiaccounts/getAvailableFeatures', 'apiaccounts?type=STS', 'cncapiaccounts']);
  assert.match(all.stderr, /\[ra api-accounts list STS\] HTTP 200\n\[ra api-accounts list CNC\] HTTP 200\n$/);
  // A list Oracle refuses ends the command: no half list is printed.
  cnc = send => send('{"status":500,"code":"UNEXPECTED_SERVER_ERROR","message":"connProfile.not.found"}', 500);
  const failed = await s.run(['api-accounts', 'list']);
  assert.equal(failed.code, 11); assert.equal(failed.stdout, '{"status":500,"code":"UNEXPECTED_SERVER_ERROR","message":"connProfile.not.found"}');
  assert.match(failed.stderr, /did not deliver the list of CNC accounts; its answer is printed unchanged\. Nothing else was sent\./);
  cnc = send => send([{ ...cncRows[0], userId: null, password: 'SYNTHETIC-PRIVATE' }]);
  const odd = await s.run(['api-accounts', 'list']);
  assert.equal(odd.code, 11); assert.equal(odd.stdout, ''); assert.doesNotMatch(odd.stderr, /SYNTHETIC-PRIVATE/);
  s.sent.splice(0);
  const dry = data(await s.run(['api-accounts', 'list', '--dry-run']));
  assert.equal(dry.requests.length, 6); assert.match(dry.requests[5].note, /sent only when Oracle offers the type/); assert.equal(s.sent.length, 0);
});

test('show finds the account in the list, reads it, and names what it may reach', async t => {
  const s = await server(t);
  const sts = await s.run(['api-accounts', 'show', 'synthetic_till', '--type', 'STS']);
  assert.equal(sts.code, 0, sts.stderr);
  assert.deepEqual(data(sts), { company: COMPANY, type: 'STS',
    account: { userId: id(1), username: 'Synthetic_Till', type: 'STS', status: 'active', isUserDisabled: false, creationStatus: true, activeTokens: 3, lastSignIn: '2026-01-31T08:30:22', email: 'synthetic_till@example.invalid', clientId: 'c3ludGhldGljLWNsaWVudC0x',
      clientName: 'SYN_Synthetic_Till', orgShortName: 'SYN', authenticationServer: 'https://auth.example.invalid', redirectURLs: [], clientScope: 'BOTH', isOrgAccessAllowed: false, locationIdList: [70001, 70099] },
    access: { locationScope: 'selected', locations: [{ id: '70001', locationName: 'Synthetic Harbour', locRef: '101', parentId: '7001', parentLabel: 'Synthetic North' }, { id: '70099', listed: false }] } });
  assert.deepEqual(s.sent.splice(0), ['apiaccounts/getAvailableFeatures', 'apiaccounts?type=STS', `apiaccounts/${id(1)}?type=STS`, 'apiaccounts/getAllLocationsAndHierarchies?type=locations']);
  assert.match(sts.stderr, /\[ra api-accounts show features\] HTTP 200\n\[ra api-accounts show list\] HTTP 200\n\[ra api-accounts show account\] HTTP 200\n\[ra api-accounts show locations\] HTTP 200\n$/);
  // An account that may reach every location needs no list of locations.
  const every = data(await s.run(['api-accounts', 'show', id(2), '--type', 'STS', '--quiet']));
  assert.deepEqual(every.access, { locationScope: 'all' }); assert.equal(every.account.status, 'inactive'); assert.ok(!('lastSignIn' in every.account));
  assert.deepEqual(s.sent.splice(0), ['apiaccounts/getAvailableFeatures', 'apiaccounts?type=STS', `apiaccounts/${id(2)}?type=STS`]);

  const level = data(await s.run(['api-accounts', 'show', 'Synthetic_Warehouse', '--type', 'BI']));
  assert.equal(level.account.islocationLevel, true); assert.equal(level.account.orgLevelId, 7001); assert.deepEqual(level.account.locationRefList, ['NORTH']); assert.equal(level.account.applicationServer, 'https://bi.example.invalid');
  assert.deepEqual(level.access.level, { id: '7001', locationName: 'Synthetic North', locRef: 'NORTH', numTotalLocations: 2 }); assert.equal(level.access.dataAccess, 'totalsAndDefinitions'); assert.equal(level.access.permissions.length, 3);
  assert.deepEqual(s.sent.splice(0), ['biapiaccounts/getAvailableFeatures', 'biapiaccounts?type=BI', `biapiaccounts/${id(11)}?type=BI`, 'biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy', 'biapiaccounts/clientScope?type=BI']);
  const some = data(await s.run(['api-accounts', 'show', id(12), '--type', 'bi']));
  assert.equal(some.access.locationScope, 'locations'); assert.deepEqual(some.access.locations.map(location => location.locRef), ['101']); assert.equal(some.access.dataAccess, 'definitionsOnly'); assert.deepEqual(some.account.redirectURLs, ['https://example.invalid/callback']);
  s.sent.splice(0);

  const cnc = data(await s.run(['api-accounts', 'show', 'Synthetic_Menus', '--type', 'CNC']));
  assert.deepEqual(cnc.account.roles, [{ objectNum: 20, hierUnitId: 9002 }]); assert.equal(cnc.account.isClientDisabled, false); assert.equal(cnc.account.lastSignIn, '2026-01-29T10:00:00');
  assert.deepEqual(cnc.access, { roles: [{ objectNum: 20, role: 'Synthetic Editor', hierUnitId: 9002, hierType: 'Location', unit: 'Synthetic Harbour' }] });
  assert.deepEqual(s.sent.splice(0), ['cncapiaccounts/getAvailableFeatures', 'cncapiaccounts', `cncapiaccounts/${id(21)}`, 'cncapiaccounts/getCnCRoles', 'cncapiaccounts/getAllLocationsAndHierarchies']);
});

test('show refuses what it cannot find, and passes on what Oracle refuses', async t => {
  let detail = send => send({ status: 500, code: 'UNEXPECTED_SERVER_ERROR' }, 500);
  const s = await server(t, { [`apiaccounts/${id(3)}?type=STS`]: send => detail(send) });
  const part = await s.run(['api-accounts', 'show', 'Till', '--type', 'STS']);
  assert.equal(part.code, 6); assert.equal(part.stdout, ''); assert.match(part.stderr, /No STS account has the name or userId \\"Till\\"; nothing more was read.*1 of the 3 STS accounts have it in their name: Synthetic_Till/);
  assert.deepEqual(s.sent.splice(0), ['apiaccounts/getAvailableFeatures', 'apiaccounts?type=STS']);
  // An account of another type is not found under this one.
  assert.equal((await s.run(['api-accounts', 'show', 'Synthetic_Menus', '--type', 'BI'])).code, 6); s.sent.splice(0);
  for (const bad of [['Synthetic_Till'], ['Synthetic_Till', '--type', 'ALL'], [' ', '--type', 'STS'], ['x'.repeat(101), '--type', 'STS'], ['--type', 'STS']]) { const result = await s.run(['api-accounts', 'show', ...bad]); assert.equal(result.code, 6, bad.join(' ')); assert.equal(result.stdout, ''); }
  assert.equal(s.sent.length, 0);
  const refused = await s.run(['api-accounts', 'show', 'Synthetic_Broken', '--type', 'STS']);
  assert.equal(refused.code, 11); assert.equal(refused.stdout, '{"status":500,"code":"UNEXPECTED_SERVER_ERROR"}'); assert.match(refused.stderr, /did not deliver the account; its answer is printed unchanged/);
  detail = send => send({ ...details[id(1)] }); // another account than the one asked for
  const other = await s.run(['api-accounts', 'show', 'Synthetic_Broken', '--type', 'STS']);
  assert.equal(other.code, 11); assert.equal(other.stdout, ''); assert.match(other.stderr, /unexpected shape; contents withheld/);
  detail = () => {}; // Oracle does not answer in time
  s.sent.splice(0);
  const late = await s.run(['api-accounts', 'show', 'Synthetic_Broken', '--type', 'STS', '--timeout', '1']);
  assert.equal(late.code, 10); assert.equal(late.stdout, ''); assert.match(late.stderr, /did not deliver the account; no retry was made.*raise --timeout/);
  assert.equal(s.sent.filter(route => route.includes(id(3))).length, 1); // nothing was sent twice
  s.sent.splice(0);
  const dry = data(await s.run(['api-accounts', 'show', 'anyone', '--type', 'BI', '--dry-run']));
  assert.deepEqual(dry.requests.map(request => request.url.slice(s.url.length + BASE.length)), ['biapiaccounts/getAvailableFeatures', 'biapiaccounts?type=BI', 'biapiaccounts/{userId}?type=BI', 'biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy', 'biapiaccounts/clientScope?type=BI']);
  assert.match(dry.note, /looked up in Oracle's list on a real run/); assert.equal(s.sent.length, 0);
});

test('options lists what Oracle offers for a type, with its IDs', async t => {
  const s = await server(t);
  const sts = await s.run(['api-accounts', 'options', '--type', 'STS']);
  assert.equal(sts.code, 0, sts.stderr);
  assert.deepEqual(data(sts), { company: COMPANY, type: 'STS', api: 'Simphony Transaction Services', connection: { enterpriseShortName: 'SYN', authenticationServer: 'https://auth.example.invalid', applicationServer: '' }, clientScope: ['BOTH', 'LOCAL', 'CLOUD'],
    locations: { count: 2, items: [{ id: '70001', locationName: 'Synthetic Harbour', locRef: '101', parentId: '7001', parentLabel: 'Synthetic North' }, { id: '70002', locationName: 'Synthetic Station', locRef: 'ST-2', parentId: '7001', parentLabel: 'Synthetic North' }] } });
  assert.ok(sts.stdout.split('\n').includes('        { "id": "70002", "locationName": "Synthetic Station", "locRef": "ST-2", "parentId": "7001", "parentLabel": "Synthetic North" }'));
  assert.deepEqual(s.sent.splice(0), ['apiaccounts/getAvailableFeatures', 'apiaccounts/getConnectionValues', 'apiaccounts/clientScope?type=STS', 'apiaccounts/getAllLocationsAndHierarchies?type=locations']);
  assert.match(sts.stderr, /\[ra api-accounts options connection\] HTTP 200\n\[ra api-accounts options scope\] HTTP 200\n\[ra api-accounts options locations\] HTTP 200\n$/);

  const bi = data(await s.run(['api-accounts', 'options', '--type', 'BI', '--name', ' HARB ']));
  assert.equal(bi.name, 'HARB'); assert.deepEqual(bi.permissions.groups.map(group => group.id), ['7000', '7001']); assert.equal(bi.permissions.count, 4); // --name leaves the permissions alone
  assert.deepEqual(bi.levels, { count: 0, items: [] }); assert.deepEqual(bi.locations.items.map(location => location.id), ['70001']);
  assert.equal(data(await s.run(['api-accounts', 'options', '--type', 'BI'])).levels.items[0].numTotalLocations, 2);
  s.sent.splice(0);

  const cnc = data(await s.run(['api-accounts', 'options', '--type', 'CNC']));
  assert.deepEqual(cnc.roles, { count: 2, items: [{ objectNum: 10, name: 'Synthetic Reader' }, { objectNum: 20, name: 'Synthetic Editor' }] });
  assert.deepEqual(cnc.units.items.map(unit => [unit.hierUnitId, unit.hierType]), [[9000, 'Enterprise'], [9002, 'Location'], [9001, 'Zone']]); assert.equal(cnc.units.count, 3); assert.equal(cnc.units.revenueCenters, 1); assert.match(cnc.units.note, /--revenue-centers/);
  assert.deepEqual(s.sent.splice(0), ['cncapiaccounts/getAvailableFeatures', 'cncapiaccounts/getConnectionValues', 'cncapiaccounts/getCnCRoles', 'cncapiaccounts/getAllLocationsAndHierarchies']);
  const centers = data(await s.run(['api-accounts', 'options', '--type', 'CNC', '--revenue-centers', '--name', 'bar']));
  assert.deepEqual(centers.units, { count: 1, items: [{ hierUnitId: 9101, hierType: 'RVC', name: 'Synthetic Bar', hierUnitObjNum: 1, parentHierUnitIds: [9002] }], revenueCenters: 1 });
  s.sent.splice(0);

  for (const bad of [[], ['--type', 'x'], ['--type', 'STS', '--name', ' '], ['--type', 'BI', '--revenue-centers']]) { const result = await s.run(['api-accounts', 'options', ...bad]); assert.equal(result.code, 6, bad.join(' ')); assert.equal(result.stdout, ''); }
  const dry = data(await s.run(['api-accounts', 'options', '--type', 'cnc', '--dry-run']));
  assert.deepEqual(dry.requests.map(request => request.note), ['whether Oracle offers CNC accounts for the company', 'the connection values', 'the Simphony roles', 'the hierarchy']);
  assert.equal(s.sent.length, 0);
});

test('an option list Oracle refuses or that cannot be read is never dressed up as options', async t => {
  let scope = send => send({ status: 500, code: 'UNEXPECTED_SERVER_ERROR', message: 'connProfile.not.found' }, 500);
  const s = await server(t, { 'apiaccounts/clientScope?type=STS': send => scope(send) });
  const refused = await s.run(['api-accounts', 'options', '--type', 'STS']);
  assert.equal(refused.code, 11); assert.equal(refused.stdout, '{"status":500,"code":"UNEXPECTED_SERVER_ERROR","message":"connProfile.not.found"}'); assert.match(refused.stderr, /did not deliver the client scope values/);
  assert.deepEqual(s.sent.splice(0), ['apiaccounts/getAvailableFeatures', 'apiaccounts/getConnectionValues', 'apiaccounts/clientScope?type=STS']); // the locations were not asked for
  scope = send => send({ string: [{ secret: 'SYNTHETIC-PRIVATE' }] });
  const odd = await s.run(['api-accounts', 'options', '--type', 'STS']);
  assert.equal(odd.code, 11); assert.equal(odd.stdout, ''); assert.doesNotMatch(odd.stderr, /SYNTHETIC-PRIVATE/);
});

test('every command in the api-accounts guide is accepted, and none of them needs the network to be checked', async t => {
  const s = await server(t);
  const guide = await fs.readFile(guideFile('api-accounts'), 'utf8');
  const commands = guide.split('\n').filter(line => /^ra api-accounts /.test(line) && !line.includes('<')).map(line => line.replace(/\s+#.*$/, ''));
  assert.ok(commands.length >= 8, `only ${commands.length} examples found`);
  for (const command of commands) {
    const result = await s.run([...command.split(/\s+/).slice(1), '--dry-run']);
    assert.equal(result.code, 0, `${command}\n${result.stderr}`);
  }
  // The guide names the same types as the code, and says that nothing can be changed yet.
  for (const type of TYPES) assert.ok(guide.includes(`| \`${type.type}\` | ${type.api} |`), type.type);
  assert.match(guide, /What is not possible yet/);
  const help = (await s.run(['api-accounts', 'show', '--help'])).stdout;
  assert.match(help, /Required\. The account's type: STS, BI, CNC/); assert.match(help, /No password or secret is shown/);
  assert.equal(s.sent.length, 0);
});
