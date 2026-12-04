import { Command } from 'commander';
import { readFile } from 'node:fs/promises';
import { StateStore, type State } from './state.js';
import { apiRequest, executeRead, type Options } from './execute.js';
import { CliError, Exit } from './output.js';

function id(value: string): string {
  if (!/^[1-9]\d{0,14}$/.test(value)) throw new CliError(Exit.usage, 'Report and section IDs must be positive decimal integers');
  return value;
}
function prefix(state: State): string {
  if (!state.auth.orgName || !/^[A-Za-z0-9_-]+$/.test(state.auth.orgName)) throw new CliError(Exit.usage, 'Enterprise shortname must contain only letters, numbers, underscores or hyphens');
  return `/${state.auth.orgName}/reports/v1/reports`;
}
export function readOptions(command: Command): Command {
  return command.option('--dry-run', 'Validate and show method/URL without network or renewal')
    .option('--quiet', 'Suppress HTTP diagnostics')
    .option('--timeout <seconds>', 'Positive timeout, at most 300 seconds', value => {
      const seconds = Number(value);
      if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new CliError(Exit.usage, 'Invalid timeout');
      return seconds;
    }, 30);
}
export async function readParameters(file: string): Promise<string> {
  let body: string;
  try { body = await readFile(file, 'utf8'); }
  catch { throw new CliError(Exit.usage, 'Cannot read parameter file'); }
  if (Buffer.byteLength(body) > 1024 * 1024) throw new CliError(Exit.usage, 'Parameter file exceeds 1 MiB');
  try {
    const parsed: unknown = JSON.parse(body);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
  } catch { throw new CliError(Exit.usage, 'Expected a JSON parameter object; contents withheld'); }
  return body; // Validate without reserializing numeric values or unknown fields.
}
export function registerReports(root: Command, store: StateStore, setExit: (code: number) => void): void {
  const reports = root.command('reports').description('RA portal reports, not saved iQuery report IDs');
  reports.addHelpText('after', '\nExamples:\n  ra reports show 50\n  ra reports filters 50\n  ra reports run 50 --section 12209 --parameters ./parameters.json --dry-run\nOnly one section is run. Supply exact authorized date/location parameters; no All/today defaults.\nNo report listing endpoint is assumed. Data and errors remain verbatim.\n');
  readOptions(reports.command('show <id>').description('[read-only][network] Fetch a numeric report definition'))
    .action(async (value: string, opts: Options) => {
      const reportId = id(value);
      setExit(await executeRead(store, 'reports show', state => apiRequest(state, `${prefix(state)}/${reportId}`, undefined, opts.timeout), opts));
    });
  readOptions(reports.command('filters <id>').description('[read-only][network] Fetch report filter configuration'))
    .option('--context <context>', 'myreports or checksearch', 'myreports')
    .action(async (value: string, opts: Options & { context: string }) => {
      const reportId = id(value);
      if (!['myreports', 'checksearch'].includes(opts.context)) throw new CliError(Exit.usage, 'Context must be myreports or checksearch');
      setExit(await executeRead(store, 'reports filters', state => apiRequest(state, `${prefix(state)}/filters/${opts.context}/${reportId}`, undefined, opts.timeout), opts));
    });
  readOptions(reports.command('run <id>').description('[read-only][network] Generate exactly one RA report section with explicit parameters'))
    .requiredOption('--section <id>', 'Report section ID from the definition')
    .requiredOption('--parameters <file>', 'Exact JSON request object; forwarded unchanged')
    .action(async (value: string, opts: Options & { section: string; parameters: string }) => {
      const reportId = id(value), section = id(opts.section), body = await readParameters(opts.parameters);
      setExit(await executeRead(store, 'reports run', state => apiRequest(state, `${prefix(state)}/generate/${reportId}/${section}`, body, opts.timeout), opts));
    });
}
