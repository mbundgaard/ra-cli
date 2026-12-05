import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setup, tokens } from './helpers.mjs';
import { NO_DATA, answer, component, dates, definitionOf, filtersAnswer, groupAnswers, locationsAnswer, orderChannelsAnswer, parameter, revenueCentersAnswer, row, standard, topic } from './report-fixtures.mjs';

const BASE = '/test-enterprise/reports/v1/reports';
const tile = topic(1, 'primary', { rawData: [row([['Synthetic Net'], ['987654.32', 'currency']])] });
const definition = definitionOf(standard, [component(901, 'Synthetic Totals', 'oj-sm-4'), component(902, 'Synthetic Share', 'oj-sm-8'), component(903, 'Synthetic Hours', 'oj-sm-12')]);
const answers = { 901: answer([tile]), 902: answer([topic(2, 'pie', { rawData: [{ name: 'Synthetic Æ', items: ['700'] }, { name: 'Synthetic Ø', items: ['300'] }], dataType: 'currency' })]), 903: NO_DATA };
const catalogue = { items: [
  { reportId: '7', reportShortName: 'Synthetic Daily Report', description: 'Synthetic totals', category: 'Summary', isBlocked: '0' },
  { reportId: '8', reportShortName: 'Synthetic Tender Report', description: 'Synthetic payments (Inclusive Tax)', category: 'Payments', isBlocked: '1' },
  { reportId: '9', reportShortName: 'Synthetic Daily Comparison', description: 'Two synthetic periods side by side', category: 'Summary', isBlocked: '0' }], count: 3 };

// Serves the catalogue, definitions, lists of choices and part answers; records every body sent to generate.
async function server(t, overrides = {}) {
  const bodies = [];
  const s = await setup(t, async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer synthetic-id'); assert.equal(req.headers.cookie, undefined);
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString(), [, kind, id, part] = /^\/([A-Za-z]+)(?:\/myreports)?(?:\/(\d+))?(?:\/(\d+))?(?:\?.*)?$/.exec(req.url.slice(BASE.length)) ?? [];
    const send = value => res.end(typeof value === 'string' ? value : JSON.stringify(value));
    if (req.url === `${BASE}/browseReports`) return send(overrides.catalogue ?? catalogue);
    if (kind === 'filters') return send(overrides.filters ?? filtersAnswer);
    if (kind === 'locOrgHierarchy') return send(locationsAnswer);
    if (kind === 'rvcHierarchy') { assert.deepEqual(Object.keys(JSON.parse(body)), ['locationIdList']); return send(revenueCentersAnswer); }
    if (kind === 'orderChannel') { assert.deepEqual(Object.keys(JSON.parse(body)), ['locationIdList']); return send(orderChannelsAnswer); }
    if (kind in groupAnswers) { assert.match(req.url, /\?limit=1000&offset=0$/); return send(groupAnswers[kind]); }
    if (kind === 'generate') {
      assert.equal(req.method, 'POST'); assert.equal(req.headers['content-type'], 'application/json');
      bodies.push(body);
      const reply = overrides.part?.(part);
      if (reply) { res.writeHead(reply.status ?? 200); return res.end(reply.body); }
      return send(answers[part] ?? NO_DATA);
    }
    const found = (overrides.definitions ?? { 7: definition })[req.url.slice(BASE.length + 1)];
    if (!found) { res.writeHead(404); return res.end('{"code":"SYNTHETIC_MISSING"}'); }
    send(found);
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return { ...s, bodies };
}
const data = result => JSON.parse(result.stdout).data;
const exists = file => fs.access(file).then(() => true, () => false);
const short = call => call.slice(BASE.length + 1);

test('reports list and find use a saved catalogue and mark what the account may not view', async t => {
  const s = await server(t);
  const list = await s.run(['reports', 'list']);
  assert.equal(list.code, 0, list.stderr); assert.equal(data(list).catalogue.from, 'oracle'); assert.equal(data(list).count, 3); assert.equal(data(list).notAllowed, 1);
  assert.deepEqual(data(list).categories, [{ category: 'Payments', reports: 1, notAllowed: 1 }, { category: 'Summary', reports: 2 }]);
  const category = await s.run(['reports', 'list', '--category', 'summary']);
  assert.equal(data(category).catalogue.from, 'cache'); assert.equal(data(category).category, 'Summary');
  assert.deepEqual(data(category).reports, [{ id: 9, name: 'Synthetic Daily Comparison', description: 'Two synthetic periods side by side' }, { id: 7, name: 'Synthetic Daily Report', description: 'Synthetic totals' }]);
  const found = await s.run(['reports', 'find', ' tender ']);
  assert.deepEqual(data(found).reports, [{ id: 8, name: 'Synthetic Tender Report', description: 'Synthetic payments (Inclusive Tax)', category: 'Payments', allowed: false }]);
  assert.match(found.stderr, /report catalogue from cache, fetched .*--refresh fetches it again/);
  assert.equal((await s.run(['reports', 'list', '--category', 'Nope'])).code, 6); assert.equal((await s.run(['reports', 'find', ' '])).code, 6);
  assert.equal(data(await s.run(['reports', 'find', 'tender', '--dry-run'])).catalogue.from, 'cache');
  assert.deepEqual(s.calls, [`${BASE}/browseReports`]);
  assert.equal(data(await s.run(['reports', 'list', '--refresh'])).catalogue.from, 'oracle'); assert.equal(s.calls.length, 2);
});

test('a catalogue the CLI cannot read is not saved', async t => {
  const s = await server(t, { catalogue: { items: 'private-shape' } });
  for (let attempt = 0; attempt < 2; attempt++) assert.equal((await s.run(['reports', 'list'])).code, 11);
  assert.equal(s.calls.length, 2);
});

test('reports show describes one report and gives the command that runs it', async t => {
  const custom = { searchId: '11', defaultParams: [], isRequired: '1', customizedParams: { label: 'Other Filters', postData: { count: '' }, rawData: [{ groupLabel: 'Count', isPreSelect: 'false', maximumSelection: -1,
    formFields: [{ name: 'count', label: 'Number of Items', type: 'input', value: '', options: [] }, { name: 'tender', label: 'Tender', type: 'dropdown', value: '', options: [{ label: 'Synthetic Cash', value: '71' }] }] }] } };
  const compare = definitionOf([dates({ isCompareEnabled: '1', defaultParams: ['Yesterday', 'SameDayLastWeek'] }), parameter('2', 'Locations', { isPreSelect: 'true' }), custom], [component(911, 'Synthetic Compared', ''), component(912, 'Synthetic Stock', '', { isBlocked: '1' })], '9');
  const s = await server(t, { definitions: { 7: definition, 9: compare, 8: definitionOf([parameter('7', 'Pay Period')], undefined, '8') } });
  const show = await s.run(['reports', 'show', '7']);
  assert.equal(show.code, 0, show.stderr);
  assert.deepEqual(data(show).report, { id: 7, title: 'Synthetic Daily Report', runnable: true, parts: ['Synthetic Totals', 'Synthetic Share', 'Synthetic Hours'],
    parameters: [{ name: 'Business Dates', kind: 'businessDate', option: '--date', required: true }, { name: 'Locations', kind: 'locations', option: '--location', default: 'all' },
      { name: 'Revenue Centers', kind: 'revenueCenters', option: '--revenue-center', default: 'all' }, { name: 'Day Parts', kind: 'dayParts', option: '--day-part', default: 'all' }] });
  assert.equal(data(show).run, 'ra reports run 7 --date <yyyy-MM-dd>');
  assert.ok(show.stdout.split('\n').includes('        { "name": "Locations", "kind": "locations", "option": "--location", "default": "all" },'));
  assert.doesNotMatch(show.stdout, /90[1-3]/); // part IDs are Oracle's business, not the caller's
  const compared = data(await s.run(['reports', 'show', '9']));
  assert.equal(compared.run, 'ra reports run 9 --date <yyyy-MM-dd> --date <yyyy-MM-dd> --location <id> --set count=<value> --set tender=<value>');
  assert.deepEqual(compared.report.partsNotAllowed, ['Synthetic Stock']); assert.deepEqual(compared.report.parts, ['Synthetic Compared']);
  // Oracle marks the parameter required: every field without a default must be set. Choices are counted here and listed by reports options.
  assert.deepEqual(compared.report.parameters[2].fields, [{ name: 'count', label: 'Number of Items', type: 'text', required: true }, { name: 'tender', label: 'Tender', type: 'choice', multiple: true, required: true, choices: 1 }]);
  const refused = data(await s.run(['reports', 'show', '8']));
  assert.equal(refused.report.runnable, false); assert.equal(refused.run, null); assert.deepEqual(refused.report.reasons, ['Pay Period: choosing a pay period is not supported yet']);
  assert.equal((await s.run(['reports', 'show', '7', '--raw'])).stdout, JSON.stringify(definition));
  assert.equal((await s.run(['reports', 'show', '404'])).code, 11);
  for (const bad of ['0', 'x', '7.5', '../7']) assert.equal((await s.run(['reports', 'show', bad])).code, 6);
});

test('reports options lists the choices Oracle offers for each option', async t => {
  const full = definitionOf([...standard, parameter('4', 'Order Types'), parameter('5', 'Menu Items'), parameter('13', 'Order Channel')]);
  const s = await server(t, { definitions: { 7: full } });
  const result = await s.run(['reports', 'options', '7']);
  assert.equal(result.code, 0, result.stderr);
  const options = Object.fromEntries(data(result).options.map(option => [option.option, option]));
  assert.deepEqual(Object.keys(options), ['--date', '--location', '--revenue-center', '--day-part', '--order-type', '--major-group', '--family-group', '--menu-item', '--order-channel']);
  assert.deepEqual(options['--order-channel'].choices, [{ id: '81', name: 'Synthetic Counter' }, { id: '82', name: 'Synthetic App' }]);
  assert.deepEqual(options['--day-part'].choices, [{ name: 'Synthetic Lunch', start: '11:00 AM', end: '2:59 PM', days: ['Monday', 'Tuesday'] }, { name: 'Synthetic Dinner Æ' }]);
  assert.deepEqual(options['--date'].presets, [{ name: 'Yesterday', title: 'Yesterday', from: '2026-01-30' }, { name: 'LastMonth', title: 'Last Month', from: '2025-12-01', to: '2025-12-31' }]);
  assert.deepEqual(options['--location'].choices, [{ id: '11', name: 'Synthetic North' }, { id: '12', name: 'Synthetic South' }]);
  assert.deepEqual(options['--revenue-center'].choices, [{ id: '21', name: 'Synthetic Bar' }, { id: '22', name: 'Synthetic Æ Café' }]);
  assert.deepEqual(options['--order-type'].choices.map(choice => choice.id), ['41', '42']); assert.deepEqual(options['--major-group'].choices.map(choice => choice.name), ['Synthetic Food', 'Synthetic Drinks']);
  assert.equal(options['--menu-item'].choices, 'listed with --menu-items');
  assert.ok(result.stdout.split('\n').includes('          { "id": "11", "name": "Synthetic North" },'));
  // Each list is read once; menu items only when asked for.
  assert.deepEqual(s.calls.map(short), ['7', 'filters/myreports/7', 'locOrgHierarchy/7', 'rvcHierarchy/7', 'majorGroups/7?limit=1000&offset=0', 'familyGroups/7?limit=1000&offset=0', 'orderChannel/7']);
  assert.deepEqual(data(await s.run(['reports', 'options', '7', '--menu-items'])).options.at(-2).choices, [{ id: '61', name: 'Synthetic Soup' }, { id: '62', name: 'Synthetic Bread' }]);
  assert.equal(s.bodies.length, 0);
  assert.equal((await s.run(['reports', 'options', '7', '--dry-run'])).code, 0);
});

test('reports run asks for every part once, saves a PDF and prints only a receipt', async t => {
  const s = await server(t), out = path.join(s.directory, 'synthetic.pdf');
  const result = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', out]);
  assert.equal(result.code, 0, result.stderr);
  // "All" needs no list: the definition, then one request per part.
  assert.deepEqual(s.calls.map(short), ['7', 'generate/7/901', 'generate/7/902', 'generate/7/903']);
  assert.equal(new Set(s.bodies).size, 1);
  assert.deepEqual(JSON.parse(s.bodies[0]).businessDateSelection, { selectionLabels: ['2026-01-31'], selectionSystemTypes: ['Selection1'], selectionValueTypes: [2], selectionDisplay: ['01/31/2026'], selectionValues: [['2026-01-31']] });
  const receipt = data(result), pdf = await fs.readFile(out);
  assert.equal(receipt.file, out); assert.equal(receipt.bytes, pdf.length); assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(receipt.pages >= 2); assert.equal(receipt.parts, 3); assert.equal(receipt.title, 'Synthetic Daily Report'); assert.equal(receipt.report, 7);
  assert.deepEqual(receipt.partsWithoutData, ['Synthetic Hours']); assert.equal(receipt.partsWithErrors, undefined);
  assert.deepEqual(receipt.parameters, [{ name: 'Business Dates', value: '2026-01-31' }, { name: 'Locations', value: 'All' }, { name: 'Revenue Centers', value: 'All' }, { name: 'Day Parts', value: 'All' }]);
  // The report's figures go into the PDF only, never to the terminal.
  for (const stream of [result.stdout, result.stderr]) assert.doesNotMatch(stream, /987|Synthetic Net|700/);
  assert.match(result.stderr, /\[ra reports run\] 3 of 3 parts received/);

  // An existing file stops the command after the definition and before anything is run.
  const calls = s.calls.length;
  const again = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', out]);
  assert.equal(again.code, 6); assert.match(again.stderr, /exists; nothing was run/); assert.equal(s.calls.length, calls + 1);
  const forced = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', out, '--force', '--locale', 'da-DK', '--page', 'letter']);
  assert.equal(forced.code, 0, forced.stderr); assert.equal(data(forced).parameters[0].value, '31.01.2026');
});

test('reports run with choices: the lists are read, the IDs checked, and the names shown', async t => {
  const s = await server(t), out = path.join(s.directory, 'chosen.pdf');
  const result = await s.run(['reports', 'run', '7', '--date', 'last-month', '--location', '12', '--revenue-center', '22,21', '--day-part', 'synthetic LUNCH', '--out', out, '--quiet']);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(s.calls.map(short).slice(0, 4), ['7', 'locOrgHierarchy/7', 'filters/myreports/7', 'rvcHierarchy/7']); // locations first: other lists are read within them
  const body = JSON.parse(s.bodies[0]);
  assert.deepEqual(body.businessDateSelection.selectionSystemTypes, ['LastMonth']); assert.deepEqual(body.businessDateSelection.selectionValueTypes, [3]);
  assert.deepEqual(body.locationSelection, { locationHid: 6, locationIdList: [[12]] }); assert.deepEqual(body.rvcSelection.revCenterIdList, [['22', '21']]); assert.deepEqual(body.dayPartSelection.dayPartsIdList, [['synthetic lunch']]);
  assert.deepEqual(data(result).parameters.slice(0, 3), [{ name: 'Business Dates', value: 'Last Month (2025-12-01 - 2025-12-31)' }, { name: 'Locations', value: 'Synthetic South' }, { name: 'Revenue Centers', value: 'Synthetic Æ Café, Synthetic Bar' }]);
  // An ID Oracle does not list, or an option the report does not take, stops before anything is run.
  const sent = s.bodies.length;
  for (const [args, pattern] of [[['--location', '99'], /--location 99 is not one of the locations/], [['--order-type', '41'], /it does not take --order-type/], [['--date', '2026-01-30'], /give --date once/]]) {
    const refused = await s.run(['reports', 'run', '7', '--date', '2026-01-31', ...args, '--out', path.join(s.directory, 'refused.pdf')]);
    assert.equal(refused.code, 6); assert.match(refused.stderr, pattern); assert.match(refused.stderr, /ra reports options 7 for the choices/);
  }
  assert.equal(s.bodies.length, sent); assert.equal(await exists(path.join(s.directory, 'refused.pdf')), false);
});

test('reports run saves to the current folder under the report\'s name and dates by default', async t => {
  const s = await server(t);
  const child = spawn(process.execPath, [path.resolve('tests/cli-runner.mjs'), s.directory, 'reports', 'run', '7', '--date', '2026-01-01..2026-01-31', '--quiet'], { cwd: s.directory });
  const out = []; child.stdout.on('data', chunk => out.push(chunk));
  assert.equal(await new Promise(resolve => child.on('close', resolve)), 0);
  const file = path.join(s.directory, 'synthetic-daily-report-2026-01-01_2026-01-31.pdf');
  assert.equal(await fs.realpath(JSON.parse(Buffer.concat(out).toString()).data.file), await fs.realpath(file));
});

test('a failed part stops the run: Oracle\'s answer unchanged, no PDF, no retry', async t => {
  for (const [reply, code, stdout] of [[{ status: 500, body: '{"code":"SYNTHETIC_FAILED"}' }, 11, '{"code":"SYNTHETIC_FAILED"}'], [{ status: 401, body: 'denied' }, 9, 'denied'], [{ body: 'not json' }, 11, '']]) {
    const s = await server(t, { part: id => id === '902' ? reply : undefined }), out = path.join(s.directory, 'failed.pdf');
    const result = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', out]);
    assert.equal(result.code, code); assert.equal(result.stdout, stdout); assert.equal(await exists(out), false);
    assert.deepEqual(s.calls.map(short), ['7', 'generate/7/901', 'generate/7/902']);
    assert.match(result.stderr, reply.status ? /part 2 of 3 \(Synthetic Share\) failed; Oracle's answer is printed unchanged\. No PDF was saved and nothing was run again/ : /part 2 of 3 \(Synthetic Share\) is not JSON; no PDF was saved/);
  }
});

test('an error Oracle reports inside a part, and parts the account may not view, are named in the receipt', async t => {
  const custom = { searchId: '11', defaultParams: [], isRequired: '0', customizedParams: { label: 'Other Filters', postData: { groupby: '' }, rawData: [{ groupLabel: 'G', isPreSelect: 'false', maximumSelection: -1,
    formFields: [{ name: 'groupby', label: 'Group by', type: 'dropdown', value: '', isMultiSelect: false, options: [{ label: 'Date', value: 'date' }] }] }] } };
  const mixed = definitionOf([dates(), custom], [component(901, 'Synthetic Totals', 'oj-sm-6'), component(902, 'Synthetic Share', 'oj-sm-6'), component(904, 'Synthetic Stock', 'oj-sm-12', { isBlocked: '1' })]);
  const s = await server(t, { definitions: { 7: mixed }, part: id => id === '902' ? { body: '{"reportMsg":"Database Query Error","code":"QE019"}' } : undefined });
  const result = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', path.join(s.directory, 'mixed.pdf'), '--quiet']);
  assert.equal(result.code, 0, result.stderr);
  const receipt = data(result);
  assert.equal(receipt.parts, 2); assert.deepEqual(receipt.partsWithErrors, [{ part: 'Synthetic Share', message: 'Database Query Error (QE019)' }]);
  assert.deepEqual(receipt.partsNotAllowed, ['Synthetic Stock']); assert.equal(receipt.partsWithoutData, undefined);
  assert.match(receipt.hint, /these fields of the report were left unset: groupby/);
  assert.deepEqual(s.calls.map(short), ['7', 'generate/7/901', 'generate/7/902']); // the blocked part is not run
  assert.deepEqual(JSON.parse(s.bodies[0]).customizedParamSelection, { groupby: '' });
});

test('reports run checks its arguments offline, and a dry run sends nothing', async t => {
  const s = await server(t);
  for (const bad of [['--date', '2026-02-30'], ['--date', '2026-01-31..2026-01-01'], ['--date', '2026-01-31', '--page', 'a3'], ['--date', '2026-01-31', '--locale', 'not a locale']])
    assert.equal((await s.run(['reports', 'run', '7', ...bad])).code, 6, bad.join(' '));
  assert.equal((await s.run(['reports', 'run', 'x', '--date', '2026-01-31'])).code, 6);
  const dry = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--dry-run']);
  assert.equal(dry.code, 0); assert.equal(data(dry).networkSent, false);
  assert.deepEqual(data(dry).requests.map(request => [request.method, new URL(request.url).pathname]), [['GET', `${BASE}/7`], ['POST', `${BASE}/generate/7/%3Cpart%20id%3E`]]);
  for (const args of [['reports', 'list', '--dry-run'], ['reports', 'show', '7', '--dry-run']]) assert.equal((await s.run(args)).code, 0);
  assert.equal(s.calls.length, 0);
});
