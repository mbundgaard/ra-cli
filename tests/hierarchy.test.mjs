import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, tokens } from './helpers.mjs';
import { readHierarchy, readLocations, readDetail, readUser, readReporting, findUser, model, ancestors, locationsUnder, topLevels, parentless, pairByName, reasons, accessOf, treeOf, listRows, read, searchBody } from '../dist/hierarchy.js';

// A made-up hierarchy with the shape of the case the noun was built for: three top levels
// (one of them empty), a location under a second top level, two locations without a
// parent (one inactive), and the rest under the enterprise.
const level = (id, name, parentId) => ({ id: String(id), locationName: name, locRef: name.split(' ')[1].slice(0, 8), type: 1, numTotalLocations: 0, selectedLocations: 0, selectedState: [], ...(parentId ? { parentId: String(parentId), parentLabel: 'x' } : {}) });
const place = (id, name, ref, parentId) => ({ id: String(id), locationName: name, locRef: ref, type: 0, numTotalLocations: 1, selectedLocations: 0, selectedState: [], ...(parentId ? { parentId: String(parentId), parentLabel: 'x' } : {}) });
const HIERARCHY = [
  level(1001, 'Synthetic Enterprise'), level(1002, 'Synthetic Region', 1001), level(1003, 'Synthetic District', 1002), level(1010, 'Synthetic Test'), level(1020, 'Synthetic Empty'),
  place(2001, 'Synthetic Harbour', '101', 1001), place(2002, 'Synthetic Hill', '102', 1003), place(2003, 'Synthetic Park', '103', 1003), place(2004, 'Synthetic Lab', '9001', 1010),
  place(2005, 'Synthetic New', '201'), place(2006, 'Synthetic Old', '202'),
];
const loc = (id, name, ref, parent, status = 'Active') => ({ orgLevelName: name, orgLocationRef: ref, parentOrgLevelId: parent, ...(parent ? { parentOrgLevelName: 'x' } : {}), status, orgLevelType: 'Location', orgLevelId: id });
const LOCATIONS = { count: 6, items: [loc(2001, 'Synthetic Harbour', '101', 1001), loc(2002, 'Synthetic Hill', '102', 1003), loc(2003, 'Synthetic Park', '103', 1003), loc(2004, 'Synthetic Lab', '9001', 1010),
  loc(2005, 'Synthetic New', '201', 0), loc(2006, 'Synthetic Old', '202', 0, 'Inactive')] };
const REPORTING = { count: 3, items: [{ id: 501, name: 'Synthetic Harbour' }, { id: 502, name: 'Synthetic Hill' }, { id: 503, name: 'Synthetic Park' }] };
const OP = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const PERSONAL = { firstName: 'SynthFirstOnly', lastName: 'SynthLastOnly', emailAddress: 'synthetic@example.invalid', countryName: 'Synthetic Land', timeZoneName: 'Synthetic/Zone' };
const PROFILE = { userId: 7, opUserId: OP, userName: 'Synthetic_User', active: true, lockedFlag: false, orgLevelId: 1001, orgLevelName: 'Synthetic Enterprise', roleId: 9, roleName: 'Synthetic Admin',
  hierarchyAdminRoleFlag: true, funcAdminRoleFlag: true, revCenterSelect: '0', revenueCenterIds: [], reportingHierarchyId: 0, isFederated: false, calendarLimits: [], ...PERSONAL };
const DETAIL = { orgLevelName: 'Synthetic New', orgLocationRef: '201', parentOrgLevelId: 0, status: 'Active', compLocation: false, orgLevelType: 'Location', locationId: 504, orgLevelId: 2005, organizationId: 3,
  sourceName: 'Simphony', sourceVersion: '19.9.1', numUws: 0, timeZoneId: '160', unknownField: 'withheld', nested: { a: 1 } };

async function server(t, overrides = {}) {
  const sent = [];
  const s = await setup(t, async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer synthetic-id'); assert.equal(req.headers.cookie, undefined);
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    sent.push(`${req.method} ${req.url}${body ? ` ${body}` : ''}`);
    const base = '/test-enterprise/enterprise/v1/';
    if (req.method === 'POST') { assert.equal(req.url, `${base}users/globalsearch`); return send(overrides.search ?? { items: [{ userName: 'Other_User', opUserId: OTHER, ...PERSONAL }, { userName: 'synthetic_user', opUserId: OP }], count: 2, limit: 24, offset: 0, errorMessages: [] }); }
    assert.equal(req.method, 'GET');
    if (req.url === `${base}biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy`) return overrides.hierarchy ? overrides.hierarchy(send) : send(HIERARCHY);
    if (req.url === `${base}locations`) return send(LOCATIONS);
    if (req.url === `${base}profile`) return send(PROFILE);
    if (req.url === `${base}users/getUserByOpUserId/${OP}`) return send({ ...PROFILE, userRetryStatus: 'x' });
    if (req.url === '/query-service/v1/locations') return send(REPORTING);
    if (req.url === `${base}locations/2005`) return send(DETAIL);
    if (req.url === `${base}locations/1010`) return send({ orgLevelId: 1010, orgLevelName: 'Synthetic Test', orgLocationRef: 'Test', orgLevelType: 'Level', status: 'Active', parentOrgLevelId: 0, country: 'Unspecified' });
    send({ status: 404, message: 'RESOURCE_NOT_FOUND' }, 404);
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return { ...s, sent };
}
const data = result => JSON.parse(result.stdout).data;
const m = () => model(readHierarchy(HIERARCHY), readLocations(LOCATIONS));

test('Oracle\'s answers are read strictly, and a user passes on no personal field', () => {
  const units = readHierarchy(HIERARCHY);
  assert.equal(units.length, 11); assert.deepEqual(units[5], { id: '2001', name: 'Synthetic Harbour', locRef: '101', level: false, parentId: '1001' });
  assert.equal(units[0].parentId, undefined); assert.equal(readHierarchy([{ ...place(1, 'Synthetic A', '1'), parentId: '0' }])[0].parentId, undefined);
  for (const bad of [null, {}, [null], [{ id: 'x', locationName: 'a', type: 0 }], [{ id: '1', type: 0 }], [{ id: '1', locationName: 'a' }], [place(1, 'Synthetic A', '1'), place(1, 'Synthetic B', '2')]])
    assert.throws(() => readHierarchy(bad), { exitCode: 11 }, JSON.stringify(bad));
  assert.deepEqual(readLocations(LOCATIONS)[5], { id: '2006', name: 'Synthetic Old', locRef: '202', status: 'Inactive', type: 'Location' });
  for (const bad of [null, [], { items: {} }, { items: [{ orgLevelId: 1 }] }]) assert.throws(() => readLocations(bad), { exitCode: 11 });
  const detail = readDetail(DETAIL, '2005');
  assert.equal(detail.locationId, 504); assert.equal(detail.unknownField, undefined); assert.equal(detail.nested, undefined);
  assert.throws(() => readDetail(DETAIL, '2006'), { exitCode: 11 });
  const user = readUser(PROFILE);
  for (const field of Object.keys(PERSONAL)) assert.equal(user[field], undefined, field);
  assert.equal(user.userId, undefined); assert.equal(user.calendarLimits, undefined); assert.equal(user.userName, 'Synthetic_User'); assert.equal(user.orgLevelId, 1001);
  assert.throws(() => readUser({ opUserId: OP }), { exitCode: 11 });
  assert.deepEqual(readReporting(REPORTING)[0], { id: '501', name: 'Synthetic Harbour' });
  assert.throws(() => readReporting([{ id: 1, name: 'a' }]), { exitCode: 11 });
});

test('the model finds paths, top levels, locations without a parent and the reasons', () => {
  const h = m();
  assert.deepEqual(ancestors(h, '2002').map(unit => unit.id), ['1001', '1002', '1003']);
  assert.deepEqual(locationsUnder(h, '1001').map(unit => unit.id).sort(), ['2001', '2002', '2003']);
  assert.deepEqual(locationsUnder(h, '2001').map(unit => unit.id), ['2001']);
  assert.deepEqual(topLevels(h).map(unit => unit.id), ['1001', '1010', '1020']);
  assert.deepEqual(parentless(h).map(unit => unit.id), ['2005', '2006']);
  assert.deepEqual(reasons(h, '2004', '1001'), ['under another top level']);
  assert.deepEqual(reasons(h, '2005', '1001'), ['no parent']);
  assert.deepEqual(reasons(h, '2006', '1001'), ['no parent', 'inactive']);
  assert.deepEqual(reasons(h, '2001', '1003'), ['under another branch']);
  assert.deepEqual([...pairByName(h, readReporting(REPORTING))], [['2001', '501'], ['2002', '502'], ['2003', '503']]);
  // A name that two locations share is not paired.
  assert.equal(pairByName(h, [{ id: '9', name: 'Synthetic Hill' }, { id: '8', name: ' synthetic  hill' }]).size, 0);
  // A cycle in Oracle's parents does not loop.
  const cyclic = model(readHierarchy([level(1, 'Synthetic A', 2), level(2, 'Synthetic B', 1), place(3, 'Synthetic C', '3', 1)]));
  assert.equal(ancestors(cyclic, '3').length, 2); assert.equal(locationsUnder(cyclic, '1').length, 1);
});

test('access says which locations a user at the enterprise level does not get, and why', () => {
  const result = accessOf(m(), readUser(PROFILE), readReporting(REPORTING));
  assert.deepEqual(result.counts, { locations: 6, underLevel: 3, outsideLevel: 3, reportingList: 3, underLevelNotInReportingList: 0 });
  assert.deepEqual(result.outsideReasons, { 'under another top level': 1, 'no parent': 2, inactive: 1 });
  assert.deepEqual(result.outside.map(item => [item.id, item.reasons]), [['2004', ['under another top level']], ['2005', ['no parent']], ['2006', ['no parent', 'inactive']]]);
  assert.deepEqual(result.outside[0].topLevel, { id: '1010', name: 'Synthetic Test' });
  assert.equal(result.outside[1].inReportingList, false);
  assert.deepEqual(result.level, { id: '1001', name: 'Synthetic Enterprise', type: 'level', path: [], topLevel: null });
  assert.equal(result.hierarchy.topLevels.length, 3); assert.equal(result.hierarchy.parentlessLocations, 2); assert.equal(result.hierarchy.warnings.length, 2);
  assert.match(result.summary, /^3 of 6 locations are not under the user's level Synthetic Enterprise.*1 under another top level, 2 no parent, 1 inactive\./);
  assert.deepEqual(result.outsideButInReportingList, []); assert.deepEqual(result.reportingListUnmatched, []);
  // Without the reporting list (another user) there is no comparison.
  const other = accessOf(m(), readUser({ ...PROFILE, orgLevelId: 1003 }));
  assert.equal(other.counts.underLevel, 2); assert.equal(other.underLevelNotInReportingList, undefined);
  assert.deepEqual(other.outside.find(item => item.id === '2001').reasons, ['under another branch']);
  assert.equal(accessOf(m(), readUser({ ...PROFILE, orgLevelId: 999 })).level.inHierarchy, false);
});

test('list and tree lay the hierarchy out, and flag what does not follow Oracle\'s guide', () => {
  const rows = listRows(m(), pairByName(m(), readReporting(REPORTING)));
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[1], { id: '2002', name: 'Synthetic Hill', locRef: '102', reportingId: '502', status: 'Active', parentId: '1003', parentName: 'Synthetic District', topLevelId: '1001', path: ['Synthetic Enterprise', 'Synthetic Region', 'Synthetic District'] });
  assert.equal(rows[4].reportingId, null); assert.equal(rows[4].parentId, null); assert.deepEqual(rows[4].path, []);
  assert.deepEqual(listRows(m(), undefined, { outside: '1001' }).map(row => row.id), ['2004', '2005', '2006']);
  assert.deepEqual(listRows(m(), undefined, { ref: '9001' }).map(row => row.id), ['2004']);
  const tree = treeOf(m());
  assert.deepEqual(tree.counts, { levels: 5, locations: 6, topLevels: 3, parentlessLocations: 2, inactive: 1 });
  assert.equal(tree.tree[0].id, '1001'); assert.equal(tree.tree[0].locations, 3); assert.equal(tree.tree[0].direct, 1); assert.equal(tree.tree[0].flag, undefined);
  assert.equal(tree.tree[0].levels[0].levels[0].locations, 2); assert.equal(tree.tree[0].items, undefined);
  assert.match(tree.tree[1].flag, /another top level beside Synthetic Enterprise \(1001\)/);
  assert.deepEqual(tree.parentlessLocations.map(unit => [unit.id, unit.status]), [['2005', 'Active'], ['2006', 'Inactive']]);
  assert.equal(treeOf(m(), true).tree[0].items[0].id, '2001');
});

test('only the known reads are built', () => {
  const state = { schemaVersion: 1, auth: { apiUrl: 'https://example.invalid', orgName: 'SYNTH' } };
  for (const ok of ['locations', 'locations/12', 'profile', `users/getUserByOpUserId/${OP}`, 'biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy', '/query-service/v1/locations']) assert.equal(read(state, ok).method, 'GET');
  for (const bad of ['levels', 'locations/12/x', 'locations/x', 'users/globalsearch', 'roles', 'biapiaccounts', 'locations?x=1']) assert.throws(() => read(state, bad), { exitCode: 1 }, bad);
  assert.deepEqual(JSON.parse(searchBody('Synthetic_User')), { search: 'Synthetic_User', status: 1, federationFilter: 0, applicationAccess: {}, sortBy: 'firstName.asc', limit: 24, offset: 0 });
  assert.equal(findUser({ items: [{ userName: 'Synthetic_User', opUserId: OP }] }, 'synthetic_user'), OP);
  assert.throws(() => findUser({ items: [{ userName: 'Synthetic_Userx', opUserId: OP }] }, 'Synthetic_User'), { exitCode: 6 });
  assert.throws(() => findUser({ items: [{ userName: 'a', opUserId: OP }, { userName: 'A', opUserId: OTHER }] }, 'a'), { exitCode: 6 });
});

test('access through the command: four reads, no personal field in the output', async t => {
  const s = await server(t);
  const result = await s.run(['hierarchy', 'access', '--quiet']);
  assert.equal(result.code, 0, result.stderr);
  const out = data(result);
  assert.equal(out.who, 'the logged-in user'); assert.equal(out.counts.outsideLevel, 3); assert.equal(out.user.opUserId, OP);
  for (const value of Object.values(PERSONAL)) assert.ok(!result.stdout.includes(value), value);
  assert.deepEqual(s.sent, ['GET /test-enterprise/enterprise/v1/profile', 'GET /test-enterprise/enterprise/v1/biapiaccounts/getAllLocationsAndHierarchies?type=locationHierarchy',
    'GET /test-enterprise/enterprise/v1/locations', 'GET /query-service/v1/locations']);
});

test('access --user finds a user by user name with the People search, or reads an opUserId directly', async t => {
  const s = await server(t);
  const byName = await s.run(['hierarchy', 'access', '--user', 'Synthetic_User', '--quiet']);
  assert.equal(byName.code, 0, byName.stderr);
  assert.equal(data(byName).who, 'another user; the reporting list is not compared'); assert.equal(data(byName).underLevelNotInReportingList, undefined);
  assert.ok(!byName.stdout.includes('Other_User') && !byName.stdout.includes(OTHER));
  assert.match(s.sent[0], /^POST \/test-enterprise\/enterprise\/v1\/users\/globalsearch \{"search":"Synthetic_User","status":1,/);
  assert.equal(s.sent[1], `GET /test-enterprise/enterprise/v1/users/getUserByOpUserId/${OP}`); assert.equal(s.sent.length, 4);
  s.sent.length = 0;
  assert.equal((await s.run(['hierarchy', 'access', '--user', OP, '--quiet'])).code, 0);
  assert.equal(s.sent[0], `GET /test-enterprise/enterprise/v1/users/getUserByOpUserId/${OP}`); assert.equal(s.sent.length, 3);
  s.sent.length = 0;
  const missing = await s.run(['hierarchy', 'access', '--user', 'Nobody', '--quiet']);
  assert.equal(missing.code, 6); assert.match(missing.stderr, /No active person has the user name/); assert.equal(s.sent.length, 1);
});

test('list, tree and show through the command; show checks the ID against the hierarchy first', async t => {
  const s = await server(t);
  const list = await s.run(['hierarchy', 'list', '--outside', '1001', '--quiet']);
  assert.equal(list.code, 0, list.stderr); assert.equal(data(list).count, 3); assert.equal(data(list).of, 6); assert.deepEqual(data(list).outside, { id: '1001', name: 'Synthetic Enterprise' });
  assert.equal(data(list).locations[0].reportingId, null);
  assert.equal(data(await s.run(['hierarchy', 'list', '--ref', '102', '--quiet'])).locations[0].reportingId, '502');
  const tree = await s.run(['hierarchy', 'tree', '--quiet']);
  assert.equal(tree.code, 0, tree.stderr); assert.equal(data(tree).counts.topLevels, 3);
  const show = await s.run(['hierarchy', 'show', '2005', '--quiet']);
  assert.equal(show.code, 0, show.stderr);
  assert.equal(data(show).type, 'location'); assert.equal(data(show).unit.locationId, 504); assert.equal(data(show).unit.unknownField, undefined); assert.match(data(show).warning, /no parent level/);
  const levelShow = data(await s.run(['hierarchy', 'show', '1010', '--quiet']));
  assert.equal(levelShow.type, 'level'); assert.equal(levelShow.locations, 1); assert.match(levelShow.warning, /top level/);
  s.sent.length = 0;
  const unknown = await s.run(['hierarchy', 'show', '9001', '--quiet']);
  assert.equal(unknown.code, 6); assert.match(unknown.stderr, /not the hierarchy ID.*location reference of 2004 \(Synthetic Lab\)/);
  assert.equal(s.sent.length, 1, 'only the hierarchy was read');
  for (const bad of [['show', 'x'], ['list', '--outside', 'abc'], ['list', '--name', ' '], ['access', '--user', ' ']]) assert.equal((await s.run(['hierarchy', ...bad])).code, 6, bad.join(' '));
  assert.equal((await s.run(['hierarchy', 'list', '--outside', '4242', '--quiet'])).code, 6);
});

test('a refusal stops the command with Oracle\'s status and message, and nothing more is sent', async t => {
  const s = await server(t, { hierarchy: send => send({ status: 403, message: 'CAN_NOT_FIND_THE_USER_PERMISSION', code: 'FORBIDDEN' }, 403) });
  const result = await s.run(['hierarchy', 'tree', '--quiet']);
  assert.equal(result.code, 11); assert.equal(result.stdout, '');
  const error = JSON.parse(result.stderr).error;
  assert.match(error.message, /refused the hierarchy with HTTP 403 \(CAN_NOT_FIND_THE_USER_PERMISSION\)/); assert.deepEqual(error.details, { httpStatus: 403, oracleMessage: 'CAN_NOT_FIND_THE_USER_PERMISSION' });
  assert.equal(s.sent.length, 1);
});

test('dry runs show the requests and stay offline', async t => {
  const s = await server(t);
  for (const args of [['list'], ['tree'], ['show', '12'], ['access'], ['access', '--user', 'Synthetic_User'], ['access', '--user', OP]]) {
    const result = await s.run(['hierarchy', ...args, '--dry-run']);
    assert.equal(result.code, 0, `${args.join(' ')}\n${result.stderr}`); assert.equal(data(result).networkSent, false);
    assert.ok(data(result).requests.every(request => request.method === 'GET' || /users\/globalsearch$/.test(request.url)));
  }
  assert.equal(data(await s.run(['hierarchy', 'access', '--dry-run'])).requests.length, 4);
  assert.equal(data(await s.run(['hierarchy', 'access', '--user', 'Synthetic_User', '--dry-run'])).requests.length, 4);
  assert.equal(s.sent.length, 0); assert.equal(s.calls.length, 0);
});
