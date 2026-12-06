import { Writable } from 'node:stream';
import type { IncomingHttpHeaders } from 'node:http';
import { StateStore, activeState, baseUrl, bearerToken, type State } from './state.js';
import { refreshCompanies } from './companies.js';
import { deliverResponse, type ColumnFrame } from './responses.js';
import { CliError, Exit, localResult } from './output.js';
import { requestInto, httpExit, type HttpRequest } from './transport.js';

export interface Options { quiet?: boolean; timeout?: number; dryRun?: boolean }
export function apiRequest(state: State, pathname: string, body?: string, timeout = 30): HttpRequest {
  if (!state.auth.apiUrl) throw new CliError(Exit.notConfigured, 'Configure --api-url first');
  const base = baseUrl(state.auth.apiUrl);
  if (new URL(base).pathname !== '/') throw new CliError(Exit.usage, 'API URL must be an origin without a path');
  if (!pathname.startsWith('/') || pathname.startsWith('//')) throw new CliError(Exit.usage, 'Invalid API path');
  return { url: base + pathname, method: body === undefined ? 'GET' : 'POST', body,
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, timeoutMs: timeout * 1000 };
}

// Every data read follows the same order: validate the request and pin the active
// company (offline), then renew due profiles and attach the pinned company's bearer.
export interface Session { key: string; state: State; authorize(request: HttpRequest): HttpRequest }
export async function pinCompany(store: StateStore, build: (state: State) => HttpRequest): Promise<{ key: string; preview: HttpRequest }> {
  const registry = await store.loadCompanies();
  const initial = activeState(registry), key = registry.activeCompany!;
  return { key, preview: build(initial) }; // Validate input before maintenance/network.
}
export async function openSession(store: StateStore, key: string, options: Options): Promise<Session> {
  const renewals = await refreshCompanies(store, key, options.timeout ?? 30, options.quiet);
  const latest = (await store.loadCompanies()).companies[key];
  if (!latest) throw new CliError(Exit.notConfigured, 'Selected company was removed; no data request sent');
  let bearer: string;
  try { bearer = bearerToken(latest); }
  catch (error) {
    // Owner policy: nothing is renewed ahead of need. If the saved login can no longer
    // be renewed when it is needed, the answer is a new login.
    const failed = renewals.find(result => result.company === key && result.status === 'failed');
    if (!failed) throw error;
    if (failed.code === Exit.network) throw new CliError(Exit.network, 'Could not reach Oracle to renew the saved login; no data request sent', 'Check connectivity and try again. No retry was made.');
    throw new CliError(Exit.auth, 'Oracle did not renew the saved login; no data request sent', 'Run ra auth login.');
  }
  return { key, state: latest, authorize: request => ({ ...request, headers: { ...request.headers, Authorization: `Bearer ${bearer}` } }) };
}
// Returns undefined after a dry run, which stays offline.
async function prepare(store: StateStore, operation: string,
  build: (state: State) => HttpRequest, options: Options): Promise<{ key: string; request: HttpRequest } | undefined> {
  const { key, preview } = await pinCompany(store, build);
  if (options.dryRun) {
    localResult(operation, { dryRun: true, company: key, method: preview.method, url: preview.url,
      bodyBytes: preview.body === undefined ? 0 : Buffer.byteLength(preview.body), networkSent: false });
    return undefined;
  }
  const session = await openSession(store, key, options);
  return { key, request: session.authorize(build(session.state)) };
}
export async function executeRead(store: StateStore, operation: string,
  build: (state: State) => HttpRequest, options: Options, frame?: ColumnFrame): Promise<number> {
  const prepared = await prepare(store, operation, build, options);
  if (!prepared) return Exit.ok;
  return deliverResponse(prepared.request, operation, store.directory, options.quiet, frame);
}

export const JSON_MAX_BYTES = 16 * 1024 * 1024;
export interface JsonRead { exit: number; status?: number; value?: unknown; refusal?: Buffer; headers?: IncomingHttpHeaders }
export interface BodyRead { exit: number; status?: number; body?: Buffer; headers?: IncomingHttpHeaders; refusal?: Buffer }
// Reads an already authorized request into memory for a command that handles the
// response itself. A 2xx body is returned as `body`. Any other status is still written
// verbatim, like deliverResponse, and only the exit code and the status are returned. A
// command that reads several answers and can go on without one passes printRefusal
// false: the refused answer is then not written, so its own output stays one document.
export async function readBody(request: HttpRequest, operation: string, quiet = false, printRefusal = true): Promise<BodyRead> {
  const chunks: Buffer[] = [];
  let bytes = 0, tooLarge = false;
  const sink = new Writable({ write(chunk: Buffer, _encoding, done) {
    bytes += chunk.length;
    if (bytes > JSON_MAX_BYTES) { tooLarge = true; done(new Error('Response too large')); return; }
    chunks.push(Buffer.from(chunk)); done();
  } });
  let status: number, headers: IncomingHttpHeaders;
  try { ({ status, headers } = await requestInto(request, sink)); }
  catch (error) {
    if (error instanceof CliError) throw error;
    if (tooLarge) throw new CliError(Exit.api, `RA response for ${operation} exceeds 16 MiB; nothing was delivered`, 'Use the --raw option, where available, to save the complete response verbatim.');
    throw new CliError(Exit.network, 'RA read request failed; no retry was made', 'Check connectivity and TLS. No partial response was delivered.');
  }
  if (!quiet) process.stderr.write(`[ra ${operation}] HTTP ${status}\n`);
  const body = Buffer.concat(chunks);
  if (status < 200 || status >= 300) {
    if (printRefusal) await new Promise<void>((resolve, reject) => process.stdout.write(body, error => error ? reject(error) : resolve()));
    return { exit: httpExit(status), status, headers, refusal: body };
  }
  return { exit: Exit.ok, status, body, headers };
}
// As readBody, with a successful JSON body parsed and returned as `value`.
export async function readJson(request: HttpRequest, operation: string, quiet = false, printRefusal = true): Promise<JsonRead> {
  const { exit, status, body, refusal, headers } = await readBody(request, operation, quiet, printRefusal);
  if (body === undefined) return { exit, status, refusal, headers };
  try { return { exit: Exit.ok, status, value: JSON.parse(body.toString('utf8')) as unknown, headers }; }
  catch { throw new CliError(Exit.api, `Oracle returned a non-JSON body for ${operation}; contents withheld`, 'Use the --raw option, where available, to save the response verbatim.'); }
}
