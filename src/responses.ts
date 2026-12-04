import { mkdir, mkdtemp, chmod, open, rename, rm, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Transform, Writable } from 'node:stream';
import { requestInto, httpExit, type HttpRequest } from './transport.js';
import { stateDirectory } from './state.js';
import { CliError, Exit } from './output.js';

export const INLINE_MAX_BYTES = 16 * 1024;
export const INLINE_MAX_LINES = 500;
const execute = promisify(execFile);

async function protectDirectory(directory: string): Promise<void> {
  if (process.platform !== 'win32') { await chmod(directory, 0o700); return; }
  // POSIX modes do not enforce Windows privacy. Protect the new empty directory
  // before writing any response data; files inherit this current-user-only ACL.
  const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const { stdout } = await execute(path.join(system, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { timeout: 10_000, windowsHide: true });
  const sid = stdout.match(/S-1-\d+(?:-\d+)+/)?.[0];
  if (!sid) throw new Error('Cannot determine current Windows identity');
  await execute(path.join(system, 'icacls.exe'), [directory, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`], { timeout: 10_000, windowsHide: true });
}

type Delivery = { kind: 'inline'; body: Buffer } | {
  kind: 'file'; path: string; uri: string; bytes: number; lines: number; sha256: string;
};

// Counts and hashes bytes, but never parses the response. Only the small inline
// candidate stays in memory; exceeding either threshold spills it and all later
// decoded chunks to a private file with stream backpressure.
export class ResponseCollector extends Writable {
  private chunks: Buffer[] = [];
  private bytes = 0;
  private breaks = 0;
  private lastByte = 10;
  private hash = createHash('sha256');
  private directory?: string;
  private handle?: FileHandle;
  private pending: Promise<void> = Promise.resolve();
  constructor(private readonly baseDirectory: string) { super({ highWaterMark: 64 * 1024 }); }
  private get lines() { return this.breaks + (this.bytes && this.lastByte !== 10 ? 1 : 0); }
  override _write(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null) => void): void {
    this.pending = this.accept(chunk);
    this.pending.then(() => done(), error => done(error));
  }
  override _destroy(error: Error | null, done: (error?: Error | null) => void): void {
    // Cancellation must not race directory creation or an in-flight disk write.
    this.pending.then(() => done(error), () => done(error));
  }
  private async accept(chunk: Buffer): Promise<void> {
    this.bytes += chunk.length;
    if (chunk.length) this.lastByte = chunk[chunk.length - 1]!;
    for (let at = chunk.indexOf(10); at !== -1; at = chunk.indexOf(10, at + 1)) this.breaks++;
    this.hash.update(chunk);
    if (!this.handle && this.bytes <= INLINE_MAX_BYTES && this.lines <= INLINE_MAX_LINES) {
      this.chunks.push(Buffer.from(chunk)); return;
    }
    try {
      if (!this.handle) {
        const root = path.resolve(this.baseDirectory, 'responses');
        await mkdir(root, { recursive: true, mode: 0o700 });
        this.directory = await mkdtemp(path.join(root, 'response-'));
        await protectDirectory(this.directory);
        this.handle = await open(path.join(this.directory, 'response.part'), 'wx', 0o600);
        for (const buffered of this.chunks) await this.handle.writeFile(buffered);
        this.chunks = [];
      }
      await this.handle.writeFile(chunk);
    } catch {
      throw new CliError(1, 'Cannot store RA response securely; no response was delivered', 'Check private storage permissions and free disk space. No retry was made.');
    }
  }
  async complete(): Promise<Delivery> {
    if (!this.directory) return { kind: 'inline', body: Buffer.concat(this.chunks) };
    try {
      await this.handle!.sync(); await this.handle!.close(); this.handle = undefined;
      const file = path.join(this.directory, 'response.body');
      await rename(path.join(this.directory, 'response.part'), file);
      return { kind: 'file', path: file, uri: pathToFileURL(file).href, bytes: this.bytes, lines: this.lines, sha256: this.hash.digest('hex') };
    } catch {
      throw new CliError(1, 'Cannot finalize RA response file; no response was delivered', 'Check private storage permissions and free disk space. No retry was made.');
    }
  }
  async discard(): Promise<void> {
    await this.pending.catch(() => {});
    try {
      if (this.handle) { await this.handle.close(); this.handle = undefined; }
      if (this.directory) await rm(this.directory, { recursive: true, force: true });
    } catch {
      throw new CliError(1, 'Incomplete RA response cleanup failed; no completed response was delivered', `Inspect and remove the private partial response directory: ${this.directory}. No retry was made.`);
    }
  }
}

// Adds the column names the caller asked for to a successful row result, without parsing
// or changing Oracle's rows: {"columns":[...],"rows":<Oracle's bytes>}. Only a 2xx body
// that starts with a JSON array is wrapped; an empty 2xx body becomes "rows":[]. Any
// other body, and every non-2xx response, passes through verbatim.
export class ColumnFrame {
  applied = false;
  constructor(private readonly columns: readonly string[]) {}
  transform(status: number): Transform | undefined {
    if (status < 200 || status >= 300) return undefined;
    const prefix = Buffer.from(`{"columns":${JSON.stringify(this.columns)},"rows":`);
    const held: Buffer[] = [];
    let state: 'pending' | 'wrapped' | 'plain' = 'pending';
    const frame = this;
    return new Transform({
      transform(chunk: Buffer, _encoding, done) {
        if (state !== 'pending') { done(null, chunk); return; }
        const first = chunk.find(byte => byte !== 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d);
        if (first === undefined) { held.push(chunk); done(); return; }
        state = first === 0x5b ? 'wrapped' : 'plain';
        if (state === 'wrapped') { frame.applied = true; this.push(prefix); }
        for (const earlier of held) this.push(earlier);
        done(null, chunk);
      },
      flush(done) {
        if (state === 'pending') { frame.applied = true; this.push(prefix); this.push('[]'); }
        if (state !== 'plain') this.push('}\n');
        done();
      },
    });
  }
}

const INSTRUCTIONS = 'Filter, aggregate, or read selected portions of this file instead of loading it all into context. Keep it private and delete it when no longer needed.';

// Delivers bytes this CLI already holds (a lookup list just fetched, or its saved copy)
// by the same rule as a response: unchanged on stdout when small, otherwise in a
// private file with a receipt. `receipt` adds where the bytes came from.
export async function deliverBytes(body: Buffer, operation: string, baseDirectory: string, receipt: Record<string, unknown>): Promise<void> {
  const collector = new ResponseCollector(baseDirectory);
  let delivery: Delivery;
  try {
    await new Promise<void>((resolve, reject) => { collector.once('error', reject); collector.end(body, () => resolve()); });
    delivery = await collector.complete();
  } catch (error) { await collector.discard(); throw error; }
  const output = delivery.kind === 'inline' ? delivery.body : JSON.stringify({
    delivery: 'file', path: delivery.path, uri: delivery.uri, bytes: delivery.bytes, lines: delivery.lines, sha256: delivery.sha256, ...receipt,
    description: `Large Oracle RA response for ${operation}, saved verbatim.`, instructions: INSTRUCTIONS,
  }) + '\n';
  try { await new Promise<void>((resolve, reject) => process.stdout.write(output, error => error ? reject(error) : resolve())); }
  catch { throw new CliError(1, 'Cannot write RA response delivery to stdout', delivery.kind === 'file' ? `Completed response retained at ${delivery.path}` : undefined); }
}

// The one data-response boundary for current and future task areas. Output-mode
// switches, agent detection, token persistence and response interpretation do not belong here.
export async function deliverResponse(input: HttpRequest, operation: string, baseDirectory = stateDirectory(), quiet = false, frame?: ColumnFrame): Promise<number> {
  const collector = new ResponseCollector(baseDirectory);
  const cancellation = new AbortController();
  const cancel = () => cancellation.abort();
  process.on('SIGINT', cancel); process.on('SIGTERM', cancel);
  const signal = input.signal ? AbortSignal.any([input.signal, cancellation.signal]) : cancellation.signal;
  let published = false;
  try {
    const response = await requestInto({ ...input, signal }, collector, frame ? status => frame.transform(status) : undefined);
    signal.throwIfAborted();
    const delivery = await collector.complete();
    signal.throwIfAborted();
    if (!quiet) process.stderr.write(`[ra ${operation}] HTTP ${response.status}\n`);
    // Once output begins, retain completed files even if stdout fails or its reader exits.
    published = true;
    const output = delivery.kind === 'inline' ? delivery.body : JSON.stringify({
      delivery: 'file', path: delivery.path, uri: delivery.uri, bytes: delivery.bytes,
      lines: delivery.lines, sha256: delivery.sha256, httpStatus: response.status,
      description: frame?.applied
        ? `Large Oracle RA result for ${operation}: the requested column names, then Oracle's rows unchanged.`
        : `Large Oracle RA response for ${operation}, saved verbatim.`,
      instructions: INSTRUCTIONS,
    }) + '\n';
    try {
      await new Promise<void>((resolve, reject) => process.stdout.write(output, error => error ? reject(error) : resolve()));
    } catch { throw new CliError(1, 'Cannot write RA response delivery to stdout', delivery.kind === 'file' ? `Completed response retained at ${delivery.path}` : undefined); }
    return httpExit(response.status);
  } catch (error) {
    if (!published) await collector.discard();
    if (error instanceof CliError) throw error;
    throw new CliError(Exit.network, signal.aborted ? 'RA read request cancelled; no retry was made' : 'RA read request failed; no retry was made', 'Check connectivity and TLS. No partial response was delivered.');
  } finally {
    process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel);
  }
}
