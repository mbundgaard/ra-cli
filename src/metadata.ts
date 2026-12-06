import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import { DAY } from './state.js';

// Reference data that Oracle delivers whole and that changes rarely is kept on disk per
// company and reused for a week (owner decisions, 2026-12-04):
//   - the subject metadata: every subject and its columns, in one response;
//   - the locations and revenue centres lookup lists, which most queries need;
//   - the report catalogue: every report's ID, name, description and category;
//   - the subject areas of the report builder, which give the subjects' and columns'
//     display names (owner decision, 2026-12-06).
// It is schema and names, not business data. Only this CLI reads the files. Query
// results, report definitions, report answers and the other lookup lists are never saved.
//
// What is stored is Oracle's response, not a curated view: the curation rules live in
// the code and may change with a CLI update. Each response is one file, so a refresh
// replaces it as a whole and can never leave a mix of old and new.
export const SAVED_MAX_AGE = 7 * DAY;
export const SAVED_LISTS: readonly string[] = ['locations', 'revenuecenters'];
export interface CachedMetadata { fetchedAt: string; metadata: unknown }
export interface CachedList { fetchedAt: string; body: Buffer }

const PRODUCT = 'ra-saved-reference', VERSION = 1;
// The company key can contain characters that are not valid in a file name.
const prefix = (company: string): string => createHash('sha256').update(company).digest('hex').slice(0, 32);
const folder = (directory: string): string => path.join(directory, 'subjects');
const savedFile = (directory: string, company: string, kind: string): string => path.join(folder(directory), `${prefix(company)}.${kind}.json`);

// Returns a saved entry only when it is this kind, belongs to this company and is less
// than a week old. Anything else (missing, damaged, another company, a timestamp in the
// future) counts as nothing saved, so the caller fetches again.
async function read(directory: string, company: string, kind: string, now: number): Promise<{ fetchedAt: string; content: unknown } | undefined> {
  try {
    const saved = JSON.parse(await readFile(savedFile(directory, company, kind), 'utf8')) as Record<string, unknown>;
    if (saved.product !== PRODUCT || saved.version !== VERSION || saved.kind !== kind || saved.company !== company || typeof saved.fetchedAt !== 'string') return undefined;
    const age = now - Date.parse(saved.fetchedAt);
    return age >= 0 && age < SAVED_MAX_AGE ? { fetchedAt: saved.fetchedAt, content: saved.content } : undefined;
  } catch { return undefined; }
}
// Written to a temporary file and renamed, so a reader never sees half a file.
async function write(directory: string, company: string, kind: string, content: unknown, now: Date): Promise<string> {
  const file = savedFile(directory, company, kind), temp = `${file}.${randomUUID()}.tmp`, fetchedAt = now.toISOString();
  await mkdir(folder(directory), { recursive: true, mode: 0o700 });
  try {
    const handle = await open(temp, 'wx', 0o600);
    try { await handle.writeFile(JSON.stringify({ product: PRODUCT, version: VERSION, kind, company, fetchedAt, content })); }
    finally { await handle.close(); }
    await rename(temp, file);
  } catch (error) { await unlink(temp).catch(() => {}); throw error; }
  return fetchedAt;
}

export async function readCachedMetadata(directory: string, company: string, now = Date.now()): Promise<CachedMetadata | undefined> {
  const saved = await read(directory, company, 'metadata', now);
  return saved && saved.content && typeof saved.content === 'object' ? { fetchedAt: saved.fetchedAt, metadata: saved.content } : undefined;
}
export function writeCachedMetadata(directory: string, company: string, metadata: unknown, now = new Date()): Promise<string> {
  return write(directory, company, 'metadata', metadata, now);
}

export interface CachedNames { fetchedAt: string; names: unknown }
export async function readCachedNames(directory: string, company: string, now = Date.now()): Promise<CachedNames | undefined> {
  const saved = await read(directory, company, 'names', now);
  return saved && saved.content && typeof saved.content === 'object' ? { fetchedAt: saved.fetchedAt, names: saved.content } : undefined;
}
export function writeCachedNames(directory: string, company: string, names: unknown, now = new Date()): Promise<string> {
  return write(directory, company, 'names', names, now);
}

export interface CachedCatalogue { fetchedAt: string; catalogue: unknown }
export async function readCachedCatalogue(directory: string, company: string, now = Date.now()): Promise<CachedCatalogue | undefined> {
  const saved = await read(directory, company, 'reports', now);
  return saved && saved.content && typeof saved.content === 'object' ? { fetchedAt: saved.fetchedAt, catalogue: saved.content } : undefined;
}
export function writeCachedCatalogue(directory: string, company: string, catalogue: unknown, now = new Date()): Promise<string> {
  return write(directory, company, 'reports', catalogue, now);
}

// A lookup list is delivered to the caller exactly as Oracle sent it, so its bytes are
// kept as they were rather than as parsed JSON.
export async function readCachedList(directory: string, company: string, list: string, now = Date.now()): Promise<CachedList | undefined> {
  if (!SAVED_LISTS.includes(list)) return undefined;
  const saved = await read(directory, company, list, now);
  if (!saved || typeof saved.content !== 'string' || !saved.content) return undefined;
  return { fetchedAt: saved.fetchedAt, body: Buffer.from(saved.content, 'base64') };
}
export function writeCachedList(directory: string, company: string, list: string, body: Buffer, now = new Date()): Promise<string> {
  if (!SAVED_LISTS.includes(list)) throw new Error('This lookup list is not saved');
  return write(directory, company, list, body.toString('base64'), now);
}

// Removes everything saved for one company: after a login (possibly a different user,
// who may see other subjects and locations) and when the company is deleted.
export async function dropSaved(directory: string, company: string): Promise<void> {
  const start = `${prefix(company)}.`;
  const names = await readdir(folder(directory)).catch(() => [] as string[]);
  await Promise.all(names.filter(name => name.startsWith(start)).map(name => rm(path.join(folder(directory), name), { force: true }).catch(() => {})));
}
