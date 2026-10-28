import { StateStore, activeState, baseUrl, bearerToken, type State } from './state.js';
import { refreshCompanies } from './companies.js';
import { deliverResponse } from './responses.js';
import { CliError, Exit, localResult } from './output.js';
import type { HttpRequest } from './transport.js';

export interface Options { quiet?: boolean; timeout?: number; dryRun?: boolean }
export function apiRequest(state: State, pathname: string, body?: string, timeout = 30): HttpRequest {
  if (!state.auth.apiUrl) throw new CliError(Exit.notConfigured, 'Configure --api-url first');
  const base = baseUrl(state.auth.apiUrl);
  if (new URL(base).pathname !== '/') throw new CliError(Exit.usage, 'API URL must be an origin without a path');
  if (!pathname.startsWith('/') || pathname.startsWith('//')) throw new CliError(Exit.usage, 'Invalid API path');
  return { url: base + pathname, method: body === undefined ? 'GET' : 'POST', body,
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, timeoutMs: timeout * 1000 };
}
export async function executeRead(store: StateStore, operation: string,
  build: (state: State) => HttpRequest, options: Options): Promise<number> {
  const registry = await store.loadCompanies();
  const initial = activeState(registry), key = registry.activeCompany!;
  const preview = build(initial); // Validate input before maintenance/network.
  if (options.dryRun) {
    localResult(operation, { dryRun: true, company: key, method: preview.method, url: preview.url,
      bodyBytes: preview.body === undefined ? 0 : Buffer.byteLength(preview.body), networkSent: false });
    return Exit.ok;
  }
  await refreshCompanies(store, true, options.timeout ?? 30, options.quiet);
  const latest = (await store.loadCompanies()).companies[key];
  if (!latest) throw new CliError(Exit.notConfigured, 'Selected company was removed; no data request sent');
  const request = build(latest);
  request.headers = { ...request.headers, Authorization: `Bearer ${bearerToken(latest)}` };
  return deliverResponse(request, operation, store.directory, options.quiet);
}
