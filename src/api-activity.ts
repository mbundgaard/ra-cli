import { Command } from 'commander';
import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { StateStore, type State } from './state.js';
import { apiRequest, openSession, pinCompany, readJson, type Options, type Session } from './execute.js';
import { readOptions } from './reports.js';
import { CliError, Exit, localResult, tableResult } from './output.js';

// API activity: Oracle's log of the calls made to the customer's Simphony APIs, and the
// request and response Oracle stored for each call. Read only: this module sends GET
// requests under enterprise/v1/apiactivity and nothing else. The portal's page can also
// save a column preference (POST .../columns) and has a debug route; neither is built.
// Every form of request here was first sent to Oracle and judged by the answer; the
// evidence is in docs/API-ACTIVITY-NOTES.md.

export const DEFAULT_LIMIT = 50; // the portal's own page size
export const MAX_LIMIT = 500;    // the largest page Oracle was seen to honour
const DAY = 86_400_000;

function root(state: State): string {
  if (!state.auth.orgName || !/^[A-Za-z0-9_-]+$/.test(state.auth.orgName)) throw new CliError(Exit.usage, 'Enterprise shortname must contain only letters, numbers, underscores or hyphens');
  return `/${state.auth.orgName}/enterprise/v1/apiactivity`;
}
function unexpected(what: string): CliError {
  return new CliError(Exit.api, `Oracle's answer for ${what} has an unexpected shape; contents withheld`);
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

// --- The APIs Oracle keeps a log for (the portal calls them API accounts) ---------------
export interface Api { apiAccountId: string; apiAccountName?: string; apiAccountDescription?: string; isDebugEnabled?: boolean }
export function parseApis(answer: unknown): Api[] {
  if (!Array.isArray(answer)) throw unexpected('the list of APIs');
  return answer.map(entry => {
    if (!record(entry) || typeof entry.apiAccountId !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(entry.apiAccountId)) throw unexpected('the list of APIs');
    return { apiAccountId: entry.apiAccountId,
      ...(typeof entry.apiAccountName === 'string' ? { apiAccountName: entry.apiAccountName } : {}),
      ...(typeof entry.apiAccountDescription === 'string' ? { apiAccountDescription: entry.apiAccountDescription } : {}),
      ...(typeof entry.isDebugEnabled === 'boolean' ? { isDebugEnabled: entry.isDebugEnabled } : {}) };
  });
}
function apiName(value: string | undefined): string {
  if (value === undefined) throw new CliError(Exit.usage, '--api is required: the API whose log to read', 'ra api-activity apis lists the values Oracle offers.');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(value)) throw new CliError(Exit.usage, '--api takes one of the values listed by ra api-activity apis');
  return value;
}

// --- The time window -------------------------------------------------------------------
// Oracle reads startDate and endDate as UTC, to the second, and logs in UTC. startDate is
// included. endDate is an instant: a call logged any fraction of a second after it is not
// in the result, and a fraction in endDate made Oracle answer nothing. So whole days end
// at the following midnight, not at 23:59:59 as the portal's page sends.
const two = (value: number): string => String(value).padStart(2, '0');
const stamp = (ms: number): string => { const d = new Date(ms); return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}T${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`; };
function day(value: string): number {
  const match = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value);
  const ms = match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : NaN;
  if (!match || Number(match[1]) < 2000 || stamp(ms).slice(0, 10) !== value) throw new CliError(Exit.usage, `${JSON.stringify(value)} is not a date; write yyyy-MM-dd`);
  return ms;
}
// A date and time in UTC: yyyy-MM-ddTHH:mm or yyyy-MM-ddTHH:mm:ss. A space may stand for the T, and a final Z is allowed.
function instant(value: string, option: string, seconds: 'optional' | 'required'): number {
  const match = /^(\d{4}-\d\d-\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?Z?$/.exec(value.trim());
  const wanted = seconds === 'required' ? 'yyyy-MM-ddTHH:mm:ss' : 'yyyy-MM-ddTHH:mm or yyyy-MM-ddTHH:mm:ss';
  if (!match || (seconds === 'required' && match[4] === undefined) || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4] ?? 0) > 59)
    throw new CliError(Exit.usage, `${option} takes a date and time in UTC, written ${wanted}`);
  return day(match[1]!) + Number(match[2]) * 3_600_000 + Number(match[3]) * 60_000 + Number(match[4] ?? 0) * 1000;
}
export interface Window { from: string; to: string }
export function parseWindow(input: { date?: string; from?: string; to?: string }): Window {
  const timed = input.from !== undefined || input.to !== undefined;
  if (input.date !== undefined && timed) throw new CliError(Exit.usage, 'Give the window either as --date or as --from and --to, not both');
  if (input.date !== undefined) {
    const [first, last, extra] = input.date.trim().split('..');
    if (first === undefined || extra !== undefined) throw new CliError(Exit.usage, `${JSON.stringify(input.date)} is not a date or a range; write yyyy-MM-dd or yyyy-MM-dd..yyyy-MM-dd`);
    const start = day(first.trim()), end = last === undefined ? start : day(last.trim());
    if (end < start) throw new CliError(Exit.usage, `The range ${input.date.trim()} ends before it starts`);
    return { from: stamp(start), to: stamp(end + DAY) };
  }
  if (input.from === undefined || input.to === undefined) throw new CliError(Exit.usage, 'A window is required: --date <yyyy-MM-dd | from..to> for whole days, or --from and --to for a date and time. No date is assumed.', 'All times are UTC.');
  const start = instant(input.from, '--from', 'optional'), end = instant(input.to, '--to', 'optional');
  if (end <= start) throw new CliError(Exit.usage, 'The window must end after it starts', 'Oracle answers a window of no length with nothing.');
  return { from: stamp(start), to: stamp(end) };
}

// --- Filters ---------------------------------------------------------------------------
// The four the portal's page sends as column filters, under Oracle's parameter names.
export interface Filters { httpMethod?: string; statusCode?: string; locationName?: string; requestDateTime?: string }
export function parseFilters(input: { method?: string; status?: string; location?: string; at?: string }): Filters {
  const filters: Filters = {};
  if (input.method !== undefined) {
    if (!/^[A-Za-z]{3,10}$/.test(input.method)) throw new CliError(Exit.usage, '--method takes one HTTP method, such as GET or POST');
    filters.httpMethod = input.method.toUpperCase();
  }
  if (input.status !== undefined) {
    if (!/^[1-5]\d\d$/.test(input.status)) throw new CliError(Exit.usage, '--status takes one HTTP status code, such as 200 or 400');
    filters.statusCode = input.status;
  }
  if (input.location !== undefined) {
    // Oracle ignores an empty value and answers every call, so it is refused here.
    if (!input.location.trim() || input.location.length > 100 || /[\u0000-\u001f\u007f]/.test(input.location)) throw new CliError(Exit.usage, '--location takes the text to look for in the location, at most 100 characters');
    filters.locationName = input.location;
  }
  if (input.at !== undefined) {
    const at = stamp(instant(input.at, '--at', 'required'));
    filters.requestDateTime = `${at.slice(5, 7)}/${at.slice(8, 10)}/${at.slice(0, 4)} ${at.slice(11)}`; // the form the portal's page sends
  }
  return filters;
}
function whole(value: string | undefined, option: string, fallback: number, low: number, high: number): number {
  if (value === undefined) return fallback;
  if (!/^\d{1,9}$/.test(value) || Number(value) < low || Number(value) > high) throw new CliError(Exit.usage, `${option} takes a whole number from ${low} to ${high}`);
  return Number(value);
}
export function listQuery(window: Window, filters: Filters, limit: number, offset: number): string {
  return new URLSearchParams({ startDate: window.from, endDate: window.to, ...filters, limit: String(limit), offset: String(offset) }).toString();
}

// --- The list --------------------------------------------------------------------------
// One logged call, under Oracle's names. Only these fields are passed on: a row holds no
// payload today, and nothing unknown is printed should Oracle ever add one. Oracle's
// per-row totalRecords repeats the total of the list and is left out.
const CALL_FIELDS = ['requestId', 'requestDateTime', 'requestName', 'httpMethod', 'statusCode', 'errorMessage', 'executionTime', 'locationName', 'userName', 'sourceIP', 'url', 'queryParameters'] as const;
export interface Page { calls: Record<string, string | number>[]; totalRecords: number; hasMore: boolean }
export function readPage(answer: unknown): Page {
  if (!record(answer) || !Array.isArray(answer.items) || typeof answer.totalRecords !== 'number' || typeof answer.hasMore !== 'boolean') throw unexpected('the list of calls');
  const calls = answer.items.map(item => {
    if (!record(item) || typeof item.requestId !== 'string' || !item.requestId) throw unexpected('the list of calls');
    const call: Record<string, string | number> = {};
    for (const field of CALL_FIELDS) { const value = item[field]; if (typeof value === 'string' || typeof value === 'number') call[field] = value; }
    return call;
  });
  return { calls, totalRecords: answer.totalRecords, hasMore: answer.hasMore };
}

// --- A stored payload ------------------------------------------------------------------
export type PayloadKind = 'request' | 'response';
export interface Stored { text: string; flagged: boolean }
export function readStored(answer: unknown): Stored {
  if (!record(answer) || typeof answer.moreThanNRecords !== 'boolean' || !(typeof answer.jsonPayload === 'string' || answer.jsonPayload === null || answer.jsonPayload === undefined)) throw unexpected('the stored payload');
  return { text: answer.jsonPayload ?? '', flagged: answer.moreThanNRecords };
}
// What Oracle answers in place of a payload when it has none stored: for a call that had
// no body (the request of a GET), and for a request ID it does not know. Oracle's wording.
export const NOTHING_STORED = 'There is no information to display';
const isJson = (text: string): boolean => { try { JSON.parse(text); return true; } catch { return false; } };
// The envelope of every other command, with the payload placed in it as Oracle stored it:
// JSON goes in character for character, so long numbers and the order of fields survive;
// anything else goes in as a string.
export function payloadEnvelope(command: string, data: Record<string, unknown>, text: string, json: boolean): string {
  const head = JSON.stringify({ ok: true, command, data }, null, 2), tail = '\n  }\n}';
  return `${head.slice(0, head.length - tail.length)},\n    "payload": ${json ? text.trim() : JSON.stringify(text)}${tail}\n`;
}
function requestId(value: string): string {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(value)) throw new CliError(Exit.usage, 'The request ID is the requestId of a call, as printed by ra api-activity list');
  return value;
}

const HELP = `
Oracle keeps a log of the calls made to the customer's Simphony APIs: for each call the
time, the operation, the HTTP method and status, how long it took, the location, the
account and the address, and the request and response that were sent. The portal shows
it under Administration, API Activity. Use it to find out what an integration sent and
what it got back. Everything here only reads.

  1. ra api-activity apis                                   the APIs Oracle keeps a log for; --api takes an apiAccountId
  2. ra api-activity list --api <api> --from <t> --to <t>   the calls in a window, newest first
     ra api-activity list --api <api> --date <day>          or for whole days
  3. ra api-activity response <requestId> --api <api>       what one call got back
     ra api-activity request <requestId> --api <api>        what it sent

All times are UTC, in what you give and in what is printed. Oracle keeps seven days:
today and the six days before it. A busy API can log thousands of calls a minute, so
ask for minutes with --from and --to rather than for a day.
A payload can hold tokens, card data and guest data: save it with --out rather than
printing it, and never send a logged call again.
`;

export function registerApiActivity(root_: Command, store: StateStore, setExit: (code: number) => void): void {
  const noun = root_.command('api-activity').description('The log of calls to the customer\'s Simphony APIs, with each call\'s stored request and response');
  noun.addHelpText('after', HELP);
  const entry = (opts: Options) => (state: State) => apiRequest(state, root(state), undefined, opts.timeout);

  // Oracle's list of APIs, read live. Undefined when Oracle did not deliver it (the exit code is then set).
  const readApis = async (session: Session, operation: string, opts: Options): Promise<Api[] | undefined> => {
    const read = await readJson(session.authorize(entry(opts)(session.state)), operation, opts.quiet);
    if (read.value === undefined) { process.stderr.write(`[ra ${operation}] Oracle did not deliver its list of APIs; its answer is printed unchanged. Nothing else was sent.\n`); setExit(read.exit); return undefined; }
    return parseApis(read.value);
  };
  // The shared start of list, request and response: pin the company, answer a dry run
  // offline, then check --api against Oracle's own list. Undefined when the command is over.
  const begin = async (operation: string, given: string, opts: Options, planned: (state: State, api: string) => Record<string, string>[]): Promise<{ key: string; session: Session; api: string } | undefined> => {
    let requests: Record<string, string>[] = [];
    const { key, preview } = await pinCompany(store, state => { requests = planned(state, given); return entry(opts)(state); });
    if (opts.dryRun) {
      localResult(operation, { dryRun: true, company: key, networkSent: false, requests: [{ method: 'GET', url: preview.url, note: 'Oracle\'s list of APIs' }, ...requests],
        note: '--api is checked against Oracle\'s list of APIs on a real run. Nothing was sent now.' });
      setExit(Exit.ok); return undefined;
    }
    const session = await openSession(store, key, opts);
    const apis = await readApis(session, `${operation} apis`, opts);
    if (!apis) return undefined;
    const found = apis.find(api => api.apiAccountId.toLowerCase() === given.toLowerCase());
    if (!found) throw new CliError(Exit.usage, `Oracle keeps no API log named ${JSON.stringify(given)} for this company; nothing was read`, `--api takes one of: ${apis.map(api => api.apiAccountId).join(', ') || '(Oracle lists none)'}.`);
    return { key, session, api: found.apiAccountId };
  };
  const url = (state: State, pathname: string, opts: Options): string => apiRequest(state, `${root(state)}/${pathname}`, undefined, opts.timeout).url;

  readOptions(noun.command('apis').description('[read-only][network] List the APIs Oracle keeps a log for'))
    .addHelpText('after', `
One line per API, under Oracle's names. apiAccountId is the value --api takes. The list
is read from Oracle each time and can differ between companies. What isDebugEnabled
stands for has not been established.
`)
    .action(async (opts: Options) => {
      const { key, preview } = await pinCompany(store, entry(opts));
      if (opts.dryRun) { localResult('api-activity apis', { dryRun: true, company: key, method: preview.method, url: preview.url, bodyBytes: 0, networkSent: false }); setExit(Exit.ok); return; }
      const apis = await readApis(await openSession(store, key, opts), 'api-activity apis', opts);
      if (!apis) return;
      tableResult('api-activity apis', { company: key, count: apis.length, apis });
      setExit(Exit.ok);
    });

  readOptions(noun.command('list').description('[read-only][network] List the logged calls in a time window, newest first, one page at a time'))
    .option('--api <api>', 'Required. The API whose log to read: an apiAccountId from ra api-activity apis')
    .option('--date <days>', 'Whole days in UTC: yyyy-MM-dd, or yyyy-MM-dd..yyyy-MM-dd with both days included')
    .option('--from <time>', 'Start of the window in UTC: yyyy-MM-ddTHH:mm or yyyy-MM-ddTHH:mm:ss. Calls from this instant on')
    .option('--to <time>', 'End of the window in UTC, same form. Calls up to this instant; a call later in that second is left out')
    .option('--method <method>', 'Only calls with this HTTP method, such as GET or POST')
    .option('--status <code>', 'Only calls answered with this HTTP status code, such as 400')
    .option('--location <text>', 'Only calls whose location contains this text')
    .option('--at <time>', 'Only calls logged in this one second, in UTC: yyyy-MM-ddTHH:mm:ss')
    .option('--limit <n>', `Calls per page, 1 to ${MAX_LIMIT}`, String(DEFAULT_LIMIT))
    .option('--offset <n>', 'How many calls to skip: the nextOffset of the page before', '0')
    .addHelpText('after', `
Examples:
  ra api-activity list --api stsg2 --from 2026-01-31T12:00 --to 2026-01-31T12:05
  ra api-activity list --api stsg2 --from 2026-01-31T12:00 --to 2026-01-31T13:00 --status 400
  ra api-activity list --api biapi --date 2026-01-31 --method POST --location harbour
  ra api-activity list --api stsg2 --from 2026-01-31T12:00 --to 2026-01-31T12:05 --offset 50

The window is required, as --date or as --from with --to; no date is assumed. All times
are UTC. --date covers whole days, from 00:00:00 on the first day up to 00:00:00 on the
day after the last. Oracle keeps seven days: a window that starts before 00:00 UTC six
days before today is refused by Oracle with HTTP 400 (VALIDATION_ERRORS).

Filters, all of which must match:
  --method     the call's HTTP method
  --status     the call's HTTP status code
  --location   text contained anywhere in the call's location (locationName). For some
               APIs that is a location reference, for others a location name.
  --at         the one second in which the call was logged
No other field can be filtered on.

One page per command, newest call first. The output gives the window and filters as
sent, then:
  count          the calls on this page
  totalRecords   Oracle's count of the calls that match, at that moment
  hasMore        whether there are calls after this page
  nextOffset     the --offset that gives the next page, or null
  calls          one call per line: requestId, requestDateTime (UTC), requestName,
                 httpMethod, statusCode, errorMessage (failed calls), executionTime,
                 locationName, userName, sourceIP, url, queryParameters. A field Oracle
                 did not send for a call is absent.
requestId is what ra api-activity request and response take. New calls arrive all the
time: when the window reaches the present, totals grow and pages shift between commands.
A window with very many calls can take Oracle longer than --timeout: narrow the window.
`)
    .action(async (opts: Options & { api?: string; date?: string; from?: string; to?: string; method?: string; status?: string; location?: string; at?: string; limit?: string; offset?: string }) => {
      const given = apiName(opts.api), window = parseWindow(opts), filters = parseFilters(opts);
      const limit = whole(opts.limit, '--limit', DEFAULT_LIMIT, 1, MAX_LIMIT), offset = whole(opts.offset, '--offset', 0, 0, 100_000_000);
      const query = listQuery(window, filters, limit, offset);
      const started = await begin('api-activity list', given, opts, (state, api) => [{ method: 'GET', url: url(state, `${api}?${query}`, opts) }]);
      if (!started) return;
      const { key, session, api } = started;
      let read;
      try { read = await readJson(session.authorize(apiRequest(session.state, `${root(session.state)}/${api}?${query}`, undefined, opts.timeout)), 'api-activity list', opts.quiet); }
      catch (error) {
        if (error instanceof CliError && error.exitCode === Exit.network) throw new CliError(Exit.network, 'Oracle did not deliver the list of calls; no retry was made',
          'Check connectivity. A window with very many calls can take Oracle longer than --timeout: narrow it with --from and --to, or raise --timeout.');
        throw error;
      }
      if (read.value === undefined) {
        process.stderr.write('[ra api-activity list] Oracle did not deliver the list; its answer is printed unchanged. Oracle answers HTTP 400 (VALIDATION_ERRORS), without saying why, for a window that starts before 00:00 UTC six days before today.\n');
        setExit(read.exit); return;
      }
      const page = readPage(read.value), count = page.calls.length;
      tableResult('api-activity list', { company: key, api, window: { ...window, timeZone: 'UTC' }, ...(Object.keys(filters).length ? { filters } : {}),
        limit, offset, count, totalRecords: page.totalRecords, hasMore: page.hasMore, nextOffset: page.hasMore && count > 0 ? offset + count : null,
        // Oracle answers a page past the last call with a total of 0, whatever the window holds.
        ...(count === 0 && offset > 0 ? { note: 'No calls at this offset. Oracle reports totalRecords 0 for a page past the last call; that is not the number of calls in the window. Run it with --offset 0 for the total.' } : {}),
        calls: page.calls });
      setExit(Exit.ok);
    });

  const payload = (kind: PayloadKind): void => {
    const operation = `api-activity ${kind}`, what = kind === 'request' ? 'request a call sent' : 'response a call got back';
    readOptions(noun.command(`${kind} <requestId>`).description(`[read-only][network] Read the ${what}, as Oracle stored it`))
      .option('--api <api>', 'Required. The API the call was made to: the --api of the list the requestId came from')
      .option('--preview', 'Read only the preview the portal shows first, even when Oracle flags it as cut off')
      .option('--out <file>', 'Save the payload to this file, exactly as Oracle sent it, and print a receipt instead')
      .option('--force', 'Replace the file if it exists')
      .addHelpText('after', `
Examples:
  ra api-activity ${kind} <requestId> --api stsg2 --out ${kind}.json
  ra api-activity ${kind} <requestId> --api biapi --preview

The requestId comes from ra api-activity list, and --api must be the one that list was
run with. Reading a stored payload does not send the logged call again.

Oracle stores a payload in two forms. The preview is what the portal shows; Oracle cuts
a long one off and marks it (moreThanNRecords true). The download is what the portal's
Download button saves. This command reads the preview and, when Oracle marks it, reads
the download instead: that costs a second request. --preview stops at the preview.
The output says what was read:
  form               "preview" or "download"
  moreThanNRecords   Oracle's mark on the form that was read. It stays true on a download.
  truncated          true when what was read is a preview that Oracle cut off. Such a
                     payload is incomplete and is normally not valid JSON: do not treat
                     it as the whole payload.
  stored             false when Oracle has no payload and answers "${NOTHING_STORED}"
                     instead. It does so for a call that had no body, such as the request
                     of a GET, and also for a requestId it does not know: check the ID
                     and --api against ra api-activity list.
  json               whether the payload is valid JSON
  characters         its length
  payload            the payload: JSON as Oracle stored it, anything else as a string
With --out the payload is written to the file unchanged and the output is a receipt:
the file and its size in place of "payload". An existing file is not replaced unless
--force is given, and no file is written when nothing is stored. Nothing else is saved.

A payload can hold tokens, card data and guest data. Prefer --out, and read from the
file only what you need.
For a requestId it does not know, Oracle was also seen to answer HTTP 500
(UNEXPECTED_SERVER_ERROR) instead.
`)
      .action(async (value: string, opts: Options & { api?: string; preview?: boolean; out?: string; force?: boolean }) => {
        const given = apiName(opts.api), id = requestId(value);
        if (opts.force && opts.out === undefined) throw new CliError(Exit.usage, '--force goes with --out');
        const target = opts.out === undefined ? undefined : path.resolve(opts.out);
        // Checked before anything is read, so a read is never wasted on a file that cannot be written.
        if (target && !opts.force && await access(target).then(() => true, () => false)) throw new CliError(Exit.usage, `${target} exists; nothing was read`, 'Give another --out, or add --force to replace the file.');
        const route = (api: string, download: boolean): string => `${api}/${kind}/${encodeURIComponent(id)}?isDownload=${download}`;
        const started = await begin(operation, given, opts, (state, api) => [{ method: 'GET', url: url(state, route(api, false), opts), note: 'the preview' },
          ...(opts.preview ? [] : [{ method: 'GET', url: url(state, route(api, true), opts), note: 'the download, sent only when Oracle marks the preview as cut off' }])]);
        if (!started) return;
        const { key, session, api } = started;
        const fetch = async (download: boolean): Promise<Stored | undefined> => {
          let read;
          try { read = await readJson(session.authorize(apiRequest(session.state, `${root(session.state)}/${route(api, download)}`, undefined, opts.timeout)), `${operation} ${download ? 'download' : 'preview'}`, opts.quiet); }
          catch (error) {
            // The shared reader stops at 16 MiB and names an option this noun does not have.
            if (error instanceof CliError && error.exitCode === Exit.api && /16 MiB/.test(error.message)) throw new CliError(Exit.api, `Oracle's answer with the ${download ? 'download' : 'preview'} is larger than 16 MiB, more than this command reads; nothing was delivered${target ? ' and no file was written' : ''}`,
              download ? 'Add --preview to read the beginning of the payload.' : undefined);
            throw error;
          }
          if (read.value === undefined) {
            process.stderr.write(`[ra ${operation}] Oracle did not deliver the ${download ? 'download' : 'preview'}; its answer is printed unchanged${target ? ' and no file was written' : ''}. Oracle was seen to answer HTTP 500 (UNEXPECTED_SERVER_ERROR) for a requestId it does not know: check the ID and --api against ra api-activity list.\n`);
            setExit(read.exit); return undefined;
          }
          return readStored(read.value);
        };
        let stored = await fetch(false), form: 'preview' | 'download' = 'preview';
        if (!stored) return;
        if (stored.flagged && !opts.preview) { stored = await fetch(true); form = 'download'; if (!stored) return; }
        const truncated = form === 'preview' && stored.flagged, json = isJson(stored.text), nothing = stored.text.trim() === NOTHING_STORED;
        const data = { company: key, api, requestId: id, payloadOf: kind, form, moreThanNRecords: stored.flagged, truncated, stored: !nothing, json, characters: stored.text.length,
          ...(truncated ? { note: `Oracle cut this preview off: it is not the whole ${kind}. Run the command without --preview to read the download.` } : {}),
          ...(nothing ? { note: `Oracle has no ${kind} stored for this requestId${target ? '; no file was written' : ''}. It answers this for a call that had no body, and also for a requestId it does not know under --api ${api}.` } : {}) };
        if (!target || nothing) { await new Promise<void>((resolve, reject) => process.stdout.write(payloadEnvelope(operation, data, stored.text, json), error => error ? reject(error) : resolve())); setExit(Exit.ok); return; }
        const bytes = Buffer.from(stored.text, 'utf8');
        try { await writeFile(target, bytes, { flag: opts.force ? 'w' : 'wx' }); }
        catch { throw new CliError(Exit.state, `Cannot write ${target}; the payload was read but not saved`, 'Check the folder and give another --out.'); }
        localResult(operation, { ...data, file: target, bytes: bytes.length });
        setExit(Exit.ok);
      });
  };
  payload('request'); payload('response');
}
