// Shared inputs for the report tests. Everything here is invented: names, IDs and figures.
// No customer data belongs in tests.
export const parameter = (searchId, searchParamsName, extra = {}) => ({ searchId, searchParamsName, defaultParams: ['All'], isCompareEnabled: '0', paramSelectionType: 2, isPreSelect: 'false', ...extra });
export const component = (componentId, componentTitle, layout, extra = {}) => ({ componentId: String(componentId), componentTitle, componentReportPath: 'Synthetic', layout, isBlocked: '0', invalidPermissions: [], ...extra });
export const definitionOf = (searchParams, components = [component(901, 'Synthetic Totals', 'oj-sm-4')], reportId = '7', supplements = []) =>
  ({ report: { reportId, reportPath: 'Synthetic_RPT', reportTitle: 'Synthetic Daily Report', searchParams, reportComponents: [{ components, supplements }] } });
export const dates = (extra = {}) => parameter('1', 'Business Dates', { defaultParams: ['MostRecentOperations'], ...extra });
export const standard = [dates(), parameter('2', 'Locations'), parameter('3', 'Revenue Centers'), parameter('6', 'Day Parts')];

// Oracle's lists of choices, in the shapes its option calls return.
export const filtersAnswer = { businessDateFilter: {
  Yesterday: { start: '01/30/2026 00:00:00', title: 'Yesterday' },
  LastMonth: { start: '12/01/2025 00:00:00', end: '12/31/2025 00:00:00', title: 'Last Month' },
  Broken: { start: 'soon', title: 'Ignored' } },
  orderTypeFilter: [{ title: 'Synthetic Dine In', id: 41 }, { title: 'Synthetic Take Out', id: 42 }], locationFilter: [], rvcFilter: [],
  // The number Oracle lists with a day part changes from call to call; the name is what is sent.
  dayPartFilter: [{ label: 'Synthetic Lunch', value: 123456789, fixedStart: '11:00 AM', fixedEnd: '2:59 PM', applicableDays: ['Monday', 'Tuesday'] }, { label: 'Synthetic Dinner Æ', value: 987654321 }] };
export const locationsAnswer = [
  { reportingHierarchyId: 5, reportingHierarchyLabel: 'Synthetic Other', type: 1, rawData: [{ id: '99', locationName: 'Skipped' }] },
  { reportingHierarchyId: 6, reportingHierarchyLabel: 'Synthetic Org', reportingHierarchyIsDefault: true, rawData: [{ id: '11', locationName: 'Synthetic North' }, { id: '12', locationName: 'Synthetic South' }] }];
export const revenueCentersAnswer = [
  { revenueCenterHierarchyId: '-1', revenueCenterHierarchyLabel: 'All', rawData: [{ id: '21', revenueCenterName: 'Synthetic Bar' }, { id: '22', revenueCenterName: 'Synthetic Æ Café' }] },
  { revenueCenterHierarchyId: '0', revenueCenterHierarchyLabel: 'By Type', rawData: [{ selectedState: [] }] }];
// Oracle may list one order channel under two names.
export const orderChannelsAnswer = [{ label: 'Synthetic Counter', value: 81 }, { label: 'Synthetic App', value: 82 }, { label: 'Synthetic App Again', value: 82 }];
export const groupAnswers = {
  majorGroups: { items: [{ id: '31', label: 'Synthetic Food', menuItemCount: 2 }, { id: '32', label: 'Synthetic Drinks', menuItemCount: 1 }], hasMore: false },
  familyGroups: { items: [{ id: '51', label: 'Synthetic Starters' }], hasMore: false },
  menuItems: { items: [{ id: '61', label: 'Synthetic Soup', posRef: '1' }, { id: '62', label: 'Synthetic Bread', posRef: '2' }], hasMore: false } };

// Cells of one row: [value, dataType, extra formatting]. `classes` and `children` are optional.
const format = (dataType, alignment, more = {}) => ({ dataType, decimalPlaces: dataType === 'currency' ? -1 : 0, alignment, indentLevel: 0, suppressZeros: false, suppressFormatting: false, ...more });
export const row = (cells, classes, children) => ({ attr: { id: 0, ...Object.fromEntries(cells.map(([value], index) => [`col-${index}`, value])),
  formatting: Object.fromEntries(cells.map(([, type, more], index) => [`col-${index}`, format(type ?? 'text', type && type !== 'text' ? 'right' : 'left', more)])), ...(classes ? { classes } : {}) }, ...(children ? { children } : {}) });
export const answer = topics => ({ reportId: '7', reportName: 'Synthetic', searchParams: [{ paramName: 'Business Dates', paramValue: 'MostRecentOperations,' }], topicReport: topics });
export const topic = (type, typeProperty, data, extra = {}) => ({ name: 'frame', type, typeProperty, layout: 'oj-sm-12', data, ...extra });
export const NO_DATA = { reportMsg: 'No information is available for the selected range', code: 'QE020' };
