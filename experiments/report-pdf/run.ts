// Runs the renderer of this branch (render.ts) on a report pulled from Oracle and
// reports time and size. No data is made up: the input is always a pulled report.
//
//   node run.ts --definition <definition.json> --run <run.json> --out <file.pdf>
//   node run.ts --definition <definition.json> --run <run.json> --repeat 200 --out <file.pdf>
//
// --repeat N makes the report's longest table N times as long by repeating its own rows,
// to see how the renderer copes with a very large table.
// --out must be outside the repository: a PDF made from a real report is customer data.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readReport, type RenderOptions } from './model.ts';
import { render } from './render.ts';

const args = process.argv.slice(2);
const option = (name: string): string | undefined => { const at = args.indexOf(name); return at === -1 ? undefined : args[at + 1]; };
const out = option('--out'), definition = option('--definition'), run = option('--run');
if (!out || !definition || !run) throw new Error('Give --definition <file> --run <file> --out <file.pdf>');
const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const target = path.resolve(out);
if (target.startsWith(repository + path.sep)) throw new Error('Refusing: --out is inside the repository');

const readStarted = performance.now();
const doc = readReport(JSON.parse(await readFile(definition, 'utf8')), JSON.parse(await readFile(run, 'utf8')));
const readMs = performance.now() - readStarted;
for (const warning of doc.warnings) console.log('reader warning:', warning);

const repeat = Number(option('--repeat') ?? 1);
if (!Number.isInteger(repeat) || repeat < 1) throw new Error('--repeat must be a whole number of 1 or more');
if (repeat > 1) {
  const tables = doc.components.flatMap(component => component.blocks).filter(block => block.kind === 'table');
  const longest = tables.reduce((most, block) => block.rows.length > most.rows.length ? block : most);
  longest.rows = Array.from({ length: repeat }, () => longest.rows).flat();
}

const options: RenderOptions = { page: option('--page') === 'Letter' ? 'Letter' : 'A4', printedAt: option('--printed') ?? '2026-01-31 08:00',
  parameters: [{ name: 'Business Dates', value: option('--date') ?? '' }, { name: 'Locations', value: 'All' }, { name: 'Revenue Centers', value: 'All' }, { name: 'Day Parts', value: 'All' }],
  ...(option('--customer') ? { customer: option('--customer')! } : {}) };
const rows = doc.components.flatMap(component => component.blocks).reduce((count, block) => count + (block.kind === 'table' ? block.rows.length : 0), 0);
const before = process.memoryUsage().rss, started = performance.now();
const pdf = await render(doc, options);
const renderMs = performance.now() - started;
await mkdir(path.dirname(target), { recursive: true });
await writeFile(target, pdf);
const pages = (Buffer.from(pdf).toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
console.log(JSON.stringify({ report: doc.title, components: doc.components.length, tableRows: rows, readMs: Math.round(readMs), renderMs: Math.round(renderMs),
  bytes: pdf.length, pages, rssGrowthMb: Math.round((process.memoryUsage().rss - before) / 1048576), out: target }));
