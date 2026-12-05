// What a report takes as parameters, and the request body that runs it.
//
// A report declares its parameters in its definition (`searchParams`). Each has a kind
// (`searchId`) with its own object in the request body. What is supported today is the
// set that has been seen to work: one explicit business date, and "all" for locations,
// revenue centres, order types, menu items and day parts. Anything else is refused with
// the reason, never guessed and never sent with fewer fields. See docs/REPORTS-NOTES.md.
import { CliError, Exit } from './output.js';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => typeof value === 'string' ? value : typeof value === 'number' ? String(value) : undefined;

// searchId -> the parameter. `object` is its name in the request body.
const KINDS: Record<string, { kind: string; label: string; object: string; all?: () => Json }> = {
  '1': { kind: 'businessDate', label: 'Business Dates', object: 'businessDateSelection' },
  '2': { kind: 'locations', label: 'Locations', object: 'locationSelection', all: () => ({ locationHid: '', locationIdList: [['All']] }) },
  '3': { kind: 'revenueCenters', label: 'Revenue Centers', object: 'rvcSelection', all: () => ({ revCenterHid: '', revCenterIdList: [['All']], revCenterSelectionName: [['All']], revCenterSelectionText: [['All']] }) },
  '4': { kind: 'orderTypes', label: 'Order Types', object: 'orderTypeSelection', all: () => ({ orderTypeIdList: [['All']], orderTypeSelectionName: [['All']], orderTypeSelectionText: [['All']] }) },
  '5': { kind: 'menuItems', label: 'Menu Items', object: 'menuItemSelection', all: () => ({ hierarchyValue: '-1', menuItemIdList: [['All']], menuItemSelectionName: [['All']], menuItemSelectionText: [['All']], menuitemFilterType: 'majorGroupID' }) },
  '6': { kind: 'dayParts', label: 'Day Parts', object: 'dayPartSelection', all: () => ({ dayPartsIdList: [['All']], dayPartsSelectionName: [['All']], dayPartsSelectionText: [['All']] }) },
  '7': { kind: 'payPeriod', label: 'Pay Period', object: 'payPeriodSelection' },
  '8': { kind: 'event', label: 'Event', object: 'eventSelection' },
  '9': { kind: 'eventType', label: 'Event Type', object: 'eventTypeSelection' },
  '10': { kind: 'eventSubType', label: 'Event Sub-Type', object: 'eventSubTypeSelection' },
  '11': { kind: 'reportSpecific', label: 'Report-specific', object: 'customizedParamSelection' },
  '13': { kind: 'orderChannels', label: 'Order Channels', object: 'orderChannelSelection' },
};

export interface ReportParameter {
  name: string; kind: string;
  /** How the caller supplies it: `--date <yyyy-MM-dd>`, or `all` when every choice is always included. */
  given: '--date' | 'all' | 'unsupported';
  /** Why the parameter cannot be supplied today. Present when `given` is `unsupported`. */
  reason?: string;
}
export interface ReportSummary {
  id: number; title: string;
  parameters: ReportParameter[];
  components: { id: number; title: string }[];
  /** True when `ra reports run` can run this report today. */
  runnable: boolean;
  /** Why not, when `runnable` is false. */
  reasons?: string[];
}
interface Declared { searchId: string; parameter: ReportParameter }
interface Parsed { summary: ReportSummary; declared: Declared[] }

function unsupported(message: string): never { throw new CliError(Exit.api, `Oracle's report definition is not in a form this CLI understands: ${message}`, 'ra reports show <id> --raw prints the definition verbatim.'); }

function parse(definition: unknown, id: number): Parsed {
  const report = isObject(definition) && isObject(definition.report) ? definition.report : undefined;
  if (!report) return unsupported('it has no report');
  if (text(report.reportId) !== String(id)) return unsupported('its report ID does not match the one asked for');
  const reasons: string[] = [];
  if (!Array.isArray(report.reportComponents) || report.reportComponents.length === 0) return unsupported('it has no components');
  const components: { id: number; title: string }[] = [], seen = new Set<number>();
  const supplements = (value: Json): void => { if (Array.isArray(value.supplements) && value.supplements.length > 0 && !reasons.includes('it has supplements')) reasons.push('it has supplements'); };
  supplements(report);
  for (const group of report.reportComponents) {
    if (!isObject(group) || !Array.isArray(group.components)) return unsupported('a component group has no components');
    supplements(group);
    for (const component of group.components) {
      const number = isObject(component) ? Number(text(component.componentId)) : NaN;
      if (!isObject(component) || !Number.isSafeInteger(number) || number <= 0 || seen.has(number)) return unsupported('a component has no usable ID');
      seen.add(number);
      supplements(component);
      components.push({ id: number, title: (text(component.componentTitle) ?? '').trim() });
    }
  }
  if (components.length === 0) return unsupported('it has no components');
  if (components.length > 200) return unsupported('it has too many components');

  const declared: Declared[] = [], ids = new Set<string>();
  for (const entry of Array.isArray(report.searchParams) ? report.searchParams : []) {
    if (!isObject(entry)) return unsupported('a parameter is not an object');
    const searchId = text(entry.searchId) ?? '', known = KINDS[searchId];
    if (ids.has(searchId)) return unsupported(`parameter ${searchId} is declared twice`);
    ids.add(searchId);
    const name = (text(entry.searchParamsName) ?? known?.label ?? `Parameter ${searchId}`).trim();
    const refuse = (reason: string): Declared => ({ searchId, parameter: { name, kind: known?.kind ?? 'unknown', given: 'unsupported', reason } });
    if (!known) { declared.push(refuse('this kind of parameter is not known to the CLI')); continue; }
    if (!known.all && searchId !== '1') { declared.push(refuse('this kind of parameter is not supported yet')); continue; }
    // The portal locks such a parameter from the signed-in user's context, which the CLI does not have.
    if ('disableSysParam' in entry) { declared.push(refuse('the portal fixes this parameter from the user\'s session')); continue; }
    if ('isCompareEnabled' in entry && text(entry.isCompareEnabled) !== '0') { declared.push(refuse('the report compares two selections, which is not supported yet')); continue; }
    if ('isPreSelect' in entry && text(entry.isPreSelect) !== 'false') { declared.push(refuse('the report preselects a choice, which is not supported yet')); continue; }
    const type = entry.paramSelectionType, maximum = entry.maximumSelection, required = text(entry.isRequired);
    if (searchId === '1') {
      if (('paramSelectionType' in entry && type !== 1 && type !== 2) || ('maximumSelection' in entry && (typeof maximum !== 'number' || maximum === 0 || maximum < -1))) { declared.push(refuse('its selection rules are not understood')); continue; }
      declared.push({ searchId, parameter: { name, kind: known.kind, given: '--date' } });
      continue;
    }
    // "All" is only honest when the report puts no limit on how many may be chosen.
    if ('paramSelectionType' in entry && type !== 2) { declared.push(refuse('the report takes one choice only, and choosing a specific one is not supported yet')); continue; }
    if ('maximumSelection' in entry && maximum !== -1) { declared.push(refuse('the report limits how many may be chosen, and choosing specific ones is not supported yet')); continue; }
    if (required !== undefined && required !== '0') { declared.push(refuse('the report requires a specific choice, which is not supported yet')); continue; }
    declared.push({ searchId, parameter: { name, kind: known.kind, given: 'all' } });
  }
  for (const entry of declared) if (entry.parameter.given === 'unsupported') reasons.push(`${entry.parameter.name}: ${entry.parameter.reason}`);
  const title = (text(report.reportTitle) ?? `Report ${id}`).trim();
  return { summary: { id, title, parameters: declared.map(entry => entry.parameter), components, runnable: reasons.length === 0, ...(reasons.length ? { reasons } : {}) }, declared };
}

/** What a report contains and takes, in the caller's terms. */
export function describeReport(definition: unknown, id: number): ReportSummary { return parse(definition, id).summary; }

/** A real calendar date written yyyy-MM-dd. */
export function businessDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : undefined;
  if (!match || !date || date.toISOString().slice(0, 10) !== value) throw new CliError(Exit.usage, '--date must be a real date written yyyy-MM-dd');
  return value;
}

export interface RunPlan {
  title: string;
  /** The request body, the same for every component. */
  body: string;
  components: { id: number; title: string }[];
  /** The parameters as asked for, for the page header: name and value. */
  shown: { name: string; value: string }[];
}
/** The request for one run, or a refusal that says what the report needs that is not supported. */
export function planRun(definition: unknown, id: number, date: string | undefined, showDate: (iso: string) => string = iso => iso): RunPlan {
  const { summary, declared } = parse(definition, id);
  const hint = `Run ra reports show ${id} to see what this report takes.`;
  if (!summary.runnable) throw new CliError(Exit.usage, `Report ${id} (${summary.title}) cannot be run by this CLI yet: ${summary.reasons!.join('; ')}`, hint);
  const takesDate = declared.some(entry => entry.searchId === '1');
  if (takesDate && date === undefined) throw new CliError(Exit.usage, `Report ${id} (${summary.title}) needs --date <yyyy-MM-dd>`, hint);
  if (!takesDate && date !== undefined) throw new CliError(Exit.usage, `Report ${id} (${summary.title}) takes no business date; leave out --date`, hint);
  const native: Json = {}, shown: RunPlan['shown'] = [];
  for (const { searchId, parameter } of declared) {
    const known = KINDS[searchId]!;
    if (searchId === '1') {
      const [year, month, day] = date!.split('-');
      // The explicit-calendar choice (value type 2). The display text is what the portal
      // would show; Oracle's own page writes it month/day/year.
      native[known.object] = { selectionLabels: ['Selection1'], selectionSystemTypes: ['Selection1'], selectionValueTypes: [2], selectionDisplay: [`${month}/${day}/${year}`], selectionValues: [[date]] };
      shown.push({ name: parameter.name, value: showDate(date!) });
    } else {
      native[known.object] = known.all!();
      shown.push({ name: parameter.name, value: 'All' });
    }
  }
  return { title: summary.title, body: JSON.stringify(native), components: summary.components, shown };
}

// ---- The catalogue ---------------------------------------------------------------------

export interface CatalogueItem { id: number; name: string; description: string; category: string }
/** Oracle's catalogue reduced to what is needed to pick a report, ordered by category, then name. */
export function summarizeCatalogue(catalogue: unknown): CatalogueItem[] {
  if (!isObject(catalogue) || !Array.isArray(catalogue.items)) throw new CliError(Exit.api, 'Oracle\'s report catalogue is not in a form this CLI understands', 'No report list can be shown.');
  const items: CatalogueItem[] = [];
  for (const entry of catalogue.items) {
    const id = isObject(entry) ? Number(text(entry.reportId)) : NaN;
    if (!isObject(entry) || !Number.isSafeInteger(id) || id <= 0) continue;
    items.push({ id, name: (text(entry.reportShortName) ?? '').trim(), description: (text(entry.description) ?? '').trim(), category: (text(entry.category) ?? '').trim() });
  }
  return items.sort((a, b) => a.category.localeCompare(b.category, 'en') || a.name.localeCompare(b.name, 'en') || a.id - b.id);
}
export function findReports(items: CatalogueItem[], wanted: string): CatalogueItem[] {
  const needle = wanted.toLowerCase();
  return items.filter(item => item.name.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle) || item.category.toLowerCase().includes(needle));
}
