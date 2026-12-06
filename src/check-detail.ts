import { CliError, Exit } from './output.js';
import { formatValue } from './report-model.js';

// One found check: its details, journal and receipt. Each is a report of Oracle's, named,
// not in the catalogue, run part by part with the three values `find` prints. Oracle's
// answers are read into data for the agent: labelled fields, tables as rows under Oracle's
// headings, and fixed-width text as lines kept exactly. See docs/CHECKS-NOTES.md.

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

export const VIEWS = {
  show: { report: 'CheckDetail_RPTGRP', what: 'check details' },
  journal: { report: 'CheckJournalReport_RPTGRP', what: 'check journal' },
  receipt: { report: 'CheckCustomerView_RPTGRP', what: 'check as the guest saw it' },
} as const;
export type View = keyof typeof VIEWS;

export interface CheckRef { location: string; date: string; check: string }
/** The body that runs a part for one check, as the portal sends it from a result row. */
export const partBody = (ref: CheckRef): string => JSON.stringify({ additionalParams: { busdate: `${ref.date} 00:00:00.0`, locid: ref.location, guestcheckid: ref.check } });

export interface Part { id: string; title: string; blocked: boolean }
/** `GET reports/{name}`: the report's ID and its parts, in order. */
export function readDefinition(value: unknown, name: string): { id: string; title: string; parts: Part[] } {
  const report = isObject(value) && isObject(value.report) ? value.report : undefined;
  const id = report && (typeof report.reportId === 'string' || typeof report.reportId === 'number') ? String(report.reportId) : '';
  const groups = report && Array.isArray(report.reportComponents) ? report.reportComponents : [];
  const parts = groups.filter(isObject).flatMap(group => Array.isArray(group.components) ? group.components : []).filter(isObject)
    .map(part => ({ id: String(part.componentId ?? ''), title: typeof part.componentTitle === 'string' ? part.componentTitle : '', blocked: part.isBlocked === '1' }))
    .filter(part => /^\d{1,15}$/.test(part.id));
  if (!/^\d{1,15}$/.test(id) || parts.length === 0) throw new CliError(Exit.api, `Oracle's definition of ${name} has an unexpected form`);
  return { id, title: typeof report!.reportTitle === 'string' ? report!.reportTitle : name, parts };
}

/** A cell: Oracle's value, tidied but not reformatted. Text over several lines becomes its lines, exactly. */
export type Value = string | string[];
function value(raw: unknown, format: unknown): Value {
  const text = typeof raw === 'string' ? raw : typeof raw === 'number' ? String(raw) : '';
  if (/\r?\n/.test(text)) { const lines = text.split(/\r?\n/); if (lines[lines.length - 1] === '') lines.pop(); return lines; }
  // An empty cell sometimes comes as a single space.
  if (!/\S/.test(text)) return '';
  const type = isObject(format) && typeof format.dataType === 'string' ? format.dataType : '';
  if (type === 'date-time' || type === 'date' || type === 'time') return text.replace(/\.0$/, '');
  if (type === 'integer' && /^-?\d+\.0+$/.test(text)) return text.replace(/\.0+$/, '');
  // Durations: Oracle sends hours (hour-min-sec) or minutes (minute-second) as a number.
  if ((type === 'hour-min-sec' || type === 'minute-second') && text) return formatValue(text, type, -1, false, false, 'invariant');
  return text;
}
const columns = (attr: Json): string[] => Object.keys(attr).filter(key => /^col-\d+$/.test(key)).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));

export interface Section {
  title: string;
  /** A grid of label and value. */
  fields?: Record<string, Value>;
  /** A table: one object per row, under Oracle's headings. */
  columns?: string[]; rows?: Record<string, Value>[];
  /** Content of a kind not seen yet (Oracle's guide names check notes), kept as its text. */
  lines?: string[];
  /** Oracle answered the part with a message instead of content. */
  message?: string; code?: string;
}
export const NO_CHECK = 'QE020';

/**
 * What "no information" on a journal or receipt means. A check can exist without a stored
 * receipt or journal (seen on a second company: show and journal read a check whose
 * receipt answered no information), so this cannot be read as "no such check".
 */
export function notStored(view: 'journal' | 'receipt'): string {
  return `Oracle has no ${view} for this check: either none is stored for it, or there is no such check. ra checks show with the same three values tells which.`;
}

/** One part's answer, as sections. A grid row that is a link to another screen is left out. */
export function readPart(answer: unknown, title: string): Section[] {
  if (!isObject(answer)) throw new CliError(Exit.api, `Oracle answered ${title || 'a part'} in an unexpected form`);
  if (typeof answer.reportMsg === 'string') return [{ title, message: answer.reportMsg, code: typeof answer.code === 'string' ? answer.code : '' }];
  const sections: Section[] = [];
  let heading = title;
  for (const topic of Array.isArray(answer.topicReport) ? answer.topicReport.filter(isObject) : []) {
    const data = isObject(topic.data) ? topic.data : {};
    const rows = Array.isArray(data.rawData) ? data.rawData.filter(isObject).map(row => row.attr).filter(isObject) : [];
    if (topic.type === 4) { // A title made of cells.
      // Numbers in a title come as decimals (a check number as 4021.0).
      const text = rows.flatMap(attr => columns(attr).map(key => value(attr[key], undefined))).filter((cell): cell is string => typeof cell === 'string' && cell !== '' && cell !== 'blank')
        .map(cell => cell.replace(/^(\d+)\.0$/, '$1')).join(' ');
      if (text) heading = text;
      continue;
    }
    if (topic.typeProperty === 'titleLink') continue; // A link to another screen.
    if (topic.type !== 3) {
      // Not a table or grid. Oracle's guide describes the part Check Information as notes,
      // a kind not seen yet: whatever text it holds is kept rather than dropped.
      const lines = rows.flatMap(attr => columns(attr).map(key => value(attr[key], undefined))).flatMap(cell => Array.isArray(cell) ? cell : cell ? [cell] : []);
      if (lines.length) sections.push({ title: heading, lines });
      heading = title;
      continue;
    }
    const formatting = (attr: Json, key: string) => isObject(attr.formatting) ? attr.formatting[key] : undefined;
    if (isObject(data.tableHeader)) {
      const header = data.tableHeader, seen = new Map<string, number>();
      const keys = columns(header).length ? columns(header) : columns(rows[0] ?? {});
      const names = keys.map(key => {
        const base = (typeof header[key] === 'string' && header[key] ? header[key] as string : key).trim(), count = (seen.get(base) ?? 0) + 1;
        seen.set(base, count); return count > 1 ? `${base} (${count})` : base;
      });
      const flat: Json[] = [];
      const walk = (list: unknown[]) => { for (const row of list.filter(isObject)) { if (isObject(row.attr)) flat.push(row.attr); if (Array.isArray(row.children)) walk(row.children); } };
      walk(Array.isArray(data.rawData) ? data.rawData : []);
      sections.push({ title: heading, columns: names, rows: flat.map(attr => Object.fromEntries(keys.map((key, index) => [names[index]!, value(attr[key], formatting(attr, key))]))) });
    } else {
      const fields: Record<string, Value> = {};
      for (const attr of rows) {
        const [label, ...rest] = columns(attr);
        if (!label || isObject(attr.drilldown)) continue;
        const name = typeof attr[label] === 'string' ? (attr[label] as string).trim() : '';
        if (!name) continue;
        const values = rest.map(key => value(attr[key], formatting(attr, key)));
        fields[name] = values.length === 1 ? values[0]! : values.flatMap(item => item);
      }
      sections.push({ title: heading, fields });
    }
    heading = title;
  }
  return sections;
}

/** The journal: the fields of its details, and each entry with its type and its text as lines. */
export function journalOf(sections: Section[]): { fields: Record<string, Value>; entries: { type: string; lines: string[] }[] } {
  const fields = Object.assign({}, ...sections.filter(section => section.fields).map(section => section.fields)) as Record<string, Value>;
  const entries = sections.filter(section => section.rows).flatMap(section => section.rows!.map(row => {
    const cells = Object.values(row), text = cells.find(Array.isArray);
    const type = cells.find((cell): cell is string => typeof cell === 'string' && cell !== '') ?? '';
    return { type, lines: Array.isArray(text) ? text : cells.filter((cell): cell is string => typeof cell === 'string' && cell !== type) };
  }));
  return { fields, entries };
}
/** The receipt: its text as lines. */
export function receiptOf(sections: Section[]): { title: string; lines: string[] } {
  const texts = sections.flatMap(section => (section.rows ?? []).flatMap(row => Object.values(row).filter(Array.isArray)));
  if (texts.length === 0) throw new CliError(Exit.api, 'Oracle answered the receipt without its text');
  return { title: sections[0]?.title ?? '', lines: texts.flat() };
}
