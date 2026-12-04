// The shared half of the experiment: turns Oracle's answer for a report into a plain
// description of the document, with every value already turned into display text. A
// renderer draws that description and knows nothing about Oracle. Do not change this
// file in a renderer branch; report what is missing to the coordinator instead.
//
// Written from docs/REPORTS-NOTES.md. Only erasable TypeScript, so Node 22 runs it as is.

export type Emphasis = 'normal' | 'medium' | 'strong' | 'columnHeader' | 'note';
export interface Cell { text: string; right: boolean; emphasis: Emphasis; indent: number; tone?: 'high' | 'low' }
export interface Row { cells: Cell[]; depth: number }
export interface ChartPoint { name: string; value: number; text: string }
export type Block =
  | { kind: 'heading'; text: string }
  /** A sentence instead of content: "no data", a report note, a part that was not received. */
  | { kind: 'message'; text: string; muted: boolean }
  /** tile: a few label/value lines shown large. grid: rows carrying their own headings. table: rows under a header. */
  | { kind: 'table'; look: 'tile' | 'grid' | 'table'; columns: number; header?: Cell[]; rows: Row[] }
  /** One slice or bar per point. `value` drives the size, `text` is the formatted value. */
  | { kind: 'chart'; chart: 'pie' | 'bar'; points: ChartPoint[]; valueTitle?: string; categoryTitle?: string };
/** One titled part of a report. `width` is its width on Oracle's 12-column screen grid (1..12). */
export interface Component { id: string; title: string; width: number; blocks: Block[] }
export interface ReportDoc { title: string; components: Component[]; warnings: string[] }
export interface RenderOptions {
  page: 'A4' | 'Letter';
  /** Shown in the footer as given. The renderer has no clock of its own. */
  printedAt: string;
  /** The parameters as they were asked for, shown with every component. Never Oracle's echo. */
  parameters: { name: string; value: string }[];
  customer?: string;
}
/** The one function a renderer branch implements, in render.ts. */
export type Render = (doc: ReportDoc, options: RenderOptions) => Promise<Uint8Array>;

const NO_DATA = 'No information is available for the selected range';
type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined;

// Oracle sends numbers unformatted ("1234.5", a percentage as the fraction "0.25") with a
// data type per cell; the portal formats them in the browser, so it is done here. The
// rules for the time types are inferred from values, not taken from Oracle's code.
export function formatValue(raw: string | undefined, dataType: string | undefined, decimalPlaces: number, suppressZeros: boolean, suppressFormatting: boolean, locale: string): string {
  if (raw === undefined || raw === '') return '';
  if (suppressFormatting || dataType === undefined || dataType === 'text') return raw;
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  if (suppressZeros && value === 0) return '';
  const number = (amount: number, decimals: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(amount === 0 ? 0 : amount);
  const duration = (seconds: number, hours: boolean) => {
    const total = Math.round(Math.abs(seconds)), sign = seconds < 0 && total !== 0 ? '-' : '', two = (part: number) => String(part).padStart(2, '0');
    return hours ? `${sign}${Math.floor(total / 3600)}:${two(Math.floor(total / 60) % 60)}:${two(total % 60)}` : `${sign}${Math.floor(total / 60)}:${two(total % 60)}`;
  };
  switch (dataType) {
    case 'currency': case 'numeric': return number(value, decimalPlaces < 0 ? 2 : decimalPlaces);
    case 'integer': return number(value, 0);
    case 'percent': return `${number(value * 100, decimalPlaces > 0 ? decimalPlaces : 2)}%`;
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
  for (const [name, value] of Object.entries(element)) { const match = /^col-(\d+)$/.exec(name); if (match) columns.set(Number(match[1]), value); }
  return columns;
}

export function readReport(definitionInput: unknown, runInput: unknown, locale = 'en-US'): ReportDoc {
  const warnings: string[] = [];
  const warn = (message: string) => { if (warnings.length < 100 && !warnings.includes(message)) warnings.push(message); };
  let report: unknown = definitionInput;
  for (const name of ['definition', 'report']) if (isObject(report) && name in report) report = report[name];
  if (!isObject(report) || !Array.isArray(report.reportComponents)) throw new Error('The report definition is not in the expected form.');
  if (!isObject(runInput) || !Array.isArray(runInput.components)) throw new Error('The run answer has no components.');
  const answers = new Map<string, Json>();
  for (const answer of runInput.components) if (isObject(answer) && text(answer.componentId) !== undefined) answers.set(text(answer.componentId)!.trim(), answer);
  const defined = (report.reportComponents as unknown[]).flatMap(group => isObject(group) && Array.isArray(group.components) ? group.components.filter(isObject) : []);
  if (defined.length === 0) throw new Error('The report definition has no components.');

  function readRows(rows: unknown, depth: number, output: Row[]): Row[] {
    if (!Array.isArray(rows)) return output;
    for (const row of rows) {
      if (!isObject(row) || !isObject(row.attr)) continue;
      const attr = row.attr, values = columnsOf(attr), count = values.size === 0 ? 0 : Math.max(...values.keys()) + 1;
      const formatting = isObject(attr.formatting) ? attr.formatting : {}, classes = isObject(attr.classes) ? attr.classes : {};
      const cells: Cell[] = [];
      for (let index = 0; index < count; index++) {
        const key = `col-${index}`, format = isObject(formatting[key]) ? formatting[key] as Json : undefined;
        const dataType = format ? text(format.dataType) : undefined;
        const ready = dataType === 'date' || dataType === 'date-time' || dataType === 'time' ? text(format!.value) : undefined;
        const shown = ready ?? formatValue(text(values.get(index)), dataType, typeof format?.decimalPlaces === 'number' ? format.decimalPlaces : -1, format?.suppressZeros === true, format?.suppressFormatting === true, locale);
        let emphasis: Emphasis = dataType === 'period-hour' ? 'medium' : 'normal', indent = typeof format?.indentLevel === 'number' ? Math.min(Math.max(format.indentLevel, 0), 20) : 0;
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
        cells.push({ text: shown, right: text(format?.alignment) === 'right', emphasis, indent, ...(tone ? { tone } : {}) });
      }
      output.push({ cells, depth });
      readRows(row.children, depth + 1, output);
    }
    return output;
  }
  const blank = (row: Row) => row.cells.every(cell => cell.text.length === 0);
  function addTable(look: 'tile' | 'grid' | 'table', data: Json, rows: Row[], blocks: Block[]): void {
    let columns = rows.reduce((most, row) => Math.max(most, row.cells.length), 0);
    let header: Cell[] | undefined;
    if (isObject(data.tableHeader)) {
      const titles = columnsOf(data.tableHeader);
      columns = Math.max(columns, titles.size === 0 ? 0 : Math.max(...titles.keys()) + 1);
      header = Array.from({ length: columns }, (_, index) => ({ text: text(titles.get(index)) ?? '', right: false, emphasis: 'columnHeader' as const, indent: 0 }));
    }
    for (const row of rows) while (row.cells.length < columns) row.cells.push({ text: '', right: false, emphasis: 'normal', indent: 0 });
    // Rows nested under other rows without any indent of their own: show the nesting.
    if (rows.some(row => row.depth > 0) && rows.every(row => row.cells.every(cell => cell.indent === 0)))
      for (const row of rows) if (row.depth > 0 && row.cells.length) row.cells[0]!.indent = Math.min(row.depth, 6) * 3;
    // A grid whose first row is made of column headings: use it as the header, so it repeats.
    if (!header && rows.length > 1 && rows[0]!.cells.some(cell => cell.text) && rows[0]!.cells.every(cell => !cell.text || cell.emphasis === 'columnHeader')) header = rows.shift()!.cells;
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
  function addChart(type: number, data: Json, raw: unknown[], blocks: Block[]): void {
    const dataType = text(data.dataType) ?? 'numeric';
    const points: ChartPoint[] = [];
    for (const series of raw) {
      if (!isObject(series) || !Array.isArray(series.items) || series.items.length === 0) continue;
      if (series.items.length > 1) warn('a chart has several values per series; only the first is drawn in this experiment');
      const value = Number(text(series.items[0]));
      if (Number.isFinite(value)) points.push({ name: text(series.name) ?? '', value, text: formatValue(text(series.items[0]), dataType, -1, false, false, locale) });
    }
    if (points.length === 0) return;
    const valueTitle = text(data.yAxisTitle) ?? text(data.hoverValueLabel), categoryTitle = text(data.hoverSeriesLabel);
    blocks.push({ kind: 'chart', chart: type === 2 ? 'pie' : 'bar', points, ...(valueTitle ? { valueTitle } : {}), ...(categoryTitle ? { categoryTitle } : {}) });
  }

  const components: Component[] = [];
  for (const item of defined) {
    const id = (text(item.componentId) ?? '').trim(), title = defined.length === 1 ? '' : (text(item.componentTitle) ?? '').trim();
    const blocks: Block[] = [], answer = answers.get(id);
    if (!answer || answer.status !== 'received' || !isObject(answer.response)) {
      warn(`component ${id}: no answer was received`);
      blocks.push({ kind: 'message', text: 'This part of the report was not received.', muted: true });
    } else {
      for (const topic of Array.isArray(answer.response.topicReport) ? answer.response.topicReport : []) {
        if (!isObject(topic)) continue;
        const type = typeof topic.type === 'number' ? topic.type : -1, data = isObject(topic.data) ? topic.data : {}, raw = Array.isArray(data.rawData) ? data.rawData : [];
        if (type === 5) continue; // a link to another report on Oracle's screen; it has no meaning on paper
        if ([2, 6, 7].includes(type)) { addChart(type, data, raw, blocks); continue; }
        if (![1, 3].includes(type)) { warn(`component ${id}: content type ${type}/${text(topic.typeProperty)} is not handled in this experiment`); continue; }
        addTable(type === 1 ? 'tile' : topic.typeProperty === 'table' ? 'table' : 'grid', data, readRows(raw, 0, []), blocks);
      }
      const message = text(answer.response.reportMsg)?.trim();
      if (blocks.length === 0 && message) blocks.push({ kind: 'message', text: message, muted: true });
    }
    if (blocks.length === 0) blocks.push({ kind: 'message', text: NO_DATA, muted: true });
    const width = Number(/(?:^|\s)oj-sm-(\d+)/.exec(text(item.layout) ?? '')?.[1] ?? 12);
    components.push({ id, title, width: width >= 1 && width <= 12 ? width : 12, blocks });
  }
  return { title: (text(report.reportTitle) ?? 'Report').trim(), components, warnings };
}
