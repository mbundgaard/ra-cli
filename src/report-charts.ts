// Charts as SVG text, which pdfmake draws as vector graphics. Texts stay real text:
// pdfmake hands SVG text to the embedded fonts by family name. pdfmake has no chart
// support of its own, so every kind of chart the portal shows is drawn here by hand.
import { formatValue, numberLocale, type ChartPoint, type GroupedChartBlock, type Reference, type ScatterBlock } from './report-model.js';

export const PALETTE = ['#3b6fb6', '#e0803a', '#5a9e6f', '#b85c8e', '#8c7ab8', '#c9a227', '#4aa3a8', '#c7574f', '#7d8b99', '#9c6b3f', '#2f4b7c', '#a8c256'];
const INK = '#30343b', SOFT = '#6b7280', RULE = '#d5d9de', MARK = '#b4372f';
const SIZE = 7;
/** Text width in points, supplied by the renderer, which holds the fonts. */
export type Measure = (text: string, size: number) => number;

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const round = (value: number): string => String(Math.round(value * 100) / 100);
function clip(text: string, size: number, room: number, measure: Measure): string {
  if (measure(text, size) <= room) return text;
  let kept = text;
  while (kept.length > 1 && measure(`${kept}…`, size) > room) kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}
const svg = (width: number, height: number, body: string[]): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${round(width)}" height="${round(height)}" viewBox="0 0 ${round(width)} ${round(height)}" font-family="Roboto">${body.join('')}</svg>`;
const label = (x: number, y: number, value: string, anchor: 'start' | 'middle' | 'end' = 'start', fill = INK): string =>
  `<text x="${round(x)}" y="${round(y)}" font-size="${SIZE}" fill="${fill}" text-anchor="${anchor}">${escape(value)}</text>`;

/** The pie alone; the legend is ordinary text beside or under it. Slices are the positive values. */
export function pieSvg(points: ChartPoint[], diameter: number): string {
  const radius = diameter / 2 - 1, centre = diameter / 2, body: string[] = [];
  const total = points.reduce((sum, point) => sum + Math.max(point.value, 0), 0);
  if (total <= 0) body.push(`<circle cx="${centre}" cy="${centre}" r="${round(radius)}" fill="none" stroke="${RULE}" stroke-width="1"/>`);
  let angle = -Math.PI / 2;
  points.forEach((point, index) => {
    if (point.value <= 0 || total <= 0) return;
    const sweep = point.value / total * Math.PI * 2, colour = PALETTE[index % PALETTE.length];
    if (sweep >= Math.PI * 2 - 1e-9) { body.push(`<circle cx="${centre}" cy="${centre}" r="${round(radius)}" fill="${colour}"/>`); return; }
    const x1 = centre + radius * Math.cos(angle), y1 = centre + radius * Math.sin(angle);
    angle += sweep;
    const x2 = centre + radius * Math.cos(angle), y2 = centre + radius * Math.sin(angle);
    body.push(`<path d="M${centre} ${centre}L${round(x1)} ${round(y1)}A${round(radius)} ${round(radius)} 0 ${sweep > Math.PI ? 1 : 0} 1 ${round(x2)} ${round(y2)}Z" fill="${colour}" stroke="#ffffff" stroke-width="0.6"/>`);
  });
  return svg(diameter, diameter, body);
}

interface Axis { from: number; to: number; ticks: number[]; figure(value: number): string }
// A value axis in round steps that always includes zero. Its figures follow the data
// type and the locale, with as many decimals as the step needs.
function axisFor(values: number[], dataType: string, locale: string): Axis {
  const low = Math.min(0, ...values), high = Math.max(0, ...values);
  const span = high - low || Math.abs(high) || 1, rough = span / 5, power = 10 ** Math.floor(Math.log10(rough)), unit = rough / power;
  // Counts are whole: their axis never steps by less than one.
  const step = Math.max((unit < 1.5 ? 1 : unit < 3 ? 2 : unit < 7 ? 5 : 10) * power, dataType === 'integer' ? 1 : 0);
  const from = Math.floor(low / step + 1e-9) * step, to = Math.max(Math.ceil(high / step - 1e-9) * step, from + step);
  const shown = step * (dataType === 'percent' ? 100 : 1), decimals = shown >= 1 ? 0 : Math.min(6, Math.ceil(-Math.log10(shown)));
  const number = new Intl.NumberFormat(numberLocale(locale), { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const figure = (value: number): string => ['currency', 'numeric', 'integer'].includes(dataType) ? number.format(value) : dataType === 'percent' ? `${number.format(value * 100)}%`
    : formatValue(String(value), dataType, -1, false, false, locale);
  const ticks: number[] = [];
  for (let value = from; value <= to + step / 2; value += step) ticks.push(Math.abs(value) < step / 1e6 ? 0 : value);
  return { from, to, ticks, figure };
}

export interface ChartOptions { width: number; height: number; dataType: string; locale: string; valueTitle?: string; categoryTitle?: string; reference?: Reference }
interface Frame { left: number; right: number; top: number; plot: number; y(value: number): number }
// The value axis, its grid lines and titles, and a reference line; returns where the bars go.
function frame(body: string[], axis: Axis, options: ChartOptions, top: number, bottom: number, measure: Measure): Frame {
  const { width, height, valueTitle, categoryTitle, reference } = options;
  const left = (valueTitle ? 12 : 0) + Math.max(...axis.ticks.map(tick => measure(axis.figure(tick), SIZE))) + 8, right = 6;
  const below = bottom + (categoryTitle ? SIZE + 5 : 0), plot = Math.max(height - top - below, 20);
  const y = (value: number) => top + plot * (axis.to - value) / (axis.to - axis.from || 1);
  for (const tick of axis.ticks) {
    body.push(`<line x1="${round(left)}" y1="${round(y(tick))}" x2="${round(width - right)}" y2="${round(y(tick))}" stroke="${tick === 0 ? SOFT : RULE}" stroke-width="${tick === 0 ? 0.6 : 0.4}"/>`);
    body.push(label(left - 4, y(tick) + SIZE * 0.35, axis.figure(tick), 'end', SOFT));
  }
  body.push(`<line x1="${round(left)}" y1="${round(top)}" x2="${round(left)}" y2="${round(top + plot)}" stroke="${SOFT}" stroke-width="0.6"/>`);
  if (valueTitle) body.push(`<text transform="translate(${SIZE + 1} ${round(top + plot / 2)}) rotate(-90)" font-size="${SIZE}" fill="${SOFT}" text-anchor="middle">${escape(clip(valueTitle, SIZE, plot, measure))}</text>`);
  if (categoryTitle) body.push(label(left + (width - left - right) / 2, height - 3, clip(categoryTitle, SIZE, width - left - right, measure), 'middle', SOFT));
  if (reference) {
    body.push(`<line x1="${round(left)}" y1="${round(y(reference.value))}" x2="${round(width - right)}" y2="${round(y(reference.value))}" stroke="${MARK}" stroke-width="0.8" stroke-dasharray="3 2"/>`);
    body.push(label(width - right, top - 3, clip(reference.text, SIZE, width - left - right, measure), 'end', MARK));
  }
  return { left, right, top, plot, y };
}
// Names under the axis: flat when they fit their slot, otherwise slanted. When the slots
// are narrower than a line of text, only every few names are written.
const nameStep = (slot: number): number => Math.max(1, Math.ceil((SIZE + 2) / slot));
function names(body: string[], labels: string[], slot: number, left: number, baseline: number, measure: Measure): void {
  const step = nameStep(slot), slanted = labels.some(name => measure(name, SIZE) > slot * step - 4);
  labels.forEach((name, index) => {
    if (index % step) return;
    const middle = left + slot * (index + 0.5);
    if (slanted) body.push(`<text transform="translate(${round(middle + 2)} ${round(baseline - 2)}) rotate(-45)" font-size="${SIZE}" fill="${INK}" text-anchor="end">${escape(clip(name, SIZE, 70, measure))}</text>`);
    else body.push(label(middle, baseline, name, 'middle'));
  });
}
const nameRoom = (labels: string[], slot: number, measure: Measure): number => {
  const longest = Math.max(0, ...labels.map(name => measure(name, SIZE)));
  return longest > slot * nameStep(slot) - 4 ? Math.min(longest, 70) * Math.SQRT1_2 + SIZE : SIZE + 4;
};
// A legend of coloured squares, wrapped to the width; returns its height.
function legend(body: string[], entries: string[], width: number, measure: Measure): number {
  let x = 0, y = 0;
  entries.forEach((entry, index) => {
    const shown = clip(entry, SIZE, Math.min(width - 12, 200), measure), needed = 12 + measure(shown, SIZE) + 10;
    if (x > 0 && x + needed > width) { x = 0; y += SIZE + 4; }
    body.push(`<rect x="${round(x)}" y="${round(y + 1)}" width="6" height="6" fill="${PALETTE[index % PALETTE.length]}"/>`, label(x + 9, y + SIZE, shown));
    x += needed;
  });
  return entries.length ? y + SIZE + 6 : 0;
}

/** One bar per point; negative values hang below the zero line. */
export function barSvg(points: ChartPoint[], options: ChartOptions, measure: Measure): string {
  const body: string[] = [], { width, reference } = options;
  const axis = axisFor([...points.map(point => point.value), ...(reference ? [reference.value] : [])], options.dataType, options.locale);
  const widest = (options.valueTitle ? 12 : 0) + Math.max(...axis.ticks.map(tick => measure(axis.figure(tick), SIZE))) + 8;
  const slot = (width - widest - 6) / points.length, barWidth = Math.min(slot * 0.62, 46);
  const showValues = points.every(point => measure(point.text, SIZE) <= slot - 2);
  // A value printed under a negative bar needs a line of its own above the names.
  const under = showValues && points.some(point => point.value < 0) ? SIZE + 2 : 0;
  const area = frame(body, axis, options, 12, under + nameRoom(points.map(point => point.name), slot, measure) + 4, measure);
  points.forEach((point, index) => {
    const middle = area.left + slot * (index + 0.5), from = area.y(Math.max(point.value, 0)), to = area.y(Math.min(point.value, 0));
    body.push(`<rect x="${round(middle - barWidth / 2)}" y="${round(from)}" width="${round(barWidth)}" height="${round(Math.max(to - from, 0.3))}" fill="${PALETTE[0]}"/>`);
    if (showValues) body.push(label(middle, point.value < 0 ? to + SIZE + 1 : from - 2.5, point.text, 'middle'));
  });
  names(body, points.map(point => point.name), slot, area.left, area.top + area.plot + under + SIZE + 3, measure);
  return svg(width, options.height, body);
}

/**
 * One group per place on the axis, one colour per series, with a legend above. A series
 * is drawn as bars, a line or an area. Bars stand side by side; when the chart is
 * stacked, every series starts where the one before it ended.
 */
export function groupedBarSvg(block: GroupedChartBlock, options: ChartOptions, measure: Measure): string {
  const body: string[] = [], { width, reference } = options, stacked = block.stacked === true;
  const marks = block.series.map((_, index) => block.marks?.[index] ?? 'bar'), bars = marks.flatMap((mark, index) => mark === 'bar' ? [index] : []);
  // Where each value starts and ends on the value axis. Stacked: on top of the values before it, below zero for negative ones.
  const spans = block.groups.map(group => {
    let up = 0, down = 0;
    return group.values.map(value => {
      if (!value) return undefined;
      if (!stacked) return { from: 0, to: value.value };
      const from = value.value >= 0 ? up : down, to = from + value.value;
      if (value.value >= 0) up = to; else down = to;
      return { from, to };
    });
  });
  const axis = axisFor([...spans.flatMap(group => group.flatMap(span => span ? [span.to] : [])), ...(reference ? [reference.value] : [])], options.dataType, options.locale);
  // A single stacked bar cannot show its figures, so the legend carries them.
  const only = stacked && block.groups.length === 1 ? block.groups[0] : undefined;
  const entries = block.series.map((name, index) => { const value = only?.values[index]; return value ? `${name}: ${value.text}` : name; });
  const key: string[] = [], keyHeight = legend(key, entries, width, measure);
  body.push(...key);
  const widest = (options.valueTitle ? 12 : 0) + Math.max(...axis.ticks.map(tick => measure(axis.figure(tick), SIZE))) + 8;
  const slot = (width - widest - 6) / block.groups.length, barWidth = stacked ? Math.min(slot * 0.62, 46) : Math.min(slot * 0.8 / Math.max(bars.length, 1), 24);
  const labels = block.groups.map(group => group.name);
  const area = frame(body, axis, options, keyHeight + 12, nameRoom(labels, slot, measure) + 4, measure);
  const middle = (group: number): number => area.left + slot * (group + 0.5), colour = (series: number): string => PALETTE[series % PALETTE.length]!;
  // A line or an area runs through the groups that have a value, and breaks where one is missing.
  const runs = (series: number): { group: number; from: number; to: number }[][] => {
    const found: { group: number; from: number; to: number }[][] = [[]];
    spans.forEach((group, index) => { const span = group[series]; if (span) found[found.length - 1]!.push({ group: index, ...span }); else if (found[found.length - 1]!.length) found.push([]); });
    return found.filter(run => run.length > 0);
  };
  const path = (points: [number, number][]): string => points.map(([x, y]) => `${round(x)},${round(y)}`).join(' ');
  marks.forEach((mark, series) => {
    if (mark !== 'area') return;
    for (const run of runs(series)) {
      const top: [number, number][] = run.map(point => [middle(point.group), area.y(point.to)]), base: [number, number][] = run.map(point => [middle(point.group), area.y(point.from)]);
      body.push(`<polygon points="${path([...top, ...base.reverse()])}" fill="${colour(series)}" fill-opacity="0.3"/>`);
    }
  });
  spans.forEach((group, index) => group.forEach((span, series) => {
    if (!span || marks[series] !== 'bar' || (stacked && span.from === span.to)) return;
    const x = stacked ? middle(index) - barWidth / 2 : middle(index) - barWidth * bars.length / 2 + barWidth * bars.indexOf(series);
    const top = area.y(Math.max(span.from, span.to)), bottom = area.y(Math.min(span.from, span.to));
    body.push(`<rect x="${round(x)}" y="${round(top)}" width="${round(Math.max(stacked ? barWidth : barWidth - 0.6, 0.6))}" height="${round(Math.max(bottom - top, 0.3))}" fill="${colour(series)}"/>`);
  }));
  marks.forEach((mark, series) => {
    if (mark === 'bar') return;
    for (const run of runs(series)) {
      const points: [number, number][] = run.map(point => [middle(point.group), area.y(point.to)]);
      if (points.length > 1) body.push(`<polyline points="${path(points)}" fill="none" stroke="${colour(series)}" stroke-width="1.2" stroke-linejoin="round"/>`);
      // Few points: mark each. A single point between gaps would otherwise not show at all.
      if (points.length === 1 || block.groups.length <= 40) for (const [x, y] of points) body.push(`<circle cx="${round(x)}" cy="${round(y)}" r="1.6" fill="${colour(series)}"/>`);
    }
  });
  names(body, labels, slot, area.left, area.top + area.plot + SIZE + 3, measure);
  return svg(width, options.height, body);
}

/** Points on two value axes. With few series each has a colour and a legend; with many, the points are one colour. */
export function scatterSvg(block: ScatterBlock, options: { width: number; height: number; locale: string }, measure: Measure): string {
  const body: string[] = [], { width, height } = options, coloured = block.series.length <= PALETTE.length;
  const key: string[] = [], keyHeight = coloured ? legend(key, block.series, width, measure) : 0;
  body.push(...key);
  const yAxis = axisFor(block.points.map(point => point.y), block.yType, options.locale), xAxis = axisFor(block.points.map(point => point.x), block.xType, options.locale);
  const area = frame(body, yAxis, { width, height, dataType: block.yType, locale: options.locale, ...(block.yTitle ? { valueTitle: block.yTitle } : {}), ...(block.xTitle ? { categoryTitle: block.xTitle } : {}) }, keyHeight + 8, SIZE + 6, measure);
  const room = width - area.left - area.right, x = (value: number) => area.left + room * (value - xAxis.from) / (xAxis.to - xAxis.from || 1);
  // Every other figure on the value axis below when they would run into each other.
  const widest = Math.max(...xAxis.ticks.map(tick => measure(xAxis.figure(tick), SIZE))), every = widest + 6 > room / xAxis.ticks.length ? 2 : 1;
  xAxis.ticks.forEach((tick, index) => {
    body.push(`<line x1="${round(x(tick))}" y1="${round(area.top + area.plot)}" x2="${round(x(tick))}" y2="${round(area.top + area.plot + 2.5)}" stroke="${SOFT}" stroke-width="0.5"/>`);
    if (index % every === 0) body.push(label(x(tick), area.top + area.plot + SIZE + 3, xAxis.figure(tick), index === 0 ? 'start' : 'middle', SOFT));
  });
  if (xAxis.from < 0) body.push(`<line x1="${round(x(0))}" y1="${round(area.top)}" x2="${round(x(0))}" y2="${round(area.top + area.plot)}" stroke="${SOFT}" stroke-width="0.4"/>`);
  for (const point of block.points)
    body.push(`<circle cx="${round(x(point.x))}" cy="${round(area.y(point.y))}" r="2.4" fill="${PALETTE[coloured ? point.series % PALETTE.length : 0]}" fill-opacity="0.8"/>`);
  return svg(width, height, body);
}
