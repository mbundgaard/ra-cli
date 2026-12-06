import { Command } from 'commander';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { readOptions } from './reports.js';
import { request, validateUrl } from './transport.js';
import { CliError, Exit, localResult } from './output.js';

// The noun `feedback`: a remark from the user to the tool's author, through the owner's
// shared Feedback service. It is the only thing in ra that sends anything to the author,
// and it sends only when asked. It never reads the saved login and knows nothing about
// Oracle: what is sent is the user's text, the product and its version, the operating
// system family and the Node major version, and nothing else.
// The service's contract (where to post, 204 as the only success, the limits, the body
// convention) is its own guide for callers; the notes are in docs/FEEDBACK-NOTES.md.

export const DEFAULT_URL = 'https://feedback.muneris.cloud';
export const URL_VARIABLE = 'RA_FEEDBACK_URL';
export const PRODUCT = 'ra-cli';
export const CATEGORIES = ['bug', 'idea', 'question', 'praise', 'other', 'test'] as const;
export type Category = typeof CATEGORIES[number];
// The service's limits, both on the whole body: UTF-8 bytes and UTF-16 code units.
export const MAX_BYTES = 98_304, MAX_UNITS = 32_768;
const version = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

export interface Body {
  schemaVersion: 1; product: string; productVersion: string; category: Category; message: string;
  submittedAtUtc: string; submissionId: string; os: string; nodeMajor: number;
}
// The operating system as a family, never more precise than that.
export function osFamily(platform: string = process.platform): string {
  return platform === 'win32' ? 'windows' : platform === 'darwin' ? 'macos' : platform === 'linux' ? 'linux' : 'other';
}
export function buildBody(message: string, category: Category, submissionId: string, now: Date = new Date(), platform: string = process.platform, node: string = process.versions.node): Body {
  return { schemaVersion: 1, product: PRODUCT, productVersion: version, category, message,
    submittedAtUtc: now.toISOString().replace(/\.\d{3}Z$/, 'Z'), submissionId, os: osFamily(platform), nodeMajor: Number(node.split('.')[0]) };
}

// The base address: RA_FEEDBACK_URL when set, otherwise the service's own. Only an origin
// is taken (https, or http on loopback for tests, as everywhere in ra), and only its root
// path receives feedback.
export function feedbackUrl(value: string | undefined = process.env[URL_VARIABLE]): string {
  const given = value === undefined || value.trim() === '' ? DEFAULT_URL : value.trim();
  let url: URL;
  try { url = validateUrl(given); }
  catch { throw new CliError(Exit.usage, `${URL_VARIABLE} must be an https address such as ${DEFAULT_URL}; nothing was sent`); }
  if ((url.pathname !== '/' && url.pathname !== '') || url.search || given.includes('?')) throw new CliError(Exit.usage, `${URL_VARIABLE} must be the service's address alone, without a path or query, such as ${DEFAULT_URL}; nothing was sent`);
  return `${url.origin}/`;
}

// What looks like a secret. The command cannot judge a text, but it refuses the obvious.
// Each entry names what was found; the match itself is never repeated.
const SECRETS: ReadonlyArray<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/, 'a token (a JWT, starting eyJ)'],
  [/\bbearer\s+[A-Za-z0-9._~+/-]{16,}/i, 'a bearer token'],
  [/https?:\/\/\S*[?&#](?:token|access_token|id_token|refresh_token|code|key|sig|signature|secret|password|pwd)=[^&\s]+/i, 'a link that carries a token, code, key or password in it'],
  [/\b(?:password|passwd|pwd|secret|client[_-]?secret|api[_-]?key|token)\s*=\s*\S+|"(?:password|passwd|pwd|secret|client[_-]?secret|clientSecret|api[_-]?key|apiKey|token|access_token|id_token|refresh_token|idToken|refreshToken)"\s*:\s*"[^"]+"/i, 'a password, secret, key or token written as name=value or as a JSON field'],
];
export function secretsIn(text: string): string[] {
  return SECRETS.filter(([pattern]) => pattern.test(text)).map(([, what]) => what);
}

export function checkMessage(message: string): void {
  if (!message.trim()) throw new CliError(Exit.usage, 'The feedback text is empty; nothing was sent', 'Give it with --message "<text>" or --message-file <file>.');
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(message)) throw new CliError(Exit.usage, 'The feedback text holds characters that are not valid Unicode; nothing was sent');
  const found = secretsIn(message);
  if (found.length) throw new CliError(Exit.usage, `The feedback text looks like it holds ${found.join(' and ')}; nothing was sent`,
    'Remove it and describe the problem in general terms. Never send passwords, tokens, links from mails, customer names, IDs or answers from Oracle.');
}
// The service's two limits apply to the whole body, so they are checked on it.
export function checkSize(text: string, message: string): void {
  const bytes = Buffer.byteLength(text, 'utf8'), units = text.length;
  if (bytes <= MAX_BYTES && units <= MAX_UNITS) return;
  const over = Math.max(units - MAX_UNITS, Math.ceil((bytes - MAX_BYTES) / 3));
  throw new CliError(Exit.usage, `The feedback text is too long for the service: ${message.length} characters, about ${over} too many; nothing was sent`,
    `Shorten it to at most about ${Math.max(message.length - over, 0)} characters. The service takes about 30,000 characters of ordinary text.`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function readMessage(opts: { message?: string; messageFile?: string }): Promise<{ message: string; file?: string }> {
  if ((opts.message === undefined) === (opts.messageFile === undefined)) throw new CliError(Exit.usage, 'Give the text with either --message or --message-file, one of them', 'ra feedback send --message "<text>"');
  if (opts.message !== undefined) return { message: opts.message };
  const file = opts.messageFile!;
  let bytes: Buffer;
  try { bytes = file === '-' ? await new Promise<Buffer>((resolve, reject) => { const chunks: Buffer[] = []; process.stdin.on('data', chunk => chunks.push(Buffer.from(chunk))).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject); }) : await readFile(file); }
  catch { throw new CliError(Exit.usage, `Cannot read ${file === '-' ? 'the text from standard input' : file}; nothing was sent`); }
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new CliError(Exit.usage, `${file === '-' ? 'Standard input' : file} is not UTF-8 text; nothing was sent`); }
  return { message: text.replace(/^\uFEFF/, ''), ...(file === '-' ? {} : { file }) };
}

// What the service's guide says about each answer, and whether trying again can help.
function refusal(status: number): { reason: string; again: boolean } {
  if (status === 400) return { reason: 'the service refused the request as malformed (HTTP 400)', again: false };
  if (status === 413) return { reason: 'the service found it too large (HTTP 413)', again: false };
  if (status === 503) return { reason: 'the service\'s storage is unavailable for the moment (HTTP 503)', again: true };
  if (status === 404) return { reason: `the address does not take feedback (HTTP 404); check ${URL_VARIABLE}`, again: false };
  if (status >= 300 && status < 400) return { reason: `the service answered with a redirect (HTTP ${status}), which ra does not follow`, again: false };
  return { reason: `the service answered HTTP ${status}, not 204`, again: status >= 500 };
}

const HELP = `
Sends a remark to the author of ra through the author's Feedback service: a problem, a
wish, a question or praise. Nobody answers through ra; for help that needs an answer,
mail support@muneris.dk or open an issue at https://github.com/mbundgaard/ra-cli/issues.

It sends only when this command is run, and only:
  the text, the category, ra's name and version, the time, an ID for this submission,
  the operating system family (windows, macos, linux) and the Node major version.
Nothing about the company, the login, Oracle, the computer or the user. It does not read
the saved login and works without one. --dry-run prints the exact body and sends nothing.

Show the user the exact text and get their agreement before sending. Never put customer
names, locations, people, figures, IDs, links, passwords, tokens or Oracle's answers in
it: describe the problem in general terms, with the command and the error code.
The text is refused when it looks like it holds a token, a password or a link with a
token in it. At most about 30,000 characters.

Examples:
  ra feedback send --message "checks find: exit 11 with RESOURCE_FETCH_FAILED when --date spans two months" --category bug
  ra feedback send --message-file remark.txt --category idea --dry-run

The service sleeps when idle, so its first answer can take several seconds; --timeout
is 30 seconds by default. Only HTTP 204 means stored. ra never sends twice by itself:
when a send fails, the error repeats the text and gives the submission ID. Sending again
with --submission-id <that ID> lets the author see it is the same remark, should the
first attempt have been stored after all.
The address is ${DEFAULT_URL}; the environment variable ${URL_VARIABLE} replaces it.
`;

export function registerFeedback(root: Command, setExit: (code: number) => void): void {
  const noun = root.command('feedback').description('Send a remark to the author of ra: a problem, a wish, a question or praise. Only when asked');
  readOptions(noun.command('send').description('[network] Send a remark to the author of ra through the Feedback service'))
    .option('--message <text>', 'The text to send, as the user agreed to it')
    .option('--message-file <file>', 'Read the text from a file (UTF-8), or from standard input with -')
    .option('--category <category>', `What kind of remark: ${CATEGORIES.filter(category => category !== 'test').join(', ')}, or test for a test of this command`, 'other')
    .option('--submission-id <uuid>', 'The submission ID of an earlier attempt that failed, to send the same remark again')
    .addHelpText('after', HELP)
    .action(async (opts: { message?: string; messageFile?: string; category: string; submissionId?: string; dryRun?: boolean; quiet?: boolean; timeout: number }) => {
      const category = opts.category.trim().toLowerCase() as Category;
      if (!CATEGORIES.includes(category)) throw new CliError(Exit.usage, `--category takes one of: ${CATEGORIES.join(', ')}`);
      if (opts.submissionId !== undefined && !UUID.test(opts.submissionId)) throw new CliError(Exit.usage, '--submission-id takes the ID an earlier attempt printed, a UUID');
      const url = feedbackUrl();
      const { message, file } = await readMessage(opts);
      checkMessage(message);
      const body = buildBody(message, category, (opts.submissionId ?? randomUUID()).toLowerCase());
      const text = JSON.stringify(body);
      checkSize(text, message);
      if (opts.dryRun) {
        localResult('feedback send', { dryRun: true, networkSent: false, method: 'POST', url, contentType: 'application/json; charset=utf-8', bytes: Buffer.byteLength(text, 'utf8'), body,
          note: 'This is the whole body, sent as compact JSON in UTF-8. Besides it only HTTP headers go: Content-Type, a fixed User-Agent naming ra, and those HTTP itself needs (host, length).' });
        setExit(Exit.ok); return;
      }
      const unsent = { submissionId: body.submissionId, message, ...(file ? { file } : {}) };
      let status: number;
      try {
        status = (await request({ url, method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: text, timeoutMs: opts.timeout * 1000 })).status;
      } catch (error) {
        if (error instanceof CliError) throw error;
        throw new CliError(Exit.network, 'The feedback service did not answer in time, or could not be reached. The remark may or may not have been stored; ra did not try again',
          `To send it again, use the same text with --submission-id ${body.submissionId}, so the author can see it is the same remark. The text is under "details".`, unsent);
      }
      if (!opts.quiet) process.stderr.write(`[ra feedback send] HTTP ${status}\n`);
      if (status !== 204) {
        const { reason, again } = refusal(status);
        throw new CliError(Exit.api, `The remark was not stored: ${reason}`,
          again ? `Try again later with the same text and --submission-id ${body.submissionId}. The text is under "details".`
            : `Sending it again unchanged will not help. The text is under "details"${file ? ` and still in ${file}` : ''}.`, { status, ...unsent });
      }
      localResult('feedback send', { stored: true, status, url, body });
      setExit(Exit.ok);
    });
}
