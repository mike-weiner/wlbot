import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import { formatFromArgs } from '../src/cli.js';
import { CREDENTIALS, wlbot } from './helpers.js';

const { version } = createRequire(import.meta.url)('../package.json');

describe('version and help', () => {
  it.each(['-v', '--version'])('%s prints the package version', async (flag) => {
    const result = await wlbot([flag]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`${version}\n`);
  });

  it('-V explains the change', async () => {
    const result = await wlbot(['-V'], { stdoutTTY: true });
    expect(result.code).toBe(2);
    expect(result.stderr).toBe("Error: unknown option '-V'\nUse -v or --version.\n");
  });

  it.each([['-h'], ['--help'], ['help'], ['help', 'historic'], ['historic', '--help']])('%s prints help and exits 0', async (...args) => {
    const result = await wlbot(args);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Usage: wlbot');
  });

  it('shows global options in command help', async () => {
    const { stdout } = await wlbot(['current', '--help']);
    expect(stdout).toContain('Global Options:');
    expect(stdout).toContain('-o, --output <format>');
  });

  it('prints help to stderr with a usage exit code when no command is given', async () => {
    const result = await wlbot([]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Usage: wlbot');
  });
});

describe('usage errors', () => {
  it('suggests commands for typos', async () => {
    const result = await wlbot(['curent'], { stdoutTTY: true });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("unknown command 'curent'");
    expect(result.stderr).toContain('Did you mean current?');
  });

  it('reports Commander errors as JSON when output is JSON', async () => {
    const result = await wlbot(['current', '--output', 'xml']);
    expect(result.code).toBe(2);
    expect(result.errorJson().error).toMatchObject({ code: 'usage', status: null });
    expect(result.errorJson().error.message).toMatch(/Allowed choices are text, json, csv/);
  });

  it('rejects --json together with another --output', async () => {
    const result = await wlbot(['stations', '--json', '-o', 'csv'], { env: CREDENTIALS });
    expect(result.code).toBe(2);
    expect(result.errorJson().error.message).toBe('--json conflicts with --output csv.');
  });

  it('falls back to the argument-derived format when --output conflicts', async () => {
    const result = await wlbot(['stations', '-o', 'csv', '--json'], { env: CREDENTIALS });
    expect(result.stderr).toBe('Error: --json conflicts with --output csv.\n');
  });

  it('validates --timeout and --units', async () => {
    expect((await wlbot(['stations', '--timeout', '0'])).code).toBe(2);
    expect((await wlbot(['stations', '--units', 'kelvin'])).code).toBe(2);
  });

  it('explains removed flags and commands', async () => {
    const raw = await wlbot(['stations', '-r'], { stdoutTTY: true });
    expect(raw.stderr).toContain('--raw was replaced by --json');

    const list = await wlbot(['config', 'show', '-l'], { stdoutTTY: true });
    expect(list.stderr).toContain('config show --show-secrets');

    const historic = await wlbot(['historic', '1', '1700000000', '1700003600'], { stdoutTTY: true });
    expect(historic.stderr).toContain('--from <time> --to <time>');
  });

  it.each([
    [['weather', 'current', '1'], 'wlbot current [station-id]'],
    [['weather', 'historic', '1', '2', '3'], 'wlbot historic [station-id] --from <time> --to <time>'],
    [['metadata', 'mine', '--raw'], 'wlbot stations'],
    [['metadata', 'stations', '1,2'], 'wlbot stations <station-ids...>'],
    [['metadata', 'catalog'], 'wlbot catalog'],
  ])('wlbot %j names its replacement', async (args, replacement) => {
    const result = await wlbot(args, { stdoutTTY: true });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(`was replaced by \`${replacement}\``);
  });

  it('reports removed command groups', async () => {
    const result = await wlbot(['metadata']);
    expect(result.errorJson().error).toMatchObject({ code: 'removed_command', message: '`wlbot metadata` was removed in wlbot 2.0.' });
  });

  it('colors errors on a terminal unless disabled', async () => {
    const colored = await wlbot(['current'], { stdoutTTY: true, env: { NO_COLOR: '' } });
    const plain = await wlbot(['current', '--no-color'], { stdoutTTY: true, env: { NO_COLOR: '' } });
    expect(colored.stderr).toContain('\u001b[');
    expect(plain.stderr).not.toContain('\u001b[');
  });
});

describe('formatFromArgs', () => {
  it.each([
    [['--json'], 'json'],
    [['-o', 'csv'], 'csv'],
    [['--output', 'text'], 'text'],
    [['--output=csv'], 'csv'],
    [['-ojson'], 'json'],
    [['-o', 'xml'], 'text'],
    [[], 'text'],
  ])('%j is %s on a terminal', (args, expected) => {
    expect(formatFromArgs(args, { isTTY: true })).toBe(expected);
  });

  it('defaults to JSON when piped', () => {
    expect(formatFromArgs([], { isTTY: false })).toBe('json');
  });
});
