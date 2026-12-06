export const Exit = {
  ok: 0, usage: 6, notConfigured: 7, noTokens: 8,
  auth: 9, network: 10, api: 11, state: 12,
} as const;

export class CliError extends Error {
  constructor(public readonly exitCode: number, message: string, public readonly hint?: string, public readonly details?: Record<string, unknown>) {
    super(message);
  }
}

// Local commands have a stable envelope. Data delivery is centralized in responses.ts.
export function localResult(command: string, data: unknown): void {
  process.stdout.write(JSON.stringify({ ok: true, command, data }, null, 2) + '\n');
}

const scalar = (value: unknown): boolean => value === null || typeof value !== 'object';
const scalars = (value: unknown): boolean => Array.isArray(value) && value.every(scalar);
const row = (value: unknown): boolean => !scalar(value) && !Array.isArray(value)
  && Object.values(value as object).every(item => scalar(item) || scalars(item));
// JSON never contains a literal newline inside a string, so joining lines is lossless.
const oneLine = (value: unknown): string => JSON.stringify(value, null, 1).replace(/\n\s*/g, ' ');
function renderRows(value: unknown, pad: string): string {
  if (scalar(value)) return JSON.stringify(value);
  const inner = pad + '  ';
  if (Array.isArray(value)) {
    if (!value.length || (value.every(scalar) && oneLine(value).length <= 100)) return oneLine(value);
    return `[\n${value.map(item => inner + (row(item) ? oneLine(item) : renderRows(item, inner))).join(',\n')}\n${pad}]`;
  }
  const entries = Object.entries(value as object).filter(([, item]) => item !== undefined);
  if (!entries.length) return '{}';
  return `{\n${entries.map(([key, item]) => `${inner}${JSON.stringify(key)}: ${renderRows(item, inner)}`).join(',\n')}\n${pad}}`;
}
// Same envelope and valid JSON as localResult, laid out for tables: a list of plain
// records prints one record per line, and a short list of scalars stays on one line.
export function tableResult(command: string, data: unknown): void {
  process.stdout.write(renderRows({ ok: true, command, data }, '') + '\n');
}
export function reportError(error: unknown): number {
  const known = error instanceof CliError;
  const exitCode = known ? error.exitCode : 1;
  process.stderr.write(JSON.stringify({ ok: false, error: {
    code: exitCode, message: error instanceof Error ? error.message : String(error),
    ...(known && error.hint ? { hint: error.hint } : {}),
    ...(known && error.details ? { details: error.details } : {}),
  } }) + '\n');
  return exitCode;
}
