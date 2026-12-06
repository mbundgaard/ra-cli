import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, tokens } from './helpers.mjs';
import { checkDates, parseLocations, parseList, parseOpened, parseText, readSearch, searchBody } from '../dist/check-search.js';
import { readInput } from '../dist/checks.js';

const BASE = '/test-enterprise/reports/v1/checkSearch';
const day = offset => { const now = new Date(); return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offset)).toISOString().slice(0, 10); };
const yesterday = day(-1);

// Invented answers in the form Oracle gives them.
const locations = { locationSelection: { 1001: 'Synthetic Harbour', 1002: 'Synthetic Square' }, calendarLimit: 24 };
const lists = {
  tendertypes: { tenderTypeSelection: { 2001: 'Synthetic Cash', 2002: 'Synthetic Card' } },
  revenuecenters: { rvcNameSelection: { 3001: 'Synthetic Dining' } },
  menuitems: { miNameSelection: { 4001: 'Synthetic Soup', 4002: 'ZZZ Disabled - Synthetic Soup' } },
  ordertypes: { orderTypeNameSelection: { 5001: 'Synthetic Eat In' } },
  orderchannels: { orderChannelNameSelection: { 6001: 'Synthetic Default' } },
  discounts: { discountNameSelection: { 7001: 'Synthetic Staff' } },
};
const found = (number, guestCheckId) => ({ attr: { id: 0, rowType: '', 'col-0': number, 'col-1': `${yesterday} 12:00:15.0`, 'col-2': '12.5', 'col-3': '7', 'col-4': 'Synthetic Server',
  drilldown: { 'col-0': { reportId: 'CheckDetail_RPTGRP', rptRoot: '11130', params: { busdate: `${yesterday} 00:00:00.0`, locid: '1001', guestcheckid: guestCheckId } } }, formatting: {} } });
const result = rows => ({ reportId: 11130, reportName: 'Synthetic', searchParams: [], topicReport: [{ name: 'table', type: 3, typeProperty: 'table', layout: 'oj-sm-12',
  data: { rawData: rows, tableHeader: { 'col-0': 'Check Number', 'col-1': 'Check Opened Date and Time', 'col-2': 'Check Total', 'col-3': 'Item Count', 'col-4': 'Check Employee Name', formatting: {} } } }] });
const NONE = { reportMsg: 'No information is available for the selected range', code: 'QE020' };

async function server(t, answer = () => result([found('4021', '900000001'), found('4022', '900000002')])) {
  const searches = [];
  const s = await setup(t, async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer synthetic-id'); assert.equal(req.headers.cookie, undefined);
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const send = value => res.end(JSON.stringify(value)), rest = req.url.slice(BASE.length + 1);
    if (rest === 'locations') return send(locations);
    const list = /^1001\/([a-z]+)$/.exec(rest);
    if (list && lists[list[1]]) return send(lists[list[1]]);
    if (rest === '11130') { assert.equal(req.method, 'POST'); const body = JSON.parse(Buffer.concat(chunks).toString()); searches.push(body); return send(answer(body)); }
    res.writeHead(404); res.end('{"code":"SYNTHETIC_MISSING"}');
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return { ...s, searches };
}
const data = output => JSON.parse(output.stdout).data;

test('lists of choices are read as ID and name, sorted by name, IDs kept as text', () => {
  assert.deepEqual(parseLocations(locations), { locations: [{ id: '1001', name: 'Synthetic Harbour' }, { id: '1002', name: 'Synthetic Square' }], monthsBack: 24 });
  assert.equal(parseLocations({ locationSelection: {}, calendarLimit: 0 }).monthsBack, 240);
  assert.deepEqual(parseList(lists.menuitems, 'menu-items').map(item => item.id), ['4001', '4002']);
  assert.throws(() => parseList({ other: {} }, 'discounts'), /unexpected form/);
});

test('the search body is built field by field as the portal builds it', () => {
  const input = readInput({ location: '1001', date: `${yesterday}..${yesterday}`, numberAbove: '4000', totalBelow: '20.50', employeeFirstName: "Synthetic O'Neil",
    tenderType: '2001', menuItem: '4001', tableContains: 'A1', cardLast4: '0042' });
  assert.deepEqual(searchBody(input), { searchLocationId: '1001', startBusinessDate: yesterday, endBusinessDate: yesterday, empFirstName: "Synthetic O''Neil",
    checkTotalOperator: '<', checkTotal: '20.50', checkNumberOperator: '>', checkNumber: '4000', tenderTypeId: '2001', miId: '4001',
    tableReferenceOperator: '%', tableReference: 'A1', ccNumber: '0042' });
  const opened = readInput({ location: '1001', opened: `${yesterday} 23:45..${day(0)} 00:15`, number: '4021', table: 'B2', reference: 'Synthetic-7' });
  assert.deepEqual(searchBody(opened), { searchLocationId: '1001', startBusinessDateTime: `${yesterday} 23:45:00`, endBusinessDateTime: `${day(0)} 00:15:00`,
    checkNumberOperator: '=', checkNumber: '4021', checkReference: 'Synthetic-7', tableReferenceOperator: '=', tableReference: 'B2' });
});

test('criteria are checked offline and refused with the reason', () => {
  const base = { location: '1001', date: yesterday };
  for (const [raw, message] of [
    [{ date: yesterday }, /--location/], [{ location: '1001' }, /--date or --opened/], [{ ...base, opened: `${yesterday} 10:00..${yesterday} 11:00` }, /--date or --opened/],
    [{ ...base, number: '1', numberAbove: '2' }, /only one of --number, --number-above/], [{ ...base, total: '1,50' }, /amount/], [{ ...base, number: '12a' }, /digits only/],
    [{ ...base, menuItem: 'soup' }, /--menu-item takes one ID/], [{ ...base, cardLast4: '123' }, /four digits/], [{ ...base, employeeFirstName: 'x'.repeat(41) }, /40 characters/],
    [{ ...base, reference: "Synthetic'1" }, /apostrophes/], [{ ...base, tableContains: 'A%' }, /%/], [{ ...base, employeeLastName: 'Synthetic;' }, /;/],
    [{ location: '1001', date: `${yesterday}..${day(-3)}` }, /ends before it starts/], [{ location: '1001', opened: `${yesterday} 25:00..${day(0)} 01:00` }, /time of day/],
  ]) assert.throws(() => readInput(raw), error => message.test(error.message), JSON.stringify(raw));
  assert.equal(parseText("Synthetic O'Neil", '--employee-last-name', 40, true), "Synthetic O'Neil");
  assert.deepEqual(parseOpened('2026-01-31 23:45..2026-02-01 00:15:30'), { from: '2026-01-31 23:45:00', to: '2026-02-01 00:15:30' });
});

test('% is the wildcard in the two name options only, sent as typed; _ stays refused', () => {
  const base = { location: '1001', date: yesterday };
  assert.deepEqual(searchBody(readInput({ ...base, employeeFirstName: 'Syn%', employeeLastName: "%O'N%" })),
    { searchLocationId: '1001', startBusinessDate: yesterday, endBusinessDate: yesterday, empFirstName: 'Syn%', empLastName: "%O''N%" });
  assert.throws(() => readInput({ ...base, employeeFirstName: 'Syn_hetic' }), /may not contain quotes, _, ;, backslashes or control characters; % is the wildcard/);
  assert.throws(() => readInput({ ...base, reference: 'Synthetic%' }), /may not contain apostrophes, quotes, %/);
  assert.throws(() => readInput({ ...base, table: '1%' }), /%/);
});

test('the result is read by Oracle\'s headings, so a further column cannot shift the others', () => {
  // As the guide says a reference criterion does: an extra column, here put first.
  const row = { attr: { 'col-0': 'Synthetic-7', 'col-1': '4021', 'col-2': `${yesterday} 12:00:15.0`, 'col-3': '12.5', 'col-4': '7', 'col-5': 'Synthetic Server',
    drilldown: { 'col-1': { reportId: 'CheckDetail_RPTGRP', params: { busdate: `${yesterday} 00:00:00.0`, locid: '1001', guestcheckid: '900000001' } } } } };
  const answer = { topicReport: [{ type: 3, data: { rawData: [row], tableHeader: { 'col-0': 'Check Reference', 'col-1': 'Check Number', 'col-2': 'Check Opened Date and Time', 'col-3': 'Check Total', 'col-4': 'Item Count', 'col-5': 'Check Employee Name' } } }] };
  assert.deepEqual(readSearch(answer).checks, [{ number: '4021', opened: `${yesterday} 12:00:15`, total: '12.5', items: '7', employee: 'Synthetic Server',
    businessDate: yesterday, locationId: '1001', guestCheckId: '900000001', more: { 'Check Reference': 'Synthetic-7' } }]);
});

test('the portal\'s date rules: eight days at most, nothing after today, nothing older than the limit', () => {
  const now = new Date(2026, 0, 31, 12);
  const dates = (from, to) => ({ location: '1001', ids: {}, dates: { from, to } });
  assert.doesNotThrow(() => checkDates(dates('2026-01-23', '2026-01-30'), 24, now));
  assert.throws(() => checkDates(dates('2026-01-22', '2026-01-30'), 24, now), /at most 8 business dates/);
  assert.throws(() => checkDates(dates('2026-01-31', '2026-02-01'), 24, now), /after today/);
  assert.throws(() => checkDates(dates('2024-01-30', '2024-01-30'), 24, now), /kept for 24 months here; the earliest business date is 2024-01-31/);
  assert.doesNotThrow(() => checkDates({ location: '1001', ids: {}, opened: { from: '2026-01-31 23:00:00', to: '2026-02-01 00:00:00' } }, 24, now));
  assert.throws(() => checkDates({ location: '1001', ids: {}, opened: { from: '2026-01-31 23:00:00', to: '2026-02-01 00:15:00' } }, 24, now), /after today/);
});

test('a result is read into checks with what identifies each one; QE020 is no checks', () => {
  const read = readSearch(result([found('4021', '900000001')]));
  assert.deepEqual(read.checks, [{ number: '4021', opened: `${yesterday} 12:00:15`, total: '12.5', items: '7', employee: 'Synthetic Server',
    businessDate: yesterday, locationId: '1001', guestCheckId: '900000001' }]);
  assert.equal(read.headings[0], 'Check Number');
  assert.deepEqual(readSearch(NONE), { checks: [], message: NONE.reportMsg, code: 'QE020' });
  assert.throws(() => readSearch({ topicReport: [] }), /without a table/);
});

test('checks options lists the locations, and a location\'s lists filtered by name', async t => {
  const s = await server(t);
  const all = await s.run(['checks', 'options', '--quiet']);
  assert.equal(all.code, 0, all.stderr);
  assert.deepEqual(data(all).locations, [{ id: '1001', name: 'Synthetic Harbour' }, { id: '1002', name: 'Synthetic Square' }]);
  assert.equal(data(all).monthsBack, 24);
  const soup = await s.run(['checks', 'options', '--location', '1001', '--list', 'menu-items', '--name', 'SOUP', '--quiet']);
  assert.equal(soup.code, 0, soup.stderr);
  assert.deepEqual(data(soup)['menu-items'], { count: 2, items: [{ id: '4001', name: 'Synthetic Soup' }, { id: '4002', name: 'ZZZ Disabled - Synthetic Soup' }] });
  const six = await s.run(['checks', 'options', '--location', '1001', '--quiet']);
  assert.deepEqual(Object.keys(data(six)).filter(key => key.includes('-') || key === 'discounts'), ['tender-types', 'revenue-centers', 'menu-items', 'order-types', 'order-channels', 'discounts']);
  const wrong = await s.run(['checks', 'options', '--location', '9999', '--quiet']);
  assert.equal(wrong.code, 6); assert.match(wrong.stderr, /not one this login can search/);
});

test('checks find checks IDs first, sends the body, and prints the checks found', async t => {
  const s = await server(t);
  const ok = await s.run(['checks', 'find', '--location', '1001', '--date', yesterday, '--tender-type', '2001', '--number-below', '5000', '--quiet']);
  assert.equal(ok.code, 0, ok.stderr);
  assert.deepEqual(s.searches, [{ searchLocationId: '1001', startBusinessDate: yesterday, endBusinessDate: yesterday, checkNumberOperator: '<', checkNumber: '5000', tenderTypeId: '2001' }]);
  const out = data(ok);
  assert.equal(out.count, 2);
  assert.deepEqual(out.searched, { location: { id: '1001', name: 'Synthetic Harbour' }, 'tender-types': { id: '2001', name: 'Synthetic Cash' } });
  assert.deepEqual(out.checks.map(check => check.guestCheckId), ['900000001', '900000002']);
  // An ID not in the location's list is refused before anything is searched.
  const before = s.searches.length;
  const wrong = await s.run(['checks', 'find', '--location', '1001', '--date', yesterday, '--menu-item', '4999', '--quiet']);
  assert.equal(wrong.code, 6); assert.match(wrong.stderr, /not in this location's menu items/); assert.equal(s.searches.length, before);
  const old = await s.run(['checks', 'find', '--location', '1001', '--date', '2001-01-01', '--quiet']);
  assert.equal(old.code, 6); assert.match(old.stderr, /kept for 24 months/); assert.equal(s.searches.length, before);
});

test('no check found is count 0; another message from Oracle is an error', async t => {
  const none = await server(t, () => NONE);
  const empty = await none.run(['checks', 'find', '--location', '1001', '--date', yesterday, '--quiet']);
  assert.equal(empty.code, 0, empty.stderr); assert.equal(data(empty).count, 0); assert.deepEqual(data(empty).checks, []);
  const failing = await server(t, () => ({ reportMsg: 'Database Query Error', code: 'QE019' }));
  const failed = await failing.run(['checks', 'find', '--location', '1001', '--date', yesterday]);
  assert.equal(failed.code, 11); assert.match(failed.stderr, /QE019/);
});

test('a dry run shows the requests and the body without contacting Oracle', async t => {
  const s = await server(t);
  const dry = await s.run(['checks', 'find', '--location', '1001', '--date', yesterday, '--discount', '7001', '--dry-run']);
  assert.equal(dry.code, 0, dry.stderr);
  assert.equal(s.calls.length, 0);
  const out = data(dry);
  assert.equal(out.networkSent, false);
  assert.deepEqual(out.body, { searchLocationId: '1001', startBusinessDate: yesterday, endBusinessDate: yesterday, discountId: '7001' });
  assert.deepEqual(out.requests.map(request => `${request.method} ${new URL(request.url).pathname.slice(BASE.length + 1)}`), ['GET locations', 'GET 1001/discounts', 'POST 11130']);
});
