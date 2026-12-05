import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ROWS, ReportInputError, formatDate, formatValue, numberLocale, readReport } from '../dist/report-model.js';
import { NO_DATA, answer, row, topic } from './report-fixtures.mjs';

const part = (id, title = `Synthetic Part ${id}`, width = 12, extra = {}) => ({ id, title, width, ...extra });
// One part read alone, next to a second one so that its own title is kept.
const read = (topics, locale) => readReport('Synthetic Report', [part(1), part(2)], new Map([['1', Array.isArray(topics) ? answer(topics) : topics], ['2', NO_DATA]]), locale);
const blocksOf = (topics, locale) => read(topics, locale).components[0].blocks;
const texts = table => table.rows.map(line => line.cells.map(cell => cell.text));

test('report values are formatted by data type and locale', () => {
  const f = (raw, type, decimals = -1, locale = 'invariant') => formatValue(raw, type, decimals, false, false, locale);
  assert.equal(f('1234.5', 'currency'), '1,234.50'); assert.equal(f('1234.5', 'currency', -1, 'da-DK'), '1.234,50');
  assert.equal(f('-0.001', 'currency'), '0.00'); assert.equal(f('1234.567', 'numeric', 1), '1,234.6'); assert.equal(f('1234.5', 'integer'), '1,235');
  assert.equal(f('0.255', 'percent'), '25.50%'); assert.equal(f('0.255', 'percent', 0, 'da-DK'), '25,50%'); assert.equal(f('0.255', 'percent', 1), '25.5%');
  assert.equal(f('1.5', 'minute-second'), '1:30'); assert.equal(f('1.5', 'hour-min-sec'), '1:30:00'); assert.equal(f('-0.5', 'hour-min-sec'), '-0:30:00');
  assert.equal(f('45', 'period-start'), '11:00'); assert.equal(f('1', 'period-hour'), '00:00'); assert.equal(f('97', 'period-start'), '97');
  assert.equal(f('Synthetic', 'text'), 'Synthetic'); assert.equal(f('n/a', 'currency'), 'n/a'); assert.equal(f('', 'currency'), ''); assert.equal(f('5', 'unknown-type'), '5');
  assert.equal(formatValue('0', 'currency', -1, true, false, 'invariant'), ''); assert.equal(formatValue('1234.5', 'currency', -1, false, true, 'invariant'), '1234.5');
  // Dates arrive as "2026-01-31 13:05:00.0".
  assert.equal(f('2026-01-31 13:05:00.0', 'date'), '2026-01-31'); assert.equal(f('2026-01-31 13:05:00.0', 'date-time'), '2026-01-31 13:05'); assert.equal(f('2026-01-31 13:05:00.0', 'time'), '13:05');
  assert.equal(formatDate('2026-01-31', 'date', 'da-DK'), '31.01.2026'); assert.equal(formatDate('2026-01-31 13:05:00.0', 'date-time', 'da-DK'), '31.01.2026, 13.05'); assert.equal(f('soon', 'date'), 'soon');
  assert.equal(numberLocale('invariant'), 'en-US'); assert.equal(numberLocale('da-DK'), 'da-DK');
  for (const bad of ['', 'not a locale', 'x', '../da']) assert.throws(() => numberLocale(bad), ReportInputError, bad);
});

test('tiles, grids and tables: headers, totals, nesting, spacers', () => {
  const tile = blocksOf([topic(1, 'primary', { rawData: [row([['Synthetic Net'], ['987654.32', 'currency']]), row([['Synthetic Margin'], ['0.255', 'percent']])] })]);
  assert.deepEqual(tile, [{ kind: 'table', look: 'tile', columns: 2, rows: [
    { depth: 0, cells: [{ text: 'Synthetic Net', right: false, emphasis: 'normal', indent: 0 }, { text: '987,654.32', right: true, emphasis: 'normal', indent: 0 }] },
    { depth: 0, cells: [{ text: 'Synthetic Margin', right: false, emphasis: 'normal', indent: 0 }, { text: '25.50%', right: true, emphasis: 'normal', indent: 0 }] }] }]);
  assert.equal(blocksOf([topic(1, 'primary', { rawData: [row([['Synthetic Net'], ['987654.32', 'currency']])] })], 'da-DK')[0].rows[0].cells[1].text, '987.654,32');

  // The link to another report is dropped; the first grid row becomes the repeating header,
  // which takes the side of its figures; blank rows at the end and doubled blanks go.
  const grid = blocksOf([topic(5, 'titleLink', { rawData: [row([['Run Another Report']], { 'col-0': 'header_bare' })] }),
    topic(3, 'grid', { rawData: [row([['Name'], ['Amount']], { 'col-0': 'gridheader1', 'col-1': 'gridheader2' }),
      row([['Synthetic Gross'], ['1500', 'currency']], { 'col-0': 'grid_total' }), row([['Synthetic Discounts', 'text', { indentLevel: 2 }], ['-25.5', 'currency']], { 'col-0': 'indent_2' }),
      row([[''], ['']]), row([[''], ['']]), row([['Synthetic Result'], ['1474.5', 'currency']], { 'col-0': 'grid_header_generic' }), row([[''], ['']])] })]);
  assert.equal(grid.length, 1);
  assert.deepEqual(grid[0].header.map(cell => [cell.text, cell.right, cell.emphasis]), [['Name', false, 'columnHeader'], ['Amount', true, 'columnHeader']]);
  assert.deepEqual(grid[0].rows.map(line => line.cells.map(cell => `${cell.text}|${cell.emphasis}|${cell.indent}`)), [
    ['Synthetic Gross|strong|0', '1,500.00|normal|0'], ['Synthetic Discounts|normal|2', '-25.50|normal|0'], ['|normal|0', '|normal|0'],
    // A total line whose label alone carries the heading look is set strong as a whole.
    ['Synthetic Result|strong|0', '1,474.50|strong|0']]);

  const wide = blocksOf([topic(3, 'table', { tableHeader: { 'col-0': 'Synthetic Name', 'col-1': 'Synthetic Figure' },
    rawData: [row([['Synthetic Total'], ['10', 'integer']], { 'col-0': 'header_0' }, [row([['Synthetic Group Å'], ['6', 'integer']], { 'col-0': 'header_1 indent_3' }, [row([['Synthetic Item'], ['2', 'integer']], { 'col-0': 'indent_6' })])])] })])[0];
  assert.deepEqual(wide.header.map(cell => [cell.text, cell.right]), [['Synthetic Name', false], ['Synthetic Figure', true]]);
  assert.deepEqual(wide.rows.map(line => [line.depth, line.cells[0].text, line.cells[0].emphasis, line.cells[0].indent]), [[0, 'Synthetic Total', 'strong', 0], [1, 'Synthetic Group Å', 'strong', 3], [2, 'Synthetic Item', 'normal', 6]]);
  // Rows nested without any indent of their own are indented by their depth.
  const nested = blocksOf([topic(3, 'table', { rawData: [row([['A'], ['1']], undefined, [row([['B'], ['2']])])] })])[0];
  assert.deepEqual(nested.rows.map(line => line.cells[0].indent), [0, 3]);
});

test('Oracle\'s style names: emphasis, tones, italics, hidden cells and padding columns', () => {
  const table = blocksOf([topic(3, 'grid', { rawData: [
    row([[''], [''], ['Synthetic A'], [''], ['Variance']], { 'col-0': 'grid_header_generic', 'col-1': 'empty_col', 'col-2': 'grid_header_generic', 'col-3': 'empty_col', 'col-4': 'grid_header_generic' }),
    row([['x'], ['x'], ['x'], ['x'], ['x']], Object.fromEntries([0, 1, 2, 3, 4].map(index => [`col-${index}`, 'hidden_cell']))),
    row([['Synthetic Good'], [''], ['5', 'integer'], [''], ['0.5', 'percent']], { 'col-0': 'body_7_alt', 'col-2': 'aboveavg', 'col-4': 'oj-fbgbu-conditional-low' }),
    row([['Synthetic Voids'], [''], ['-3', 'integer'], [''], ['']], { 'col-0': 'note_7_italic indent_6', 'col-2': 'italics' }),
    row([['Synthetic Sum'], [''], ['2', 'integer'], [''], ['']], { 'col-0': 'body_8_bold', 'col-2': 'header_3' })] })]);
  const doc = read([topic(3, 'grid', { rawData: [row([['Synthetic']], { 'col-0': 'brand_new_class' })] })]);
  assert.deepEqual(doc.warnings, ['unknown style class \'brand_new_class\', ignored']);
  assert.equal(table[0].columns, 3); // the two padding columns are gone, and the hidden row with them
  assert.deepEqual(table[0].header.map(cell => cell.text), ['', 'Synthetic A', 'Variance']);
  assert.deepEqual(table[0].rows.map(line => line.cells.map(cell => [cell.text, cell.emphasis, cell.tone, cell.italic, cell.indent].filter(value => value !== undefined && value !== 0 && value !== 'normal').join('|'))), [
    ['Synthetic Good', '5|high', '50.00%|low'], ['Synthetic Voids|true|6', '-3|true', ''], ['Synthetic Sum|strong', '2|medium', '']]);
});

test('charts: one bar or slice per value, grouped bars, scatter, and a table when a chart would mislead', () => {
  const pie = blocksOf([topic(2, 'pie', { rawData: [{ name: 'Synthetic Æ', items: ['700'], extraItem: '-50' }, { name: 'Synthetic Ø', items: ['300'] }], hoverSeriesLabel: 'Synthetic Group', hoverValueLabel: 'Amount', dataType: 'currency', hoverExtraItemLabel: 'Refunds', dataTypeExtraItemFormat: 'currency' })]);
  assert.deepEqual(pie, [{ kind: 'chart', chart: 'pie', dataType: 'currency', valueTitle: 'Amount', categoryTitle: 'Synthetic Group',
    points: [{ name: 'Synthetic Æ', value: 700, text: '700.00', extra: 'Refunds -50.00' }, { name: 'Synthetic Ø', value: 300, text: '300.00' }] }]);
  // Oracle also sends bars under the pie's type number; the kind is in typeProperty.
  const bar = blocksOf([topic(2, 'bar', { rawData: [{ name: 'Synthetic One', items: ['120'] }, { name: 'Synthetic Two', items: ['-40'] }], groupData: ['Groups'], yAxisTitle: 'Synthetic Amount', yAxisRefObjValue: '40', yAxisRefObjLegendText: 'Average', dataType: 'currency' })])[0];
  assert.equal(bar.chart, 'bar'); assert.deepEqual(bar.points.map(point => [point.name, point.value, point.text]), [['Synthetic One', 120, '120.00'], ['Synthetic Two', -40, '-40.00']]);
  assert.deepEqual(bar.reference, { value: 40, text: 'Average: 40.00' }); assert.equal(bar.valueTitle, 'Synthetic Amount');
  const perGroup = blocksOf([topic(6, 'bar', { groupData: ['45', '46'], dataTypeGroupFormat: 'period-start', rawData: [{ name: 'Synthetic A', items: ['1', '2'] }] })])[0];
  assert.deepEqual(perGroup.points.map(point => point.name), ['11:00', '11:15']);

  const two = { dataType: 'integer', groupData: ['Synthetic Mon', 'Synthetic Tue'], hoverGroupLabel: 'Day', hoverSeriesLabel: 'Series', yAxisTitle: 'Count',
    rawData: [{ name: '2026-01-31 00:00:00.0', items: ['1', '2'], assignedToY2: 'off' }, { name: '2026-02-01 00:00:00.0', items: ['3', ''], assignedToY2: 'on' }], dataTypeSeriesFormat: 'date' };
  const grouped = blocksOf([topic(7, 'bar', { ...two, dualY: 'off' })])[0];
  assert.equal(grouped.kind, 'groupedChart'); assert.deepEqual(grouped.series, ['2026-01-31', '2026-02-01']); assert.equal(grouped.groupTitle, 'Day');
  assert.deepEqual(grouped.groups.map(group => [group.name, ...group.values.map(value => value?.text)]), [['Synthetic Mon', '1', '3'], ['Synthetic Tue', '2', undefined]]);
  // Oracle stacks the series of some charts: one bar per group, also when there is a single group.
  const stacked = blocksOf([topic(6, 'bar', { ...two, stackValue: 'on' })])[0];
  assert.equal(stacked.kind, 'groupedChart'); assert.equal(stacked.stacked, true); assert.equal(grouped.stacked, undefined);
  const oneBar = blocksOf([topic(6, 'bar', { stackValue: 'on', groupData: ['Synthetic Total'], rawData: [{ name: 'Synthetic A', items: ['1'] }, { name: 'Synthetic B', items: ['2'] }] })])[0];
  assert.equal(oneBar.kind, 'groupedChart'); assert.equal(oneBar.stacked, true); assert.deepEqual(oneBar.groups.map(group => group.values.map(value => value.value)), [[1, 2]]);
  assert.equal(blocksOf([topic(6, 'bar', { stackValue: 'on', groupData: ['Mon', 'Tue'], rawData: [{ name: 'Synthetic A', items: ['1', '2'] }] })])[0].kind, 'chart');
  // A series says how it is drawn: bar, line or area. A chart of the kind 'line' or 'area' says it for all its series.
  const plain = { groupData: ['Synthetic Mon', 'Synthetic Tue'], rawData: [{ name: 'Synthetic A', type: 'bar', items: ['1', '2'] }, { name: 'Synthetic B', type: 'line', items: ['3', '4'] }, { name: 'Synthetic C', type: 'lineWithArea', items: ['5', '6'] }] };
  assert.deepEqual(blocksOf([topic(9, 'combo', plain)])[0].marks, ['bar', 'line', 'area']);
  assert.equal(grouped.marks, undefined); // all bars: nothing to say
  const oneLine = blocksOf([topic(10, 'line', { groupData: ['Synthetic Mon', 'Synthetic Tue'], rawData: [{ name: 'Synthetic A', items: ['1', '2'] }] })])[0];
  assert.equal(oneLine.kind, 'groupedChart'); assert.deepEqual(oneLine.marks, ['line']);
  assert.deepEqual(blocksOf([topic(10, 'area', { ...plain, rawData: plain.rawData.map(({ type, ...series }) => series) })])[0].marks, ['area', 'area', 'area']);
  const odd = read([topic(9, 'combo', { ...plain, rawData: [{ ...plain.rawData[0], type: 'synthetic' }, plain.rawData[1]] })]);
  assert.deepEqual(odd.warnings, ["a chart series of the unknown kind 'synthetic' is drawn as bars"]); assert.deepEqual(odd.components[0].blocks[0].marks, ['bar', 'line']);
  // Lines need no room side by side, so many more groups can be drawn than with bars; too many series still become a table.
  const longLine = { groupData: Array.from({ length: 200 }, (_, index) => `G${index}`), rawData: Array.from({ length: 3 }, (_, index) => ({ name: `S${index}`, type: 'line', items: Array.from({ length: 200 }, () => '1') })) };
  assert.equal(blocksOf([topic(9, 'combo', longLine)])[0].kind, 'groupedChart');
  const crowd = read([topic(9, 'combo', { groupData: ['Synthetic Mon', 'Synthetic Tue'], rawData: Array.from({ length: 13 }, (_, index) => ({ name: `S${index}`, type: 'area', items: ['1', '2'] })) })]);
  assert.deepEqual(crowd.warnings, ['a chart with too many series to draw is shown as a table of its values']); assert.equal(crowd.components[0].blocks[0].kind, 'table');
  // Two value axes cannot share one scale truthfully: the values are shown as a table.
  const dual = read([topic(7, 'bar', { ...two, dualY: 'on' })]);
  assert.deepEqual(dual.warnings, ['a chart with two value axes is shown as a table of its values']);
  assert.deepEqual(dual.components[0].blocks[0].header.map(cell => cell.text), ['Day', '2026-01-31', '2026-02-01']);
  assert.deepEqual(texts(dual.components[0].blocks[0]), [['Synthetic Mon', '1', '3'], ['Synthetic Tue', '2', '']]);
  const many = read([topic(6, 'bar', { groupData: Array.from({ length: 20 }, (_, index) => `G${index}`), rawData: Array.from({ length: 13 }, (_, index) => ({ name: `S${index}`, items: Array.from({ length: 20 }, () => '1') })) })]);
  assert.deepEqual(many.warnings, ['a chart with too many bars to draw is shown as a table of its values']);
  assert.equal(many.components[0].blocks[0].columns, 3); assert.equal(many.components[0].blocks[0].rows.length, 260);

  const scatter = blocksOf([topic(8, 'scatter', { rawData: [{ name: 'Synthetic Void', items: [{ x: '-100', y: '3' }, {}] }, { name: 'Synthetic Discount', items: [{ x: '-5.5', y: '1' }] }], xAxisTitle: 'Amount', yAxisTitle: 'Count', hoverSeriesLabel: 'Type', dataTypeXAxisFormat: 'currency', dataTypeYAxisFormat: 'integer' })]);
  assert.deepEqual(scatter, [{ kind: 'scatter', series: ['Synthetic Void', 'Synthetic Discount'], points: [{ series: 0, x: -100, y: 3 }, { series: 1, x: -5.5, y: 1 }], xType: 'currency', yType: 'integer', xTitle: 'Amount', yTitle: 'Count', seriesTitle: 'Type' }]);
});

test('titles inside a part, notes, receipts and journal tapes', () => {
  const titled = read([topic(4, 'dynamicTitle', { rawData: [row([['Synthetic Week'], ['2026-01-25 00:00:00.0', 'date'], ['-'], ['2026-01-31 00:00:00.0', 'date']])] }), topic(4, 'dynamicTitle', { rawData: [row([['blank']])] }),
    topic(3, 'grid', { rawData: [row([['A synthetic note of running text.']], { 'col-0': 'empty_cell_col' })] }, { title: 'Synthetic Notes' })]);
  assert.deepEqual(titled.components[0].blocks, [{ kind: 'heading', text: 'Synthetic Week 2026-01-25 - 2026-01-31' }, { kind: 'heading', text: 'Synthetic Notes' }, { kind: 'message', text: 'A synthetic note of running text.', muted: false }]);
  // A report of one part has no part title: the first title of its content names it.
  const alone = readReport('Synthetic Report', [part(1)], new Map([['1', answer([topic(4, 'dynamicTitle', { rawData: [row([['Synthetic Heading']])] }), topic(1, 'primary', { rawData: [row([['A'], ['1']])] })])]]));
  assert.equal(alone.components[0].title, 'Synthetic Heading'); assert.equal(alone.components[0].blocks.length, 1);

  const receipt = blocksOf([topic(3, 'table', { rawData: [row([['   Synthetic Café   \r\n  1 Soup      12.50  \r\n\r\n']], { 'col-0': 'monospace_7' }), row([['  Second  ']], { 'col-0': 'monospace_7' })] })]);
  assert.deepEqual(receipt, [{ kind: 'pre', lines: ['   Synthetic Café', '  1 Soup      12.50'] }, { kind: 'pre', lines: ['  Second'] }]);
  // A journal tape arrives as several one-column frames that continue each other.
  const frame = lines => topic(3, 'table', { rawData: lines.map(line => row([[line]])) });
  const tape = blocksOf([frame(['TRN 1   Synthetic\r\n', '----------\r\n', '\tFirst Name: Synthetic\n', ' 1 Soup   12.50\r\n']), frame(['TRN 2\r\n', '', ' 1 Bread   2.00\r\n', 'Total\r\n'])]);
  assert.deepEqual(tape, [{ kind: 'pre', flow: true, lines: ['TRN 1   Synthetic', '----------', '    First Name: Synthetic', ' 1 Soup   12.50', 'TRN 2', '', ' 1 Bread   2.00', 'Total'] }]);
});

test('parts: no data, errors, blocked parts, empty slots, widths, and what is refused', () => {
  const parts = [part(1, 'Synthetic Totals', 4), part(2, 'Synthetic Hours', 8), part(3, 'Synthetic Stock', 12, { blocked: true }), part(4, '', 6), part(5, 'Synthetic Failed', 99), part(6, '', 6)];
  const doc = readReport('  Synthetic Report ', parts, new Map([['1', answer([topic(1, 'primary', { rawData: [row([['A'], ['1']])] })])], ['2', NO_DATA], ['4', answer([topic(4, 'dynamicTitle', { rawData: [row([['Synthetic Supplement']])] })])],
    ['5', { reportMsg: 'Database Query Error', code: 'QE019' }], ['6', answer([topic(4, 'dynamicTitle', { rawData: [row([['Synthetic Extra']])] }), topic(1, 'primary', { rawData: [row([['B'], ['2']])] })])]]));
  assert.equal(doc.title, 'Synthetic Report'); assert.equal(doc.rows, 4);
  assert.deepEqual(doc.components.map(item => [item.id, item.title, item.width, item.blocks.map(block => block.kind === 'message' ? block.text : block.kind).join()]), [['1', 'Synthetic Totals', 4, 'table'],
    ['2', 'Synthetic Hours', 8, 'No information is available for the selected range'], ['3', 'Synthetic Stock', 12, 'The signed-in account may not view this part of the report.'],
    // Part 4 has no title of its own and no content: an empty slot on screen, left out. Part 6 is named by its content.
    ['5', 'Synthetic Failed', 12, 'Database Query Error'], ['6', 'Synthetic Extra', 6, 'table']]);
  assert.deepEqual(read([topic(42, 'new', { rawData: ['x'] })]).warnings, ['part 1: unknown content type 42/new, shown plainly']);
  assert.throws(() => readReport('T', [part(1)], new Map()), /No answer was received for report part 1/);
  assert.throws(() => readReport('T', [], new Map()), ReportInputError);
  assert.throws(() => readReport('T', [part(1)], new Map([['1', answer([])]]), 'nonsense locale'), ReportInputError);
  const many = Array.from({ length: MAX_ROWS + 1 }, () => row([['Synthetic']]));
  assert.throws(() => readReport('T', [part(1)], new Map([['1', answer([topic(3, 'grid', { rawData: many })])]])), /more than 20,000 rows/);
});
