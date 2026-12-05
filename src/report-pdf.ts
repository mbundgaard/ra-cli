// Draws a ReportDoc as a PDF with pdfmake (owner decision 2026-12-05, after comparing
// pdfmake, @react-pdf/renderer and Typst on a real report; see docs/REPORTS-NOTES.md).
//
// A pure function: no network, no clock (the print time is passed in), no files written.
// The same input gives the same bytes. pdfmake holds the whole document in memory, which
// is why the reader refuses very large reports.
//
// pdfmake cannot be asked for a size before layout, and the renderer has to know sizes
// beforehand: whether a table fits a portrait page, which type size it gets, how wide its
// columns are. So text is measured here from the same font files, with fontkit, the font
// engine pdfmake itself uses. Load this module only when a PDF is made: pdfmake is slow
// to import.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSync } from 'fontkit';
import pdfmake from 'pdfmake';
import type { Block, Cell, ChartBlock, Component, ReportDoc, TableBlock } from './report-model.js';
import { PALETTE, barSvg, groupedBarSvg, pieSvg, scatterSvg } from './report-charts.js';

export interface RenderOptions {
  page: 'A4' | 'Letter';
  /** Local time written yyyy-MM-dd HH:mm. Shown in the footer as given, and used as the PDF's creation time. */
  printedAt: string;
  /** The parameters as they were asked for, shown on every page. Never Oracle's echo of them. */
  parameters: { name: string; value: string }[];
  /** `invariant` or a locale tag; formats the figures on chart axes like the reader formatted the cells. */
  locale: string;
  customer?: string;
}
type Node = Record<string, unknown>;

// Roboto and Roboto Mono, SIL Open Font License 1.1, shipped in assets/fonts with their licence texts.
// pdfmake knows four styles per family, so the medium weight is a family of its own.
const FONT_FOLDER = fileURLToPath(new URL('../assets/fonts/', import.meta.url));
const font = (name: string): string => path.join(FONT_FOLDER, `Roboto-${name}.ttf`);
// Fixed-width text (receipts, journals) is set in Roboto Mono, which covers the same letters as Roboto. It is only
// ever set in one style, so one file serves all four.
const MONO_FILE = path.join(FONT_FOLDER, 'RobotoMono-Regular.ttf');
const FONTS = {
  RobotoMono: { normal: MONO_FILE, bold: MONO_FILE, italics: MONO_FILE, bolditalics: MONO_FILE },
  Roboto: { normal: font('Regular'), bold: font('Bold'), italics: font('Italic'), bolditalics: font('BoldItalic') },
  RobotoMedium: { normal: font('Medium'), bold: font('Bold'), italics: font('MediumItalic'), bolditalics: font('BoldItalic') },
};
function advances(fontFile: string): (char: string) => number {
  const face = openSync(fontFile), known = new Map<string, number>();
  return char => {
    let em = known.get(char);
    if (em === undefined) { em = face.glyphForCodePoint(char.codePointAt(0)!).advanceWidth / face.unitsPerEm; known.set(char, em); }
    return em;
  };
}
let regular: (char: string) => number, bold: (char: string) => number, prepared = false;
let printable: { text: (code: number) => boolean; mono: (code: number) => boolean };
let monoLine = 1; // the line-height factor that makes a line of fixed-width text MONO_LINE em high
function prepare(): void {
  if (prepared) return;
  regular = advances(FONTS.Roboto.normal); bold = advances(FONTS.Roboto.bold);
  const mono = openSync(MONO_FILE), body = openSync(FONTS.Roboto.normal);
  printable = { text: code => body.hasGlyphForCodePoint(code), mono: code => mono.hasGlyphForCodePoint(code) };
  monoLine = MONO_LINE / ((mono.ascent - mono.descent + mono.lineGap) / mono.unitsPerEm);
  pdfmake.setFonts(FONTS);
  pdfmake.setUrlAccessPolicy(() => false); // nothing is ever fetched
  pdfmake.setLocalAccessPolicy(file => path.resolve(file).startsWith(FONT_FOLDER));
  prepared = true;
}
/** Width in points: the sum of the glyph advances, without kerning. `heavy` measures in bold. */
function textWidth(text: string, size: number, heavy = false): number {
  const advance = heavy ? bold : regular;
  let em = 0;
  for (const char of text) em += advance(char);
  return em * size;
}
/** The widest piece that cannot be wrapped: only spaces are counted as places to wrap. */
function wordWidth(text: string, size: number, heavy = false): number {
  let widest = 0;
  for (const word of text.split(/\s+/)) widest = Math.max(widest, textWidth(word, size, heavy));
  return widest;
}

const PAGES = { A4: { width: 595.28, height: 841.89 }, Letter: { width: 612, height: 792 } };
const MARGIN = 34, BOTTOM = 40, GAP = 8, BOX_PAD = 5, LINE = 0.5, CELL_PAD = 3;
const INK = '#30343b', SOFT = '#6b7280', RULE = '#d5d9de', BOX = '#aab0b8', HEAD = '#eef0f3';
const TONE = { high: '#dff2e3', low: '#fbe2e1' };
const TABLE_SIZES = [8, 7.5, 7, 6.5, 6], PORTRAIT_SMALLEST = 7, TILE_SIZES = [13, 11.5, 10, 8.5];
const TEXT_COMFORT = 22; // a text column gets up to this many em on one line before the type is made smaller
const INDENT = 2 / 3 * 72 / 25.4; // 2 mm per 3 steps, in points per step
const BAR_HEIGHT = 165, WIDE_CHART_HEIGHT = 210, PIE = 110;
const MONO_EM = 0.6, MONO_SIZES = [7, 6.5, 6, 5.5, 5, 4.5]; // every Roboto Mono character is 0.6 em wide
const monoSize = (lines: string[], room: number): number => { const longest = Math.max(1, ...lines.map(line => line.length)); return MONO_SIZES.find(size => longest * MONO_EM * size <= room) ?? MONO_SIZES[MONO_SIZES.length - 1]!; };
// A journal tape is narrow and long: it runs in as many columns as fit beside each other.
// Lines of fixed-width text are set MONO_LINE em apart, closer than the font's own 1.32: a receipt is read as a block, and a journal is long.
const MONO_GAP = 14, MONO_LINE = 1.05, TAPE_SIZES = [6.5, 6, 5.5];
function tapeColumns(lines: string[], room: number): { size: number; columns: number; width: number } {
  const longest = Math.max(1, ...lines.map(line => line.length)), count = (size: number) => Math.floor((room + MONO_GAP) / (longest * MONO_EM * size + MONO_GAP));
  // The type size that gives the most columns, the larger one when two give the same; smaller still when not even one fits.
  const size = TAPE_SIZES.reduce((best, candidate) => count(candidate) > count(best) ? candidate : best, TAPE_SIZES[0]!), columns = count(size);
  return columns >= 1 ? { size, columns, width: longest * MONO_EM * size } : { size: monoSize(lines, room), columns: 1, width: room };
}

// ---- What a table needs, measured before layout -----------------------------------

// Per column and per indent step: the widest unbreakable piece and the widest whole text, in em.
interface ColumnShape { numeric: boolean; least: Map<number, number>; whole: Map<number, number> }
const shapes = new WeakMap<TableBlock, ColumnShape[]>();
function shapeOf(block: TableBlock): ColumnShape[] {
  const known = shapes.get(block);
  if (known) return known;
  const shape: ColumnShape[] = Array.from({ length: block.columns }, () => ({ numeric: false, least: new Map<number, number>(), whole: new Map<number, number>() }));
  const right = new Array<number>(block.columns).fill(0), filled = new Array<number>(block.columns).fill(0);
  const wholes = [new Map<string, number>(), new Map<string, number>()], words = [new Map<string, number>(), new Map<string, number>()];
  const note = (index: number, cell: Cell, heavy: boolean, breakable: boolean): void => {
    const weight = heavy ? 1 : 0, column = shape[index]!;
    let whole = wholes[weight]!.get(cell.text);
    if (whole === undefined) wholes[weight]!.set(cell.text, whole = textWidth(cell.text, 1, heavy));
    let least: number | undefined = whole;
    if (breakable && cell.text.includes(' ')) { least = words[weight]!.get(cell.text); if (least === undefined) words[weight]!.set(cell.text, least = wordWidth(cell.text, 1, heavy)); }
    if (whole > (column.whole.get(cell.indent) ?? -1)) column.whole.set(cell.indent, whole);
    if (least > (column.least.get(cell.indent) ?? -1)) column.least.set(cell.indent, least);
  };
  block.header?.forEach((cell, index) => note(index, cell, true, true));
  for (const row of block.rows) {
    for (let index = 0; index < block.columns; index++) {
      const cell = row.cells[index]!;
      if (!cell.text) continue;
      filled[index]!++;
      if (cell.right) right[index]!++;
      note(index, cell, block.look === 'tile' || (cell.emphasis !== 'normal' && cell.emphasis !== 'note'), !cell.right && block.look !== 'tile');
    }
  }
  shape.forEach((column, index) => { column.numeric = right[index]! * 2 > filled[index]!; });
  shapes.set(block, shape);
  return shape;
}
const widest = (ems: Map<number, number>, size: number): number => { let most = 0; for (const [indent, em] of ems) most = Math.max(most, em * size + indent * INDENT); return most; };

interface Fit { size: number; widths: number[]; comfortable: boolean }
/** Column widths at one type size, or nothing when the columns cannot be made to fit the room. */
function fitAt(block: TableBlock, size: number, room: number, force = false): Fit | undefined {
  const shape = shapeOf(block), widths = shape.map(column => widest(column.least, size) + 0.5), whole = shape.map((column, index) => Math.max(widest(column.whole, size) + 0.5, widths[index]!));
  let spare = room - widths.reduce((sum, width) => sum + width + 2 * CELL_PAD, 0);
  if (spare < 0) {
    if (!force) return undefined;
    // Nothing fits: squeeze every column alike. Words and figures will break; see docs.
    const squeeze = Math.max(room - block.columns * 2 * CELL_PAD, block.columns) / widths.reduce((sum, width) => sum + width, 0);
    return { size, widths: widths.map(width => width * squeeze), comfortable: false };
  }
  const columns = shape.map((_, index) => index), textColumns = columns.filter(index => !shape[index]!.numeric), figures = columns.filter(index => shape[index]!.numeric);
  const grow = (indexes: number[], want: (index: number) => number): boolean => {
    const wanted = indexes.map(want), total = wanted.reduce((sum, value) => sum + value, 0), share = total > 0 ? Math.min(1, spare / total) : 0;
    indexes.forEach((index, at) => { widths[index]! += wanted[at]! * share; });
    spare -= total * share;
    return share === 1 || total <= 0;
  };
  // Spare width goes first to text, so names stay on one line. What is left evens out the
  // figure columns: the narrowest are widened first, and their headings wrap as they must.
  const comfortable = grow(textColumns, index => Math.max(Math.min(whole[index]!, TEXT_COMFORT * size) - widths[index]!, 0));
  grow(textColumns, index => whole[index]! - widths[index]!);
  const rest = figures.length ? figures : columns, rising = rest.map(index => widths[index]!).sort((a, b) => a - b);
  let level = rising[0]!;
  for (let count = 1; count <= rising.length && spare > 0; count++) {
    const step = Math.min(((rising[count] ?? Infinity) - level) * count, spare);
    level += step / count;
    spare -= step;
  }
  for (const index of rest) widths[index] = Math.max(widths[index]!, level);
  return { size, widths, comfortable };
}
/** The largest type at which the text columns need not wrap; failing that, the largest that fits at all. */
function fitTable(block: TableBlock, room: number): Fit {
  const sizes = block.look === 'tile' ? TILE_SIZES : TABLE_SIZES;
  let fallback: Fit | undefined;
  for (const size of sizes) { const fit = fitAt(block, size, room); if (fit?.comfortable) return fit; fallback ??= fit; }
  return fallback ?? fitAt(block, sizes[sizes.length - 1]!, room, true)!;
}

const tooWide = (block: Block, room: number): block is TableBlock => block.kind === 'table' && block.look !== 'tile' && block.columns > 2 && fitAt(block, TABLE_SIZES[TABLE_SIZES.length - 1]!, room) === undefined;
/**
 * A table too wide for a landscape page even at the smallest type is cut into several
 * tables that do fit. Each repeats the first column, which names the row, and carries as
 * many of the other columns as fit without squeezing. `room` is the width of a full row
 * on a landscape page. Every other part of the report is left as it is.
 */
const landscapeOnly = new WeakSet<Component>(); // the pieces of a cut table: sized for a landscape page
export function splitWideTables(doc: ReportDoc, room: number): ReportDoc {
  prepare();
  if (!doc.components.some(component => component.blocks.some(block => tooWide(block, room)))) return doc;
  const size = PORTRAIT_SMALLEST, components: Component[] = [];
  for (const component of doc.components) {
    let pending: Block[] = [];
    const flush = (): void => { if (pending.length) components.push({ ...component, blocks: pending }); pending = []; };
    for (const block of component.blocks) {
      if (!tooWide(block, room)) { pending.push(block); continue; }
      flush();
      const shape = shapeOf(block);
      // What a column needs to be read with ease: figures whole, text up to a comfortable line.
      const need = (index: number): number => { const column = shape[index]!, least = widest(column.least, size); return Math.max(least, column.numeric ? least : Math.min(widest(column.whole, size), TEXT_COMFORT * size)) + 0.5 + 2 * CELL_PAD; };
      const first = Math.min(need(0), room / 3), sets: number[][] = [[]];
      let used = first;
      for (let index = 1; index < block.columns; index++) {
        const width = need(index), current = sets[sets.length - 1]!;
        if (current.length > 0 && used + width > room) { sets.push([index]); used = first + width; } else { current.push(index); used += width; }
      }
      for (const set of sets) {
        const columns = [0, ...set], range = set.length > 1 ? `columns ${set[0]! + 1}–${set[set.length - 1]! + 1}` : `column ${set[0]! + 1}`;
        const piece: Component = { id: component.id, width: 12, title: `${component.title || doc.title} (${range} of ${block.columns})`, blocks: [{ kind: 'table', look: block.look, columns: columns.length,
          ...(block.header ? { header: columns.map(index => block.header![index]!) } : {}), rows: block.rows.map(row => ({ depth: row.depth, cells: columns.map(index => row.cells[index]!) })) }] };
        landscapeOnly.add(piece);
        components.push(piece);
      }
    }
    flush();
  }
  return { ...doc, components };
}

function blockFits(block: Block, room: number, smallest: number): boolean {
  if (block.kind === 'table') return block.look === 'tile' ? room >= 60 : fitAt(block, smallest, room) !== undefined;
  if (block.kind === 'chart') return block.chart === 'pie' ? room >= 80 : room >= 50 + block.points.length * 9;
  if (block.kind === 'groupedChart') {
    // Room per group: for the bars standing side by side in it; a stacked bar is one; lines need little.
    const bars = block.marks ? block.marks.filter(mark => mark === 'bar').length : block.series.length, beside = block.stacked ? Math.min(bars, 1) : bars;
    return room >= 60 + (beside ? block.groups.length * Math.max(beside * 2.5, 9) : Math.min(block.groups.length * 2, 240));
  }
  if (block.kind === 'scatter') return room >= 200;
  if (block.kind === 'pre') return Math.max(1, ...block.lines.map(line => line.length)) * MONO_EM * smallest <= room;
  return true;
}
// Heights are estimates: pdfmake only knows them after layout.
function blockHeight(block: Block, room: number): number {
  if (block.kind === 'table') { const size = fitTable(block, room).size; return block.look === 'tile' ? block.rows.length * (size * 1.2 + 6) : (block.rows.length + (block.header ? 2 : 0)) * (size * 1.2 + 2 * 1.5 + 0.3); }
  if (block.kind === 'chart') return block.chart === 'bar' ? BAR_HEIGHT : room >= 300 ? Math.max(PIE, 12 + block.points.length * 11) : PIE + 18 + block.points.length * 11;
  if (block.kind === 'groupedChart' || block.kind === 'scatter') return WIDE_CHART_HEIGHT;
  if (block.kind === 'pre' && block.flow) { const tape = tapeColumns(block.lines, room); return Math.ceil(block.lines.length / tape.columns) * tape.size * MONO_LINE + 10; }
  if (block.kind === 'pre') return block.lines.length * monoSize(block.lines, room) * MONO_LINE + 10;
  return 14;
}

// ---- Rows of components on the 12-column grid --------------------------------------

interface Placed { component: Component; index: number; span: number; title: string }
interface Line { items: Placed[]; landscape: boolean; height: number }
const roomOf = (span: number, inner: number): number => (inner + GAP) / 12 * span - GAP - 2 * BOX_PAD - 2 * LINE;
const fits = (item: Placed, inner: number, smallest: number): boolean => item.component.blocks.every(block => blockFits(block, roomOf(item.span, inner), smallest));

function arrange(doc: ReportDoc, portrait: number, landscape: number, pageHeight: number): Line[] {
  const packed: Placed[][] = [];
  let used = 13;
  doc.components.forEach((component, index) => {
    if (used + component.width > 12) { packed.push([]); used = 0; }
    packed[packed.length - 1]!.push({ component, index, span: component.width, title: component.title || doc.title });
    used += component.width;
  });
  const lines: Line[] = [], smallest = TABLE_SIZES[TABLE_SIZES.length - 1]!;
  const place = (items: Placed[]): void => {
    if (items.length === 0) return;
    const upright = items.every(item => !landscapeOnly.has(item.component) && fits(item, portrait, PORTRAIT_SMALLEST)), inner = upright ? portrait : landscape;
    const height = 30 + Math.max(...items.map(item => item.component.blocks.reduce((sum, block) => sum + blockHeight(block, roomOf(item.span, inner)), 0)));
    lines.push({ items, landscape: !upright, height });
  };
  for (const row of packed) {
    if (row.every(item => fits(item, portrait, PORTRAIT_SMALLEST)) || row.every(item => fits(item, landscape, smallest))) { place(row); continue; }
    // Too wide even on a landscape page: what does not fit its share gets a row of its own.
    let together: Placed[] = [];
    for (const item of row) {
      if (fits(item, landscape, smallest)) { together.push(item); continue; }
      place(together); together = [];
      place([{ ...item, span: 12 }]);
    }
    place(together);
  }
  // A little upright content between two landscape rows would cost two page turns: keep it landscape.
  for (let from = 0; from < lines.length; from++) {
    if (lines[from]!.landscape || from === 0 || !lines[from - 1]!.landscape) continue;
    let to = from, height = 0;
    while (to < lines.length && !lines[to]!.landscape) height += lines[to++]!.height;
    if (to < lines.length && height < pageHeight / 2) for (let at = from; at < to; at++) lines[at]!.landscape = true;
    from = to;
  }
  return lines;
}

// ---- Blocks to pdfmake nodes ---------------------------------------------------------

function cellNode(cell: Cell, header: boolean): Node {
  const node: Node = { text: cell.text };
  if (cell.right) node.alignment = 'right';
  if (header) node.verticalAlignment = 'bottom';
  if (cell.emphasis === 'columnHeader') { node.bold = true; node.fillColor = HEAD; }
  else if (cell.emphasis === 'strong') node.bold = true;
  else if (cell.emphasis === 'medium') node.font = 'RobotoMedium';
  if (cell.italic) node.italics = true;
  if (cell.indent) node.margin = [cell.indent * INDENT, 0, 0, 0];
  if (cell.tone) node.fillColor = TONE[cell.tone];
  return node;
}

// pdfmake's layout callbacks receive the table node; only these fields of it are read.
interface TableNode { table: { widths: unknown[]; body: unknown[]; headerRows?: number } }
// Rows under a header: thin rules between rows, a stronger one under the header, no vertical
// rules. Rules and header band run to the edges of the component's box; the text keeps clear.
const edges = {
  paddingLeft: (column: number) => column === 0 ? BOX_PAD + CELL_PAD : CELL_PAD,
  paddingRight: (column: number, node: TableNode) => column === node.table.widths.length - 1 ? BOX_PAD + CELL_PAD : CELL_PAD,
};
const dataLayout = {
  ...edges,
  hLineWidth: (row: number, node: TableNode) => row === 0 || row === node.table.body.length ? 0 : row === node.table.headerRows ? 0.7 : 0.3,
  vLineWidth: () => 0,
  hLineColor: (row: number, node: TableNode) => row === node.table.headerRows ? SOFT : RULE,
  paddingTop: () => 1.5, paddingBottom: () => 1.5,
};
// The same table carrying the component's box and title itself (see tableBox).
const boxedLayout = {
  ...edges,
  hLineWidth: (row: number, node: TableNode) => row === 0 || row === node.table.body.length ? LINE : row === 1 ? 0 : row === node.table.headerRows ? 0.7 : 0.3,
  vLineWidth: (column: number, node: TableNode) => column === 0 || column === node.table.widths.length ? LINE : 0,
  hLineColor: (row: number, node: TableNode) => row === 0 || row === node.table.body.length ? BOX : row === node.table.headerRows ? SOFT : RULE,
  vLineColor: () => BOX,
  paddingTop: (row: number) => row === 0 ? 5 : 1.5, paddingBottom: (row: number) => row === 0 ? 3 : 1.5,
};
const tileLayout = { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => CELL_PAD, paddingRight: () => CELL_PAD, paddingTop: () => 3, paddingBottom: () => 3 };
function bodyRows(block: TableBlock): Node[][] {
  const body: Node[][] = [];
  if (block.header) body.push(block.header.map(cell => cellNode(cell, true)));
  for (const row of block.rows) body.push(row.cells.map(cell => cellNode(cell, false)));
  return body;
}

function tableNode(block: TableBlock, room: number, tileSize: number): Node {
  if (block.look === 'tile') {
    const body = block.rows.map(row => row.cells.map((cell, index) => ({ ...cellNode(cell, false), ...(index === 0 && block.columns > 1 ? { color: SOFT } : { bold: true }) })));
    return { table: { widths: Array.from({ length: block.columns }, (_, index) => index === 0 ? '*' : 'auto'), dontBreakRows: true, body }, layout: tileLayout, fontSize: tileSize };
  }
  const fit = fitTable(block, room);
  return { table: { widths: fit.widths, headerRows: block.header ? 1 : 0, dontBreakRows: true, body: bodyRows(block) }, layout: dataLayout, fontSize: fit.size, margin: [-BOX_PAD, 0, -BOX_PAD, 0] };
}

function chartNode(block: ChartBlock, room: number, locale: string): Node {
  if (block.chart === 'bar') {
    const drawing = barSvg(block.points, { width: room, height: BAR_HEIGHT, dataType: block.dataType, locale, ...(block.valueTitle ? { valueTitle: block.valueTitle } : {}), ...(block.categoryTitle ? { categoryTitle: block.categoryTitle } : {}),
      ...(block.reference ? { reference: block.reference } : {}) }, textWidth);
    return { svg: drawing, width: room, margin: [0, 2, 0, 0] };
  }
  // The legend carries what the portal shows when a slice is pointed at: the value, its share, and a second figure if there is one.
  const total = block.points.reduce((sum, point) => sum + Math.max(point.value, 0), 0), extras = block.points.some(point => point.extra);
  const share = (value: number): string => total > 0 && value > 0 ? `${new Intl.NumberFormat(locale === 'invariant' ? 'en-US' : locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value / total * 100)}%` : '';
  const legend: Node = {
    table: { widths: [7, '*', 'auto', 'auto', ...(extras ? ['auto'] : [])], dontBreakRows: true, body: block.points.map((point, index) => [
      { canvas: [{ type: 'rect', x: 0, y: 1.5, w: 6, h: 6, color: PALETTE[index % PALETTE.length] }] }, { text: point.name }, { text: point.text, alignment: 'right' }, { text: share(point.value), alignment: 'right', color: SOFT },
      ...(extras ? [{ text: point.extra ?? '', alignment: 'right', color: SOFT }] : [])]) },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 2, paddingRight: () => 2, paddingTop: () => 1, paddingBottom: () => 1 }, fontSize: 7.5,
  };
  const caption = [block.categoryTitle, block.valueTitle].filter(Boolean).join(' / ');
  const key: Node = { stack: [...(caption ? [{ text: caption, color: SOFT, fontSize: 7, margin: [2, 0, 0, 2] }] : []), legend] };
  const diameter = Math.min(PIE, room), pie: Node = { svg: pieSvg(block.points, diameter), width: diameter, alignment: 'center' };
  // Legend beside the pie when the box is wide, under it when it is narrow.
  return room >= 300 ? { columns: [pie, { ...key, width: '*' }], columnGap: 12, margin: [0, 2, 0, 0] } : { stack: [pie, { ...key, margin: [0, 6, 0, 0] }], margin: [0, 2, 0, 0] };
}

function blockNode(block: Block, room: number, tileSize: number, locale: string, pageBody: number): Node {
  if (block.kind === 'table') return tableNode(block, room, tileSize);
  if (block.kind === 'chart') return chartNode(block, room, locale);
  if (block.kind === 'groupedChart') return { svg: groupedBarSvg(block, { width: room, height: WIDE_CHART_HEIGHT, dataType: block.dataType, locale, ...(block.valueTitle ? { valueTitle: block.valueTitle } : {}),
    ...(block.groupTitle ? { categoryTitle: block.groupTitle } : {}), ...(block.reference ? { reference: block.reference } : {}) }, textWidth), width: room, margin: [0, 2, 0, 0] };
  if (block.kind === 'scatter') return { svg: scatterSvg(block, { width: room, height: WIDE_CHART_HEIGHT, locale }, textWidth), width: room, margin: [0, 2, 0, 0] };
  if (block.kind === 'pre' && block.flow) {
    // As many lines as a page holds, column after column; then the same again below. The
    // count per page is kept on the low side: a set of columns taller than a page would
    // break in the middle of every column.
    const tape = tapeColumns(block.lines, room), perColumn = Math.max(10, Math.floor((pageBody - 45) / (tape.size * MONO_LINE))), sets: Node[] = [];
    const column = (lines: string[]): Node => ({ width: tape.width, stack: lines.map(line => ({ text: line || ' ', preserveLeadingSpaces: true })) });
    for (let from = 0; from < block.lines.length; from += perColumn * tape.columns) {
      const columns: Node[] = [];
      for (let index = 0; index < tape.columns; index++) { const part = block.lines.slice(from + index * perColumn, from + (index + 1) * perColumn); if (part.length) columns.push(column(part)); }
      sets.push({ columns, columnGap: MONO_GAP, margin: [0, from ? 6 : 0, 0, 0] });
    }
    return { stack: sets, font: 'RobotoMono', fontSize: tape.size, lineHeight: monoLine, margin: [0, 2, 0, 2] };
  }
  if (block.kind === 'pre') {
    // One node per line, so that a long receipt can run over a page break.
    const size = monoSize(block.lines, room);
    return { stack: [...block.lines.map(line => ({ text: line || ' ', preserveLeadingSpaces: true })), { canvas: [{ type: 'line', x1: 0, y1: 4, x2: room, y2: 4, lineWidth: 0.3, lineColor: RULE }] }], font: 'RobotoMono', fontSize: size, lineHeight: monoLine, margin: [0, 2, 0, 2] };
  }
  if (block.kind === 'heading') return { text: block.text, bold: true, fontSize: 8.5, margin: [0, 3, 0, 2] };
  return block.muted ? { text: block.text, italics: true, color: SOFT, fontSize: 8, margin: [0, 2, 0, 2] } : { text: block.text, fontSize: 8, margin: [0, 2, 0, 3] };
}

const anchor = (index: number): string => `component-${index}`;
const titleNode = (item: Placed): Node => ({ text: item.title, id: anchor(item.index), bold: true, fontSize: 9, color: INK });

// The box of a row of components is one table: a row of titles, repeated when the row
// continues on the next page, and a row of contents. Gaps are columns without borders.
const rowLayout = {
  hLineWidth: () => LINE, vLineWidth: () => LINE, hLineColor: () => BOX, vLineColor: () => BOX,
  paddingLeft: (column: number) => column % 2 ? 0 : BOX_PAD, paddingRight: (column: number) => column % 2 ? 0 : BOX_PAD,
  paddingTop: (row: number) => row === 0 ? 5 : 0, paddingBottom: (row: number) => row === 0 ? 3 : 0,
};
const isData = (block: Block | undefined): block is TableBlock => block?.kind === 'table' && block.look !== 'tile';
function rowNode(line: Line, inner: number, pageHeight: number, locale: string): Node {
  const only = line.items.length === 1 ? line.items[0] : undefined, single = only?.component.blocks.length === 1 ? only.component.blocks[0] : undefined;
  if (only && isData(single)) return tableBox(only, single, inner);
  // Tiles side by side share one type size: the smallest any of them needs.
  const tileSize = Math.min(TILE_SIZES[0]!, ...line.items.flatMap(item => item.component.blocks.flatMap(block => block.kind === 'table' && block.look === 'tile' ? [fitTable(block, roomOf(item.span, inner)).size] : [])));
  const widths: number[] = [], titles: Node[] = [], contents: Node[] = [];
  line.items.forEach((item, at) => {
    if (at > 0) { widths.push(GAP); titles.push({ text: '', border: [false, false, false, false] }); contents.push({ text: '', border: [false, false, false, false] }); }
    const room = roomOf(item.span, inner);
    widths.push(room);
    titles.push({ ...titleNode(item), border: [true, true, true, false] });
    // A table ends at the bottom of the box, as it does in tableBox; anything else keeps clear of it.
    contents.push({ stack: item.component.blocks.map((block, index) => index ? { stack: [blockNode(block, room, tileSize, locale, pageHeight)], margin: [0, 5, 0, 0] } : blockNode(block, room, tileSize, locale, pageHeight)),
      margin: [0, 0, 0, isData(item.component.blocks.at(-1)) ? 0 : 6], border: [true, false, true, true] });
  });
  return { table: { widths, headerRows: 1, body: [titles, contents] }, layout: rowLayout, margin: [0, 0, 0, GAP], unbreakable: line.height < pageHeight * 0.9 };
}
/** A component that is one table and has the row to itself: one flat table, the title as its first header row. */
function tableBox(item: Placed, block: TableBlock, inner: number): Node {
  const fit = fitTable(block, roomOf(item.span, inner));
  const body = [[{ ...titleNode(item), colSpan: block.columns }, ...Array.from({ length: block.columns - 1 }, () => ({}))], ...bodyRows(block)];
  return { table: { widths: fit.widths, headerRows: block.header ? 2 : 1, keepWithHeaderRows: 1, dontBreakRows: true, body }, layout: boxedLayout, fontSize: fit.size, margin: [0, 0, 0, GAP] };
}

// ---- The document ----------------------------------------------------------------------

function parameterLine(options: RenderOptions): Node[] {
  return options.parameters.flatMap((parameter, index) => [
    { text: `${parameter.name.replace(/ /g, '\u00a0')}:\u00a0`, color: SOFT }, { text: parameter.value || '–' },
    ...(index < options.parameters.length - 1 ? [{ text: '\u00a0\u00a0\u00a0\u00a0 ' }] : [])]);
}

// Dot leaders: pdfmake's own `toc` has none, so each line of the contents list is a small
// table whose middle cell is empty with a dotted bottom border; `pageReference` fills in
// the page number. One table per line, so each leader starts where its own title ends.
function contents(doc: ReportDoc): Node {
  const layout = { hLineWidth: () => 0.7, vLineWidth: () => 0, hLineColor: () => SOFT, hLineStyle: () => ({ dash: { length: 0.7, space: 2.3 } }),
    paddingLeft: (column: number) => column === 2 ? 3 : 0, paddingRight: (column: number) => column === 0 ? 3 : 0, paddingTop: () => 7, paddingBottom: () => 0 };
  return { fontSize: 9.5, stack: doc.components.map((component, index) => ({ layout, table: { widths: ['auto', '*', 'auto'], dontBreakRows: true, body: [[
    { text: component.title || doc.title, linkToDestination: anchor(index), border: [false, false, false, false], margin: [0, 0, 0, -3] },
    { text: '', border: [false, false, false, true] },
    { pageReference: anchor(index), alignment: 'right', border: [false, false, false, false], margin: [0, 0, 0, -3] }]] } })) };
}

/**
 * The characters of a report that its fonts have no shape for. They are left blank on the
 * page, so the caller should say so. `more` is other text printed on the page. Returns how
 * many there are and the first few distinct ones as code points.
 */
export function unprintable(doc: ReportDoc, more: string[] = []): { count: number; examples: string[] } {
  prepare();
  let count = 0;
  const examples = new Set<string>();
  const check = (value: string, has: (code: number) => boolean): void => {
    for (const char of value) {
      const code = char.codePointAt(0)!;
      // Spaces, line breaks and marks that take no room are not letters to print.
      if (code <= 0x20 || (code >= 0x7f && code <= 0xa0) || (code >= 0x200b && code <= 0x200f) || code === 0xfeff || has(code)) continue;
      count++;
      if (examples.size < 5) examples.add(`U+${code.toString(16).toUpperCase().padStart(4, '0')}`);
    }
  };
  const walk = (value: unknown, has: (code: number) => boolean): void => {
    if (typeof value === 'string') check(value, has);
    else if (Array.isArray(value)) for (const item of value) walk(item, has);
    else if (value && typeof value === 'object') {
      const fixed = (value as { kind?: unknown }).kind === 'pre';
      for (const [key, item] of Object.entries(value)) if (key !== 'kind' && key !== 'look' && key !== 'dataType' && key !== 'id') walk(item, fixed || (value as { mono?: unknown }).mono === true ? printable.mono : has);
    }
  };
  walk([doc.title, doc.components, more], printable.text);
  return { count, examples: [...examples] };
}

export async function renderReport(doc: ReportDoc, options: RenderOptions): Promise<Uint8Array> {
  prepare();
  const size = PAGES[options.page];
  const parameterWidth = textWidth(options.parameters.map(parameter => `${parameter.name}: ${parameter.value}      `).join(''), 7.5);
  // A pdfmake header does not push the body down, so the top margin is reserved from an
  // estimate of how many lines the parameters take.
  const geometry = (landscape: boolean) => {
    const width = landscape ? size.height : size.width, height = landscape ? size.width : size.height, inner = width - 2 * MARGIN;
    const top = 22 + 14 + 6 + (options.parameters.length ? Math.ceil(parameterWidth * 1.05 / inner) * 9.5 + 3 : 0) + 8;
    return { inner, top, body: height - top - BOTTOM };
  };
  const upright = geometry(false), wide = geometry(true);
  doc = splitWideTables(doc, roomOf(12, wide.inner));
  const lines = arrange(doc, upright.inner, wide.inner, upright.body);

  const sections: Node[] = [{
    section: [
      { text: doc.title, fontSize: 22, bold: true, color: INK, margin: [0, 24, 0, 2] },
      ...(options.customer ? [{ text: options.customer, fontSize: 11, color: SOFT }] : []),
      { text: 'Contents', fontSize: 12, bold: true, color: INK, margin: [0, 26, 0, 2] },
      contents(doc),
    ],
    pageOrientation: 'portrait', pageMargins: [MARGIN, upright.top, MARGIN, BOTTOM],
  }];
  // Every change of orientation starts a new page.
  for (let from = 0; from < lines.length;) {
    let to = from;
    while (to < lines.length && lines[to]!.landscape === lines[from]!.landscape) to++;
    const page = lines[from]!.landscape ? wide : upright;
    sections.push({
      section: lines.slice(from, to).map(line => rowNode(line, page.inner, page.body, options.locale)),
      pageOrientation: lines[from]!.landscape ? 'landscape' : 'portrait', pageMargins: [MARGIN, page.top, MARGIN, BOTTOM],
    });
    from = to;
  }

  const printed = new Date(options.printedAt.trim().replace(' ', 'T'));
  const definition = {
    pageSize: { width: size.width, height: size.height },
    info: { title: doc.title, creationDate: Number.isNaN(printed.getTime()) ? new Date(0) : printed },
    defaultStyle: { font: 'Roboto', fontSize: 8, color: INK },
    header: (_page: number, _pages: number, pageSize: { width: number }) => ({
      margin: [MARGIN, 22, MARGIN, 0],
      stack: [
        { columns: [{ text: doc.title, bold: true, fontSize: 11, width: '*' }, { text: options.customer ?? '', fontSize: 9, alignment: 'right', width: 'auto', margin: [0, 2, 0, 0] }] },
        { canvas: [{ type: 'line', x1: 0, y1: 3, x2: pageSize.width - 2 * MARGIN, y2: 3, lineWidth: 0.6, lineColor: BOX }] },
        { text: parameterLine(options), fontSize: 7.5, margin: [0, 5, 0, 0] },
      ],
    }),
    footer: (page: number, pages: number) => ({
      margin: [MARGIN, 14, MARGIN, 0], fontSize: 7.5, color: SOFT,
      columns: [{ text: '', width: '*' }, { text: `${page} / ${pages}`, alignment: 'center', width: 'auto' }, { text: options.printedAt, alignment: 'right', width: '*' }],
    }),
    content: sections,
  };
  return new Uint8Array(await pdfmake.createPdf(definition).getBuffer());
}
