// What a report takes as parameters, and the request body that runs it.
//
// A report declares its parameters in its definition (`searchParams`). Each has a kind
// (`searchId`) with its own object in the request body. Every form built here has been
// sent to Oracle and seen to work; what has not is refused with the reason, never
// guessed. A choice the caller makes by ID is checked against Oracle's own list first,
// because Oracle answers an unknown ID as if nothing had been chosen.
// See docs/REPORTS-NOTES.md for the evidence behind each rule.
import { CliError, Exit } from './output.js';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => typeof value === 'string' ? value : typeof value === 'number' ? String(value) : undefined;
const ALL = 'All';

// ---- What a report declares ------------------------------------------------------------

export type ParameterKind = 'businessDate' | 'locations' | 'revenueCenters' | 'orderTypes' | 'menuItems' | 'dayParts' | 'orderChannels' | 'custom' | 'payPeriod' | 'other';
export interface CustomField {
  name: string; label: string;
  /** `choice`: one of Oracle's listed values. `text`: free text. */
  type: 'choice' | 'text';
  /** Several choices may be given, separated by commas. */
  multiple?: true;
  /** A value must be given: there is no default. */
  required?: true;
  /** What applies when the field is not set. */
  default?: string;
  choices?: { value: string; label: string }[];
}
export interface ReportParameter {
  name: string; kind: ParameterKind;
  /** The option of `ra reports run` that supplies it. Absent when nothing can be chosen. */
  option?: string;
  /** The option must be given. */
  required?: true;
  /** What applies when the option is left out. */
  default?: 'all';
  /** The report compares this many selections: the option is given this many times. */
  selections?: number;
  /** One choice per selection: one date, one location. */
  single?: true;
  /** A date selection may cover at most this many days. Oracle states the limit as the days after the first; this is one more. */
  maxDays?: number;
  /** At most this many choices per selection. */
  maxChoices?: number;
  /** The fields of a report-specific parameter, set with `--set name=value`. */
  fields?: CustomField[];
  /** False when the CLI cannot supply this parameter; `reason` says why. */
  supported?: false;
  reason?: string;
}
/** One part of a report. `width` is its width on Oracle's 12-column screen grid. */
export interface ReportPart { id: number; title: string; width: number; /** The signed-in account may not view it; it is not run. */ blocked?: true }
export interface ReportSummary {
  id: number; title: string;
  parameters: ReportParameter[];
  /** The report's parts in order, then its supplements: further parts the portal shows below them. */
  components: ReportPart[];
  /** True when `ra reports run` can run this report. */
  runnable: boolean;
  /** Why not, when `runnable` is false. */
  reasons?: string[];
}
interface Declared { searchId: string; parameter: ReportParameter; mustChoose: boolean; fieldsRaw?: { postData: Record<string, string> } }
interface Parsed { summary: ReportSummary; declared: Declared[] }

const OPTIONS: Record<string, { kind: ParameterKind; label: string; option?: string }> = {
  '1': { kind: 'businessDate', label: 'Business Dates', option: '--date' },
  '2': { kind: 'locations', label: 'Locations', option: '--location' },
  '3': { kind: 'revenueCenters', label: 'Revenue Centers', option: '--revenue-center' },
  '4': { kind: 'orderTypes', label: 'Order Types', option: '--order-type' },
  '5': { kind: 'menuItems', label: 'Menu Items', option: '--major-group, --family-group or --menu-item' },
  '6': { kind: 'dayParts', label: 'Day Parts', option: '--day-part' },
  '7': { kind: 'payPeriod', label: 'Pay Period' },
  '11': { kind: 'custom', label: 'Other Filters', option: '--set' },
  '13': { kind: 'orderChannels', label: 'Order Channels', option: '--order-channel' },
};

function unsupported(message: string): never { throw new CliError(Exit.api, `Oracle's report definition is not in a form this CLI understands: ${message}`, 'ra reports show <id> --raw prints the definition verbatim.'); }

function customFields(entry: Json): { fields: CustomField[]; postData: Record<string, string> } | undefined {
  const custom = entry.customizedParams;
  if (!isObject(custom) || !Array.isArray(custom.rawData)) return undefined;
  const postData: Record<string, string> = {};
  for (const [name, value] of Object.entries(isObject(custom.postData) ? custom.postData : {})) { const string = text(value); if (string === undefined) return undefined; postData[name] = string; }
  const fields: CustomField[] = [], required = text(entry.isRequired) === '1';
  for (const group of custom.rawData) {
    if (!isObject(group) || !Array.isArray(group.formFields)) return undefined;
    for (const field of group.formFields) {
      if (!isObject(field)) return undefined;
      const name = text(field.name), type = text(field.type);
      if (!name || (type !== 'dropdown' && type !== 'input') || fields.some(known => known.name === name)) return undefined;
      const fallback = postData[name] ?? text(field.value) ?? '';
      const choices = type === 'dropdown' && Array.isArray(field.options) ? field.options.filter(isObject).map(option => ({ value: text(option.value) ?? '', label: (text(option.label) ?? '').trim() })).filter(option => option.value !== '') : undefined;
      const must = fallback === '' && (required || text(group.isPreSelect) === 'true');
      fields.push({ name, label: (text(field.label) ?? name).trim(), type: type === 'dropdown' ? 'choice' : 'text',
        ...(type === 'dropdown' && field.isMultiSelect !== false ? { multiple: true as const } : {}), ...(must ? { required: true as const } : {}), ...(fallback !== '' ? { default: fallback } : {}), ...(choices ? { choices } : {}) });
      if (!(name in postData)) postData[name] = fallback;
    }
  }
  return { fields, postData };
}

function parse(definition: unknown, id: number): Parsed {
  const report = isObject(definition) && isObject(definition.report) ? definition.report : undefined;
  if (!report) return unsupported('it has no report');
  if (text(report.reportId) !== String(id)) return unsupported('its report ID does not match the one asked for');
  if (!Array.isArray(report.reportComponents) || report.reportComponents.length === 0) return unsupported('it has no components');
  const components: ReportPart[] = [], seen = new Set<number>(), permissions = new Set<string>();
  for (const list of ['components', 'supplements']) for (const group of report.reportComponents) {
    if (!isObject(group)) return unsupported('a component group is not an object');
    for (const component of Array.isArray(group[list]) ? group[list] : []) {
      const number = isObject(component) ? Number(text(component.componentId)) : NaN;
      if (!isObject(component) || !Number.isSafeInteger(number) || number <= 0 || seen.has(number)) return unsupported('a component has no usable ID');
      seen.add(number);
      const width = Number(/(?:^|\s)oj-sm-(\d+)/.exec(text(component.layout) ?? '')?.[1] ?? 12);
      const blocked = text(component.isBlocked) === '1' || component.isBlocked === true;
      if (blocked) for (const permission of Array.isArray(component.invalidPermissions) ? component.invalidPermissions : []) { const name = text(permission); if (name) permissions.add(name); }
      components.push({ id: number, title: (text(component.componentTitle) ?? '').trim(), width: width >= 1 && width <= 12 ? width : 12, ...(blocked ? { blocked: true as const } : {}) });
    }
  }
  if (components.length > 200) return unsupported('it has too many components');
  const reasons: string[] = [];
  if (components.every(part => part.blocked)) reasons.push(components.length ? `the signed-in account may not view this report${permissions.size ? ` (it lacks the permission ${[...permissions].join(', ')})` : ''}` : 'the signed-in account may not view this report, or it has no parts');

  const declared: Declared[] = [], ids = new Set<string>();
  for (const entry of Array.isArray(report.searchParams) ? report.searchParams : []) {
    if (!isObject(entry)) return unsupported('a parameter is not an object');
    const searchId = text(entry.searchId) ?? '', known = OPTIONS[searchId];
    if (ids.has(searchId)) return unsupported(`parameter ${searchId} is declared twice`);
    ids.add(searchId);
    const name = (text(entry.searchParamsName) ?? known?.label ?? `Parameter ${searchId}`).trim();
    const refuse = (reason: string): void => { declared.push({ searchId, mustChoose: false, parameter: { name, kind: known?.kind ?? 'other', supported: false, reason } }); };
    if (!known) { refuse('this kind of parameter is not known to the CLI'); continue; }
    if (known.kind === 'payPeriod') { refuse('choosing a pay period is not supported yet'); continue; }
    if (known.kind === 'custom') {
      const custom = customFields(entry);
      if (!custom) { refuse('its fields are not in a form this CLI understands'); continue; }
      declared.push({ searchId, mustChoose: false, fieldsRaw: { postData: custom.postData },
        parameter: { name, kind: 'custom', ...(custom.fields.length ? { option: '--set', fields: custom.fields } : {}), ...(custom.fields.some(field => field.required) ? { required: true as const } : {}) } });
      continue;
    }
    const type = entry.paramSelectionType, maximum = entry.maximumSelection, defaults = Array.isArray(entry.defaultParams) ? entry.defaultParams.length : 1;
    if (('paramSelectionType' in entry && type !== 1 && type !== 2) || ('maximumSelection' in entry && (typeof maximum !== 'number' || !Number.isInteger(maximum) || maximum === 0 || maximum < -1))) { refuse('its selection rules are not understood'); continue; }
    const compares = 'isCompareEnabled' in entry && text(entry.isCompareEnabled) !== '0';
    if (compares && (defaults < 2 || defaults > 4)) { refuse('it compares a number of selections this CLI does not handle'); continue; }
    const selections = compares ? defaults : 1, single = type === 1, limit = typeof maximum === 'number' && maximum > 0 ? maximum : undefined;
    const parameter: ReportParameter = { name, kind: known.kind };
    if (known.kind === 'businessDate') {
      declared.push({ searchId, mustChoose: true, parameter: { ...parameter, option: '--date', required: true, ...(selections > 1 ? { selections } : {}), ...(single ? { single: true as const } : {}), ...(limit && !single ? { maxDays: limit + 1 } : {}) } });
      continue;
    }
    // Oracle's page has no form for comparing day parts.
    if (known.kind === 'dayParts' && compares) { refuse('comparing day parts is not supported'); continue; }
    // The portal makes the user choose when the report preselects or limits the choice.
    const mustChoose = text(entry.isPreSelect) === 'true' || limit !== undefined;
    declared.push({ searchId, mustChoose, parameter: { ...parameter, option: known.option!, ...(mustChoose ? { required: true as const } : { default: 'all' as const }), ...(selections > 1 ? { selections } : {}), ...(single ? { single: true as const } : {}), ...(limit && limit > 1 ? { maxChoices: limit } : {}) } });
  }
  for (const entry of declared) if (entry.parameter.supported === false) reasons.push(`${entry.parameter.name}: ${entry.parameter.reason}`);
  const title = (text(report.reportTitle) ?? `Report ${id}`).trim();
  return { summary: { id, title, parameters: declared.map(entry => entry.parameter), components, runnable: reasons.length === 0, ...(reasons.length ? { reasons } : {}) }, declared };
}

/** What a report contains and takes, in the caller's terms. */
export function describeReport(definition: unknown, id: number): ReportSummary { return parse(definition, id).summary; }

// ---- Oracle's lists of choices ---------------------------------------------------------

/** `value` is the ID as Oracle gave it (text or number), sent back unchanged. */
export interface Choice { id: string; name: string; value: string | number }
export interface Preset { key: string; title: string; from: string; to?: string }
/** A day part as the customer has configured it. It is chosen by its name; Oracle gives it no lasting ID. */
export interface DayPart extends Choice { start?: string; end?: string; days?: string[] }
export interface Filters { presets: Preset[]; orderTypes: Choice[]; dayParts: DayPart[] }
export interface Hierarchy { hierarchy: string | number; items: Choice[] }
export type GroupKind = 'majorGroups' | 'familyGroups' | 'menuItems';
/** Where the lists come from. Each is asked for only when a run needs it. */
export interface OptionSource {
  filters(): Promise<Filters>;
  locations(): Promise<Hierarchy>;
  revenueCenters(locations: (string | number)[]): Promise<Hierarchy>;
  group(kind: GroupKind): Promise<Choice[]>;
  orderChannels(locations: (string | number)[]): Promise<Choice[]>;
}
function listError(what: string): never { throw new CliError(Exit.api, `Oracle's list of ${what} is not in a form this CLI understands`, 'Nothing was run.'); }
const choice = (id: unknown, name: unknown): Choice | undefined => {
  const key = text(id);
  return key !== undefined && key !== '' && (typeof id === 'string' || typeof id === 'number') ? { id: key, name: (text(name) ?? '').trim(), value: id } : undefined;
};
const usDate = (value: unknown): string | undefined => { const match = /^(\d{2})\/(\d{2})\/(\d{4})(?: |$)/.exec(text(value) ?? ''); return match ? `${match[3]}-${match[1]}-${match[2]}` : undefined; };
/** The answer of `filters/myreports/<id>`: date presets, order types and day parts. */
export function parseFilters(value: unknown): Filters {
  if (!isObject(value)) return listError('filter choices');
  const presets: Preset[] = [];
  for (const [key, entry] of Object.entries(isObject(value.businessDateFilter) ? value.businessDateFilter : {})) {
    const from = isObject(entry) ? usDate(entry.start) : undefined, to = isObject(entry) && entry.end !== undefined ? usDate(entry.end) : undefined;
    if (!isObject(entry) || !from || (entry.end !== undefined && !to)) continue;
    presets.push({ key, title: (text(entry.title) ?? key).trim(), from, ...(to && to !== from ? { to } : {}) });
  }
  const orderTypes = (Array.isArray(value.orderTypeFilter) ? value.orderTypeFilter : []).map(entry => isObject(entry) ? choice(entry.id, entry.title) : undefined).filter((entry): entry is Choice => entry !== undefined);
  // A day part is sent by its name in lower case, as Oracle's page does; the number Oracle lists with it changes from call to call.
  const dayParts: DayPart[] = [];
  for (const entry of Array.isArray(value.dayPartFilter) ? value.dayPartFilter : []) {
    const name = isObject(entry) ? (text(entry.label) ?? '').trim() : '';
    if (!isObject(entry) || !name || dayParts.some(known => known.id === name.toLowerCase())) continue;
    const start = text(entry.fixedStart), end = text(entry.fixedEnd), days = Array.isArray(entry.applicableDays) ? entry.applicableDays.filter((day): day is string => typeof day === 'string') : undefined;
    dayParts.push({ id: name.toLowerCase(), name, value: name.toLowerCase(), ...(start ? { start } : {}), ...(end ? { end } : {}), ...(days?.length ? { days } : {}) });
  }
  return { presets, orderTypes, dayParts };
}
/** The answer of `locOrgHierarchy/<id>`: the locations of the first hierarchy the portal would use. */
export function parseLocations(value: unknown): Hierarchy {
  if (!Array.isArray(value)) return listError('locations');
  const usable = value.filter(isObject).filter(entry => Array.isArray(entry.rawData) && entry.rawData.length > 0 && entry.type !== 1);
  const chosen = usable.find(entry => entry.reportingHierarchyIsDefault === true) ?? usable[0];
  if (!chosen) return { hierarchy: '', items: [] };
  const hierarchy = chosen.reportingHierarchyId;
  if (typeof hierarchy !== 'string' && typeof hierarchy !== 'number') return listError('locations');
  const items = (chosen.rawData as unknown[]).map(entry => isObject(entry) ? choice(entry.id, entry.locationName) : undefined);
  if (items.some(entry => entry === undefined)) return listError('locations');
  // The portal sends a location's ID as a number.
  return { hierarchy, items: (items as Choice[]).map(entry => /^\d{1,15}$/.test(entry.id) ? { ...entry, value: Number(entry.id) } : entry) };
}
/** The answer of `rvcHierarchy/<id>`: the flat list of revenue centres. */
export function parseRevenueCenters(value: unknown): Hierarchy {
  if (!Array.isArray(value)) return listError('revenue centres');
  const chosen = value.filter(isObject).find(entry => Array.isArray(entry.rawData) && entry.rawData.every(item => isObject(item) && 'id' in item));
  if (!chosen) return { hierarchy: '-1', items: [] };
  const hierarchy = chosen.revenueCenterHierarchyId;
  if (typeof hierarchy !== 'string' && typeof hierarchy !== 'number') return listError('revenue centres');
  const items = (chosen.rawData as Json[]).map(entry => choice(entry.id, entry.revenueCenterName));
  if (items.some(entry => entry === undefined)) return listError('revenue centres');
  return { hierarchy, items: items as Choice[] };
}
/** The answer of `orderChannel/<id>`: the order channels of the chosen locations. Oracle may list one ID under two names; the first is kept. */
export function parseOrderChannels(value: unknown): Choice[] {
  if (!Array.isArray(value)) return listError('order channels');
  const items: Choice[] = [];
  for (const entry of value) {
    const item = isObject(entry) ? choice(entry.value, entry.label) : undefined;
    if (!item) return listError('order channels');
    if (!items.some(known => known.id === item.id)) items.push(item);
  }
  return items;
}
/** One page of `majorGroups`, `familyGroups` or `menuItems`. */
export function parseGroupPage(value: unknown): { items: Choice[]; more: boolean } {
  if (!isObject(value) || !Array.isArray(value.items)) return listError('menu item choices');
  const items = value.items.map(entry => isObject(entry) ? choice(entry.id, entry.label) : undefined);
  if (items.some(entry => entry === undefined)) return listError('menu item choices');
  return { items: items as Choice[], more: value.hasMore === true };
}

// ---- What the caller asks for ----------------------------------------------------------

/** A real calendar date written yyyy-MM-dd. */
export function businessDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : undefined;
  if (!match || !date || date.toISOString().slice(0, 10) !== value) throw new CliError(Exit.usage, `${JSON.stringify(value)} is not a date; write a real date as yyyy-MM-dd`);
  return value;
}
const days = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/** One value of --date: dates and ranges, or the name of one of Oracle's presets. */
export type DateSelection = { preset: string } | { parts: { from: string; to?: string }[] };
/** `2026-01-31`, `2026-01-01..2026-01-31`, several of those separated by commas, or a preset name. Checked offline. */
export function parseDateSelection(value: string): DateSelection {
  const trimmed = value.trim();
  if (/^[A-Za-z][A-Za-z0-9 _-]{1,60}$/.test(trimmed)) return { preset: trimmed };
  const parts = trimmed.split(',').map(part => {
    const [from, to, extra] = part.trim().split('..');
    if (from === undefined || extra !== undefined) throw new CliError(Exit.usage, `${JSON.stringify(part.trim())} is not a date or a range; write yyyy-MM-dd or yyyy-MM-dd..yyyy-MM-dd`);
    const start = businessDate(from.trim());
    if (to === undefined) return { from: start };
    const end = businessDate(to.trim());
    if (end < start) throw new CliError(Exit.usage, `The range ${part.trim()} ends before it starts`);
    return end === start ? { from: start } : { from: start, to: end };
  });
  if (parts.length > 100) throw new CliError(Exit.usage, 'Too many dates in one --date');
  return { parts };
}
// Day parts are given by name. Upper and lower case are treated alike, as Oracle treats them.
const nameList = (value: string, option: string): string[] => {
  const names = value.split(',').map(part => part.trim().toLowerCase());
  if (names.length > 100 || names.some(name => !name || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name))) throw new CliError(Exit.usage, `${option} takes one or more names separated by commas`);
  if (new Set(names).size !== names.length) throw new CliError(Exit.usage, `${option} names the same choice twice`);
  return names;
};
const idList = (value: string, option: string): string[] => {
  const ids = value.split(',').map(part => part.trim());
  if (ids.length === 0 || ids.length > 500 || ids.some(id => !/^[A-Za-z0-9_-]{1,40}$/.test(id))) throw new CliError(Exit.usage, `${option} takes one or more IDs separated by commas`);
  if (new Set(ids).size !== ids.length) throw new CliError(Exit.usage, `${option} names the same ID twice`);
  return ids;
};

/** What was given on the command line. Each entry of a list is one use of the option. */
export interface RunInput { dates: string[]; locations: string[]; revenueCenters: string[]; orderTypes: string[]; majorGroups: string[]; familyGroups: string[]; menuItems: string[]; dayParts: string[]; orderChannels: string[]; set: string[] }
export const noInput = (): RunInput => ({ dates: [], locations: [], revenueCenters: [], orderTypes: [], majorGroups: [], familyGroups: [], menuItems: [], dayParts: [], orderChannels: [], set: [] });

export interface RunPlan {
  title: string;
  /** The request body, the same for every part. */
  body: string;
  /** Every part in order. A blocked part is not run. */
  components: ReportPart[];
  /** The parameters as asked for, for the page header: name and value. */
  shown: { name: string; value: string }[];
  /** A short text for the default file name: the dates asked for. */
  tag: string;
}

/**
 * The request for one run, or a refusal that says what is wrong. `options` supplies
 * Oracle's lists; it is asked only for the lists this run needs. `showDate` writes a date
 * for labels and the page header.
 */
export async function planRun(definition: unknown, id: number, input: RunInput, options: OptionSource, showDate: (iso: string) => string = iso => iso): Promise<RunPlan> {
  const { summary, declared } = parse(definition, id);
  const hint = `Run ra reports show ${id} to see what this report takes, and ra reports options ${id} for the choices.`;
  const usage = (message: string): never => { throw new CliError(Exit.usage, `Report ${id} (${summary.title}): ${message}`, hint); };
  if (!summary.runnable) throw new CliError(Exit.usage, `Report ${id} (${summary.title}) cannot be run: ${summary.reasons!.join('; ')}`, hint);
  const has = (searchId: string) => declared.find(entry => entry.searchId === searchId);
  const given: [string, string, string[]][] = [['1', '--date', input.dates], ['2', '--location', input.locations], ['3', '--revenue-center', input.revenueCenters], ['4', '--order-type', input.orderTypes],
    ['5', '--major-group', input.majorGroups], ['5', '--family-group', input.familyGroups], ['5', '--menu-item', input.menuItems], ['6', '--day-part', input.dayParts], ['13', '--order-channel', input.orderChannels], ['11', '--set', input.set]];
  for (const [searchId, option, values] of given) if (values.length > 0 && !has(searchId)?.parameter.option) usage(`it does not take ${option}`);
  const menuKinds = [input.majorGroups, input.familyGroups, input.menuItems].filter(values => values.length > 0).length;
  if (menuKinds > 1) usage('give only one of --major-group, --family-group and --menu-item');

  const native: Json = {}, slots: RunPlan['shown'][] = declared.map(() => []);
  let shown: RunPlan['shown'] = [];
  let tag = '';
  // How many times an option must be given, and each use turned into IDs.
  const selectionsOf = (entry: Declared, option: string, values: string[], parse = idList): string[][] | undefined => {
    const wanted = entry.parameter.selections ?? 1;
    if (values.length === 0) {
      if (entry.mustChoose) return undefined;
      return Array.from({ length: wanted }, () => [ALL]);
    }
    if (values.length !== wanted) usage(wanted > 1 ? `it compares ${wanted} selections: give ${option} ${wanted} times` : `give ${option} once; several IDs go in one ${option}, separated by commas`);
    return values.map(value => {
      const ids = value.trim().toLowerCase() === 'all' ? [ALL] : parse(value, option);
      if (ids[0] === ALL && entry.mustChoose) usage(`${option} must name a specific choice, not all`);
      if (entry.parameter.single && ids.length > 1) usage(`${option} takes one ID${wanted > 1 ? ' each time' : ''}`);
      if (entry.parameter.maxChoices && ids.length > entry.parameter.maxChoices) usage(`${option} takes at most ${entry.parameter.maxChoices} IDs`);
      return ids;
    });
  };
  const lookUp = (ids: string[], list: Choice[], option: string, what: string): Choice[] => ids.map(id => list.find(item => item.id === id) ?? usage(`${option} ${id} is not one of the ${what} this report offers`));
  const names = (chosen: Choice[][]): string => chosen.map(selection => selection.map(item => item.name || item.id).join(', ')).join(' | ');

  // Locations are worked out first, because revenue centres and order channels are listed within them.
  // The page header keeps the report's own order.
  const withinLocations = (): (string | number)[] => { const location = native.locationSelection as { locationIdList: (string | number)[][] } | undefined; return location ? [...new Set(location.locationIdList.flat().filter(value => value !== ALL))] : []; };
  for (const index of [...declared.keys()].sort((a, b) => Number(declared[b]!.searchId === '2') - Number(declared[a]!.searchId === '2'))) {
    const entry = declared[index]!, { searchId, parameter } = entry;
    shown = slots[index]!;
    if (searchId === '1') {
      const wanted = parameter.selections ?? 1;
      if (input.dates.length === 0) usage(`it needs --date${wanted > 1 ? `, ${wanted} times: it compares ${wanted} selections` : ''}`);
      if (input.dates.length !== wanted) usage(wanted > 1 ? `it compares ${wanted} date selections: give --date ${wanted} times` : 'give --date once; several dates go in one --date, separated by commas');
      const parsed = input.dates.map(parseDateSelection);
      const presets = parsed.some(selection => 'preset' in selection) ? (await options.filters()).presets : [];
      const normal = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
      const labels: string[] = [], system: string[] = [], types: number[] = [], display: string[] = [], values: string[][] = [], tags: string[] = [];
      for (const [index, selection] of parsed.entries()) {
        let parts: { from: string; to?: string }[], preset: Preset | undefined;
        if ('preset' in selection) {
          preset = presets.find(item => normal(item.key) === normal(selection.preset)) ?? presets.find(item => normal(item.title) === normal(selection.preset));
          if (!preset) usage(`${JSON.stringify(selection.preset)} is not a date or one of Oracle's date presets`);
          parts = [{ from: preset!.from, ...(preset!.to ? { to: preset!.to } : {}) }];
        } else parts = selection.parts;
        const covered = parts.reduce((sum, part) => sum + days(part.from, part.to ?? part.from), 0);
        if (parameter.single && covered !== 1) usage(`it takes one date${wanted > 1 ? ' for each --date' : ''}, not a range or a list${preset ? ` (${preset.title} is ${covered} days)` : ''}`);
        if (parameter.maxDays && covered > parameter.maxDays) usage(`a date selection may cover at most ${parameter.maxDays} days; this one covers ${covered}`);
        const label = parts.map(part => part.to ? `${showDate(part.from)} - ${showDate(part.to)}` : showDate(part.from)).join(', ');
        const us = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
        labels.push(label);
        system.push(preset ? preset.key : `Selection${index + 1}`);
        types.push(preset ? 3 : 2); // 3: one of Oracle's presets, which Oracle resolves by its name. 2: dates from the calendar.
        display.push(parts.map(part => part.to ? `${us(part.from)} - ${us(part.to)}` : us(part.from)).join(','));
        values.push(parts.map(part => part.to ? `${part.from}*${part.to}` : part.from));
        const first = parts[0]!, last = parts[parts.length - 1]!;
        tags.push(parts.length === 1 && !first.to ? first.from : `${first.from}_${last.to ?? last.from}`);
        shown.push({ name: wanted > 1 ? `${parameter.name} ${index + 1}` : parameter.name, value: preset ? `${preset.title} (${label})` : label });
      }
      native.businessDateSelection = { selectionLabels: labels, selectionSystemTypes: system, selectionValueTypes: types, selectionDisplay: display, selectionValues: values };
      tag = tags.join('-vs-').slice(0, 60);
    } else if (searchId === '2') {
      let selections = selectionsOf(entry, '--location', input.locations), list: Hierarchy | undefined;
      // Where the portal makes the user choose, it chooses for them when there is only one.
      if (!selections) { list = await options.locations(); selections = list.items.length === 1 ? [[list.items[0]!.id]] : usage(`it needs --location${list.items.length === 0 ? ', and Oracle lists no locations for it' : ''}`); }
      const specific = selections.some(ids => ids[0] !== ALL);
      if (specific) list ??= await options.locations();
      const chosen = selections.map(ids => ids[0] === ALL ? [] : lookUp(ids, list!.items, '--location', 'locations'));
      native.locationSelection = { locationHid: specific ? list!.hierarchy : '', locationIdList: chosen.map(selection => selection.length ? selection.map(item => item.value) : [ALL]) };
      shown.push({ name: parameter.name, value: chosen.map(selection => selection.length ? selection.map(item => item.name || item.id).join(', ') : ALL).join(' | ') });
    } else if (searchId === '3') {
      const within = withinLocations();
      let selections = selectionsOf(entry, '--revenue-center', input.revenueCenters), list: Hierarchy | undefined;
      if (!selections) { list = await options.revenueCenters(within); selections = list.items.length === 1 ? [[list.items[0]!.id]] : usage(`it needs --revenue-center${list.items.length === 0 ? ', and Oracle lists no revenue centres for it' : ''}`); }
      const specific = selections.some(ids => ids[0] !== ALL);
      if (specific) list ??= await options.revenueCenters(within);
      const chosen = selections.map(ids => ids[0] === ALL ? [] : lookUp(ids, list!.items, '--revenue-center', 'revenue centres'));
      const label = (selection: Choice[]) => selection.length ? selection.map(item => item.name) : [ALL];
      native.rvcSelection = { revCenterHid: specific ? list!.hierarchy : '', revCenterIdList: chosen.map(selection => selection.length ? selection.map(item => item.value) : [ALL]),
        revCenterSelectionName: chosen.map(label), revCenterSelectionText: chosen.map(label) };
      shown.push({ name: parameter.name, value: chosen.map(selection => selection.length ? selection.map(item => item.name || item.id).join(', ') : ALL).join(' | ') });
    } else if (searchId === '4') {
      const selections = selectionsOf(entry, '--order-type', input.orderTypes) ?? usage('it needs --order-type');
      const list = selections.some(ids => ids[0] !== ALL) ? (await options.filters()).orderTypes : [];
      const chosen = selections.map(ids => ids[0] === ALL ? [] : lookUp(ids, list, '--order-type', 'order types'));
      const label = (selection: Choice[]) => selection.length ? selection.map(item => item.name) : [ALL];
      native.orderTypeSelection = { orderTypeIdList: chosen.map(selection => selection.length ? selection.map(item => item.value) : [ALL]), orderTypeSelectionName: chosen.map(label), orderTypeSelectionText: chosen.map(label) };
      shown.push({ name: parameter.name, value: chosen.map(selection => selection.length ? names([selection]) : ALL).join(' | ') });
    } else if (searchId === '13') {
      const within = withinLocations();
      let selections = selectionsOf(entry, '--order-channel', input.orderChannels), list: Choice[] | undefined;
      if (!selections) { list = await options.orderChannels(within); selections = list.length === 1 ? [[list[0]!.id]] : usage(`it needs --order-channel${list.length === 0 ? ', and Oracle lists no order channels for it' : ''}`); }
      if (selections.some(ids => ids[0] !== ALL)) list ??= await options.orderChannels(within);
      const chosen = selections.map(ids => ids[0] === ALL ? [] : lookUp(ids, list!, '--order-channel', 'order channels'));
      const label = (selection: Choice[]) => selection.length ? selection.map(item => item.name) : [ALL];
      native.orderChannelSelection = { orderChannelIdList: chosen.map(selection => selection.length ? selection.map(item => item.value) : [ALL]), orderChannelSelectionName: chosen.map(label), orderChannelSelectionText: chosen.map(label) };
      shown.push({ name: parameter.name, value: chosen.map(selection => selection.length ? names([selection]) : ALL).join(' | ') });
    } else if (searchId === '5') {
      // A whole group is sent as "*<group id>"; menu items are sent by their own IDs.
      const [option, values, kind, filterType, hierarchyValue, what] = input.familyGroups.length ? ['--family-group', input.familyGroups, 'familyGroups' as const, 'familyGroupID', '-2', 'family groups']
        : input.menuItems.length ? ['--menu-item', input.menuItems, 'menuItems' as const, '', '', 'menu items'] : ['--major-group', input.majorGroups, 'majorGroups' as const, 'majorGroupID', '-1', 'major groups'];
      const selections = selectionsOf(entry, option, values) ?? usage('it needs a choice of menu items: --major-group, --family-group or --menu-item');
      const list = selections.some(ids => ids[0] !== ALL) ? await options.group(kind) : [];
      const chosen = selections.map(ids => ids[0] === ALL ? [] : lookUp(ids, list, option, what));
      const label = (selection: Choice[]) => selection.length ? selection.map(item => item.name) : [ALL];
      native.menuItemSelection = { hierarchyValue, menuItemIdList: chosen.map(selection => selection.length ? selection.map(item => kind === 'menuItems' ? item.value : `*${item.id}`) : [ALL]),
        menuItemSelectionName: chosen.map(label), menuItemSelectionText: chosen.map(label), menuitemFilterType: filterType };
      shown.push({ name: parameter.name, value: chosen.map(selection => selection.length ? names([selection]) : ALL).join(' | ') });
    } else if (searchId === '6') {
      let selections = selectionsOf(entry, '--day-part', input.dayParts, nameList), list: DayPart[] | undefined;
      if (!selections) { list = (await options.filters()).dayParts; selections = list.length === 1 ? [[list[0]!.id]] : usage(`it needs --day-part${list.length === 0 ? ', and Oracle lists no day parts for it' : ''}`); }
      const specific = selections[0]![0] !== ALL;
      if (specific) list ??= (await options.filters()).dayParts;
      const chosen = specific ? lookUp(selections[0]!, list!, '--day-part', 'day parts') : [], sent = chosen.length ? chosen.map(item => item.value) : [ALL];
      native.dayPartSelection = { dayPartsIdList: [sent], dayPartsSelectionName: [sent], dayPartsSelectionText: [sent] };
      shown.push({ name: parameter.name, value: chosen.length ? chosen.map(item => item.name).join(', ') : ALL });
    } else if (searchId === '11') {
      const post = { ...entry.fieldsRaw!.postData }, fields = parameter.fields ?? [];
      for (const pair of input.set) {
        const at = pair.indexOf('='), name = at > 0 ? pair.slice(0, at).trim() : '', value = at > 0 ? pair.slice(at + 1).trim() : '';
        const field = fields.find(item => item.name === name) ?? usage(`--set takes name=value, where name is one of: ${fields.map(item => item.name).join(', ')}`);
        if (value.length > 200 || /[\u0000-\u001f\u007f]/.test(value)) usage(`the value of --set ${name} is too long or holds control characters`);
        if (field.type === 'choice' && value !== '') {
          // A value is one of Oracle's listed values, or its label. Several are separated by commas.
          const one = (wanted: string) => field.choices?.find(item => item.value === wanted) ?? field.choices?.find(item => item.label.toLowerCase() === wanted.toLowerCase());
          const whole = one(value), parts = whole ? [whole] : value.split(',').map(part => one(part.trim()) ?? usage(`${JSON.stringify(part.trim())} is not one of the choices of ${name}`));
          if (parts.length > 1 && !field.multiple) usage(`--set ${name} takes one choice`);
          post[name] = parts.map(item => item.value).join(',');
        } else post[name] = value;
      }
      for (const field of fields) if (field.required && !post[field.name]) usage(`it needs --set ${field.name}=<value> (${field.label})`);
      native.customizedParamSelection = post;
      for (const field of fields) {
        const value = post[field.name] ?? '';
        if (value === '') continue;
        shown.push({ name: field.label, value: field.type === 'choice' ? (field.choices?.find(item => item.value === value)?.label ?? value.split(',').map(part => field.choices?.find(item => item.value === part)?.label ?? part).join(', ')) : value });
      }
    }
  }
  return { title: summary.title, body: JSON.stringify(native), components: summary.components, shown: slots.flat(), tag };
}

// ---- The catalogue ---------------------------------------------------------------------

export interface CatalogueItem { id: number; name: string; description: string; category: string; /** False when the signed-in account may not view the report. */ allowed: boolean }
/** Oracle's catalogue reduced to what is needed to pick a report, ordered by category, then name. */
export function summarizeCatalogue(catalogue: unknown): CatalogueItem[] {
  if (!isObject(catalogue) || !Array.isArray(catalogue.items)) throw new CliError(Exit.api, 'Oracle\'s report catalogue is not in a form this CLI understands', 'No report list can be shown.');
  const items: CatalogueItem[] = [];
  for (const entry of catalogue.items) {
    const id = isObject(entry) ? Number(text(entry.reportId)) : NaN;
    if (!isObject(entry) || !Number.isSafeInteger(id) || id <= 0) continue;
    items.push({ id, name: (text(entry.reportShortName) ?? '').trim(), description: (text(entry.description) ?? '').trim(), category: (text(entry.category) ?? '').trim(), allowed: text(entry.isBlocked) !== '1' && entry.isBlocked !== true });
  }
  return items.sort((a, b) => a.category.localeCompare(b.category, 'en') || a.name.localeCompare(b.name, 'en') || a.id - b.id);
}
export function findReports(items: CatalogueItem[], wanted: string): CatalogueItem[] {
  const needle = wanted.toLowerCase();
  return items.filter(item => item.name.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle) || item.category.toLowerCase().includes(needle));
}
