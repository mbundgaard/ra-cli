import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { CliError, Exit } from './output.js';

// What a hidden prompt says: its label, and its three refusals.
export interface PromptText { label: string; noTerminal: string; cancelled: string; empty: string }
const LOGIN: PromptText = {
  label: 'Password (hidden; Ctrl+C cancels): ',
  noTerminal: '--interactive requires a local terminal; no password was read',
  cancelled: 'Password entry cancelled; no login request was sent',
  empty: 'Password cannot be empty; no login request was sent',
};

// readline controls terminal raw mode; all terminal rendering is discarded.
// Explicit interactive use only: never turn a pipe/agent input into a password source.
export function promptHidden(text: PromptText, input: NodeJS.ReadStream = process.stdin,
  diagnostics: NodeJS.WriteStream = process.stderr): Promise<string> {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new CliError(Exit.usage, text.noTerminal);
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
      if (answer === undefined) reject(new CliError(Exit.usage, text.cancelled));
      else if (!answer) reject(new CliError(Exit.usage, text.empty));
      else resolve(answer);
    };
    const timer = setTimeout(() => finish(), 5 * 60_000);
    line.on('SIGINT', () => finish());
    line.on('close', () => finish());
    diagnostics.write(text.label);
    line.question('', answer => finish(answer));
  });
}
export function promptPassword(input: NodeJS.ReadStream = process.stdin,
  diagnostics: NodeJS.WriteStream = process.stderr): Promise<string> {
  return promptHidden(LOGIN, input, diagnostics);
}
