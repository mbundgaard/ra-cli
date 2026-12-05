import { Command } from 'commander';
import { readFile } from 'node:fs/promises';
import { CliError, Exit, tableResult } from './output.js';

// The guides shipped with this version, one per noun (owner decision, 2026-12-04):
// `ra docs <noun>` prints docs/<NOUN>.md from the installed package, so the guide an
// agent reads always describes the commands it has. Guides are written for the agent
// using the CLI. Developer notes (protocol, evidence, design) are other files in docs/
// and are not offered here. Every noun must have a guide; a test enforces it.
//
// This list is also the record of which nouns are ready. The CLI grows noun by noun:
//   ready        its commands were verified against a live system, it has offline tests,
//                and its guide describes what it does today
//   in-progress  usable for what its guide describes, but incomplete; commands may change
//   paused       commands exist but are unverified and not being worked on
// See "Adding a noun" in docs/DEVELOPMENT.md before changing a status.
export type NounStatus = 'ready' | 'in-progress' | 'paused';
export const GUIDES: ReadonlyArray<{ noun: string; status: NounStatus; description: string }> = [
  { noun: 'auth', status: 'ready', description: 'Set up a login, check it, and what to do when Oracle no longer accepts it' },
  { noun: 'company', status: 'ready', description: 'Saved logins: which company a command uses, and how to list, select and delete them' },
  { noun: 'subjects', status: 'ready', description: 'Query data: find a subject, read its columns and filters, look up IDs, run a query; with examples' },
  { noun: 'reports', status: 'ready', description: 'Portal reports as PDF: find a report, see what it takes and the choices, run it; not for reading figures' },
  { noun: 'checks', status: 'ready', description: 'Find guest checks by the portal\'s search criteria, for troubleshooting' },
  { noun: 'api-activity', status: 'ready', description: 'The log of calls to the Simphony APIs: list calls in a time window, read what one call sent and got back' },
  { noun: 'api-accounts', status: 'in-progress', description: 'The accounts integrations call the Simphony APIs with: list them, read one, see what Oracle offers. Read only so far' },
  { noun: 'password', status: 'in-progress', description: 'Set an account\'s password from the link Oracle mails, without a browser or a saved login' },
];
const STATUS_MEANING: Record<NounStatus, string> = {
  ready: 'verified against a live system; use it',
  'in-progress': 'usable for what its guide describes, but incomplete; commands may still change',
  paused: 'commands exist but are unverified and not being worked on; use only when the user asks for it by name',
};
// One line for the help shown when ra is run without arguments.
export function nounSummary(): string {
  const ready = GUIDES.filter(guide => guide.status === 'ready').map(guide => guide.noun);
  const others = GUIDES.filter(guide => guide.status !== 'ready').map(guide => `${guide.noun} (${guide.status})`);
  return `Ready for use: ${ready.join(', ')}.${others.length ? ` Not ready: ${others.join(', ')}.` : ''}`;
}
export const guideFile = (noun: string): URL => new URL(`../docs/${noun.toUpperCase()}.md`, import.meta.url);
export const GUIDE_HINT = (noun: string): string => `Guide: ra docs ${noun}`;

export function registerDocs(root: Command): void {
  root.command('docs [noun]').description('[read-only][local] List the nouns, their status and guides, or print one guide')
    .addHelpText('after', `
ra docs            lists the nouns, whether each is ready, and its guide
ra docs <noun>     prints the guide for that noun as Markdown: ${GUIDES.map(guide => guide.noun).join(', ')}

${nounSummary()}

The guides are part of the installed package and describe this version's commands.
Read the guide for a noun before using it for the first time; --help on a command gives
its options and the essentials.
`)
    .action(async (noun?: string) => {
      if (noun === undefined) {
        const used = new Set(GUIDES.map(guide => guide.status));
        tableResult('docs', { guides: GUIDES.map(guide => ({ noun: guide.noun, status: guide.status, command: `ra docs ${guide.noun}`, description: guide.description })),
          statuses: Object.fromEntries(Object.entries(STATUS_MEANING).filter(([status]) => used.has(status as NounStatus))) });
        return;
      }
      if (!GUIDES.some(guide => guide.noun === noun)) throw new CliError(Exit.usage, `No guide named ${JSON.stringify(noun)}; use one of: ${GUIDES.map(guide => guide.noun).join(', ')}`);
      let text: string;
      try { text = await readFile(guideFile(noun), 'utf8'); }
      catch { throw new CliError(Exit.state, `The ${noun} guide is missing from this installation`, 'Reinstall the package.'); }
      await new Promise<void>((resolve, reject) => process.stdout.write(text, error => error ? reject(error) : resolve()));
    });
}
