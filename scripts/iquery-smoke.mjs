#!/usr/bin/env node
// Developer-only cross-API probe. Not packaged and not an RaCli command.
import { Command, CommanderError } from 'commander';
import { StateStore } from '../dist/state.js';
import { apiRequest, executeRead } from '../dist/execute.js';
import { readParameters } from '../dist/reports.js';
import { reportError, CliError, Exit } from '../dist/output.js';

const root = new Command().description('Explicit iQuery smoke test using the active RA test session. Read-only; no automatic subject/location discovery.').exitOverride();
root.argument('<operation>', 'metadata, reports, or query').option('--file <file>', 'Exact query JSON for query operation')
  .option('--dry-run', 'No network or renewal').option('--quiet', 'Suppress diagnostics')
  .action(async (operation, opts) => {
    const paths = { metadata: '/metadata', reports: '/reports', query: '/reports/execute' };
    if (!Object.hasOwn(paths, operation)) throw new CliError(Exit.usage, 'Use metadata, reports, or query');
    if ((operation === 'query') !== Boolean(opts.file)) throw new CliError(Exit.usage, '--file is required only for query');
    const body = opts.file ? await readParameters(opts.file) : undefined;
    process.exitCode = await executeRead(new StateStore(), `iquery smoke ${operation}`,
      state => apiRequest(state, '/query-service/v1' + paths[operation], body, 120), { ...opts, timeout: 120 });
  });
try { await root.parseAsync(); }
catch (error) { process.exitCode = error instanceof CommanderError ? (error.exitCode ? 6 : 0) : reportError(error); }
