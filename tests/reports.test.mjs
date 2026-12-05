import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setup, tokens } from './helpers.mjs';
import { businessDate, describeReport, findReports, planRun, summarizeCatalogue } from '../dist/report-params.js';
import { MAX_ROWS, ReportInputError, formatValue, numberLocale, readReport } from '../dist/report-model.js';
import { renderReport } from '../dist/report-pdf.js';

// Everything here is invented: names, IDs and figures. No customer data belongs in tests.
const BASE = '/test-enterprise/reports/v1/reports';
const parameter = (searchId, searchParamsName, extra = {}) => ({ searchId, searchParamsName, defaultParams: ['All'], isCompareEnabled: '0', paramSelectionType: 2, isPreSelect: 'false', ...extra });
const component = (componentId, componentTitle, layout) => ({ componentId: String(componentId), componentTitle, componentReportPath: 'Synthetic', layout, isBlocked: 'false', invalidPermissions: [] });
const definitionOf = (searchParams, components = [component(901, 'Synthetic Totals', 'oj-sm-4')], reportId = '7') =>
  ({ report: { reportId, reportPath: 'Synthetic_RPT', reportTitle: 'Synthetic Daily Report', searchParams, reportComponents: [{ components, supplements: [] }] } });
const standard = [parameter('1', 'Business Dates', { defaultParams: ['MostRecentOperations'] }), parameter('2', 'Locations'), parameter('3', 'Revenue Centers'), parameter('6', 'Day Parts')];
const definition = definitionOf(standard, [
  component(901, 'Synthetic Totals', 'oj-sm-4'), component(902, 'Synthetic Metrics', 'oj-sm-8'), component(903, 'Synthetic Share', 'oj-sm-3'),
  component(904, 'Synthetic Wide Table', 'oj-sm-9'), component(905, 'Synthetic Bars', 'oj-sm-12'), component(906, 'Synthetic Hours', 'oj-sm-12'), component(907, 'Synthetic Notes', 'oj-sm-12')]);

const format = (dataType, alignment = 'right', more = {}) => ({ dataType, decimalPlaces: dataType === 'currency' ? -1 : 0, alignment, indentLevel: 0, suppressZeros: false, suppressFormatting: false, ...more });
const row = (cells, classes, children) => ({ attr: { id: 0, ...Object.fromEntries(cells.map(([value], index) => [`col-${index}`, value])),
  formatting: Object.fromEntries(cells.map(([, type, more], index) => [`col-${index}`, format(type ?? 'text', type && type !== 'text' ? 'right' : 'left', more)])), ...(classes ? { classes } : {}) }, ...(children ? { children } : {}) });
const answer = topics => ({ reportId: '7', reportName: 'Synthetic', searchParams: [{ paramName: 'Business Dates', paramValue: 'MostRecentOperations,' }], topicReport: topics });
const wideHeader = Object.fromEntries(Array.from({ length: 13 }, (_, index) => [`col-${index}`, index ? `Synthetic Figure ${index}` : 'Synthetic Name']));
const wideRow = (name, base, classes, children) => row([[name], ...Array.from({ length: 12 }, (_, index) => [String(base + index * 1.25), index % 3 === 2 ? 'percent' : 'currency'])], classes, children);
const answers = {
  901: answer([{ name: 'tile', type: 1, typeProperty: 'primary', layout: 'oj-sm-12', data: { rawData: [row([['Synthetic Net'], ['987654.32', 'currency']]), row([['Synthetic Margin'], ['0.255', 'percent']])] } }]),
  902: answer([
    { name: 'titleframev', type: 5, typeProperty: 'titleLink', layout: 'oj-sm-12', data: { rawData: [row([['Run Another Report']], { 'col-0': 'header_bare' })] } },
    { name: 'mainframev', type: 3, typeProperty: 'grid', layout: 'oj-sm-12', data: { rawData: [
      row([['Name'], ['Amount']], { 'col-0': 'gridheader1', 'col-1': 'gridheader1' }),
      row([['Synthetic Gross'], ['1500', 'currency']], { 'col-0': 'grid_total' }),
      row([['Synthetic Discounts', 'text', { indentLevel: 2 }], ['-25.5', 'currency']], { 'col-0': 'indent_2' }),
      row([[''], ['']]), row([[''], ['']]),
      row([['Synthetic Result'], ['1474.5', 'currency']], { 'col-0': 'grid_header_generic' }),
      row([[''], ['']])] } }]),
  903: answer([{ name: 'chartframe', type: 2, typeProperty: 'pie', layout: 'oj-sm-12', data: { rawData: [{ name: 'Synthetic Æ', items: ['700'] }, { name: 'Synthetic Ø', items: ['300'] }], hoverSeriesLabel: 'Synthetic Group', hoverValueLabel: 'Amount', dataType: 'currency' } }]),
  904: answer([{ name: 'mainframe', type: 3, typeProperty: 'table', layout: 'oj-sm-12', data: { tableHeader: wideHeader,
    rawData: [wideRow('Synthetic Total', 1000, { 'col-0': 'header_0' }, [wideRow('Synthetic Group Å', 600, { 'col-0': 'header_1 indent_3' }, [wideRow('Synthetic Item', 200, { 'col-0': 'indent_6' })])])] } }]),
  905: answer([{ name: 'chartframe', type: 6, typeProperty: 'bar', layout: 'oj-sm-12', data: { rawData: [{ name: 'Synthetic One', items: ['120'] }, { name: 'Synthetic Two', items: ['-40'] }], groupData: ['Synthetic Groups'], yAxisTitle: 'Synthetic Amount', hoverSeriesLabel: 'Synthetic Group', dataType: 'currency' } }]),
  906: { reportMsg: 'No information is available for the selected range', code: 'QE020' },
  907: answer([{ name: 'mainframev', type: 3, typeProperty: 'grid', layout: 'oj-sm-12', data: { rawData: [row([['A synthetic note of running text.']], { 'col-0': 'empty_cell_col' })] } }]),
};
const answerMap = () => new Map(Object.entries(answers));
const options = { page: 'A4', printedAt: '2026-01-31 08:00', parameters: [{ name: 'Business Dates', value: '2026-01-31' }, { name: 'Locations', value: 'All' }], locale: 'invariant', customer: 'Synthetic Æ' };
const catalogue = { items: [
  { reportId: '7', reportShortName: 'Synthetic Daily Report', description: 'Synthetic totals', category: 'Summary', categoryId: '1' },
  { reportId: '8', reportShortName: 'Synthetic Tender Report', description: 'Synthetic payments (Inclusive Tax)', category: 'Payments', categoryId: '2' },
  { reportId: '9', reportShortName: 'Synthetic Daily Comparison', description: 'Two synthetic periods side by side', category: 'Summary', categoryId: '1' },
  { reportId: 'not-a-number', reportShortName: 'Ignored', description: '', category: 'Summary' }], count: 4 };

// Serves the catalogue, definitions and component answers; records every POST body.
async function server(t, overrides = {}) {
  const bodies = [];
  const s = await setup(t, async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer synthetic-id'); assert.equal(req.headers.cookie, undefined);
    if (req.method === 'GET' && req.url === `${BASE}/browseReports`) { res.end(JSON.stringify(overrides.catalogue ?? catalogue)); return; }
    if (req.method === 'GET') { const id = req.url.slice(BASE.length + 1); const found = (overrides.definitions ?? { 7: definition })[id]; if (!found) { res.writeHead(404); res.end('{"code":"SYNTHETIC_MISSING"}'); return; } res.end(typeof found === 'string' ? found : JSON.stringify(found)); return; }
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    bodies.push(Buffer.concat(chunks).toString());
    assert.equal(req.headers['content-type'], 'application/json');
    const id = req.url.split('/').pop(), reply = overrides.component?.(id);
    if (reply) { res.writeHead(reply.status ?? 200); res.end(reply.body); return; }
    res.end(JSON.stringify(answers[id]));
  });
  await s.store.mutate(async profile => { profile.tokens = tokens(); });
  return { ...s, bodies };
}
const data = result => JSON.parse(result.stdout).data;
const exists = file => fs.access(file).then(() => true, () => false);

test('report values are formatted by data type and locale', () => {
  const f = (raw, type, decimals = -1, locale = 'invariant') => formatValue(raw, type, decimals, false, false, locale);
  assert.equal(f('1234.5', 'currency'), '1,234.50'); assert.equal(f('1234.5', 'currency', -1, 'da-DK'), '1.234,50');
  assert.equal(f('-0.001', 'currency'), '0.00'); assert.equal(f('1234.567', 'numeric', 1), '1,234.6'); assert.equal(f('1234.5', 'integer'), '1,235');
  assert.equal(f('0.255', 'percent'), '25.50%'); assert.equal(f('0.255', 'percent', 0, 'da-DK'), '25,50%'); assert.equal(f('0.255', 'percent', 1), '25.5%');
  assert.equal(f('1.5', 'minute-second'), '1:30'); assert.equal(f('1.5', 'hour-min-sec'), '1:30:00'); assert.equal(f('-0.5', 'hour-min-sec'), '-0:30:00');
  assert.equal(f('45', 'period-start'), '11:00'); assert.equal(f('1', 'period-hour'), '00:00'); assert.equal(f('97', 'period-start'), '97');
  assert.equal(f('Synthetic', 'text'), 'Synthetic'); assert.equal(f('n/a', 'currency'), 'n/a'); assert.equal(f('', 'currency'), ''); assert.equal(f('5', 'unknown-type'), '5');
  assert.equal(formatValue('0', 'currency', -1, true, false, 'invariant'), ''); assert.equal(formatValue('1234.5', 'currency', -1, false, true, 'invariant'), '1234.5');
  assert.equal(numberLocale('invariant'), 'en-US'); assert.equal(numberLocale('da-DK'), 'da-DK');
  for (const bad of ['', 'not a locale', 'x', '../da']) assert.throws(() => numberLocale(bad), ReportInputError, bad);
});

test('the reader turns Oracle\'s answer into a plain description of the document', () => {
  const doc = readReport(definition, answerMap());
  assert.equal(doc.title, 'Synthetic Daily Report'); assert.deepEqual(doc.warnings, []);
  assert.deepEqual(doc.components.map(part => [part.id, part.title, part.width]), [['901', 'Synthetic Totals', 4], ['902', 'Synthetic Metrics', 8], ['903', 'Synthetic Share', 3],
    ['904', 'Synthetic Wide Table', 9], ['905', 'Synthetic Bars', 12], ['906', 'Synthetic Hours', 12], ['907', 'Synthetic Notes', 12]]);
  const [tile, grid, pie, wide, bar, hours, notes] = doc.components.map(part => part.blocks);
  assert.deepEqual(tile, [{ kind: 'table', look: 'tile', columns: 2, rows: [
    { depth: 0, cells: [{ text: 'Synthetic Net', right: false, emphasis: 'normal', indent: 0 }, { text: '987,654.32', right: true, emphasis: 'normal', indent: 0 }] },
    { depth: 0, cells: [{ text: 'Synthetic Margin', right: false, emphasis: 'normal', indent: 0 }, { text: '25.50%', right: true, emphasis: 'normal', indent: 0 }] }] }]);
  // The link to another report is dropped; the first grid row becomes the repeating header,
  // which takes the side of its figures; blank rows at the end and doubled blanks go.
  assert.equal(grid.length, 1);
  assert.deepEqual(grid[0].header.map(cell => [cell.text, cell.right, cell.emphasis]), [['Name', false, 'columnHeader'], ['Amount', true, 'columnHeader']]);
  assert.deepEqual(grid[0].rows.map(line => line.cells.map(cell => `${cell.text}|${cell.emphasis}|${cell.indent}`)), [
    ['Synthetic Gross|strong|0', '1,500.00|normal|0'], ['Synthetic Discounts|normal|2', '-25.50|normal|0'], ['|normal|0', '|normal|0'],
    // A total line whose label alone carries the heading look is set strong as a whole.
    ['Synthetic Result|strong|0', '1,474.50|strong|0']]);
  assert.deepEqual(pie, [{ kind: 'chart', chart: 'pie', dataType: 'currency', valueTitle: 'Amount', categoryTitle: 'Synthetic Group',
    points: [{ name: 'Synthetic Æ', value: 700, text: '700.00' }, { name: 'Synthetic Ø', value: 300, text: '300.00' }] }]);
  assert.equal(wide[0].columns, 13); assert.equal(wide[0].header.length, 13); assert.equal(wide[0].header[1].right, true);
  assert.deepEqual(wide[0].rows.map(line => [line.depth, line.cells[0].text, line.cells[0].emphasis, line.cells[0].indent]), [[0, 'Synthetic Total', 'strong', 0], [1, 'Synthetic Group Å', 'strong', 3], [2, 'Synthetic Item', 'normal', 6]]);
  assert.equal(wide[0].rows[0].cells[3].text, '100,250.00%');
  assert.deepEqual(bar[0].points.map(point => [point.name, point.value, point.text]), [['Synthetic One', 120, '120.00'], ['Synthetic Two', -40, '-40.00']]);
  assert.equal(bar[0].chart, 'bar'); assert.equal(bar[0].valueTitle, 'Synthetic Amount');
  assert.deepEqual(hours, [{ kind: 'message', text: 'No information is available for the selected range', muted: true }]);
  assert.deepEqual(notes, [{ kind: 'message', text: 'A synthetic note of running text.', muted: false }]);
  assert.equal(doc.rows, 13);
  assert.equal(readReport(definition, answerMap(), 'da-DK').components[0].blocks[0].rows[0].cells[1].text, '987.654,32');
});

test('the reader shows what it cannot draw as a table, and refuses what it cannot read', () => {
  const one = definitionOf(standard);
  const grouped = answer([{ type: 7, typeProperty: 'bar', data: { dataType: 'integer', groupData: ['Synthetic Mon', 'Synthetic Tue'], hoverGroupLabel: 'Day', hoverSeriesLabel: 'Series', yAxisTitle: 'Count',
    rawData: [{ name: 'Synthetic A', items: ['1', '2'] }, { name: 'Synthetic B', items: ['3', '4'] }] } }]);
  const doc = readReport(one, new Map([['901', grouped]]));
  assert.deepEqual(doc.warnings, ['a chart with several series is shown as a table of its values']);
  const table = doc.components[0].blocks[0];
  assert.equal(table.kind, 'table'); assert.deepEqual(table.header.map(cell => cell.text), ['Day', 'Series', 'Count']);
  assert.deepEqual(table.rows.map(line => line.cells.map(cell => cell.text)), [['Synthetic Mon', 'Synthetic A', '1'], ['Synthetic Mon', 'Synthetic B', '3'], ['Synthetic Tue', 'Synthetic A', '2'], ['Synthetic Tue', 'Synthetic B', '4']]);
  // One series over several groups is a bar per group.
  const perGroup = readReport(one, new Map([['901', answer([{ type: 6, typeProperty: 'bar', data: { groupData: ['Synthetic Mon', 'Synthetic Tue'], rawData: [{ name: 'Synthetic A', items: ['1', '2'] }] } }])]]));
  assert.deepEqual(perGroup.components[0].blocks[0].points.map(point => point.name), ['Synthetic Mon', 'Synthetic Tue']);
  assert.deepEqual(readReport(one, new Map([['901', answer([{ type: 42, typeProperty: 'new', data: { rawData: ['x'] } }])]])).warnings, ['component 901: unknown content type 42/new, shown plainly']);
  assert.throws(() => readReport(one, new Map()), /No answer was received for report component 901/);
  assert.throws(() => readReport({ report: {} }, new Map()), ReportInputError);
  assert.throws(() => readReport(one, new Map([['901', answer([])]]), 'nonsense locale'), ReportInputError);
  const many = Array.from({ length: MAX_ROWS + 1 }, () => row([['Synthetic']]));
  assert.throws(() => readReport(one, new Map([['901', answer([{ type: 3, typeProperty: 'grid', data: { rawData: many } }])]])), /more than 20,000 rows/);
});

test('a report\'s parameters are described and the request is built without guessing', () => {
  assert.deepEqual(describeReport(definition, 7), { id: 7, title: 'Synthetic Daily Report', runnable: true,
    parameters: [{ name: 'Business Dates', kind: 'businessDate', given: '--date' }, { name: 'Locations', kind: 'locations', given: 'all' },
      { name: 'Revenue Centers', kind: 'revenueCenters', given: 'all' }, { name: 'Day Parts', kind: 'dayParts', given: 'all' }],
    components: [901, 902, 903, 904, 905, 906, 907].map((id, index) => ({ id, title: definition.report.reportComponents[0].components[index].componentTitle })) });
  const all = definitionOf([...standard, parameter('4', 'Order Types'), parameter('5', 'Menu Items')]);
  const plan = planRun(all, 7, '2026-01-31');
  assert.deepEqual(JSON.parse(plan.body), {
    businessDateSelection: { selectionLabels: ['Selection1'], selectionSystemTypes: ['Selection1'], selectionValueTypes: [2], selectionDisplay: ['01/31/2026'], selectionValues: [['2026-01-31']] },
    locationSelection: { locationHid: '', locationIdList: [['All']] },
    rvcSelection: { revCenterHid: '', revCenterIdList: [['All']], revCenterSelectionName: [['All']], revCenterSelectionText: [['All']] },
    dayPartSelection: { dayPartsIdList: [['All']], dayPartsSelectionName: [['All']], dayPartsSelectionText: [['All']] },
    orderTypeSelection: { orderTypeIdList: [['All']], orderTypeSelectionName: [['All']], orderTypeSelectionText: [['All']] },
    menuItemSelection: { hierarchyValue: '-1', menuItemIdList: [['All']], menuItemSelectionName: [['All']], menuItemSelectionText: [['All']], menuitemFilterType: 'majorGroupID' } });
  assert.deepEqual(plan.shown, [{ name: 'Business Dates', value: '2026-01-31' }, { name: 'Locations', value: 'All' }, { name: 'Revenue Centers', value: 'All' }, { name: 'Day Parts', value: 'All' },
    { name: 'Order Types', value: 'All' }, { name: 'Menu Items', value: 'All' }]);
  assert.deepEqual(planRun(definition, 7, '2026-01-31', iso => `shown ${iso}`).shown[0], { name: 'Business Dates', value: 'shown 2026-01-31' });
  // Only declared parameters are sent, and a report without a date takes none.
  const undated = definitionOf([parameter('2', 'Locations')]);
  assert.deepEqual(JSON.parse(planRun(undated, 7, undefined).body), { locationSelection: { locationHid: '', locationIdList: [['All']] } });
  assert.throws(() => planRun(undated, 7, '2026-01-31'), error => error.exitCode === 6 && /takes no business date/.test(error.message));
  assert.throws(() => planRun(definition, 7, undefined), error => error.exitCode === 6 && /needs --date/.test(error.message));
  for (const [params, reason] of [
    [[parameter('11', 'Synthetic Custom')], /Synthetic Custom: this kind of parameter is not supported yet/], [[parameter('13', 'Order Channels')], /not supported yet/], [[parameter('99', 'Synthetic New')], /not known to the CLI/],
    [[parameter('1', 'Business Dates', { isCompareEnabled: '1' })], /compares two selections/], [[parameter('2', 'Locations', { paramSelectionType: 1 })], /one choice only/],
    [[parameter('3', 'Revenue Centers', { maximumSelection: 5 })], /limits how many/], [[parameter('2', 'Locations', { isRequired: '1' })], /requires a specific choice/],
    [[parameter('6', 'Day Parts', { isPreSelect: 'true' })], /preselects/], [[parameter('2', 'Locations', { disableSysParam: 'x' })], /user's session/]]) {
    const refused = definitionOf(params), summary = describeReport(refused, 7);
    assert.equal(summary.runnable, false); assert.match(summary.reasons.join('; '), reason); assert.equal(summary.parameters[0].given, 'unsupported');
    assert.throws(() => planRun(refused, 7, '2026-01-31'), error => error.exitCode === 6 && /cannot be run by this CLI yet/.test(error.message) && reason.test(error.message));
  }
  const supplemented = definitionOf(standard); supplemented.report.reportComponents[0].supplements = [{}];
  assert.deepEqual(describeReport(supplemented, 7).reasons, ['it has supplements']);
  for (const broken of [{}, { report: { reportId: '8' } }, definitionOf(standard, []), definitionOf(standard, [component(1, 'A', ''), component(1, 'B', '')]), definitionOf([parameter('2', 'A'), parameter('2', 'B')])])
    assert.throws(() => describeReport(broken, 7), error => error.exitCode === 11);
  assert.equal(businessDate('2026-02-28'), '2026-02-28');
  for (const bad of ['2026-02-30', '2026-1-1', '31/01/2026', '', '2026-01-31T00:00']) assert.throws(() => businessDate(bad), error => error.exitCode === 6, bad);
});

test('the catalogue is reduced to what is needed to pick a report', () => {
  const items = summarizeCatalogue(catalogue);
  assert.deepEqual(items, [{ id: 8, name: 'Synthetic Tender Report', description: 'Synthetic payments (Inclusive Tax)', category: 'Payments' },
    { id: 9, name: 'Synthetic Daily Comparison', description: 'Two synthetic periods side by side', category: 'Summary' }, { id: 7, name: 'Synthetic Daily Report', description: 'Synthetic totals', category: 'Summary' }]);
  assert.deepEqual(findReports(items, 'DAILY').map(item => item.id), [9, 7]); assert.deepEqual(findReports(items, 'inclusive').map(item => item.id), [8]);
  assert.deepEqual(findReports(items, 'payments').map(item => item.id), [8]); assert.deepEqual(findReports(items, 'zzz'), []);
  assert.throws(() => summarizeCatalogue({ items: 'private' }), error => error.exitCode === 11);
});

test('the renderer makes a real PDF: pages, orientation, embedded fonts, the same bytes twice', async () => {
  const doc = () => readReport(definition, answerMap());
  const pdf = Buffer.from(await renderReport(doc(), options)), text = pdf.toString('latin1');
  assert.equal(text.slice(0, 5), '%PDF-'); assert.match(text, /%%EOF\s*$/);
  const boxes = [...text.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(match => `${Math.round(match[1])}x${Math.round(match[2])}`);
  assert.ok(boxes.includes('595x842'), boxes.join()); // contents page, portrait A4
  assert.ok(boxes.includes('842x595'), boxes.join()); // the 13-column table goes landscape
  for (const face of ['Roboto-Regular', 'Roboto-Bold']) assert.ok(text.includes(face), face);
  assert.doesNotMatch(text, /\/Subtype\s*\/Image/); // charts are vector graphics
  assert.ok(Buffer.from(await renderReport(doc(), options)).equals(pdf));
  const letter = Buffer.from(await renderReport(doc(), { ...options, page: 'Letter', locale: 'da-DK' })).toString('latin1');
  assert.match(letter, /\/MediaBox \[0 0 612 792\]/);
  // A long table runs over many pages.
  const long = doc(); const table = long.components[3].blocks[0]; table.rows = Array.from({ length: 400 }, () => table.rows).flat();
  const pages = (Buffer.from(await renderReport(long, options)).toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  assert.ok(pages > 20, String(pages));
});

test('reports list and find use a saved catalogue; show describes one report', async t => {
  const s = await server(t);
  const list = await s.run(['reports', 'list']);
  assert.equal(list.code, 0, list.stderr); assert.equal(data(list).catalogue.from, 'oracle'); assert.equal(data(list).count, 3);
  assert.deepEqual(data(list).categories, [{ category: 'Payments', reports: 1 }, { category: 'Summary', reports: 2 }]);
  const category = await s.run(['reports', 'list', '--category', 'summary']);
  assert.equal(data(category).catalogue.from, 'cache'); assert.equal(data(category).category, 'Summary');
  assert.deepEqual(data(category).reports, [{ id: 9, name: 'Synthetic Daily Comparison', description: 'Two synthetic periods side by side' }, { id: 7, name: 'Synthetic Daily Report', description: 'Synthetic totals' }]);
  assert.ok(category.stdout.split('\n').includes('      { "id": 7, "name": "Synthetic Daily Report", "description": "Synthetic totals" }'));
  const found = await s.run(['reports', 'find', ' tender ']);
  assert.deepEqual(data(found).reports, [{ id: 8, name: 'Synthetic Tender Report', description: 'Synthetic payments (Inclusive Tax)', category: 'Payments' }]);
  assert.match(found.stderr, /report catalogue from cache, fetched .*--refresh fetches it again/);
  assert.equal((await s.run(['reports', 'list', '--category', 'Nope'])).code, 6); assert.equal((await s.run(['reports', 'find', ' '])).code, 6);
  assert.equal(data(await s.run(['reports', 'find', 'tender', '--dry-run'])).catalogue.from, 'cache');
  assert.deepEqual(s.calls, [`${BASE}/browseReports`]);
  assert.equal(data(await s.run(['reports', 'list', '--refresh'])).catalogue.from, 'oracle'); assert.equal(s.calls.length, 2);

  const show = await s.run(['reports', 'show', '7']);
  const { components, ...described } = describeReport(definition, 7);
  assert.equal(show.code, 0, show.stderr); assert.deepEqual(data(show).report, { ...described, parts: components.map(part => part.title) }); assert.equal(data(show).run, 'ra reports run 7 --date <yyyy-MM-dd>');
  assert.doesNotMatch(show.stdout, /90[1-7]/); // component IDs are Oracle's business, not the caller's
  assert.ok(show.stdout.split('\n').includes('        { "name": "Locations", "kind": "locations", "given": "all" },'));
  assert.equal((await s.run(['reports', 'show', '7', '--raw'])).stdout, JSON.stringify(definition));
  assert.equal((await s.run(['reports', 'show', '404'])).code, 11);
  for (const bad of ['0', 'x', '7.5', '../7']) assert.equal((await s.run(['reports', 'show', bad])).code, 6);
});

test('a catalogue the CLI cannot read is not saved', async t => {
  const s = await server(t, { catalogue: { items: 'private-shape' } });
  for (let attempt = 0; attempt < 2; attempt++) assert.equal((await s.run(['reports', 'list'])).code, 11);
  assert.equal(s.calls.length, 2);
});

test('reports run asks for every part once, saves a PDF and prints only a receipt', async t => {
  const s = await server(t), out = path.join(s.directory, 'synthetic.pdf');
  const result = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', out]);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(s.calls, [`${BASE}/7`, ...[901, 902, 903, 904, 905, 906, 907].map(id => `${BASE}/generate/7/${id}`)]);
  const expected = planRun(definition, 7, '2026-01-31').body;
  assert.equal(s.bodies.length, 7); for (const body of s.bodies) assert.equal(body, expected);
  const receipt = data(result), pdf = await fs.readFile(out);
  assert.equal(receipt.file, out); assert.equal(receipt.bytes, pdf.length); assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(receipt.pages >= 3); assert.equal(receipt.parts, 7); assert.equal(receipt.title, 'Synthetic Daily Report'); assert.equal(receipt.report, 7);
  assert.deepEqual(receipt.partsWithoutData, ['Synthetic Hours']);
  assert.deepEqual(receipt.parameters, [{ name: 'Business Dates', value: '2026-01-31' }, { name: 'Locations', value: 'All' }, { name: 'Revenue Centers', value: 'All' }, { name: 'Day Parts', value: 'All' }]);
  // The report's figures go into the PDF only, never to the terminal.
  for (const stream of [result.stdout, result.stderr]) assert.doesNotMatch(stream, /987|1,474|Synthetic Net|Synthetic Gross/);
  assert.match(result.stderr, /\[ra reports run\] 7 of 7 parts received/);
  assert.equal((await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', out, '--quiet'])).code, 6); // would replace the file

  // An existing file stops the command after the definition and before anything is run.
  const calls = s.calls.length;
  const again = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', out]);
  assert.equal(again.code, 6); assert.match(again.stderr, /exists; nothing was run/); assert.equal(s.calls.length, calls + 1);
  const forced = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', out, '--force', '--locale', 'da-DK', '--page', 'letter']);
  assert.equal(forced.code, 0, forced.stderr); assert.equal(data(forced).parameters[0].value, '31.1.2026');
});

test('reports run saves to the current folder under the report\'s name by default', async t => {
  const s = await server(t);
  const child = spawn(process.execPath, [path.resolve('tests/cli-runner.mjs'), s.directory, 'reports', 'run', '7', '--date', '2026-01-31', '--quiet'], { cwd: s.directory });
  const out = []; child.stdout.on('data', chunk => out.push(chunk));
  assert.equal(await new Promise(resolve => child.on('close', resolve)), 0);
  const file = path.join(s.directory, 'synthetic-daily-report-2026-01-31.pdf');
  assert.equal(await fs.realpath(JSON.parse(Buffer.concat(out).toString()).data.file), await fs.realpath(file));
});

test('a failed part stops the run: Oracle\'s answer unchanged, no PDF, no retry', async t => {
  for (const [reply, code, stdout] of [[{ status: 500, body: '{"code":"SYNTHETIC_FAILED"}' }, 11, '{"code":"SYNTHETIC_FAILED"}'], [{ status: 401, body: 'denied' }, 9, 'denied'], [{ body: 'not json' }, 11, '']]) {
    const s = await server(t, { component: id => id === '903' ? reply : undefined }), out = path.join(s.directory, 'failed.pdf');
    const result = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--out', out]);
    assert.equal(result.code, code); assert.equal(result.stdout, stdout); assert.equal(await exists(out), false);
    assert.deepEqual(s.calls, [`${BASE}/7`, `${BASE}/generate/7/901`, `${BASE}/generate/7/902`, `${BASE}/generate/7/903`]);
    assert.match(result.stderr, reply.status ? /part 3 of 7 \(Synthetic Share\) failed; Oracle's answer is printed unchanged\. No PDF was saved and nothing was run again/ : /part 3 of 7 \(Synthetic Share\) is not JSON; no PDF was saved/);
  }
});

test('a report that needs more than the CLI can supply is refused before anything is run', async t => {
  const s = await server(t, { definitions: { 7: definition, 8: definitionOf([...standard, parameter('11', 'Synthetic Custom')], undefined, '8'), 9: definitionOf([parameter('2', 'Locations')], undefined, '9') } });
  const out = path.join(s.directory, 'refused.pdf');
  const refused = await s.run(['reports', 'run', '8', '--date', '2026-01-31', '--out', out]);
  assert.equal(refused.code, 6); assert.match(refused.stderr, /Report 8 \(Synthetic Daily Report\) cannot be run by this CLI yet: Synthetic Custom: this kind of parameter is not supported yet/);
  assert.match(refused.stderr, /Run ra reports show 8/);
  assert.equal((await s.run(['reports', 'run', '7', '--out', out])).code, 6); // needs --date
  assert.equal((await s.run(['reports', 'run', '9', '--date', '2026-01-31', '--out', out])).code, 6); // takes no date
  assert.equal((await s.run(['reports', 'run', '404', '--date', '2026-01-31', '--out', out])).code, 11);
  assert.equal(s.bodies.length, 0); assert.equal(await exists(out), false);
  assert.equal(data(await s.run(['reports', 'show', '8'])).report.runnable, false); assert.equal(data(await s.run(['reports', 'show', '8'])).run, null);
  // Without a date parameter the report runs without --date and the file name has no date.
  assert.equal((await s.run(['reports', 'run', '9', '--out', out])).code, 0);
});

test('reports run checks its arguments offline, and a dry run sends nothing', async t => {
  const s = await server(t);
  for (const bad of [['--date', '2026-02-30'], ['--date', '31-01-2026'], ['--date', '2026-01-31', '--page', 'a3'], ['--date', '2026-01-31', '--locale', 'not a locale']])
    assert.equal((await s.run(['reports', 'run', '7', ...bad])).code, 6, bad.join(' '));
  assert.equal((await s.run(['reports', 'run', 'x', '--date', '2026-01-31'])).code, 6);
  const dry = await s.run(['reports', 'run', '7', '--date', '2026-01-31', '--dry-run']);
  assert.equal(dry.code, 0); assert.equal(data(dry).networkSent, false);
  assert.deepEqual(data(dry).requests.map(request => [request.method, new URL(request.url).pathname]), [['GET', `${BASE}/7`], ['POST', `${BASE}/generate/7/%3Ccomponent%20id%3E`]]);
  for (const args of [['reports', 'list', '--dry-run'], ['reports', 'show', '7', '--dry-run']]) assert.equal((await s.run(args)).code, 0);
  assert.equal(s.calls.length, 0);
});
