import { Command } from 'commander';
import { readFile } from 'node:fs/promises';
import { StateStore, baseUrl } from './state.js';
import { environments } from './environments.js';
import { readOptions } from './reports.js';
import { promptHidden, type PromptText } from './password.js';
import { request, httpExit, type HttpRequest, type HttpResponse } from './transport.js';
import { CliError, Exit, localResult } from './output.js';

// The noun `password`: set an account's password from the link Oracle mails, by calling
// Oracle's login service as its own page does. It is the one command that needs no saved
// login: the link is the authority. Two requests exist here and nothing else, both on
// the login host: usertokenvalidator (whose link is it) and resetPwd (set the password).
// Asking for a link (forgotPassword) is deliberately not here; it is api-accounts reset-password.
//
// Three things are secret and are never printed, logged or saved, whatever happens: the
// link, its token and the password. So no error here carries a URL or a body, a dry run
// shows the addresses with the token replaced, and an answer from Oracle is passed on
// only after it was checked to hold neither the token nor the password.
// The evidence for every form of request is in docs/PASSWORD-NOTES.md.

const PROVIDER = '/oidc-provider/v1/user';
const HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const usage = (message: string, hint?: string): CliError => new CliError(Exit.usage, message, hint);

// An answer from Oracle that the command stops at. `answer` is Oracle's body, to be
// printed unchanged; it is absent when Oracle sent none or when it had to be withheld.
export class Refused extends CliError {
  constructor(exitCode: number, message: string, hint?: string, readonly answer?: Buffer) { super(exitCode, message, hint); }
}

// --- The link --------------------------------------------------------------------------
export type LinkKind = 'set' | 'reset';
export interface Link { origin: string; host: string; kind: LinkKind; token: string; tenantId: string }
// The token is base64 of "{uuid}.{letters and digits}", and the uuid is the tenant that
// Oracle's page sends as the header tenantId on resetPwd (passset.js; the browser's three
// resetPwd requests carried it). Without it Oracle answered 400 BAD_REQUEST. The decoded
// token is never shown; only whether it has that form.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function tenantOf(token: string): string | undefined {
  // parseLink has already limited the token to the base64 (and base64url) alphabet.
  const bytes = Buffer.from(token, 'base64');
  const text = bytes.toString('latin1'), dot = text.indexOf('.');
  if (dot < 0 || !UUID.test(text.slice(0, dot)) || !/^[A-Za-z0-9]{1,64}$/.test(text.slice(dot + 1))) return undefined;
  return text.slice(0, dot);
}
const ROOTS: Record<string, LinkKind> = { setpwd: 'set', resetpwd: 'reset' };
const LINK_FORM = 'https://<login host>/oidc-ui/?root=setpwd&token=<token>, or the same with root=resetpwd';
function badLink(reason: string, hint = `A link from Oracle's mail reads ${LINK_FORM}.`): CliError {
  return usage(`This is not a link ra can use: ${reason}. Nothing was sent`, hint);
}
// Refuses anything but the two forms Oracle's mails were seen to carry. No message names
// any part of what was given: a link is a secret even when it is malformed.
export function parseLink(text: string): Link {
  let url: URL;
  try { url = new URL(text.trim()); } catch { throw badLink('it is not an address'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) throw badLink('it does not start with https://');
  if (url.username || url.password) throw badLink('it holds a user name or a password in front of the host');
  if (url.hash || text.includes('#')) throw badLink('it holds a fragment (#)');
  if (url.pathname !== '/oidc-ui/') throw badLink('its path is not /oidc-ui/');
  const roots = url.searchParams.getAll('root'), tokens = url.searchParams.getAll('token');
  if (roots.length !== 1 || !Object.hasOwn(ROOTS, roots[0]!)) throw badLink('it does not say root=setpwd or root=resetpwd');
  if (tokens.length === 0) throw badLink('it has no token', 'On a command line the link must be in quotes: a shell cuts an unquoted link off at the & sign.');
  if (tokens.length !== 1 || [...url.searchParams.keys()].length !== 2) throw badLink('it holds more than one root and one token');
  // Seen: 71 letters and digits. The token goes into the path of a request, so nothing
  // that could change that path is let through.
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(tokens[0]!)) throw badLink('its token is not made of letters, digits, - and _ alone, as the tokens in Oracle\'s links are');
  const tenantId = tenantOf(tokens[0]!);
  if (!tenantId) throw badLink('its token does not have the form of the tokens in Oracle\'s links (base64 of an ID, a dot and letters and digits)', 'Check that the whole link was copied. Oracle needs the ID in the token to set a password.');
  return { origin: url.origin, host: url.host, kind: ROOTS[roots[0]!]!, token: tokens[0]!, tenantId };
}

// --- The host --------------------------------------------------------------------------
// The new password goes to the host in the link, so a forged link would hand a password
// to a stranger. Nothing is sent to a host that is not a login service ra knows: one of
// the built-in environments, or the login service of a saved company. --auth-url is the
// deliberate way past that, as in auth config: the user states the login service, and
// the link must then be on exactly that one.
export interface KnownLogins { builtIn: Record<string, string>; saved: string[]; savedUnreadable: boolean }
const originOf = (authUrl: string): string => new URL(baseUrl(authUrl)).origin;
export async function knownLogins(store: StateStore): Promise<KnownLogins> {
  const builtIn = Object.fromEntries(Object.entries(environments).map(([name, env]) => [name, originOf(env.authUrl)]));
  try {
    // Only the login addresses are read. No token is touched and nothing is changed.
    const companies = Object.values((await store.loadCompanies()).companies);
    return { builtIn, saved: companies.flatMap(company => company.auth.authUrl ? [originOf(company.auth.authUrl)] : []), savedUnreadable: false };
  } catch { return { builtIn, saved: [], savedUnreadable: true }; }
}
export function checkHost(link: Link, known: KnownLogins, authUrl?: string): string {
  if (authUrl !== undefined) {
    let stated: URL;
    try { stated = new URL(baseUrl(authUrl)); } catch { throw usage('--auth-url takes the address of Oracle\'s sign-in service, such as https://<login host>'); }
    if (stated.pathname !== '/') throw usage('--auth-url takes the address of Oracle\'s sign-in service without a path, such as https://<login host>');
    if (stated.origin !== link.origin) throw usage(`The link points to ${link.host}, not to the login service given with --auth-url (${stated.host}); nothing was sent`,
      'The new password would be sent to the host in the link. Do not go on with a link that points somewhere else than the user\'s sign-in page.');
    return '--auth-url';
  }
  const environment = Object.entries(known.builtIn).find(([, origin]) => origin === link.origin);
  if (environment) return `built-in environment ${environment[0]}`;
  if (known.saved.includes(link.origin)) return 'a saved company';
  throw usage(`The link points to ${link.host}, which is not a login service ra knows; nothing was sent to it`,
    `The new password would be sent to that host, so it must be Oracle's. ra knows the login services of the built-in environments (ra auth env) and of the saved companies (ra company list)${known.savedUnreadable ? '; the saved companies could not be read this time' : ''}. `
    + 'Ask the user to compare the host with the address of the page where they sign in to Oracle. If it is the same, run the command again with --auth-url https://<that host>, taken from the sign-in page and not from the link. If it differs, do not use the link.');
}

// --- Oracle's answers ------------------------------------------------------------------
// True when the text of an answer holds one of the secrets, as it stands, as JSON text or
// percent-encoded.
function holds(body: Buffer, secrets: string[]): boolean {
  const text = body.toString('utf8'), found = (value: string): boolean => secrets.some(secret => value.includes(secret) || value.includes(encodeURIComponent(secret)));
  if (found(text)) return true;
  const walk = (value: unknown): boolean => typeof value === 'string' ? found(value)
    : Array.isArray(value) ? value.some(walk) : record(value) ? Object.entries(value).some(([key, item]) => found(key) || walk(item)) : false;
  try { return walk(JSON.parse(text)); } catch { return false; }
}
function parsed(body: Buffer): unknown { try { return JSON.parse(body.toString('utf8')); } catch { return undefined; } }
// Oracle's machine code for a refusal, when it has the form of one. No other text of an
// answer goes into a message.
function codeOf(body: Buffer): string | undefined {
  const value = parsed(body);
  return record(value) && typeof value.code === 'string' && /^[A-Z][A-Z0-9_]{1,63}$/.test(value.code) ? value.code : undefined;
}
function refusal(exitCode: number, message: string, hint: string, response: HttpResponse, secrets: string[]): Refused {
  const withheld = response.body.length > 0 && holds(response.body, secrets);
  return new Refused(exitCode, message, `${hint} ${!response.body.length ? 'Oracle sent no text with it.' : withheld ? 'Oracle\'s answer is withheld, because it holds the token or the password.' : 'Oracle\'s answer is printed unchanged.'}`,
    response.body.length && !withheld ? response.body : undefined);
}

// Whose link it is, from usertokenvalidator. opUserId and organizationId go back to
// Oracle in resetPwd exactly as they came; `account` is what is shown.
export interface Owner { opUserId: string; organizationId: number; account: Record<string, string | boolean> }
const SHOWN = ['userName', 'emailAddress', 'orgName', 'orgShortName'] as const;
export function readOwner(body: Buffer): Owner {
  const value = parsed(body);
  // A number too large to be held exactly would go back to Oracle changed: refused.
  if (!record(value) || typeof value.opUserId !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(value.opUserId)
    || typeof value.organizationId !== 'number' || !Number.isSafeInteger(value.organizationId) || typeof value.userName !== 'string' || !value.userName)
    throw new CliError(Exit.api, 'Oracle\'s answer about the link has an unexpected shape; contents withheld and nothing was set', 'The link was not used up by this. Set the password in a browser instead, and report this.');
  const account: Record<string, string | boolean> = {};
  for (const field of SHOWN) { const item = value[field]; if (typeof item === 'string' && item) account[field] = item; }
  if (typeof value.isDenyListPwdPolicyEnabled === 'boolean') account.isDenyListPwdPolicyEnabled = value.isDenyListPwdPolicyEnabled;
  return { opUserId: value.opUserId, organizationId: value.organizationId, account };
}

// A refused password: 400 with failedPasswordPolicyRules, a list of entries with a key
// and Oracle's own sentence as value (seen live, 2026-12-05:
// {"key":"minUpperCase","value":"Must have at least 1 uppercase character."}). The rules
// are returned when every entry has a plain key. A sentence is kept when it is short
// plain text and the answer holds no secret.
export interface PolicyRule { key: string; value?: string }
export function policyRules(body: Buffer, secrets: string[] = []): PolicyRule[] | undefined {
  const value = parsed(body);
  if (!record(value) || !Array.isArray(value.failedPasswordPolicyRules) || !value.failedPasswordPolicyRules.length) return undefined;
  const safe = !holds(body, secrets);
  const rules = value.failedPasswordPolicyRules.map(entry => {
    if (!record(entry) || typeof entry.key !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(entry.key)) return undefined;
    const sentence = safe && typeof entry.value === 'string' && entry.value.trim() && entry.value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(entry.value) ? entry.value.trim() : undefined;
    return { key: entry.key, ...(sentence ? { value: sentence } : {}) };
  });
  return rules.every(rule => rule !== undefined) ? rules as PolicyRule[] : undefined;
}
const describeRules = (rules: PolicyRule[]): string => rules.map(rule => rule.value ? `${rule.key} (${rule.value})` : rule.key).join('; ');
// Oracle's message, for a message line, when it is short plain text without a secret.
function messageOf(body: Buffer, secrets: string[]): string | undefined {
  const value = parsed(body);
  if (!record(value) || typeof value.message !== 'string' || holds(body, secrets)) return undefined;
  return value.message.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value.message) ? value.message : undefined;
}

// --- The new password ------------------------------------------------------------------
// Oracle's page refuses, before sending, a password shorter than 12 or longer than 128
// characters (its own count, JavaScript string length). The command does the same: the
// page never sends such a password, so what Oracle would answer to one is not known.
export const MIN_PASSWORD = 12, MAX_PASSWORD = 128;
export function checkLength(password: string, what: string, unused: string): string {
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) throw usage(`${what} has ${password.length} characters; Oracle requires ${MIN_PASSWORD} to ${MAX_PASSWORD}. ${unused[0]!.toUpperCase()}${unused.slice(1)}`);
  return password;
}
export const MAX_PASSWORD_BYTES = 4096;
// A password from a file or a pipe. One line of UTF-8 text; one line end after it is not
// part of it. Anything that suggests the bytes are not the password the user means is
// refused, because a password set wrongly locks the account until the next link:
// another encoding (Windows PowerShell's > writes UTF-16), several lines, a space in
// front or behind.
export function passwordFrom(bytes: Buffer, source: string): string {
  const nothing = 'no password was read and nothing was sent';
  if (bytes.length > MAX_PASSWORD_BYTES) throw usage(`${source} holds more than ${MAX_PASSWORD_BYTES} bytes; ${nothing}`);
  let text: string;
  try {
    if (bytes.includes(0) || (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) throw new Error('UTF-16');
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); // drops a UTF-8 byte-order mark
  } catch { throw usage(`${source} is not UTF-8 text; ${nothing}`, 'Windows PowerShell writes UTF-16 with > and Out-File. Save the file as UTF-8, or let the user type the password at the prompt.'); }
  text = text.replace(/\r?\n$/, '');
  if (!text) throw usage(`${source} is empty; ${nothing}`);
  if (/[\u0000-\u001f\u007f]/.test(text)) throw usage(`${source} holds more than one line, or a control character; ${nothing}`, 'It must hold the password alone, on one line, as UTF-8 text.');
  if (text !== text.trim()) throw usage(`${source} begins or ends with a space; ${nothing}`, 'Remove the space. A password that really begins or ends with one can be typed at the prompt.');
  return text;
}

// What the command needs from its surroundings. Tests supply their own.
export interface Terminal {
  interactive: boolean;                     // a person can type at a hidden prompt
  ask(text: PromptText): Promise<string>;   // one hidden entry
  piped(): Promise<Buffer>;                 // all of standard input
  say(line: string): void;                  // a line for the person, on stderr
}
export const realTerminal = (): Terminal => ({
  interactive: !!process.stdin.isTTY && typeof process.stdin.setRawMode === 'function',
  ask: text => promptHidden(text),
  piped: async () => {
    const chunks: Buffer[] = []; let bytes = 0;
    for await (const chunk of process.stdin) { bytes += (chunk as Buffer).length; if (bytes <= MAX_PASSWORD_BYTES + 2) chunks.push(Buffer.from(chunk as Buffer)); }
    return bytes > MAX_PASSWORD_BYTES + 2 ? Buffer.alloc(MAX_PASSWORD_BYTES + 1) : Buffer.concat(chunks);
  },
  say: line => { process.stderr.write(line + '\n'); },
});
const hidden = (label: string, what: string, sent: string): PromptText => ({ label,
  noTerminal: `${what} can only be typed at a terminal; ${sent}`, cancelled: `Entry cancelled; ${sent}`, empty: `Nothing was entered; ${sent}` });

// --- The command -----------------------------------------------------------------------
export interface SetOptions { link?: string; passwordFile?: string; passwordStdin?: boolean; authUrl?: string; check?: boolean; dryRun?: boolean; quiet?: boolean; timeout?: number }
export async function setPassword(store: StateStore, opts: SetOptions, terminal: Terminal = realTerminal()): Promise<Record<string, unknown>> {
  // 1. Everything that can be checked without the network.
  if (opts.passwordFile !== undefined && opts.passwordStdin) throw usage('Give the new password one way: --password-file or --password-stdin, not both');
  if (opts.check && (opts.passwordFile !== undefined || opts.passwordStdin)) throw usage('--check sets nothing and takes no password');
  if (opts.passwordStdin && terminal.interactive) throw usage('--password-stdin reads the password from a pipe, and standard input is a terminal; nothing was sent', 'At a terminal, leave it out and type the password at the hidden prompt.');
  if (opts.link === undefined && !terminal.interactive) throw usage('--link is required: the link from Oracle\'s mail, in quotes', `It reads ${LINK_FORM}.`);
  const link = parseLink(opts.link ?? await terminal.ask(hidden('Link from the mail (hidden; Ctrl+C cancels): ', 'The link', 'nothing was sent')));
  const knownFrom = checkHost(link, await knownLogins(store), opts.authUrl);
  const address = (token: string): string => `${link.origin}${PROVIDER}/usertokenvalidator/${token}`, target = `${link.origin}${PROVIDER}/resetPwd`;
  const shared = { link: link.kind, loginHost: link.host, loginHostKnownFrom: knownFrom };
  if (opts.dryRun) {
    return { dryRun: true, networkSent: false, ...shared, requests: [
      { method: 'POST', url: address('<token>'), note: 'asks Oracle whose link it is; sets nothing' },
      ...(opts.check ? [] : [{ method: 'POST', url: target, headers: { tenantId: '<from the token>', reason: link.kind },
        body: { opUserId: '<from the first answer>', organizationId: '<from the first answer>', currentPwd: '<the new password>', pwdResetToken: '<token>' }, note: 'sets the password' }])],
      note: 'Nothing was sent and no password was read. The token is replaced by <token>.' };
  }
  let password: string | undefined;
  if (opts.passwordFile !== undefined) {
    let bytes: Buffer;
    try { bytes = await readFile(opts.passwordFile); } catch { throw usage('Cannot read the file given with --password-file; nothing was sent'); }
    password = checkLength(passwordFrom(bytes, 'The password file'), 'The password in the file', 'nothing was sent');
  } else if (opts.passwordStdin) {
    password = checkLength(passwordFrom(await terminal.piped(), 'Standard input'), 'The password from standard input', 'nothing was sent');
  } else if (!opts.check && !terminal.interactive) throw usage('There is no terminal to type the new password at; nothing was sent',
    'Give it with --password-file <file> or --password-stdin, or let the user run the command in their own terminal. A password is never a command-line argument.');

  const timeoutMs = (opts.timeout ?? 30) * 1000;
  const send = async (step: string, input: HttpRequest): Promise<HttpResponse | undefined> => {
    let response: HttpResponse;
    try { response = await request({ ...input, timeoutMs }); } catch { return undefined; } // The error may name the address: dropped.
    if (!opts.quiet) terminal.say(`[ra password set ${step}] HTTP ${response.status}`);
    return response;
  };

  // 2. Whose link is it. This call sets nothing.
  const asked = await send('link', { url: address(encodeURIComponent(link.token)), method: 'POST', headers: HEADERS });
  if (!asked) throw new CliError(Exit.network, 'Oracle\'s login service did not answer when asked about the link; nothing was set and no retry was made', 'Check connectivity and run the command again: asking about a link does not use it up.');
  if (asked.status < 200 || asked.status >= 300) {
    const code = codeOf(asked.body);
    // Seen for made-up tokens: 500 RESOURCE_FETCH_FAILED (MTE5, and in the browser record)
    // and 401 AUTHORIZATION_INVALID "Token is invalid" (MTE2, also for a link once used).
    // Neither is a login problem.
    if ((asked.status === 500 && code === 'RESOURCE_FETCH_FAILED') || (asked.status === 401 && code === 'AUTHORIZATION_INVALID')) throw refusal(Exit.api, 'This link is not valid or has been used; nothing was set',
      `Oracle answered HTTP ${asked.status} (${code}), as it does for a link it does not know. Ask for a new link.`, asked, [link.token]);
    throw refusal(httpExit(asked.status), `Oracle did not accept the link (HTTP ${asked.status}${code ? `, ${code}` : ''}); nothing was set`, 'This answer has not been seen before, so what it means is not known.', asked, [link.token]);
  }
  const owner = readOwner(asked.body);
  if (opts.check) return { checked: true, passwordSet: false, ...shared, account: owner.account, note: 'Nothing was set. The link can still be used.' };

  // 3. The new password, typed twice when it was not handed over.
  if (password === undefined) {
    const { userName, emailAddress, orgName } = owner.account;
    terminal.say(`[ra password set] This link ${link.kind === 'set' ? 'sets' : 'resets'} the password of the account ${JSON.stringify(userName)}${emailAddress === undefined ? '' : ` (${JSON.stringify(emailAddress)})`}${orgName === undefined ? '' : ` in ${JSON.stringify(orgName)}`}.`);
    const unused = 'nothing was set and the link can still be used';
    const first = await terminal.ask(hidden('New password (hidden; Ctrl+C cancels): ', 'The new password', unused));
    if (first !== await terminal.ask(hidden('The new password again: ', 'The new password', unused))) throw usage(`The two entries differ; ${unused}`);
    if (/[\u0000-\u001f\u007f]/.test(first)) throw usage(`The entry holds a control character; ${unused}`);
    password = checkLength(first, 'The new password', unused);
  }

  // 4. Set it. One request, never repeated.
  const body = JSON.stringify({ opUserId: owner.opUserId, organizationId: owner.organizationId, currentPwd: password, pwdResetToken: link.token });
  const answered = await send('set', { url: target, method: 'POST', headers: { ...HEADERS, tenantId: link.tenantId, reason: link.kind }, body });
  const secrets = [link.token, password];
  if (!answered) throw new CliError(Exit.network, 'Whether the password was set is not known: the request was sent and no answer came. No retry was made',
    'Ask the user to try to sign in with the new password before asking for another link. Do not run the command again first.');
  if (answered.status === 400) {
    const rules = policyRules(answered.body, secrets);
    if (rules) throw refusal(Exit.api, `Oracle refused the new password: it breaks ${rules.length === 1 ? 'the rule' : 'the rules'} ${describeRules(rules)}. The password was not set`,
      'The link can still be used: run the command again with another password that meets these rules (seen live: a link survived a refused password).', answered, secrets);
    const code = codeOf(answered.body), said = messageOf(answered.body, secrets);
    throw refusal(Exit.api, `Oracle did not accept the request to set the password (HTTP 400${code ? `, ${code}` : ''}${said ? `: ${said}` : ''}); the password was not set`,
      'This is not a refusal of the password. Oracle was seen to answer so to a request without the header tenantId, and the link then still worked: run the command with --check to see.', answered, secrets);
  }
  if (answered.status < 200 || answered.status >= 300) {
    const code = codeOf(answered.body);
    throw refusal(httpExit(answered.status), `Oracle did not set the password (HTTP ${answered.status}${code ? `, ${code}` : ''})`,
      'This answer has not been seen before; whether the link can still be used is not known. Run the command with --check to ask Oracle about the link.', answered, secrets);
  }
  const confirmation = parsed(answered.body);
  if (!record(confirmation) || confirmation.status !== true) throw refusal(Exit.api, 'Oracle answered HTTP 200 without confirming that the password is set',
    'Ask the user to try to sign in with the new password before asking for another link.', answered, secrets);
  return { passwordSet: true, ...shared, account: owner.account, oracle: { status: true },
    note: 'The password is set and the link is used up. The password was not printed or saved by ra.' };
}

const HELP = `
Oracle mails a link when an account must get a password: "Set your API account
password" after an API account is created, and "Reset your password" after a reset was
asked for. The link opens a page where the new password is typed. This command does
what that page does, without a browser. It works for a person's account and for an API
account, and it is the one command that needs no saved login: the link is the authority.

  ra password set --link "<link>" --check                    whose link is it; sets nothing
  ra password set --link "<link>"                            type the new password at a hidden prompt
  ra password set --link "<link>" --password-file <file>     or read it from a file

The link, its token and the password are never printed or saved. There is no option
that takes a password as text. Asking for a link is not done here: for an API account,
ra api-accounts <type> reset-password has Oracle mail one.
`;

export function registerPassword(root: Command, store: StateStore, setExit: (code: number) => void): void {
  const noun = root.command('password').description('Set an account\'s password from the link Oracle mails, without a browser and without a saved login');
  noun.addHelpText('after', HELP);
  readOptions(noun.command('set').description('[writes-oracle][network] Set the password of the account a mailed link belongs to'))
    .option('--link <link>', 'The link from Oracle\'s mail, in quotes. Left out at a terminal, it is asked for at a hidden prompt')
    .option('--check', 'Only ask Oracle whose link it is. Sets nothing; the link can still be used')
    .option('--password-file <file>', 'Read the new password from this file: one line of UTF-8 text')
    .option('--password-stdin', 'Read the new password from standard input (a pipe)')
    .option('--auth-url <url>', 'The address of Oracle\'s sign-in service, for a link whose host ra does not know. From the user, never from the link')
    .addHelpText('after', `
Examples:
  ra password set --link "https://<login host>/oidc-ui/?root=setpwd&token=<token>" --check
  ra password set --link "https://<login host>/oidc-ui/?root=resetpwd&token=<token>"
  ra password set --link "<link>" --password-file <file>
  ra password set --link "<link>" --dry-run

What it does, in this order:
  1. Reads the link. It must be Oracle's: https://<login host>/oidc-ui/ with root=setpwd
     or root=resetpwd and a token. Put it in quotes; a shell cuts it off at the & sign.
  2. Checks the host. The new password is sent to the host in the link, so the host must
     be a login service ra knows: a built-in environment (ra auth env) or the login
     service of a saved company. Any other host is refused before anything is sent.
     --auth-url is for a login service ra does not know: the user gives its address
     from their own sign-in page, and the link must point to exactly that.
  3. Asks Oracle whose link it is, and shows the account, its email address and the
     organisation. --check stops here.
  4. Takes the new password: typed twice at a hidden prompt when there is a terminal,
     or from --password-file or --password-stdin. Never from the command line.
  5. Sets it, with one request that is never repeated.

The output names the account and says "passwordSet": true when Oracle confirmed it.
  exit 6    the link, the host or an option was refused; the message says why
  exit 11   Oracle refused. "This link is not valid or has been used": ask for a new
            link. "Oracle refused the new password: it breaks the rule ...": the
            link can be used again with another password. Oracle's answer is printed
            unchanged. A password must have 12 to 128 characters (checked first).
  exit 10   no answer. If that was the request that sets the password, the outcome is
            not known: the user should try to sign in with the new password before
            asking for another link.
--dry-run shows the two requests with the token replaced, reads no password and sends nothing.
`)
    .action(async (opts: SetOptions) => {
      try { localResult('password set', await setPassword(store, opts)); setExit(Exit.ok); }
      catch (error) {
        if (error instanceof Refused && error.answer) await new Promise<void>((resolve, reject) => process.stdout.write(error.answer!, failed => failed ? reject(failed) : resolve()));
        // An unexpected error's text could hold the link or the password: never shown.
        if (!(error instanceof CliError)) throw new CliError(1, 'ra password set failed unexpectedly; the details are withheld because they could hold the link or the password', 'Whether the password was set is not known if this came after the account was shown. Ask the user to try to sign in before asking for another link.');
        throw error;
      }
    });
}
