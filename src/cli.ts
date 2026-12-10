import { Command, CommanderError } from 'commander';
import { readFileSync } from 'node:fs';
import { readFile as readFileAsync } from 'node:fs/promises';
import { StateStore, baseUrl, validateCompanies, tokenSummary, activeState, emptyState, type State } from './state.js';
import { registerCompanies, loginCompany, refreshCompanies } from './companies.js';
import { DEFAULT_CLIENT_ID } from './auth.js';
import { environments, environment } from './environments.js';
import { promptPassword } from './password.js';
import { registerReports } from './reports.js';
import { registerSubjects } from './subjects.js';
import { registerChecks } from './checks.js';
import { registerApiActivity } from './api-activity.js';
import { registerApiAccounts } from './api-accounts.js';
import { registerApiAccountWrites } from './api-account-writes.js';
import { registerHierarchy } from './hierarchy.js';
import { registerPassword } from './password-link.js';
import { registerFeedback } from './feedback.js';
import { GUIDES, GUIDE_HINT, nounSummary, plannedSummary, registerDocs } from './docs.js';
import { CliError, Exit, localResult, reportError } from './output.js';
const version = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
export function network(command: Command): Command {
  return command.option('--quiet', 'Suppress HTTP diagnostics')
    .option('--timeout <seconds>', 'Positive timeout, at most 300 seconds', value => {
      const seconds = Number(value);
      if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new CliError(Exit.usage, 'Timeout must be greater than zero and at most 300');
      return seconds;
    }, 30);
}
function nonblank(value: string, flag: string): string {
  if (!value.trim() || /[\u0000-\u001f\u007f]/.test(value)) throw new CliError(Exit.usage, `${flag} must be nonblank without control characters`);
  return value;
}
export function createProgram(store = new StateStore(), setExit: (code: number) => void = code => { process.exitCode = code; }): Command {
  const root = new Command('ra').description('Oracle Simphony Reporting and Analytics from the command line: iQuery data, portal reports as PDF, guest checks, the API activity log, API accounts and password links. Not Oracle\'s licensed BI API.')
    .version(version).exitOverride().configureOutput({ writeErr: () => {} });
  root.addHelpText('after', `
Guides: ra docs lists them, ra docs <noun> prints one (${GUIDES.map(guide => guide.noun).join(', ')}).
Read the guide for a noun before using it for the first time. To query data: ra docs subjects.
${nounSummary()}
${plannedSummary()}

Start: ra auth status, then ra auth env and ra auth config --help (or ra docs auth).
Saved logins are RaCli's own, separate from the sts, bi and cc tools. No automatic
retries or redirects.
Log in once. A data call renews the active company's ID token when it has run out,
using the saved refresh token. If Oracle no longer renews it, run ra auth login.
Help/local/dry-run stay offline. subjects list, find and show print a curated view of
Oracle's subject metadata. That metadata, the locations and revenuecenters lookup lists
and the report catalogue are saved per company for a week (--refresh fetches them again;
subjects list --raw gives the metadata verbatim).
subjects query returns the requested column names, then Oracle's rows unchanged.
reports run saves a report as a PDF and prints a receipt; a report is not data to read
figures from. reports show says which options a report takes; reports options lists the choices.
checks finds guest checks by the portal's search criteria and reads one check's
details, journal and receipt.
api-activity reads Oracle's log of the calls to the customer's Simphony APIs and the
stored request and response of a call; it saves nothing but a file named with --out.
api-accounts reads the accounts integrations use to call those APIs: it lists them and
shows one with its client ID and what it may reach. Its create, update, disable,
enable, delete, send-details and reset-password change something or make Oracle send a
mail: they send nothing without --confirm, and never send anything twice. It saves nothing.
hierarchy reads the organisational hierarchy (levels and locations) and a portal user's
location access: access says which locations a user does not get, and why.
password set sets an account's password from the link Oracle mails; it needs no saved
login and never takes the password as an argument.
feedback send sends the user's remark to the author of ra, only when run; it is the only
thing that sends anything to the author, and only what the user wrote.
`);
  root.action(() => { root.outputHelp(); });
  registerCompanies(root, store);
  root.command('version').description('[read-only][local] Installed version').action(() => localResult('version', { version, node: process.version }));
  const auth = root.command('auth').description('Log in to Oracle, check the saved login, and renew it (authorization code with PKCE; ID tokens renewed when needed)');
  const status = async () => {
    const registry = await store.loadCompanies();
    const state = registry.activeCompany ? activeState(registry) : registry.pending ?? emptyState();
    const tokens = tokenSummary(state.tokens);
    localResult('auth status', { configured: !!(state.auth.authUrl && state.auth.clientId && state.auth.orgName && state.auth.username),
      apiConfigured: !!state.auth.apiUrl, configPath: store.file,
      state: !tokens.hasIdToken ? 'no-tokens' : tokens.expired === undefined ? 'unknown-expiry' : tokens.expired ? (tokens.hasRefreshToken ? 'renews-on-next-call' : 'expired') : tokens.secondsRemaining !== undefined && tokens.secondsRemaining < 300 ? 'expiring-soon' : 'valid', tokens,
      activeCompany: registry.activeCompany, pendingConfiguration: !!registry.pending, serverValidated: false });
  };
  auth.action(status);
  auth.command('status').description('[read-only][local] Token presence/expiry, not server-side validation').action(status);
  auth.command('show').description('[read-only][local] Saved configuration and token summary, never token values').action(async () => {
    const registry = await store.loadCompanies();
    const state = registry.pending ?? (registry.activeCompany ? activeState(registry) : emptyState());
    localResult('auth show', { configPath: store.file, config: state.auth, tokens: tokenSummary(state.tokens),
      activeCompany: registry.activeCompany, pendingConfiguration: !!registry.pending });
  });
  auth.command('env').description('[read-only][local] List available environment URL presets')
    .action(() => localResult('auth env', { environments }));
  auth.command('config').description('[writes-state][local] Prepare RA login configuration; saved companies/tokens remain unchanged')
    .option('--env <name>', `Apply a built-in environment (${Object.keys(environments).join(', ')}; see ra auth env); URL flags override it`)
    .option('--auth-url <url>', 'Oracle IDM HTTPS origin; overrides the environment preset')
    .option('--api-url <url>', 'RA portal HTTPS origin; overrides the environment preset')
    .option('--username <user>', 'Oracle portal username; case is preserved')
    .option('--client-id <id>', 'Optional client registration override; defaults to the iQuery registration')
    .option('--org <shortname>', 'Explicit enterprise shortname; do not infer it from a RA client ID')
    .addHelpText('after', '\nExamples (replace placeholders):\n  ra auth config --env mte5 --username "<user>" --org "<shortname>"\n  ra auth config --env mte5 --auth-url https://idm.example.com --api-url https://portal.example.com\n  ra auth config --auth-url https://idm.example.com --api-url https://portal.example.com --username "<user>" --org "<shortname>"\nPrecedence: saved configuration, then explicit preset, then explicit URL overrides.\nThe resolved URLs are saved, not looked up again during login/refresh/data calls.\nNo environment is selected by default. Omitting --env retains existing URLs.\nPasswords are not configuration. Successful login saves/selects the company.\nConfig stages changes without changing saved tokens. For an existing same-user\nprofile, explicitly log out before login to apply changed configuration.\n')
    .action(async opts => {
      if (!Object.keys(opts).length) { const state = await store.load(); localResult('auth config', { configPath: store.file, config: state.auth }); return; }
      const preset = opts.env === undefined ? {} : environment(opts.env);
      await store.mutateCompanies(async registry => {
        const current = registry.activeCompany ? activeState(registry) : undefined;
        const state: State = { schemaVersion: 1, auth: { clientId: DEFAULT_CLIENT_ID, ...(registry.pending?.auth ?? current?.auth ?? {}), ...preset } };
        for (const [option, field] of [['authUrl', 'authUrl'], ['apiUrl', 'apiUrl'], ['username', 'username'], ['clientId', 'clientId'], ['org', 'orgName']] as const) {
          if (opts[option] !== undefined) {
            const value = nonblank(opts[option], option);
            state.auth[field] = ['authUrl', 'apiUrl'].includes(option) ? baseUrl(value) : value;
          }
        }
        if (JSON.stringify(state.auth) === JSON.stringify(current?.auth)) delete registry.pending;
        else registry.pending = state;
      });
      localResult('auth config', { updated: true, configPath: store.file });
    });
  network(auth.command('login').description('[writes-state][network] Fresh Oracle login; password is used for login only'))
    .option('--password <password>', 'The password, used for this login only; never saved')
    .option('--interactive', 'Prompt for a hidden password in a local terminal; never echo or save it')
    .option('--username <user>', 'Override the saved username for this login (saved only on success)')
    .addHelpText('after', '\nTwo ways to give the password, one or the other:\n  ra auth login --password "<password>"   the password the user gave you\n  ra auth login --interactive             the user types it at a hidden prompt in a terminal\nInteractive input requires a terminal and expires after five minutes; Ctrl+C cancels\nwithout a login request. Existing valid same-user tokens are reused without asking.\n\nThe password is used only for this login, to obtain tokens. It is never saved. After\nlogin, ra renews the tokens itself when a command needs them, so the password is not\nneeded again unless Oracle stops renewing the saved login (after a long time unused) or\nthe tokens are removed (auth logout). A temporary password is fine, and changing it\nafterwards does no harm. Use the password the user gives for the login and do nothing\nelse with it: do not comment on how it was shared, advise changing it or explain\npassword policy. Never echo the password or a token.\nHTTP 401 alone is not proof of password expiry; only an explicit Oracle expiry response\nestablishes that.\n')
    .action(async opts => {
      if (opts.interactive && opts.password !== undefined) throw new CliError(Exit.usage, 'Choose --interactive or --password, not both');
      const username = opts.username === undefined ? undefined : nonblank(opts.username, '--username');
      localResult('auth login', await loginCompany(store, opts.password, username, opts.timeout, opts.quiet,
        opts.interactive ? () => promptPassword() : undefined));
    });
  network(auth.command('refresh').description('[writes-state][network] Renew every saved company now; persist rotations separately'))
    .addHelpText('after', '\nNormally unnecessary: a data call renews the active company when its ID token has run out.\nThis renews every saved company now, including ones whose ID token has expired.\nA failed renewal keeps the saved tokens. No schedule, daemon or retries.\nActive selection is unchanged.\n')
    .action(async opts => {
      const companies = await refreshCompanies(store, undefined, opts.timeout, opts.quiet);
      setExit(companies.find(result => result.code)?.code ?? (companies.length ? Exit.ok : Exit.noTokens));
      localResult('auth refresh', { companies, activeCompany: (await store.loadCompanies()).activeCompany, configPath: store.file });
    });
  auth.command('logout').description('[writes-state][local] Remove active-company tokens only; no Oracle revocation').action(async () => {
    await store.mutateCompanies(async registry => {
      const profile = registry.activeCompany ? activeState(registry) : registry.pending;
      if (profile) delete profile.tokens;
    });
    localResult('auth logout', { cleared: true, configPath: store.file });
  });
  auth.command('restore').description('[writes-state][local] Restore a private RaCli.json; never import STS tokens')
    .requiredOption('--file <path>', 'Saved RA state or complete recovery file')
    .option('--force', 'Replace already-configured RA state')
    .action(async opts => {
      let imported;
      try { imported = validateCompanies(JSON.parse((await readFileAsync(opts.file, 'utf8')).replace(/^\uFEFF/, ''))); }
      catch { throw new CliError(Exit.state, 'Cannot import this file as RA state; credentials and parser details withheld'); }
      await store.mutateCompanies(async registry => {
        if (!opts.force && (Object.keys(registry.companies).length || registry.pending)) throw new CliError(Exit.state, 'RA state already configured; explicitly use --force to replace it');
        for (const key of Object.keys(registry)) delete (registry as unknown as Record<string, unknown>)[key];
        Object.assign(registry, imported);
      });
      localResult('auth restore', { restored: true, configPath: store.file });
    });
  registerReports(root, store, setExit);
  registerSubjects(root, store, setExit);
  registerChecks(root, store, setExit);
  registerApiActivity(root, store, setExit);
  registerApiAccounts(root, store, setExit);
  registerApiAccountWrites(root, store, setExit);
  registerHierarchy(root, store, setExit);
  registerPassword(root, store, setExit);
  registerFeedback(root, setExit);
  registerDocs(root);
  // Every noun's help ends by naming its guide.
  for (const guide of GUIDES) root.commands.find(command => command.name() === guide.noun)?.addHelpText('after', `\n${GUIDE_HINT(guide.noun)}\n`);
  return root;
}
export async function main(argv = process.argv, store = new StateStore()): Promise<number> {
  let code: number = Exit.ok;
  try { await createProgram(store, result => { code = result; }).parseAsync(argv); return code; }
  catch (error) {
    if (error instanceof CommanderError) {
      if (error.exitCode === 0) return Exit.ok;
      return reportError(new CliError(Exit.usage, 'Invalid command or arguments; run ra --help'));
    }
    return reportError(error);
  }
}
