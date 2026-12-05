// Reads Oracle's answer for a report into a plain description of the document, with
// every value already turned into display text. The PDF renderer draws that description
// and knows nothing about Oracle; this file knows nothing about PDF. See
// docs/REPORTS-NOTES.md for the format and for where each rule comes from.

export type Emphasis = 'normal' | 'medium' | 'strong' | 'columnHeader' | 'note';
/** `tone`: a value the report marks as notably high or low. */
export interface Cell { text: string; right: boolean; emphasis: Emphasis; indent: number; tone?: 'high' | 'low'; italic?: true; /** Text laid out in fixed-width type, such as a receipt. */ mono?: true }
export interface Row { cells: Cell[]; depth: number }
/** `value` drives the size, `text` is the formatted value. `extra` is a second figure the portal shows beside it. */
export interface ChartPoint { name: string; value: number; text: string; extra?: string }
export interface TableBlock { kind: 'table'; look: 'tile' | 'grid' | 'table'; columns: number; header?: Cell[]; rows: Row[] }
/** A line across a chart at a value, such as an average. */
export interface Reference { value: number; text: string }
/** One slice or bar per point. `dataType` formats an axis. */
export interface ChartBlock { kind: 'chart'; chart: 'pie' | 'bar'; points: ChartPoint[]; dataType: string; valueTitle?: string; categoryTitle?: string; reference?: Reference }
/** Bars for several series over groups (weekdays, quarter hours, dates). `values` follows `series`. `stacked`: one bar per group, the series on top of each other. */
export type Mark = 'bar' | 'line' | 'area';
export interface GroupedChartBlock { kind: 'groupedChart'; stacked?: true; /** How each series is drawn, when not all are bars. */ marks?: Mark[]; series: string[]; groups: { name: string; values: (ChartPoint | undefined)[] }[]; dataType: string; valueTitle?: string; groupTitle?: string; seriesTitle?: string; reference?: Reference }
/** Points on two value axes, each belonging to a series. */
export interface ScatterBlock { kind: 'scatter'; series: string[]; points: { series: number; x: number; y: number }[]; xType: string; yType: string; xTitle?: string; yTitle?: string; seriesTitle?: string }
export type Block =
  | { kind: 'heading'; text: string }
  /** A sentence instead of content: "no data", a report note. */
  | { kind: 'message'; text: string; muted: boolean }
  /** Lines in fixed-width type, kept exactly as they are: a receipt, or with `flow` a journal tape that may run in columns. */
  | { kind: 'pre'; lines: string[]; flow?: true }
  /** tile: a few label/value lines shown large. grid: rows carrying their own headings. table: rows under a header. */
  | TableBlock
  | ChartBlock | GroupedChartBlock | ScatterBlock;
/** One part of a report. `width` is its width on Oracle's 12-column screen grid (1..12). */
export interface Component { id: string; title: string; width: number; blocks: Block[] }
/** A part as the report's definition declares it. A blocked part was not run. */
export interface Part { id: number | string; title: string; width: number; blocked?: boolean }
export interface ReportDoc { title: string; components: Component[]; rows: number; warnings: string[] }

/** Oracle's answer is not a report this reader can turn into a document. Nothing is rendered. */
export class ReportInputError extends Error {}

// A report is a summary for a screen. Beyond these sizes the PDF would run to hundreds of
// pages and the renderer, which holds the whole document in memory, to gigabytes.
export const MAX_ROWS = 20_000;
const MAX_COMPONENTS = 200, MAX_DEPTH = 16, MAX_COLUMNS = 60, MAX_TEXT = 2000, MAX_PRE = 60_000, MAX_CHART_POINTS = 500;
// A chart with more bars than this, or more series than there are colours, is unreadable on paper.
const MAX_BARS = 160, MAX_SERIES = 12;
const NO_DATA = 'No information is available for the selected range';
const NOT_ALLOWED = 'The signed-in account may not view this part of the report.';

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

/** A moment Oracle sends as "2026-01-31 00:00:00.0", written as a date, a date and time, or a time. */
export function formatDate(raw: string, kind: 'date' | 'date-time' | 'time', locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(raw.trim());
  if (!match) return raw;
  const [, year, month, day, hour = '00', minute = '00'] = match;
  if (locale === 'invariant') return kind === 'date' ? `${year}-${month}-${day}` : kind === 'time' ? `${hour}:${minute}` : `${year}-${month}-${day} ${hour}:${minute}`;
  const moment = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)));
  if (Number.isNaN(moment.getTime())) return raw;
  const date = { year: 'numeric', month: '2-digit', day: '2-digit' } as const, time = { hour: '2-digit', minute: '2-digit' } as const;
  return new Intl.DateTimeFormat(numberLocale(locale), { timeZone: 'UTC', ...(kind === 'time' ? {} : date), ...(kind === 'date' ? {} : time) }).format(moment);
}

// Oracle sends numbers unformatted ("1234.5", a percentage as the fraction "0.25") with a
// data type per cell; the portal formats them in the browser, so it is done here. The
// rules for the time types are inferred from values, not taken from Oracle's code.
export function formatValue(raw: string | undefined, dataType: string | undefined, decimalPlaces: number, suppressZeros: boolean, suppressFormatting: boolean, locale: string): string {
  if (raw === undefined || raw === '') return '';
  if (suppressFormatting || dataType === undefined || dataType === 'text') return raw;
  if (dataType === 'date' || dataType === 'date-time' || dataType === 'time') return formatDate(raw, dataType, locale);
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
 * `title` and `parts` come from the report's definition. `answers` holds Oracle's answer
 * for each part that was run, by part ID. `locale` is `invariant` or a locale tag.
 */
export function readReport(title: string, parts: readonly Part[], answers: ReadonlyMap<string, unknown>, locale = 'invariant'): ReportDoc {
  numberLocale(locale);
  const warnings: string[] = [];
  const warn = (message: string) => { if (warnings.length < 100 && !warnings.includes(message)) warnings.push(message); };
  if (parts.length === 0) throw new ReportInputError('The report has no parts.');
  if (parts.length > MAX_COMPONENTS) throw new ReportInputError('The report has too many parts.');
  let rowCount = 0;
  const countRow = (): void => { if (++rowCount > MAX_ROWS) throw new ReportInputError(`The report has more than ${MAX_ROWS.toLocaleString('en-US')} rows, which is too large to turn into a PDF. Narrow the selection.`); };

  function readRows(rows: unknown, depth: number, output: Row[]): Row[] {
    if (!Array.isArray(rows)) return output;
    if (depth >= MAX_DEPTH) throw new ReportInputError('The report is nested too deeply.');
    for (const row of rows) {
      if (!isObject(row) || !isObject(row.attr)) continue;
      countRow();
      const attr = row.attr, values = columnsOf(attr), count = values.size === 0 ? 0 : Math.max(...values.keys()) + 1;
      const formatting = isObject(attr.formatting) ? attr.formatting : {}, classes = isObject(attr.classes) ? attr.classes : {};
      const cells: Cell[] = [];
      for (let index = 0; index < count; index++) {
        const key = `col-${index}`, format = isObject(formatting[key]) ? formatting[key] : undefined;
        const dataType = format ? text(format.dataType) : undefined;
        const shown = formatValue(text(values.get(index)), dataType, typeof format?.decimalPlaces === 'number' ? format.decimalPlaces : -1, format?.suppressZeros === true, format?.suppressFormatting === true, locale);
        let emphasis: Emphasis = dataType === 'period-hour' ? 'medium' : 'normal';
        let indent = typeof format?.indentLevel === 'number' ? Math.min(Math.max(format.indentLevel, 0), 20) : 0;
        let tone: Cell['tone'], italic = false, hidden = false, mono = false;
        // Oracle's style names, as seen across its reports. A number in a name is a size on screen.
        for (const name of (text(classes[key]) ?? '').split(' ').filter(Boolean)) {
          const found: Emphasis | undefined = /^(gridheader\d*|grid_header_generic|col_header_\d+)$/.test(name) ? 'columnHeader'
            : /^(header_[01]|header_bare|grid_total|body_\d+_bold)$/.test(name) ? 'strong' : /^header_\d+$/.test(name) ? 'medium' : name === 'empty_cell_col' ? 'note' : undefined;
          if (found) { if (RANK[found] > RANK[emphasis]) emphasis = found; }
          else if (/^indent_\d+$/.test(name)) indent = Math.max(indent, Math.min(Number(name.slice(7)), 20));
          else if (name === 'oj-fbgbu-conditional-high' || name === 'aboveavg') tone = 'high';
          else if (name === 'oj-fbgbu-conditional-low' || name === 'belowavg') tone = 'low';
          else if (/^((body|note)_\d+_italic|italics)$/.test(name)) italic = true;
          else if (name === 'hidden_cell') hidden = true;
          else if (/^monospace_\d+$/.test(name)) mono = true;
          else if (!/^(empty_cell|empty_col|body_\d+(_alt)?)$/.test(name)) warn(`unknown style class '${name}', ignored`);
        }
        cells.push({ text: hidden ? '' : mono ? shown.slice(0, MAX_PRE) : limit(shown), right: text(format?.alignment) === 'right', emphasis, indent, ...(tone ? { tone } : {}), ...(italic ? { italic: true as const } : {}), ...(mono ? { mono: true as const } : {}) });
      }
      output.push({ cells, depth });
      readRows(row.children, depth + 1, output);
    }
    return output;
  }

  function addTable(look: TableBlock['look'], data: Json, rows: Row[], blocks: Block[]): void {
    const filled = rows.flatMap(row => row.cells).filter(cell => cell.text);
    const linesOf = (value: string): string[] => value.split(/\r?\n/).map(line => line.replace(/\s+$/, '').replace(/\t/g, '    '));
    // Rows of fixed-width text (receipts): each is shown as it is, line by line.
    if (filled.length > 0 && filled.every(cell => cell.mono)) {
      for (const row of rows) {
        const lines = row.cells.filter(cell => cell.text).flatMap(cell => linesOf(cell.text));
        while (lines.length && !lines[0]) lines.shift();
        while (lines.length && !lines[lines.length - 1]) lines.pop();
        for (let index = 1; index < lines.length; index++) countRow();
        if (lines.length) blocks.push({ kind: 'pre', lines });
      }
      return;
    }
    // A journal tape: one column without a header whose cells are lines ending in a line
    // break, laid out with spaces. Oracle shows a tape as several such columns side by
    // side, each continuing the one before; here they are one run of lines.
    const before = blocks[blocks.length - 1], continues = before?.kind === 'pre' && before.flow === true;
    if (!isObject(data.tableHeader) && (filled.length > 3 || (continues && filled.length > 0)) && rows.every(row => row.cells.length <= 1) && filled.filter(cell => /\n$/.test(cell.text)).length * 10 >= filled.length * 8) {
      const lines = rows.flatMap(row => row.cells[0]?.text ? linesOf(row.cells[0].text.replace(/\r?\n$/, '')) : ['']);
      if (before?.kind === 'pre' && before.flow) before.lines.push(...lines); else blocks.push({ kind: 'pre', lines, flow: true });
      return;
    }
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

  // A chart is a list of series, each with one item per group. An item is a value, or an
  // x/y pair in a scatter chart. One value per series (or a pie) is a slice or bar per
  // series; one series over several groups is a bar per group; several of both are bars
  // side by side. What cannot be drawn truthfully or legibly (a second value axis, too
  // many bars) is shown as a table of its values: nothing is lost that way.
  function addChart(kind: string, data: Json, raw: unknown[], blocks: Block[]): void {
    const pie = kind === 'pie';
    // Oracle's page draws these with its combo chart, where a series is a bar, a line or an area.
    const usual: Mark = kind === 'line' ? 'line' : kind === 'area' || kind === 'lineWithArea' ? 'area' : 'bar';
    const markOf = (type: string | undefined): Mark => {
      if (type === undefined || type === 'auto') return usual;
      if (type === 'bar' || type === 'line') return type;
      if (type === 'area' || type === 'lineWithArea') return 'area';
      warn(`a chart series of the unknown kind '${type.slice(0, 40)}' is drawn as bars`);
      return 'bar';
    };
    const dataType = text(data.dataType) ?? 'numeric', seriesFormat = text(data.dataTypeSeriesFormat), groupFormat = text(data.dataTypeGroupFormat);
    const named = (name: string | undefined, format: string | undefined) => limit(format ? formatValue(name, format, -1, false, false, locale) : name ?? '');
    const series = raw.filter(isObject).filter(item => Array.isArray(item.items) && item.items.length > 0).slice(0, MAX_CHART_POINTS)
      .map(item => ({ name: named(text(item.name), seriesFormat), items: item.items as unknown[], second: text(item.assignedToY2) === 'on', extra: text(item.extraItem), mark: markOf(text(item.type)) }));
    if (series.length === 0) return;
    const groups = Array.isArray(data.groupData) ? data.groupData.slice(0, MAX_CHART_POINTS).map(group => named(text(group), groupFormat)) : [];
    const seriesTitle = text(data.hoverSeriesLabel), groupTitle = text(data.hoverGroupLabel) ?? text(data.xAxisTitle);

    if (series.some(entry => entry.items.some(isObject))) {
      const points: ScatterBlock['points'] = [];
      for (const [index, entry] of series.entries()) for (const item of entry.items) {
        const x = isObject(item) ? Number(text(item.x) ?? NaN) : NaN, y = isObject(item) ? Number(text(item.y) ?? NaN) : NaN;
        if (Number.isFinite(x) && Number.isFinite(y) && points.length < MAX_CHART_POINTS * 4) points.push({ series: index, x, y });
      }
      const xTitle = text(data.xAxisTitle) ?? text(data.hoverXLabel), yTitle = text(data.yAxisTitle) ?? text(data.hoverYLabel);
      if (points.length) blocks.push({ kind: 'scatter', series: series.map(entry => entry.name), points, xType: text(data.dataTypeXAxisFormat) ?? 'numeric', yType: text(data.dataTypeYAxisFormat) ?? 'numeric',
        ...(xTitle ? { xTitle } : {}), ...(yTitle ? { yTitle } : {}), ...(seriesTitle ? { seriesTitle } : {}) });
      return;
    }

    const groupCount = Math.max(...series.map(entry => entry.items.length));
    const extraFormat = text(data.dataTypeExtraItemFormat), extraLabel = text(data.hoverExtraItemLabel);
    const point = (entry: (typeof series)[number], group: number, name: string): ChartPoint | undefined => {
      const raw = text(entry.items[group]), value = Number(raw);
      if (raw === undefined || raw === '' || !Number.isFinite(value)) return undefined;
      const extra = entry.extra !== undefined && entry.extra !== '' ? `${extraLabel ? `${extraLabel} ` : ''}${formatValue(entry.extra, extraFormat ?? 'numeric', -1, false, false, locale)}` : undefined;
      return { name, value, text: formatValue(raw, dataType, -1, false, false, locale), ...(extra ? { extra: limit(extra) } : {}) };
    };
    const valueTitle = text(data.yAxisTitle) ?? text(data.hoverValueLabel);
    const referenceRaw = text(data.yAxisRefObjValue), referenceValue = Number(referenceRaw);
    const legend = text(data.yAxisRefObjLegendText)?.trim();
    const reference: Reference | undefined = referenceRaw !== undefined && referenceRaw !== '' && Number.isFinite(referenceValue)
      ? { value: referenceValue, text: limit(`${legend ? `${legend}: ` : ''}${formatValue(referenceRaw, dataType, -1, false, false, locale)}`) } : undefined;
    const common = { dataType, ...(valueTitle ? { valueTitle } : {}), ...(reference && !pie ? { reference } : {}) };
    const chart = (points: (ChartPoint | undefined)[], categoryTitle: string | undefined): void => {
      const drawn = points.filter((entry): entry is ChartPoint => entry !== undefined);
      if (drawn.length) blocks.push({ kind: 'chart', chart: pie ? 'pie' : 'bar', points: drawn, ...common, ...(categoryTitle ? { categoryTitle } : {}) });
    };
    // Oracle stacks the series of some bar charts into one bar per group.
    const stacked = !pie && series.length > 1 && text(data.stackValue) === 'on';
    if ((groupCount === 1 && !stacked) || pie) {
      if (groupCount > 1) warn('a pie chart has more than one group; only the first is drawn');
      chart(series.map(entry => point(entry, 0, entry.name)), seriesTitle ?? groups[0]);
      return;
    }
    if (series.length === 1 && series[0]!.mark === 'bar') { chart(Array.from({ length: groupCount }, (_, index) => point(series[0]!, index, groups[index] ?? '')), groupTitle); return; }

    const grouped = Array.from({ length: groupCount }, (_, index) => ({ name: groups[index] ?? '', values: series.map(entry => point(entry, index, entry.name)) })).filter(group => group.values.some(value => value !== undefined));
    if (grouped.length === 0) return;
    const secondAxis = text(data.dualY) === 'on' && series.some(entry => entry.second);
    const barSeries = series.filter(entry => entry.mark === 'bar').length, lines = barSeries < series.length;
    if (!secondAxis && series.length <= MAX_SERIES && grouped.length <= MAX_CHART_POINTS && grouped.length * (stacked ? Math.min(barSeries, 1) : barSeries) <= MAX_BARS) {
      blocks.push({ kind: 'groupedChart', ...(stacked ? { stacked: true as const } : {}), ...(lines ? { marks: series.map(entry => entry.mark) } : {}), series: series.map(entry => entry.name), groups: grouped, ...common, ...(groupTitle ? { groupTitle } : {}), ...(seriesTitle ? { seriesTitle } : {}) });
      return;
    }
    warn(secondAxis ? 'a chart with two value axes is shown as a table of its values' : `a chart with too many ${lines ? 'series' : 'bars'} to draw is shown as a table of its values`);
    // A row per group and a column per series while that fits a page; otherwise a value per row.
    const rows: Row[] = [];
    let header: Cell[];
    if (series.length <= 8) {
      header = [plain(groupTitle ?? '', false, 'columnHeader'), ...series.map(entry => plain(entry.name, true, 'columnHeader'))];
      for (const group of grouped) { countRow(); rows.push({ depth: 0, cells: [plain(group.name), ...group.values.map(value => plain(value?.text ?? '', true))] }); }
    } else {
      header = [plain(groupTitle ?? '', false, 'columnHeader'), plain(seriesTitle ?? '', false, 'columnHeader'), plain(valueTitle ?? '', true, 'columnHeader')];
      for (const group of grouped) for (const value of group.values) if (value) { countRow(); rows.push({ depth: 0, cells: [plain(group.name), plain(value.name), plain(value.text, true)] }); }
    }
    blocks.push({ kind: 'table', look: 'table', columns: header.length, header, rows });
  }

  const components: Component[] = [];
  for (const part of parts) {
    const id = String(part.id);
    let name = parts.length === 1 ? '' : limit(part.title.trim());
    const width = Number.isInteger(part.width) && part.width >= 1 && part.width <= 12 ? part.width : 12;
    if (part.blocked) { components.push({ id, title: name, width, blocks: [{ kind: 'message', text: NOT_ALLOWED, muted: true }] }); continue; }
    const blocks: Block[] = [], answer = answers.get(id);
    let dynamicTitle: string | undefined;
    const heading = (value: string): void => { if (dynamicTitle === undefined) dynamicTitle = value; else blocks.push({ kind: 'heading', text: value }); };
    if (!isObject(answer)) throw new ReportInputError(`No answer was received for report part ${id}.`);
    for (const topic of Array.isArray(answer.topicReport) ? answer.topicReport : []) {
      if (!isObject(topic)) continue;
      const type = typeof topic.type === 'number' ? topic.type : -1, data = isObject(topic.data) ? topic.data : {}, raw = Array.isArray(data.rawData) ? data.rawData : [];
      // A title of the content itself: it names the part when the part has no title.
      const topicTitle = text(topic.title)?.trim();
      if (topicTitle) heading(limit(topicTitle));
      if (type === 5) continue; // a link to another report on Oracle's screen; it has no meaning on paper
      if (type === 4) { // the screen joins every value of the title's rows into one line; "blank" stands for no title
        const joined = limit(readRows(raw, 0, []).flatMap(row => row.cells).map(cell => cell.text.trim()).filter(Boolean).join(' '));
        if (joined && joined !== 'blank') heading(joined);
        continue;
      }
      const looksLikeChart = raw.length > 0 && isObject(raw[0]) && 'items' in raw[0];
      if ([2, 6, 7, 8, 9].includes(type) || looksLikeChart) { addChart(text(topic.typeProperty) ?? '', data, raw, blocks); continue; }
      if (![1, 3].includes(type)) warn(`part ${id}: unknown content type ${type}/${text(topic.typeProperty) ?? ''}, shown plainly`);
      if (raw.length > 0 && !(isObject(raw[0]) && 'attr' in raw[0])) { blocks.push({ kind: 'message', text: 'This part of the report cannot be shown.', muted: true }); continue; }
      addTable(type === 1 ? 'tile' : topic.typeProperty === 'table' ? 'table' : 'grid', data, readRows(raw, 0, []), blocks);
    }
    // A part without data answers with a message and no content.
    const message = text(answer.reportMsg)?.trim();
    if (blocks.length === 0 && message) blocks.push({ kind: 'message', text: limit(message), muted: true });
    if (name.length === 0 && dynamicTitle !== undefined) { name = dynamicTitle; dynamicTitle = undefined; }
    if (dynamicTitle !== undefined && dynamicTitle !== name && blocks.length > 0) blocks.unshift({ kind: 'heading', text: dynamicTitle });
    // A part without a title and without content is an empty slot on Oracle's screen: leave it out.
    if (blocks.length === 0 && parts.length > 1 && part.title.trim().length === 0) continue;
    if (blocks.length === 0) blocks.push({ kind: 'message', text: NO_DATA, muted: true });
    components.push({ id, title: name, width, blocks });
  }
  if (components.length === 0) components.push({ id: '0', title: '', width: 12, blocks: [{ kind: 'message', text: NO_DATA, muted: true }] });
  return { title: limit(title.trim() || 'Report'), components, rows: rowCount, warnings };
}
