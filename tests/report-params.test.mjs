import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeReport, findReports, noInput, parseDateSelection, parseFilters, parseGroupPage, parseLocations, parseOrderChannels, parseRevenueCenters, planRun, summarizeCatalogue } from '../dist/report-params.js';
import { component, dates, definitionOf, filtersAnswer, groupAnswers, locationsAnswer, orderChannelsAnswer, parameter, revenueCentersAnswer, standard } from './report-fixtures.mjs';

// The lists as RaCli would have read them, and a record of which were asked for.
function source(overrides = {}) {
  const asked = [];
  const lists = { filters: parseFilters(filtersAnswer), locations: parseLocations(locationsAnswer), revenueCenters: parseRevenueCenters(revenueCentersAnswer), ...overrides };
  return { asked,
    filters: async () => { asked.push('filters'); return lists.filters; },
    locations: async () => { asked.push('locations'); return lists.locations; },
    revenueCenters: async within => { asked.push(`revenueCenters ${JSON.stringify(within)}`); return lists.revenueCenters; },
    orderChannels: async within => { asked.push(`orderChannels ${JSON.stringify(within)}`); return parseOrderChannels(orderChannelsAnswer); },
    group: async kind => { asked.push(kind); return parseGroupPage(groupAnswers[kind]).items; } };
}
const input = given => ({ ...noInput(), ...given });
const plan = async (definition, given, from = source()) => { const made = await planRun(definition, 7, input(given), from); return { ...made, body: JSON.parse(made.body), asked: from.asked }; };
const refused = async (definition, given, pattern, from = source()) => assert.rejects(() => planRun(definition, 7, input(given), from), error => error.exitCode === 6 && pattern.test(error.message), String(pattern));
const ALL = [['All']];

test('a report\'s parameters are described in terms of the options that supply them', () => {
  assert.deepEqual(describeReport(definitionOf(standard), 7), { id: 7, title: 'Synthetic Daily Report', runnable: true,
    parameters: [{ name: 'Business Dates', kind: 'businessDate', option: '--date', required: true }, { name: 'Locations', kind: 'locations', option: '--location', default: 'all' },
      { name: 'Revenue Centers', kind: 'revenueCenters', option: '--revenue-center', default: 'all' }, { name: 'Day Parts', kind: 'dayParts', option: '--day-part', default: 'all' }],
    components: [{ id: 901, title: 'Synthetic Totals', width: 4 }] });
  const shaped = describeReport(definitionOf([dates({ isCompareEnabled: '1', defaultParams: ['Yesterday', 'SameDayLastWeek'] }), parameter('2', 'Locations', { paramSelectionType: 1, isPreSelect: 'true' }),
    parameter('3', 'Revenue Centers', { maximumSelection: 5 }), parameter('4', 'Order Types'), parameter('5', 'Menu Items', { isCompareEnabled: '1', defaultParams: ['All', 'All'], isPreSelect: 'true' })]), 7).parameters;
  assert.deepEqual(shaped.map(({ name, kind, ...rest }) => rest), [{ option: '--date', required: true, selections: 2 }, { option: '--location', required: true, single: true },
    { option: '--revenue-center', required: true, maxChoices: 5 }, { option: '--order-type', default: 'all' }, { option: '--major-group, --family-group or --menu-item', required: true, selections: 2 }]);
  // Oracle states the longest range as the days after the first.
  assert.deepEqual(describeReport(definitionOf([dates({ maximumSelection: 7 })]), 7).parameters[0], { name: 'Business Dates', kind: 'businessDate', option: '--date', required: true, maxDays: 8 });
  assert.equal(describeReport(definitionOf([dates({ paramSelectionType: 1 })]), 7).parameters[0].single, true);
});

test('report-specific fields, parts that may not be viewed, and what cannot be run', () => {
  const custom = { searchId: '11', defaultParams: [], isRequired: '1', customizedParams: { label: 'Other Filters', postData: { groupby: 'date', count: '' }, rawData: [
    { groupLabel: 'Group', layoutInline: true, isPreSelect: 'false', maximumSelection: -1, formFields: [{ name: 'groupby', label: 'Group by', type: 'dropdown', value: 'date', isMultiSelect: false, options: [{ label: 'Date', value: 'date' }, { label: 'Synthetic Place', value: 'place' }] }] },
    { groupLabel: 'Count', layoutInline: false, isPreSelect: 'false', maximumSelection: -1, formFields: [{ name: 'count', label: 'Number of Items', type: 'input', value: '', options: [] }] },
    { groupLabel: 'Tender', layoutInline: true, isPreSelect: 'false', maximumSelection: -1, formFields: [{ name: 'tender', label: 'Tender', type: 'dropdown', value: '', options: [{ label: 'Synthetic Cash', value: '71' }, { label: 'Synthetic Card', value: '72' }] }] }] } };
  const described = describeReport(definitionOf([dates(), custom]), 7).parameters[1];
  assert.deepEqual(described, { name: 'Other Filters', kind: 'custom', option: '--set', required: true, fields: [
    { name: 'groupby', label: 'Group by', type: 'choice', default: 'date', choices: [{ value: 'date', label: 'Date' }, { value: 'place', label: 'Synthetic Place' }] },
    { name: 'count', label: 'Number of Items', type: 'text', required: true },
    { name: 'tender', label: 'Tender', type: 'choice', multiple: true, required: true, choices: [{ value: '71', label: 'Synthetic Cash' }, { value: '72', label: 'Synthetic Card' }] }] });
  // A group without fields declares nothing to set.
  assert.deepEqual(describeReport(definitionOf([{ searchId: '11', defaultParams: [], isRequired: '0', customizedParams: { label: 'Other Filters', postData: {}, rawData: [{ groupLabel: 'X', formFields: [] }] } }]), 7).parameters, [{ name: 'Other Filters', kind: 'custom' }]);

  const blocked = component(902, 'Synthetic Stock', 'oj-sm-12', { isBlocked: '1', blockedReason: 'Not allowed', invalidPermissions: ['Synthetic Inventory'] });
  const mixed = describeReport(definitionOf(standard, [component(901, 'Synthetic Totals', 'oj-sm-6 '), blocked], '7', [component(903, undefined, 'oj-sm-6')]), 7);
  assert.equal(mixed.runnable, true);
  assert.deepEqual(mixed.components, [{ id: 901, title: 'Synthetic Totals', width: 6 }, { id: 902, title: 'Synthetic Stock', width: 12, blocked: true }, { id: 903, title: '', width: 6 }]);
  const none = describeReport(definitionOf(standard, [blocked]), 7);
  assert.equal(none.runnable, false); assert.deepEqual(none.reasons, ['the signed-in account may not view this report (it lacks the permission Synthetic Inventory)']);
  assert.deepEqual(describeReport(definitionOf(standard, []), 7).reasons, ['the signed-in account may not view this report, or it has no parts']);

  for (const [params, reason] of [[[parameter('7', 'Pay Period')], /Pay Period: choosing a pay period is not supported yet/], [[parameter('12', 'Synthetic Unknown')], /not known to the CLI/],
    [[parameter('6', 'Day Parts', { isCompareEnabled: '1', defaultParams: ['All', 'All'] })], /comparing day parts is not supported/], [[dates({ isCompareEnabled: '1' })], /compares a number of selections/],
    [[parameter('2', 'Locations', { paramSelectionType: 3 })], /selection rules are not understood/], [[{ searchId: '11', defaultParams: [] }], /fields are not in a form/]]) {
    const summary = describeReport(definitionOf(params), 7);
    assert.equal(summary.runnable, false); assert.match(summary.reasons.join('; '), reason); assert.equal(summary.parameters[0].supported, false);
  }
  for (const broken of [{}, { report: { reportId: '8' } }, { report: { reportId: '7', reportComponents: [] } }, definitionOf(standard, [component(1, 'A', ''), component(1, 'B', '')]), definitionOf([parameter('2', 'A'), parameter('2', 'B')])])
    assert.throws(() => describeReport(broken, 7), error => error.exitCode === 11);
});

test('Oracle\'s lists of choices are read as IDs and names', () => {
  assert.deepEqual(parseFilters(filtersAnswer), { presets: [{ key: 'Yesterday', title: 'Yesterday', from: '2026-01-30' }, { key: 'LastMonth', title: 'Last Month', from: '2025-12-01', to: '2025-12-31' }],
    orderTypes: [{ id: '41', name: 'Synthetic Dine In', value: 41 }, { id: '42', name: 'Synthetic Take Out', value: 42 }],
    dayParts: [{ id: 'synthetic lunch', name: 'Synthetic Lunch', value: 'synthetic lunch', start: '11:00 AM', end: '2:59 PM', days: ['Monday', 'Tuesday'] }, { id: 'synthetic dinner æ', name: 'Synthetic Dinner Æ', value: 'synthetic dinner æ' }] });
  // The default hierarchy that is not of type 1; a location's ID is sent as a number.
  assert.deepEqual(parseLocations(locationsAnswer), { hierarchy: 6, items: [{ id: '11', name: 'Synthetic North', value: 11 }, { id: '12', name: 'Synthetic South', value: 12 }] });
  assert.deepEqual(parseRevenueCenters(revenueCentersAnswer), { hierarchy: '-1', items: [{ id: '21', name: 'Synthetic Bar', value: '21' }, { id: '22', name: 'Synthetic Æ Café', value: '22' }] });
  assert.deepEqual(parseGroupPage({ items: [{ id: '31', label: 'Synthetic Food' }], hasMore: true }), { items: [{ id: '31', name: 'Synthetic Food', value: '31' }], more: true });
  assert.deepEqual(parseLocations([]), { hierarchy: '', items: [] });
  for (const broken of [() => parseFilters('x'), () => parseLocations({}), () => parseRevenueCenters({}), () => parseGroupPage({ items: 'x' }), () => parseGroupPage({ items: [{ label: 'no id' }] })]) assert.throws(broken, error => error.exitCode === 11);
});

test('--date takes a date, a range, a list or a preset name, checked offline', () => {
  assert.deepEqual(parseDateSelection('2026-01-31'), { parts: [{ from: '2026-01-31' }] });
  assert.deepEqual(parseDateSelection(' 2026-01-01..2026-01-31 , 2026-02-02, 2026-02-03..2026-02-03'), { parts: [{ from: '2026-01-01', to: '2026-01-31' }, { from: '2026-02-02' }, { from: '2026-02-03' }] });
  assert.deepEqual(parseDateSelection('last-month'), { preset: 'last-month' });
  for (const bad of ['2026-02-30', '2026-1-1', '31/01/2026', '', '2026-01-31T00:00', '2026-01-31..2026-01-01', '2026-01-01..2026-01-02..2026-01-03', '2026-01-01,']) assert.throws(() => parseDateSelection(bad), error => error.exitCode === 6, bad);
});

test('the request for one date and everything else: only declared parameters, no list asked for', async () => {
  const all = definitionOf([...standard, parameter('4', 'Order Types'), parameter('5', 'Menu Items')]);
  const made = await plan(all, { dates: ['2026-01-31'] });
  assert.deepEqual(made.body, {
    businessDateSelection: { selectionLabels: ['2026-01-31'], selectionSystemTypes: ['Selection1'], selectionValueTypes: [2], selectionDisplay: ['01/31/2026'], selectionValues: [['2026-01-31']] },
    locationSelection: { locationHid: '', locationIdList: ALL },
    rvcSelection: { revCenterHid: '', revCenterIdList: ALL, revCenterSelectionName: ALL, revCenterSelectionText: ALL },
    dayPartSelection: { dayPartsIdList: ALL, dayPartsSelectionName: ALL, dayPartsSelectionText: ALL },
    orderTypeSelection: { orderTypeIdList: ALL, orderTypeSelectionName: ALL, orderTypeSelectionText: ALL },
    menuItemSelection: { hierarchyValue: '-1', menuItemIdList: ALL, menuItemSelectionName: ALL, menuItemSelectionText: ALL, menuitemFilterType: 'majorGroupID' } });
  assert.deepEqual(made.shown, [{ name: 'Business Dates', value: '2026-01-31' }, { name: 'Locations', value: 'All' }, { name: 'Revenue Centers', value: 'All' }, { name: 'Day Parts', value: 'All' }, { name: 'Order Types', value: 'All' }, { name: 'Menu Items', value: 'All' }]);
  assert.deepEqual(made.asked, []); assert.equal(made.tag, '2026-01-31'); assert.equal(made.title, 'Synthetic Daily Report');
  const undated = await plan(definitionOf([parameter('2', 'Locations')]), {});
  assert.deepEqual(undated.body, { locationSelection: { locationHid: '', locationIdList: ALL } }); assert.equal(undated.tag, '');
  assert.deepEqual((await plan(definitionOf(undefined), {})).body, {});
});

test('dates: ranges, lists and Oracle\'s presets', async () => {
  const definition = definitionOf([dates()]);
  const ranged = await plan(definition, { dates: ['2026-01-01..2026-01-31,2026-02-02'] });
  assert.deepEqual(ranged.body.businessDateSelection, { selectionLabels: ['2026-01-01 - 2026-01-31, 2026-02-02'], selectionSystemTypes: ['Selection1'], selectionValueTypes: [2],
    selectionDisplay: ['01/01/2026 - 01/31/2026,02/02/2026'], selectionValues: [['2026-01-01*2026-01-31', '2026-02-02']] });
  assert.equal(ranged.tag, '2026-01-01_2026-02-02');
  // A preset is sent by its name with value type 3; Oracle resolves it. The label shows what it covers.
  for (const name of ['LastMonth', 'last-month', 'Last Month']) {
    const preset = await plan(definition, { dates: [name] });
    assert.deepEqual(preset.body.businessDateSelection, { selectionLabels: ['2025-12-01 - 2025-12-31'], selectionSystemTypes: ['LastMonth'], selectionValueTypes: [3], selectionDisplay: ['12/01/2025 - 12/31/2025'], selectionValues: [['2025-12-01*2025-12-31']] });
    assert.deepEqual(preset.shown, [{ name: 'Business Dates', value: 'Last Month (2025-12-01 - 2025-12-31)' }]); assert.deepEqual(preset.asked, ['filters']);
  }
  assert.equal((await planRun(definition, 7, input({ dates: ['2026-01-31'] }), source(), iso => `shown ${iso}`)).shown[0].value, 'shown 2026-01-31');
  await refused(definition, {}, /it needs --date/); await refused(definition, { dates: ['2026-01-01', '2026-01-02'] }, /give --date once/); await refused(definition, { dates: ['next-century'] }, /is not a date or one of Oracle's date presets/);
  await refused(definitionOf([parameter('2', 'Locations')]), { dates: ['2026-01-31'] }, /it does not take --date/);
  const single = definitionOf([dates({ paramSelectionType: 1 })]);
  assert.equal((await plan(single, { dates: ['Yesterday'] })).body.businessDateSelection.selectionSystemTypes[0], 'Yesterday');
  await refused(single, { dates: ['2026-01-01..2026-01-02'] }, /takes one date, not a range or a list/); await refused(single, { dates: ['LastMonth'] }, /Last Month is 31 days/);
  const week = definitionOf([dates({ maximumSelection: 7 })]);
  assert.equal((await plan(week, { dates: ['2026-01-01..2026-01-08'] })).body.businessDateSelection.selectionValues[0][0], '2026-01-01*2026-01-08');
  await refused(week, { dates: ['2026-01-01..2026-01-09'] }, /at most 8 days; this one covers 9/);
});

test('specific locations, revenue centres and order types are checked against Oracle\'s lists', async () => {
  const definition = definitionOf([...standard, parameter('4', 'Order Types')]);
  const made = await plan(definition, { dates: ['2026-01-31'], locations: ['12, 11'], revenueCenters: ['22'], orderTypes: ['41,42'] });
  assert.deepEqual(made.body.locationSelection, { locationHid: 6, locationIdList: [[12, 11]] });
  assert.deepEqual(made.body.rvcSelection, { revCenterHid: '-1', revCenterIdList: [['22']], revCenterSelectionName: [['Synthetic Æ Café']], revCenterSelectionText: [['Synthetic Æ Café']] });
  assert.deepEqual(made.body.orderTypeSelection, { orderTypeIdList: [[41, 42]], orderTypeSelectionName: [['Synthetic Dine In', 'Synthetic Take Out']], orderTypeSelectionText: [['Synthetic Dine In', 'Synthetic Take Out']] });
  assert.deepEqual(made.shown.slice(1, 3), [{ name: 'Locations', value: 'Synthetic South, Synthetic North' }, { name: 'Revenue Centers', value: 'Synthetic Æ Café' }]);
  // Revenue centres are asked for within the chosen locations.
  assert.deepEqual(made.asked, ['locations', 'revenueCenters [12,11]', 'filters']);
  assert.deepEqual((await plan(definition, { dates: ['2026-01-31'], locations: ['all'] })).body.locationSelection, { locationHid: '', locationIdList: ALL });
  for (const [given, pattern] of [[{ locations: ['99'] }, /--location 99 is not one of the locations this report offers/], [{ revenueCenters: ['23'] }, /--revenue-center 23 is not one of the revenue centres/], [{ orderTypes: ['40'] }, /--order-type 40 is not one of the order types/],
    [{ locations: ['11', '12'] }, /give --location once/], [{ locations: ['11,11'] }, /names the same ID twice/], [{ locations: ['1 1'] }, /takes one or more IDs/], [{ majorGroups: ['31'] }, /it does not take --major-group/], [{ set: ['a=b'] }, /it does not take --set/]])
    await refused(definition, { dates: ['2026-01-31'], ...given }, pattern);
});

test('where the report demands a choice, one is required, or made when there is only one', async () => {
  const definition = definitionOf([parameter('2', 'Locations', { paramSelectionType: 1, isPreSelect: 'true' }), parameter('3', 'Revenue Centers', { maximumSelection: 2 })]);
  await refused(definition, {}, /it needs --location/);
  await refused(definition, { locations: ['all'] }, /--location must name a specific choice, not all/);
  await refused(definition, { locations: ['11,12'] }, /--location takes one ID/);
  await refused(definition, { locations: ['11'] }, /it needs --revenue-center/);
  await refused(definition, { locations: ['11'], revenueCenters: ['21,22,23'] }, /--revenue-center takes at most 2 IDs/);
  const one = source({ locations: { hierarchy: 6, items: [{ id: '11', name: 'Synthetic North', value: 11 }] }, revenueCenters: { hierarchy: '-1', items: [{ id: '21', name: 'Synthetic Bar', value: '21' }] } });
  const made = await plan(definition, {}, one);
  assert.deepEqual(made.body, { locationSelection: { locationHid: 6, locationIdList: [[11]] }, rvcSelection: { revCenterHid: '-1', revCenterIdList: [['21']], revCenterSelectionName: [['Synthetic Bar']], revCenterSelectionText: [['Synthetic Bar']] } });
  assert.deepEqual(made.asked, ['locations', 'revenueCenters [11]']);
});

test('menu items by major group, family group or item; a whole group is sent as *id', async () => {
  const definition = definitionOf([dates(), parameter('5', 'Menu Items')]), given = { dates: ['2026-01-31'] };
  assert.deepEqual((await plan(definition, { ...given, majorGroups: ['31,32'] })).body.menuItemSelection, { hierarchyValue: '-1', menuItemIdList: [['*31', '*32']], menuItemSelectionName: [['Synthetic Food', 'Synthetic Drinks']], menuItemSelectionText: [['Synthetic Food', 'Synthetic Drinks']], menuitemFilterType: 'majorGroupID' });
  assert.deepEqual((await plan(definition, { ...given, familyGroups: ['51'] })).body.menuItemSelection, { hierarchyValue: '-2', menuItemIdList: [['*51']], menuItemSelectionName: [['Synthetic Starters']], menuItemSelectionText: [['Synthetic Starters']], menuitemFilterType: 'familyGroupID' });
  const items = await plan(definition, { ...given, menuItems: ['62'] });
  assert.deepEqual(items.body.menuItemSelection, { hierarchyValue: '', menuItemIdList: [['62']], menuItemSelectionName: [['Synthetic Bread']], menuItemSelectionText: [['Synthetic Bread']], menuitemFilterType: '' });
  assert.deepEqual(items.asked, ['menuItems']); assert.deepEqual(items.shown[1], { name: 'Menu Items', value: 'Synthetic Bread' });
  await refused(definition, { ...given, majorGroups: ['31'], menuItems: ['61'] }, /give only one of --major-group, --family-group and --menu-item/);
  await refused(definition, { ...given, familyGroups: ['31'] }, /--family-group 31 is not one of the family groups/);
});

test('day parts are the customer\'s own and are chosen by name, sent in lower case', async () => {
  const definition = definitionOf(standard), given = { dates: ['2026-01-31'] };
  const made = await plan(definition, { ...given, dayParts: ['SYNTHETIC dinner æ, Synthetic Lunch'] });
  const sent = [['synthetic dinner æ', 'synthetic lunch']];
  assert.deepEqual(made.body.dayPartSelection, { dayPartsIdList: sent, dayPartsSelectionName: sent, dayPartsSelectionText: sent });
  assert.deepEqual(made.shown.at(-1), { name: 'Day Parts', value: 'Synthetic Dinner Æ, Synthetic Lunch' }); assert.deepEqual(made.asked, ['filters']);
  assert.deepEqual((await plan(definition, { ...given, dayParts: ['All'] })).body.dayPartSelection, { dayPartsIdList: ALL, dayPartsSelectionName: ALL, dayPartsSelectionText: ALL });
  // Oracle answers an unknown name with "no data", so it is refused here instead.
  await refused(definition, { ...given, dayParts: ['Synthetic Brunch'] }, /--day-part synthetic brunch is not one of the day parts this report offers/);
  await refused(definition, { ...given, dayParts: ['a,,b'] }, /--day-part takes one or more names/); await refused(definition, { ...given, dayParts: ['a', 'b'] }, /give --day-part once/);
  // Where the report demands a choice and the customer has one day part, it is chosen.
  const demanding = definitionOf([parameter('6', 'Day Parts', { isPreSelect: 'true' })]);
  await refused(demanding, {}, /it needs --day-part/);
  const one = source({ filters: { presets: [], orderTypes: [], dayParts: [{ id: 'synthetic all day', name: 'Synthetic All Day', value: 'synthetic all day' }] } });
  assert.deepEqual((await plan(demanding, {}, one)).body.dayPartSelection.dayPartsIdList, [['synthetic all day']]);
});

test('order channels are chosen by ID within the chosen locations, whatever order the report declares them in', async () => {
  // Order channels are declared before locations here; they are still listed within the chosen location.
  const definition = definitionOf([parameter('13', 'Order Channel'), dates(), parameter('2', 'Locations')]);
  const made = await plan(definition, { dates: ['2026-01-31'], locations: ['12'], orderChannels: ['82,81'] });
  assert.deepEqual(made.body.orderChannelSelection, { orderChannelIdList: [[82, 81]], orderChannelSelectionName: [['Synthetic App', 'Synthetic Counter']], orderChannelSelectionText: [['Synthetic App', 'Synthetic Counter']] });
  assert.deepEqual(made.asked, ['locations', 'orderChannels [12]']);
  // The page header keeps the report's own order.
  assert.deepEqual(made.shown, [{ name: 'Order Channel', value: 'Synthetic App, Synthetic Counter' }, { name: 'Business Dates', value: '2026-01-31' }, { name: 'Locations', value: 'Synthetic South' }]);
  assert.deepEqual((await plan(definition, { dates: ['2026-01-31'] })).body.orderChannelSelection, { orderChannelIdList: ALL, orderChannelSelectionName: ALL, orderChannelSelectionText: ALL });
  await refused(definition, { dates: ['2026-01-31'], orderChannels: ['83'] }, /--order-channel 83 is not one of the order channels this report offers/);
  assert.deepEqual(parseOrderChannels(orderChannelsAnswer), [{ id: '81', name: 'Synthetic Counter', value: 81 }, { id: '82', name: 'Synthetic App', value: 82 }]);
  assert.throws(() => parseOrderChannels({}), error => error.exitCode === 11);
});

test('comparisons take the option once per selection', async () => {
  const definition = definitionOf([dates({ isCompareEnabled: '1', defaultParams: ['Yesterday', 'SameDayLastWeek'] }), parameter('3', 'Revenue Centers', { isCompareEnabled: '1', defaultParams: ['All', 'All'] })]);
  const made = await plan(definition, { dates: ['2026-01-31', 'Yesterday'], revenueCenters: ['21', '22,21'] });
  assert.deepEqual(made.body.businessDateSelection, { selectionLabels: ['2026-01-31', '2026-01-30'], selectionSystemTypes: ['Selection1', 'Yesterday'], selectionValueTypes: [2, 3], selectionDisplay: ['01/31/2026', '01/30/2026'], selectionValues: [['2026-01-31'], ['2026-01-30']] });
  assert.deepEqual(made.body.rvcSelection.revCenterIdList, [['21'], ['22', '21']]); assert.deepEqual(made.body.rvcSelection.revCenterSelectionName, [['Synthetic Bar'], ['Synthetic Æ Café', 'Synthetic Bar']]);
  assert.deepEqual(made.shown, [{ name: 'Business Dates 1', value: '2026-01-31' }, { name: 'Business Dates 2', value: 'Yesterday (2026-01-30)' }, { name: 'Revenue Centers', value: 'Synthetic Bar | Synthetic Æ Café, Synthetic Bar' }]);
  assert.equal(made.tag, '2026-01-31-vs-2026-01-30');
  assert.deepEqual((await plan(definition, { dates: ['2026-01-31', '2026-01-30'] })).body.rvcSelection, { revCenterHid: '', revCenterIdList: [['All'], ['All']], revCenterSelectionName: [['All'], ['All']], revCenterSelectionText: [['All'], ['All']] });
  await refused(definition, { dates: ['2026-01-31'] }, /it compares 2 date selections: give --date 2 times/);
  await refused(definition, { dates: ['2026-01-31', '2026-01-30'], revenueCenters: ['21'] }, /it compares 2 selections: give --revenue-center 2 times/);
});

test('report-specific fields are sent as Oracle declares them, with what --set changes', async () => {
  const field = (name, type, value, options = [], more = {}) => ({ name, label: `Synthetic ${name}`, type, value, options, ...more });
  const custom = (isRequired, postData, fields) => ({ searchId: '11', defaultParams: [], isRequired, customizedParams: { label: 'Other Filters', postData, rawData: [{ groupLabel: 'G', isPreSelect: 'false', maximumSelection: -1, formFields: fields }] } });
  const options = [{ label: 'Synthetic Cash', value: '71' }, { label: 'Synthetic Card', value: '72' }];
  const definition = definitionOf([custom('0', { tender: '', groupby: 'date' }, [field('tender', 'dropdown', '', options), field('groupby', 'dropdown', 'date', [{ label: 'Date', value: 'date' }, { label: 'Place', value: 'place' }], { isMultiSelect: false })])]);
  assert.deepEqual((await plan(definition, {})).body, { customizedParamSelection: { tender: '', groupby: 'date' } });
  const made = await plan(definition, { set: ['tender=synthetic card, 71', 'groupby = place'] });
  // Several choices go in one string, separated by commas.
  assert.deepEqual(made.body, { customizedParamSelection: { tender: '72,71', groupby: 'place' } });
  assert.deepEqual(made.shown, [{ name: 'Synthetic tender', value: 'Synthetic Card, Synthetic Cash' }, { name: 'Synthetic groupby', value: 'Place' }]);
  await refused(definition, { set: ['tender=73'] }, /"73" is not one of the choices of tender/); await refused(definition, { set: ['groupby=date,place'] }, /--set groupby takes one choice/);
  await refused(definition, { set: ['other=1'] }, /--set takes name=value, where name is one of: tender, groupby/); await refused(definition, { set: ['tender'] }, /--set takes name=value/);
  const required = definitionOf([custom('1', { count: '' }, [field('count', 'input', '')])]);
  await refused(required, {}, /it needs --set count=<value> \(Synthetic count\)/);
  assert.deepEqual((await plan(required, { set: ['count=5'] })).body, { customizedParamSelection: { count: '5' } });
});

test('a report that cannot be run is refused with the reason, and blocked parts stay in the plan', async () => {
  await refused(definitionOf([parameter('7', 'Pay Period')]), {}, /cannot be run: Pay Period: choosing a pay period is not supported yet/);
  const blocked = component(902, 'Synthetic Stock', 'oj-sm-12', { isBlocked: '1' });
  assert.deepEqual((await plan(definitionOf([], [component(901, 'A', 'oj-sm-12'), blocked]), {})).components, [{ id: 901, title: 'A', width: 12 }, { id: 902, title: 'Synthetic Stock', width: 12, blocked: true }]);
});

test('the catalogue is reduced to what is needed to pick a report', () => {
  const catalogue = { items: [{ reportId: '7', reportShortName: 'Synthetic Daily Report', description: 'Synthetic totals', category: 'Summary', isBlocked: '0' },
    { reportId: '8', reportShortName: 'Synthetic Tender Report', description: 'Synthetic payments (Inclusive Tax)', category: 'Payments', isBlocked: '1' }, { reportId: 'x', reportShortName: 'Ignored', category: 'Summary' }] };
  const items = summarizeCatalogue(catalogue);
  assert.deepEqual(items, [{ id: 8, name: 'Synthetic Tender Report', description: 'Synthetic payments (Inclusive Tax)', category: 'Payments', allowed: false }, { id: 7, name: 'Synthetic Daily Report', description: 'Synthetic totals', category: 'Summary', allowed: true }]);
  assert.deepEqual(findReports(items, 'DAILY').map(item => item.id), [7]); assert.deepEqual(findReports(items, 'inclusive').map(item => item.id), [8]); assert.deepEqual(findReports(items, 'zzz'), []);
  assert.throws(() => summarizeCatalogue({ items: 'private' }), error => error.exitCode === 11);
});
