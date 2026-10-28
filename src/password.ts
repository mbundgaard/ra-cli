import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { CliError, Exit } from './output.js';

// readline controls terminal raw mode; all terminal rendering is discarded.
// Explicit interactive use only: never turn a pipe/agent input into a password source.
export function promptPassword(input: NodeJS.ReadStream = process.stdin,
  diagnostics: NodeJS.WriteStream = process.stderr): Promise<string> {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new CliError(Exit.usage, '--interactive requires a local terminal; no password was read');
  }
  return new Promise((resolve, reject) => {
    const muted = new Writable({ write(_chunk, _encoding, done) { done(); } });
    const line = createInterface({ input, output: muted, terminal: true, historySize: 0 });
    let settled = false;
    const finish = (answer?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      line.close();
      muted.end();
      diagnostics.write('\n');
      if (answer === undefined) reject(new CliError(Exit.usage, 'Password entry cancelled; no login request was sent'));
      else if (!answer) reject(new CliError(Exit.usage, 'Password cannot be empty; no login request was sent'));
      else resolve(answer);
    };
    const timer = setTimeout(() => finish(), 5 * 60_000);
    line.on('SIGINT', () => finish());
    line.on('close', () => finish());
    diagnostics.write('Password (hidden; Ctrl+C cancels): ');
    line.question('', answer => finish(answer));
  });
}
