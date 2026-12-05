// Charts as SVG text, which pdfmake draws as vector graphics. Texts stay real text:
// pdfmake hands SVG text to the embedded fonts by family name. pdfmake has no chart
// support of its own, so every kind of chart the portal shows is drawn here by hand.
import { formatValue, numberLocale, type ChartPoint } from './report-model.js';

export const PALETTE = ['#3b6fb6', '#e0803a', '#5a9e6f', '#b85c8e', '#8c7ab8', '#c9a227', '#4aa3a8', '#c7574f', '#7d8b99', '#9c6b3f'];
const INK = '#30343b', SOFT = '#6b7280', RULE = '#d5d9de';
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

function axisSteps(low: number, high: number): { from: number; to: number; step: number } {
  const span = high - low || Math.abs(high) || 1, rough = span / 5, power = 10 ** Math.floor(Math.log10(rough)), unit = rough / power;
  const step = (unit < 1.5 ? 1 : unit < 3 ? 2 : unit < 7 ? 5 : 10) * power;
  return { from: Math.floor(low / step + 1e-9) * step, to: Math.ceil(high / step - 1e-9) * step, step };
}

export interface BarOptions { width: number; height: number; dataType: string; locale: string; valueTitle?: string; categoryTitle?: string }
/** One bar per point on a value axis that always includes zero; negative values hang below the zero line. */
export function barSvg(points: ChartPoint[], options: BarOptions, measure: Measure): string {
  const { width, height, dataType, locale, valueTitle, categoryTitle } = options;
  const size = 7, body: string[] = [];
  const axis = axisSteps(Math.min(0, ...points.map(point => point.value)), Math.max(0, ...points.map(point => point.value)));
  // Axis figures follow the chart's data type and the locale, with as many decimals as the step needs.
  const scale = dataType === 'percent' ? 100 : 1, step = axis.step * scale;
  const decimals = step >= 1 ? 0 : Math.min(6, Math.ceil(-Math.log10(step)));
  const number = new Intl.NumberFormat(numberLocale(locale), { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const figure = (value: number): string => ['currency', 'numeric', 'integer'].includes(dataType) ? number.format(value) : dataType === 'percent' ? `${number.format(value * 100)}%`
    : formatValue(String(value), dataType, -1, false, false, locale);
  const ticks: number[] = [];
  for (let value = axis.from; value <= axis.to + axis.step / 2; value += axis.step) ticks.push(Math.abs(value) < axis.step / 1e6 ? 0 : value);
  const left = (valueTitle ? 12 : 0) + Math.max(...ticks.map(tick => measure(figure(tick), size))) + 8, right = 6, top = 12;
  const slot = (width - left - right) / points.length, barWidth = Math.min(slot * 0.62, 46);
  // Names go flat when they fit their slot, otherwise slanted; the room below the axis follows the longest.
  const longest = Math.max(...points.map(point => measure(point.name, size)));
  const slanted = longest > slot - 4, nameRoom = slanted ? Math.min(longest, 70) * Math.SQRT1_2 + size : size + 4;
  const showValues = points.every(point => measure(point.text, size) <= slot - 2);
  // A value printed under a negative bar needs a line of its own above the names.
  const under = showValues && points.some(point => point.value < 0) ? size + 2 : 0;
  const bottom = under + nameRoom + 4 + (categoryTitle ? size + 5 : 0);
  const plot = height - top - bottom, y = (value: number) => top + plot * (axis.to - value) / (axis.to - axis.from || 1);
  for (const tick of ticks) {
    body.push(`<line x1="${round(left)}" y1="${round(y(tick))}" x2="${round(width - right)}" y2="${round(y(tick))}" stroke="${tick === 0 ? SOFT : RULE}" stroke-width="${tick === 0 ? 0.6 : 0.4}"/>`);
    body.push(`<text x="${round(left - 4)}" y="${round(y(tick) + size * 0.35)}" font-size="${size}" fill="${SOFT}" text-anchor="end">${escape(figure(tick))}</text>`);
  }
  body.push(`<line x1="${round(left)}" y1="${top}" x2="${round(left)}" y2="${round(top + plot)}" stroke="${SOFT}" stroke-width="0.6"/>`);
  points.forEach((point, index) => {
    const middle = left + slot * (index + 0.5), from = y(Math.max(point.value, 0)), to = y(Math.min(point.value, 0));
    body.push(`<rect x="${round(middle - barWidth / 2)}" y="${round(from)}" width="${round(barWidth)}" height="${round(Math.max(to - from, 0.3))}" fill="${PALETTE[0]}"/>`);
    if (showValues) body.push(`<text x="${round(middle)}" y="${round(point.value < 0 ? to + size + 1 : from - 2.5)}" font-size="${size}" fill="${INK}" text-anchor="middle">${escape(point.text)}</text>`);
    const baseline = top + plot + under + size + 3;
    if (slanted) body.push(`<text transform="translate(${round(middle + 2)} ${round(baseline - 2)}) rotate(-45)" font-size="${size}" fill="${INK}" text-anchor="end">${escape(clip(point.name, size, 70, measure))}</text>`);
    else body.push(`<text x="${round(middle)}" y="${round(baseline)}" font-size="${size}" fill="${INK}" text-anchor="middle">${escape(point.name)}</text>`);
  });
  if (valueTitle) body.push(`<text transform="translate(${size + 1} ${round(top + plot / 2)}) rotate(-90)" font-size="${size}" fill="${SOFT}" text-anchor="middle">${escape(clip(valueTitle, size, plot, measure))}</text>`);
  if (categoryTitle) body.push(`<text x="${round(left + (width - left - right) / 2)}" y="${round(height - 3)}" font-size="${size}" fill="${SOFT}" text-anchor="middle">${escape(clip(categoryTitle, size, width - left - right, measure))}</text>`);
  return svg(width, height, body);
}
