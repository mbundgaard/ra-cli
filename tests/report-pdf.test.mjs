import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderReport, splitWideTables, unprintable } from '../dist/report-pdf.js';
import { groupedBarSvg, scatterSvg, barSvg, pieSvg } from '../dist/report-charts.js';

// A document description with every kind of content. Everything is invented.
const cell = (text, right = false, emphasis = 'normal', extra = {}) => ({ text, right, emphasis, indent: 0, ...extra });
const table = (columns, rows, look = 'table') => ({ kind: 'table', look, columns, header: Array.from({ length: columns }, (_, index) => cell(index ? `Synthetic Figure ${index}` : 'Synthetic Name', index > 0, 'columnHeader')),
  rows: Array.from({ length: rows }, (_, at) => ({ depth: 0, cells: Array.from({ length: columns }, (_, index) => index ? cell(`${at + index},234.50`, true, 'normal', at === 1 ? { tone: 'high' } : {}) : cell(`Synthetic Row ${at} Æ`, false, at ? 'normal' : 'strong', at === 2 ? { italic: true, indent: 3 } : {})) })) });
const point = (name, value) => ({ name, value, text: `${value}.00` });
const grouped = { kind: 'groupedChart', series: ['Synthetic A', 'Synthetic B'], dataType: 'currency', valueTitle: 'Amount', groupTitle: 'Day', reference: { value: 2, text: 'Average: 2.00' },
  groups: [{ name: 'Mon', values: [point('Synthetic A', 1), point('Synthetic B', 3)] }, { name: 'Tue', values: [point('Synthetic A', -2), undefined] }] };
const scatter = { kind: 'scatter', series: ['Synthetic Void'], points: [{ series: 0, x: -100, y: 3 }, { series: 0, x: 20, y: 1 }], xType: 'currency', yType: 'integer', xTitle: 'Amount', yTitle: 'Count' };
const doc = () => ({ title: 'Synthetic Daily Report', rows: 0, warnings: [], components: [
  { id: '1', title: 'Synthetic Totals', width: 4, blocks: [{ kind: 'table', look: 'tile', columns: 2, rows: [{ depth: 0, cells: [cell('Synthetic Net'), cell('987,654.32', true)] }] }] },
  { id: '2', title: 'Synthetic Share', width: 8, blocks: [{ kind: 'chart', chart: 'pie', dataType: 'currency', points: [{ ...point('Synthetic Æ', 700), extra: 'Refunds -50.00' }, point('Synthetic Ø', 300)], valueTitle: 'Amount' }] },
  { id: '3', title: 'Synthetic Bars', width: 6, blocks: [{ kind: 'chart', chart: 'bar', dataType: 'currency', points: [point('Synthetic One', 120), point('Synthetic Two', -40)], reference: { value: 40, text: 'Average: 40.00' } }] },
  { id: '4', title: 'Synthetic Grouped', width: 6, blocks: [grouped] },
  { id: '5', title: 'Synthetic Points', width: 12, blocks: [{ kind: 'heading', text: 'Synthetic Heading' }, scatter] },
  { id: '6', title: 'Synthetic Wide Table', width: 12, blocks: [table(20, 4)] },
  { id: '7', title: 'Synthetic Receipts', width: 12, blocks: [{ kind: 'pre', lines: ['   Synthetic Café', '  1 Soup      12.50'] }, { kind: 'pre', flow: true, lines: Array.from({ length: 300 }, (_, index) => `TRN ${index}   Synthetic line`) }] },
  { id: '8', title: 'Synthetic Notes', width: 12, blocks: [{ kind: 'message', text: 'A synthetic note.', muted: false }, { kind: 'message', text: 'No information is available for the selected range', muted: true }] }] });
const options = { page: 'A4', printedAt: '2026-01-31 08:00', parameters: [{ name: 'Business Dates', value: '2026-01-31' }, { name: 'Locations', value: 'All' }], locale: 'invariant', customer: 'Synthetic Æ' };
const latin = async (document, given = options) => Buffer.from(await renderReport(document, given)).toString('latin1');
const pagesOf = text => (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length;

test('the renderer makes a real PDF: pages, orientation, embedded fonts, the same bytes twice', async () => {
  const text = await latin(doc());
  assert.equal(text.slice(0, 5), '%PDF-'); assert.match(text, /%%EOF\s*$/);
  const boxes = [...text.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(match => `${Math.round(match[1])}x${Math.round(match[2])}`);
  assert.ok(boxes.includes('595x842'), boxes.join()); // contents page, portrait A4
  assert.ok(boxes.includes('842x595'), boxes.join()); // the 20-column table goes landscape
  for (const face of ['Roboto-Regular', 'Roboto-Bold', 'Roboto-Italic']) assert.ok(text.includes(face), face);
  // Fixed-width text has its own embedded font, so letters beyond Western European are printed; no font is left to the reader.
  assert.ok(text.includes('RobotoMono-Regular')); assert.doesNotMatch(text, /\/BaseFont \/(Courier|Helvetica|Times)/);
  assert.doesNotMatch(text, /\/Subtype\s*\/Image/); // charts are vector graphics
  assert.equal(await latin(doc()), text);
  const letter = await latin(doc(), { ...options, page: 'Letter', locale: 'da-DK' });
  assert.match(letter, /\/MediaBox \[0 0 612 792\]/);
});

test('long content runs over pages: a table, and a journal tape in columns', async () => {
  const long = doc(); long.components = [{ id: '6', title: 'Synthetic Long Table', width: 12, blocks: [table(4, 1600)] }];
  assert.ok(pagesOf(await latin(long)) > 20);
  const tape = doc(); tape.components = [{ id: '7', title: 'Synthetic Tape', width: 12, blocks: [{ kind: 'pre', flow: true, lines: Array.from({ length: 1500 }, (_, index) => `TRN ${index}   Synthetic line ${'x'.repeat(index % 20)}`) }] }];
  const pages = pagesOf(await latin(tape));
  // 1500 lines in three columns of about ninety lines: six pages after the contents page, not seventeen.
  assert.ok(pages >= 5 && pages <= 9, String(pages));
  // What the fonts cannot print is counted, so that the receipt can say it. Fixed-width text is checked against its own font.
  assert.deepEqual(unprintable(doc()), { count: 0, examples: [] });
  const letters = doc(); letters.components = [{ id: '8', title: 'Zażółć Ελληνικά Привет', width: 12, blocks: [{ kind: 'pre', lines: ['Příliš žluťoučký', 'İstanbul ığdır'] }] }];
  assert.deepEqual(unprintable(letters), { count: 0, examples: [] });
  const beyond = doc(); beyond.components = [{ id: '9', title: 'Synthetic \u4E2D\u6587', width: 12, blocks: [{ kind: 'pre', lines: ['\u2500\u2500 Synthetic'] }, table(3, 1)] }];
  beyond.components[0].blocks[1].rows[0].cells[0].text = 'Synthetic \u4E2D \u0E01';
  assert.deepEqual(unprintable(beyond, ['Synthetic \u05D0']), { count: 7, examples: ['U+4E2D', 'U+6587', 'U+2500', 'U+0E01', 'U+05D0'] });
  const empty = doc(); empty.components = [{ id: '0', title: '', width: 12, blocks: [{ kind: 'message', text: 'No information is available for the selected range', muted: true }] }];
  assert.equal(pagesOf(await latin(empty)), 2);
});

test('a table too wide for any page is cut into pieces that each repeat the first column', async () => {
  const wide = { title: 'Synthetic Report', rows: 0, warnings: [], components: [
    { id: '1', title: 'Synthetic Narrow', width: 6, blocks: [table(4, 2)] },
    { id: '2', title: 'Synthetic Wide', width: 12, blocks: [{ kind: 'heading', text: 'Synthetic Heading' }, table(40, 3), { kind: 'message', text: 'A synthetic note.', muted: false }] }] };
  const cut = splitWideTables(wide, 760);
  assert.deepEqual(cut.components.map(part => part.title).filter(title => !title.includes('(')), ['Synthetic Narrow', 'Synthetic Wide', 'Synthetic Wide']); // the heading before, the note after
  const pieces = cut.components.filter(part => /^Synthetic Wide \(columns? \d+(–\d+)? of 40\)$/.test(part.title));
  assert.ok(pieces.length >= 2 && pieces.length <= 8, String(pieces.length));
  for (const piece of pieces) { assert.equal(piece.blocks[0].header[0].text, 'Synthetic Name'); assert.equal(piece.blocks[0].rows.length, 3); assert.equal(piece.blocks[0].rows[1].cells.length, piece.blocks[0].columns); }
  // Every other column appears once, in order.
  assert.deepEqual(pieces.flatMap(piece => piece.blocks[0].header.slice(1).map(cell => cell.text)), Array.from({ length: 39 }, (_, index) => `Synthetic Figure ${index + 1}`));
  const narrow = { ...wide, components: [wide.components[0]] };
  assert.equal(splitWideTables(narrow, 760), narrow); // nothing to cut: the same document
  // The pieces are laid out on landscape pages.
  const text = await latin(wide);
  assert.ok([...text.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].some(match => Number(match[1]) > Number(match[2])));
});

test('charts are drawn as text and shapes, with axis figures in the chosen locale', () => {
  const measure = (value, size) => value.length * size * 0.5;
  const bars = barSvg([point('Synthetic One', 1200), point('Synthetic Two', -400)], { width: 300, height: 160, dataType: 'currency', locale: 'da-DK', valueTitle: 'Amount', reference: { value: 400, text: 'Average: 400,00' } }, measure);
  assert.match(bars, /^<svg /); assert.match(bars, />1\.000</); assert.match(bars, />-500</); assert.match(bars, /stroke-dasharray/); assert.match(bars, /Average: 400,00/);
  assert.equal((bars.match(/<rect /g) ?? []).length, 2);
  const side = groupedBarSvg(grouped, { width: 300, height: 200, dataType: 'currency', locale: 'invariant', valueTitle: 'Amount', categoryTitle: 'Day', reference: grouped.reference }, measure);
  assert.equal((side.match(/<rect /g) ?? []).length, 2 + 3); // two legend squares, three bars: a missing value draws nothing
  assert.match(side, />Synthetic A</); assert.match(side, />Mon</); assert.match(side, />Day</);
  // Stacked: one bar per group. The axis reaches the sum, and a single bar's legend carries the figures.
  const stack = { ...grouped, stacked: true, reference: undefined, groups: [{ name: 'Mon', values: [point('Synthetic A', 700), point('Synthetic B', 600)] }] };
  const pile = groupedBarSvg(stack, { width: 300, height: 200, dataType: 'currency', locale: 'invariant' }, measure);
  assert.match(pile, />1,400</); assert.match(pile, />Synthetic A: 700\.00</);
  const xs = [...pile.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].slice(2).map(match => match.slice(1).map(Number));
  assert.equal(xs.length, 2); assert.equal(xs[0][0], xs[1][0]); assert.ok(Math.abs(xs[1][1] + xs[1][3] - xs[0][1]) < 0.02, 'the second series sits on the first');
  // Lines and areas: a bar series keeps its bars, a line runs through the groups that have a value and breaks at a gap.
  const days = ['Mon', 'Tue', 'Wed', 'Thu'], valuesOf = (...rows) => days.map((name, index) => ({ name, values: rows.map((row, series) => row[index] === undefined ? undefined : point(`Synthetic ${series}`, row[index])) }));
  const mixed = groupedBarSvg({ ...grouped, reference: undefined, series: ['Synthetic A', 'Synthetic B', 'Synthetic C'], marks: ['bar', 'line', 'area'], groups: valuesOf([1, 2, 3, 4], [4, undefined, 2, 1], [2, 2, 2, 2]) }, { width: 300, height: 200, dataType: 'currency', locale: 'invariant' }, measure);
  assert.equal([...mixed.matchAll(/<rect [^>]*height="[\d.]+" fill="#/g)].length - 3, 4, 'four bars besides the three legend squares');
  const lines = [...mixed.matchAll(/<polyline points="([^"]+)"/g)].map(match => match[1].split(' ').length);
  assert.deepEqual(lines, [2, 4]); // series B after its gap, and the edge of the area; B's lone first point is a dot
  assert.equal([...mixed.matchAll(/<polygon /g)].length, 1); assert.equal([...mixed.matchAll(/<circle /g)].length, 3 + 4);
  // Stacked areas: each starts where the one before ended, and the axis reaches the sum.
  const layers = groupedBarSvg({ ...grouped, reference: undefined, stacked: true, marks: ['area', 'area'], groups: valuesOf([300, 400, 300, 400], [500, 600, 500, 600]) }, { width: 300, height: 200, dataType: 'currency', locale: 'invariant' }, measure);
  assert.match(layers, />1,000</); assert.equal([...layers.matchAll(/<polygon /g)].length, 2);
  // Many groups: only every few names are written under the axis.
  const long = groupedBarSvg({ ...grouped, reference: undefined, series: ['Synthetic A'], marks: ['line'], groups: Array.from({ length: 120 }, (_, index) => ({ name: `N${index}`, values: [point('Synthetic A', index)] })) }, { width: 300, height: 200, dataType: 'currency', locale: 'invariant' }, measure);
  const written = [...long.matchAll(/>N(\d+)</g)].length;
  assert.ok(written > 5 && written < 60, String(written)); assert.equal([...long.matchAll(/<circle /g)].length, 0);
  const dots = scatterSvg(scatter, { width: 300, height: 200, locale: 'invariant' }, measure);
  assert.equal((dots.match(/<circle /g) ?? []).length, 2); assert.match(dots, />Count</); assert.match(dots, />-100</);
  // A count axis steps in whole numbers.
  assert.doesNotMatch(barSvg([point('A', 1)], { width: 300, height: 160, dataType: 'integer', locale: 'invariant' }, measure), />0\.\d/);
  assert.match(pieSvg([point('A', 5)], 100), /<circle /); assert.equal((pieSvg([point('A', 5), point('B', 5)], 100).match(/<path /g) ?? []).length, 2);
  assert.match(barSvg([point('<A & "B">', 1)], { width: 300, height: 160, dataType: 'integer', locale: 'invariant' }, measure), /&lt;A &amp; &quot;B&quot;&gt;/);
});
