import { Chalk } from 'chalk';
import { describe, expect, it } from 'vitest';

import { CliError, UsageError } from '../src/errors.js';
import { columnsOf, pickColumns, resolveFormat, toCsv, toJson, toTable, writeError } from '../src/output.js';
import { capture } from './helpers.js';

const plain = new Chalk({ level: 0 });

describe('resolveFormat', () => {
  it('defaults to text on a terminal and JSON when piped', () => {
    expect(resolveFormat({}, { isTTY: true })).toBe('text');
    expect(resolveFormat({}, { isTTY: false })).toBe('json');
  });

  it('honors --json and --output', () => {
    expect(resolveFormat({ json: true }, { isTTY: true })).toBe('json');
    expect(resolveFormat({ output: 'CSV' }, { isTTY: true })).toBe('csv');
    expect(resolveFormat({ json: true, output: 'json' }, { isTTY: true })).toBe('json');
  });

  it('rejects conflicts and unknown formats', () => {
    expect(() => resolveFormat({ json: true, output: 'csv' }, {})).toThrow(UsageError);
    expect(() => resolveFormat({ output: 'xml' }, {})).toThrow(/must be one of text, json, csv/);
  });
});

describe('toJson', () => {
  it('is compact unless pretty', () => {
    expect(toJson({ a: 1 })).toBe('{"a":1}');
    expect(toJson({ a: 1 }, { pretty: true })).toBe('{\n  "a": 1\n}');
  });
});

describe('toCsv', () => {
  it('writes a header and escapes cells', () => {
    const rows = [{ a: 1, b: 'x,y' }, { a: null, c: 'say "hi"', d: { n: 1 } }, { b: 'line\nbreak' }];
    expect(toCsv(rows)).toBe('a,b,c,d\n1,"x,y",,\n,,"say ""hi""","{""n"":1}"\n,"line\nbreak",,\n');
  });

  it('can omit the header and handles no rows', () => {
    expect(toCsv([{ a: 1 }], ['a'], { header: false })).toBe('1\n');
    expect(toCsv([], [], { header: false })).toBe('');
  });
});

describe('columnsOf', () => {
  it('lists keys in first-seen order', () => {
    expect(columnsOf([{ b: 1 }, { a: 1, b: 2 }])).toEqual(['b', 'a']);
  });
});

describe('toTable', () => {
  it('aligns columns and formats values', () => {
    const table = toTable(
      [{ id: 1, name: 'Home' }, { id: 22, name: null }],
      [{ key: 'id', label: 'ID' }, { key: 'name', label: 'Name', format: (v) => v?.toUpperCase() }],
      plain,
    );
    expect(table).toBe('ID  Name\n1   HOME\n22');
  });
});

describe('pickColumns', () => {
  const preferred = [{ key: 'id', label: 'ID' }, { key: 'missing', label: 'Missing' }];

  it('keeps the preferred columns the rows have', () => {
    expect(pickColumns([{ id: 1, other: 2 }], preferred)).toEqual([{ key: 'id', label: 'ID' }]);
  });

  it('falls back to every scalar column', () => {
    expect(pickColumns([{ a: 1, b: { c: 1 }, d: null }], preferred)).toEqual([{ key: 'a', label: 'a' }, { key: 'd', label: 'd' }]);
  });
});

describe('writeError', () => {
  it('writes text with the hint', () => {
    const stderr = capture();
    const code = writeError(stderr, new UsageError('Bad.', { hint: 'Do this.' }), { format: 'text', chalk: plain });
    expect(code).toBe(2);
    expect(stderr.text).toBe('Error: Bad.\nDo this.\n');
  });

  it('writes JSON', () => {
    const stderr = capture();
    writeError(stderr, new CliError('Down.', { status: 503, code: 'api_error' }), { format: 'json', chalk: plain });
    expect(JSON.parse(stderr.text)).toEqual({ error: { code: 'api_error', message: 'Down.', status: 503 } });
  });

  it('wraps unexpected errors', () => {
    const stderr = capture();
    expect(writeError(stderr, new Error('boom'), { format: 'text', chalk: plain })).toBe(1);
    expect(stderr.text).toBe('Error: Unexpected error: boom\n');
  });
});
