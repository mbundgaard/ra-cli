// Reads Oracle's answer for a report into a plain description of the document, with
// every value already turned into display text. The PDF renderer draws that description
// and knows nothing about Oracle; this file knows nothing about PDF. See
// docs/REPORTS-NOTES.md for the format and for where each rule comes from.

export type Emphasis = 'normal' | 'medium' | 'strong' | 'columnHeader' | 'note';
export interface Cell { text: string; right: boolean; emphasis: Emphasis; indent: number; tone?: 'high' | 'low' }
export interface Row { cells: Cell[]; depth: number }
export interface ChartPoint { name: string; value: number; text: string }
export interface TableBlock { kind: 'table'; look: 'tile' | 'grid' | 'table'; columns: number; header?: Cell[]; rows: Row[] }
/** One slice or bar per point. `value` drives the size, `text` is the formatted value, `dataType` formats an axis. */
export interface ChartBlock { kind: 'chart'; chart: 'pie' | 'bar'; points: ChartPoint[]; dataType: string; valueTitle?: string; categoryTitle?: string }
export type Block =
  | { kind: 'heading'; text: string }
  /** A sentence instead of content: "no data", a report note. */
  | { kind: 'message'; text: string; muted: boolean }
  /** tile: a few label/value lines shown large. grid: rows carrying their own headings. table: rows under a header. */
  | TableBlock
  | ChartBlock;
/** One titled part of a report. `width` is its width on Oracle's 12-column screen grid (1..12). */
export interface Component { id: string; title: string; width: number; blocks: Block[] }
export interface ReportDoc { title: string; components: Component[]; rows: number; warnings: string[] }

/** Oracle's answer is not a report this reader can turn into a document. Nothing is rendered. */
export class ReportInputError extends Error {}

// A report is a summary for a screen. Beyond these sizes the PDF would run to hundreds of
// pages and the renderer, which holds the whole document in memory, to gigabytes.
export const MAX_ROWS = 20_000;
const MAX_COMPONENTS = 200, MAX_DEPTH = 16, MAX_COLUMNS = 60, MAX_TEXT = 2000, MAX_CHART_POINTS = 500;
const NO_DATA = 'No information is available for the selected range';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined;
const limit = (value: string): string => value.length <= MAX_TEXT ? value : `${value.slice(0, MAX_TEXT)}…`;

/** `invariant` writes numbers as 1,234.56. Any other value is a locale tag such as da-DK. */
export function numberLocale(locale: string): string {
  if (locale === 'invariant') return 'en-US';
  try { if (Intl.NumberFormat.supportedLocalesOf([locale]).length === 1) return locale; } catch { /* reported below */ }
  throw new ReportInputError(`Unknown locale ${JSON.stringify(locale)}; use a tag such as da-DK, or invariant`);
}

// Oracle sends numbers unformatted ("1234.5", a percentage as the fraction "0.25") with a
// data type per cell; the portal formats them in the browser, so it is done here. The
// rules for the time types are inferred from values, not taken from Oracle's code.
export function formatValue(raw: string | undefined, dataType: string | undefined, decimalPlaces: number, suppressZeros: boolean, suppressFormatting: boolean, locale: string): string {
  if (raw === undefined || raw === '') return '';
  if (suppressFormatting || dataType === undefined || dataType === 'text') return raw;
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  if (suppressZeros && value === 0) return '';
  // Rounded first, so that a value that rounds to zero is never written "-0.00".
  const number = (amount: number, decimals: number) => new Intl.NumberFormat(numberLocale(locale), { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(Number(amount.toFixed(decimals)) || 0);
  const duration = (seconds: number, hours: boolean) => {
    const total = Math.round(Math.abs(seconds)), sign = seconds < 0 && total !== 0 ? '-' : '', two = (part: number) => String(part).padStart(2, '0');
    return hours ? `${sign}${Math.floor(total / 3600)}:${two(Math.floor(total / 60) % 60)}:${two(total % 60)}` : `${sign}${Math.floor(total / 60)}:${two(total % 60)}`;
  };
  switch (dataType) {
    case 'currency': case 'numeric': return number(value, decimalPlaces < 0 ? 2 : Math.min(decimalPlaces, 10));
    case 'integer': return number(value, 0);
    case 'percent': return `${number(value * 100, decimalPlaces > 0 ? Math.min(decimalPlaces, 10) : 2)}%`;
    case 'minute-second': return duration(value * 60, false); // arrives in minutes
    case 'hour-min-sec': return duration(value * 3600, true); // arrives in hours
    case 'period-start': case 'period-hour': { // quarter hours numbered from 1: 45 starts at 11:00
      if (!Number.isInteger(value) || value < 1 || value > 96) return raw;
      const minutes = (value - 1) * 15;
      return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    }
    default: return raw;
  }
}

const RANK: Record<Emphasis, number> = { columnHeader: 4, strong: 3, medium: 2, note: 1, normal: 0 };
function columnsOf(element: Json): Map<number, unknown> {
  const columns = new Map<number, unknown>();
  for (const [name, value] of Object.entries(element)) {
    const match = /^col-(\d+)$/.exec(name);
    if (!match) continue;
    if (Number(match[1]) >= MAX_COLUMNS) throw new ReportInputError('A table in the report has too many columns.');
    columns.set(Number(match[1]), value);
  }
  return columns;
}
const blank = (row: Row): boolean => row.cells.every(cell => cell.text.length === 0);
const plain = (value: string, right = false, emphasis: Emphasis = 'normal'): Cell => ({ text: value, right, emphasis, indent: 0 });

/**
 * `definition` is Oracle's report definition. `answers` holds Oracle's answer for each
 * component by component ID. `locale` is `invariant` or a locale tag.
 */
export function readReport(definition: unknown, answers: ReadonlyMap<string, unknown>, locale = 'invariant'): ReportDoc {
  numberLocale(locale);
  const warnings: string[] = [];
  const warn = (message: string) => { if (warnings.length < 100 && !warnings.includes(message)) warnings.push(message); };
  let report: unknown = definition;
  for (const name of ['definition', 'report']) if (isObject(report) && name in report) report = report[name];
  if (!isObject(report) || !Array.isArray(report.reportComponents)) throw new ReportInputError('The report definition is not in the expected form.');
  const defined = (report.reportComponents as unknown[]).flatMap(group => isObject(group) && Array.isArray(group.components) ? group.components.filter(isObject) : []);
  if (defined.length === 0) throw new ReportInputError('The report definition has no components.');
  if (defined.length > MAX_COMPONENTS) throw new ReportInputError('The report has too many components.');
  let rowCount = 0;

  function readRows(rows: unknown, depth: number, output: Row[]): Row[] {
    if (!Array.isArray(rows)) return output;
    if (depth >= MAX_DEPTH) throw new ReportInputError('The report is nested too deeply.');
    for (const row of rows) {
      if (!isObject(row) || !isObject(row.attr)) continue;
      if (++rowCount > MAX_ROWS) throw new ReportInputError(`The report has more than ${MAX_ROWS.toLocaleString('en-US')} rows, which is too large to turn into a PDF. Narrow the selection.`);
      const attr = row.attr, values = columnsOf(attr), count = values.size === 0 ? 0 : Math.max(...values.keys()) + 1;
      const formatting = isObject(attr.formatting) ? attr.formatting : {}, classes = isObject(attr.classes) ? attr.classes : {};
      const cells: Cell[] = [];
      for (let index = 0; index < count; index++) {
        const key = `col-${index}`, format = isObject(formatting[key]) ? formatting[key] : undefined;
        const dataType = format ? text(format.dataType) : undefined;
        // A date or time may come with its display text ready ("value"); the screen then shows that.
        const ready = format && (dataType === 'date' || dataType === 'date-time' || dataType === 'time') ? text(format.value) : undefined;
        const shown = ready ?? formatValue(text(values.get(index)), dataType, typeof format?.decimalPlaces === 'number' ? format.decimalPlaces : -1, format?.suppressZeros === true, format?.suppressFormatting === true, locale);
        let emphasis: Emphasis = dataType === 'period-hour' ? 'medium' : 'normal';
        let indent = typeof format?.indentLevel === 'number' ? Math.min(Math.max(format.indentLevel, 0), 20) : 0;
        let tone: Cell['tone'];
        for (const name of (text(classes[key]) ?? '').split(' ').filter(Boolean)) {
          const found: Emphasis | undefined = ['gridheader1', 'grid_header_generic', 'col_header_1'].includes(name) ? 'columnHeader'
            : ['header_0', 'header_1', 'header_bare', 'grid_total'].includes(name) ? 'strong' : name === 'header_2' ? 'medium' : name === 'empty_cell_col' ? 'note' : undefined;
          if (found) { if (RANK[found] > RANK[emphasis]) emphasis = found; }
          else if (/^indent_\d+$/.test(name)) indent = Math.max(indent, Math.min(Number(name.slice(7)), 20));
          else if (name === 'oj-fbgbu-conditional-high') tone = 'high';
          else if (name === 'oj-fbgbu-conditional-low') tone = 'low';
          else if (name !== 'empty_cell') warn(`unknown style class '${name}', ignored`);
        }
        cells.push({ text: limit(shown), right: text(format?.alignment) === 'right', emphasis, indent, ...(tone ? { tone } : {}) });
      }
      output.push({ cells, depth });
      readRows(row.children, depth + 1, output);
    }
    return output;
  }

  function addTable(look: TableBlock['look'], data: Json, rows: Row[], blocks: Block[]): void {
    let columns = rows.reduce((most, row) => Math.max(most, row.cells.length), 0);
    let header: Cell[] | undefined;
    if (isObject(data.tableHeader)) {
      const titles = columnsOf(data.tableHeader);
      columns = Math.max(columns, titles.size === 0 ? 0 : Math.max(...titles.keys()) + 1);
      header = Array.from({ length: columns }, (_, index) => plain(limit(text(titles.get(index)) ?? ''), false, 'columnHeader'));
    }
    for (const row of rows) while (row.cells.length < columns) row.cells.push(plain(''));
    // Rows nested under other rows without any indent of their own: show the nesting.
    if (rows.some(row => row.depth > 0) && rows.every(row => row.cells.every(cell => cell.indent === 0)))
      for (const row of rows) { const first = row.cells[0]; if (row.depth > 0 && first) first.indent = Math.min(row.depth, 6) * 3; }
    // A grid whose first row is made of column headings: use it as the header, so it repeats.
    const top = rows[0];
    if (!header && rows.length > 1 && top && top.cells.some(cell => cell.text) && top.cells.every(cell => !cell.text || cell.emphasis === 'columnHeader')) { header = top.cells; rows = rows.slice(1); }
    // A row where only some of the filled cells carry the heading look is a total line on
    // screen, not a heading: Oracle marks its label and leaves the figure plain. Shading
    // part of a row looks unfinished on paper, so the whole row is set strong instead.
    for (const row of rows) {
      const filled = row.cells.filter(cell => cell.text), headed = filled.filter(cell => cell.emphasis === 'columnHeader');
      if (headed.length > 0 && headed.length < filled.length) for (const cell of filled) cell.emphasis = 'strong';
    }
    // Blank rows are spacers on screen: none at the ends, never two in a row.
    rows = rows.filter((row, index) => !blank(row) || (index > 0 && !blank(rows[index - 1]!)));
    while (rows.length && blank(rows[rows.length - 1]!)) rows.pop();
    if (rows.length === 0) { blocks.push({ kind: 'message', text: NO_DATA, muted: true }); return; }
    // Columns that are empty everywhere are padding on screen.
    const keep = Array.from({ length: columns }, (_, index) => index).filter(index => header?.[index]?.text || rows.some(row => row.cells[index]!.text));
    if (keep.length === 0) { blocks.push({ kind: 'message', text: NO_DATA, muted: true }); return; }
    if (keep.length !== columns) { header = header && keep.map(index => header![index]!); rows = rows.map(row => ({ ...row, cells: keep.map(index => row.cells[index]!) })); }
    // Report notes: single cells of running text.
    if (keep.length === 1 && !header && rows.every(row => row.cells[0]!.emphasis === 'note')) { for (const row of rows) if (!blank(row)) blocks.push({ kind: 'message', text: row.cells[0]!.text, muted: false }); return; }
    // A column heading takes the side its figures are on.
    header = header?.map((cell, index) => {
      const filled = rows.filter(row => row.cells[index]!.text);
      return { ...cell, right: cell.right || filled.filter(row => row.cells[index]!.right).length * 2 > filled.length };
    });
    blocks.push({ kind: 'table', look, columns: keep.length, ...(header ? { header } : {}), rows });
  }

  // A chart is a list of series, each with one item per group. One value per series (or a
  // pie) is a slice or bar per series; one series over several groups is a bar per group.
  // Several series over several groups, a second value axis and scatter charts are shown
  // as a table of their values: nothing is lost, and nothing is drawn that would mislead.
  function addChart(type: number, data: Json, raw: unknown[], blocks: Block[]): void {
    const dataType = text(data.dataType) ?? 'numeric';
    const series = raw.filter(isObject).filter(item => Array.isArray(item.items) && item.items.length > 0).slice(0, MAX_CHART_POINTS)
      .map(item => ({ name: limit(text(item.name) ?? ''), items: item.items as unknown[] }));
    if (series.length === 0) return;
    const groups = Array.isArray(data.groupData) ? data.groupData.slice(0, MAX_CHART_POINTS).map(group => limit(text(group) ?? '')) : [];
    const groupCount = Math.max(...series.map(entry => entry.items.length));
    const point = (entry: { items: unknown[] }, group: number, name: string): ChartPoint | undefined => {
      const raw = text(entry.items[group]), value = Number(raw);
      return raw !== undefined && raw !== '' && Number.isFinite(value) ? { name, value, text: formatValue(raw, dataType, -1, false, false, locale) } : undefined;
    };
    const valueTitle = text(data.yAxisTitle) ?? text(data.hoverValueLabel), seriesTitle = text(data.hoverSeriesLabel), groupTitle = text(data.hoverGroupLabel) ?? text(data.xAxisTitle);
    const chart = (points: (ChartPoint | undefined)[], categoryTitle: string | undefined): void => {
      const drawn = points.filter((entry): entry is ChartPoint => entry !== undefined);
      if (drawn.length) blocks.push({ kind: 'chart', chart: type === 2 ? 'pie' : 'bar', points: drawn, dataType, ...(valueTitle ? { valueTitle } : {}), ...(categoryTitle ? { categoryTitle } : {}) });
    };
    const scatter = series.some(entry => entry.items.some(isObject));
    if (!scatter && (groupCount === 1 || type === 2)) {
      if (groupCount > 1) warn('a pie chart has more than one group; only the first is drawn');
      chart(series.map(entry => point(entry, 0, entry.name)), seriesTitle ?? groups[0]);
      return;
    }
    if (!scatter && series.length === 1) { chart(Array.from({ length: groupCount }, (_, index) => point(series[0]!, index, groups[index] ?? '')), groupTitle); return; }
    warn(scatter ? 'a scatter chart is shown as a table of its values' : 'a chart with several series is shown as a table of its values');
    const rows: Row[] = [];
    for (let group = 0; group < groupCount; group++) for (const entry of series) {
      const item = entry.items[group];
      const shown = isObject(item) ? [text(item.x), text(item.y)].filter(Boolean).join(' / ') : point(entry, group, '')?.text;
      if (shown === undefined || shown === '') continue;
      if (++rowCount > MAX_ROWS) throw new ReportInputError('A chart in the report has too many values to show.');
      rows.push({ depth: 0, cells: [plain(groups[group] ?? ''), plain(entry.name), plain(shown, true)] });
    }
    if (rows.length) addTable('table', {}, rows, blocks);
    const table = blocks[blocks.length - 1];
    if (table?.kind === 'table' && !table.header && table.columns === 3) table.header = [plain(groupTitle ?? '', false, 'columnHeader'), plain(seriesTitle ?? '', false, 'columnHeader'), plain(valueTitle ?? '', true, 'columnHeader')];
  }

  const components: Component[] = [];
  for (const item of defined) {
    const id = (text(item.componentId) ?? '').trim();
    let title = defined.length === 1 ? '' : limit((text(item.componentTitle) ?? '').trim());
    const blocks: Block[] = [], answer = answers.get(id);
    let dynamicTitle: string | undefined;
    const heading = (value: string): void => { if (dynamicTitle === undefined) dynamicTitle = value; else blocks.push({ kind: 'heading', text: value }); };
    if (!isObject(answer)) throw new ReportInputError(`No answer was received for report component ${id}.`);
    for (const topic of Array.isArray(answer.topicReport) ? answer.topicReport : []) {
      if (!isObject(topic)) continue;
      const type = typeof topic.type === 'number' ? topic.type : -1, data = isObject(topic.data) ? topic.data : {}, raw = Array.isArray(data.rawData) ? data.rawData : [];
      // A title of the content itself (report builder reports): it names the part when the part has no title.
      const topicTitle = text(topic.title)?.trim();
      if (topicTitle) heading(limit(topicTitle));
      if (type === 5) continue; // a link to another report on Oracle's screen; it has no meaning on paper
      if (type === 4) { // the screen joins every value of the title's rows into one line
        const joined = limit(readRows(raw, 0, []).flatMap(row => row.cells).map(cell => cell.text.trim()).filter(Boolean).join(' '));
        if (joined) heading(joined);
        continue;
      }
      const looksLikeChart = raw.length > 0 && isObject(raw[0]) && 'items' in raw[0];
      if ([2, 6, 7, 8, 9].includes(type) || looksLikeChart) { addChart(type, data, raw, blocks); continue; }
      if (![1, 3].includes(type)) warn(`component ${id}: unknown content type ${type}/${text(topic.typeProperty) ?? ''}, shown plainly`);
      if (raw.length > 0 && !(isObject(raw[0]) && 'attr' in raw[0])) { blocks.push({ kind: 'message', text: 'This part of the report cannot be shown.', muted: true }); continue; }
      addTable(type === 1 ? 'tile' : topic.typeProperty === 'table' ? 'table' : 'grid', data, readRows(raw, 0, []), blocks);
    }
    // A component without data answers with a message and no content.
    const message = text(answer.reportMsg)?.trim();
    if (blocks.length === 0 && dynamicTitle === undefined && message) blocks.push({ kind: 'message', text: limit(message), muted: true });
    if (title.length === 0 && dynamicTitle !== undefined) { title = dynamicTitle; dynamicTitle = undefined; }
    if (dynamicTitle !== undefined) blocks.unshift({ kind: 'heading', text: dynamicTitle });
    // A part without a title and without content is an empty slot on Oracle's screen: leave it out.
    if (blocks.length === 0 && title.length === 0 && defined.length > 1) continue;
    if (blocks.length === 0) blocks.push({ kind: 'message', text: NO_DATA, muted: true });
    const width = Number(/(?:^|\s)oj-sm-(\d+)/.exec(text(item.layout) ?? '')?.[1] ?? 12);
    components.push({ id, title, width: width >= 1 && width <= 12 ? width : 12, blocks });
  }
  return { title: limit((text(report.reportTitle) ?? 'Report').trim()), components, rows: rowCount, warnings };
}
