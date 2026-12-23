import { CliError, UsageError } from './errors.js';

export const FORMATS = ['text', 'json', 'csv'];

/**
 * Picks the output format: --json, else --output, else text on a terminal and
 * JSON when stdout is piped or redirected.
 */
export function resolveFormat({ json, output }, stdout) {
  if (json && output && output !== 'json') {
    throw new UsageError(`--json conflicts with --output ${output}.`);
  }
  if (json) {
    return 'json';
  }
  if (output) {
    const format = output.toLowerCase();
    if (!FORMATS.includes(format)) {
      throw new UsageError(`--output must be one of ${FORMATS.join(', ')}; got "${output}".`);
    }
    return format;
  }
  return stdout.isTTY ? 'text' : 'json';
}

/** Serializes JSON: indented on a terminal, one line otherwise. */
export function toJson(data, { pretty = false } = {}) {
  return JSON.stringify(data, null, pretty ? 2 : undefined);
}

function csvCell(value) {
  if (value === null || value === undefined) {
    return '';
  }
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The columns of a set of rows: every key, in the order first seen. */
export function columnsOf(rows) {
  const columns = new Set();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      columns.add(key);
    }
  }
  return [...columns];
}

/** Renders rows as RFC 4180 CSV with a header row. Nested values are written as JSON. */
export function toCsv(rows, columns = columnsOf(rows), { header = true } = {}) {
  const lines = rows.map((row) => columns.map((column) => csvCell(row[column])).join(','));
  if (header) {
    lines.unshift(columns.map(csvCell).join(','));
  }
  return lines.length ? `${lines.join('\n')}\n` : '';
}

/**
 * Renders rows as an aligned text table.
 *
 * @param {object[]} rows
 * @param {{ key: string, label: string, format?: (value: unknown, row: object) => string }[]} columns
 * @param {import('chalk').ChalkInstance} chalk
 */
export function toTable(rows, columns, chalk) {
  const cells = rows.map((row) => columns.map(({ key, format }) => {
    const value = format ? format(row[key], row) : row[key];
    return value === null || value === undefined ? '' : String(value);
  }));
  const widths = columns.map(({ label }, i) => Math.max(label.length, ...cells.map((row) => row[i].length)));
  const line = (values) => values.map((value, i) => (i === values.length - 1 ? value : value.padEnd(widths[i]))).join('  ').trimEnd();
  const header = chalk.bold(line(columns.map(({ label }) => label)));
  return [header, ...cells.map(line)].join('\n');
}

/**
 * Picks the table columns to show: the preferred columns the data has, else every
 * column whose values are all scalars. WeatherLink does not document every field,
 * so tables adapt to what each response contains.
 */
export function pickColumns(rows, preferred) {
  const present = new Set(columnsOf(rows));
  const chosen = preferred.filter(({ key }) => present.has(key));
  if (chosen.length) {
    return chosen;
  }
  return [...present]
    .filter((key) => rows.every((row) => row[key] === null || typeof row[key] !== 'object'))
    .map((key) => ({ key, label: key }));
}

/** Writes an error to stderr: JSON when output is JSON, a readable message otherwise. */
export function writeError(stderr, error, { format, chalk }) {
  const cliError = error instanceof CliError
    ? error
    : new CliError(`Unexpected error: ${error?.message ?? error}`, { code: 'internal', cause: error });

  if (format === 'json') {
    stderr.write(`${toJson(cliError)}\n`);
  } else {
    stderr.write(`${chalk.red.bold('Error:')} ${cliError.message}\n`);
    if (cliError.hint) {
      stderr.write(`${chalk.dim(cliError.hint)}\n`);
    }
  }
  return cliError.exitCode;
}
