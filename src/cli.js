import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';

import { Command, CommanderError, InvalidArgumentError, Option } from 'commander';

import { registerCatalogCommand } from './commands/catalog.js';
import { registerCompletionCommand } from './commands/completion.js';
import { registerConfigCommand } from './commands/config.js';
import { registerCurrentCommand } from './commands/current.js';
import { registerEtCommand } from './commands/et.js';
import { registerHistoricCommand } from './commands/historic.js';
import { legacyHint, registerLegacyCommands } from './commands/legacy.js';
import { registerListCommands } from './commands/lists.js';
import { registerStatusCommand } from './commands/status.js';
import { EXIT } from './errors.js';
import { FORMATS, resolveFormat, toJson, writeError } from './output.js';
import { createChalk } from './runtime.js';

export const { version } = createRequire(import.meta.url)('../package.json');

/** The real process, used unless a caller (such as a test) overrides parts of it. */
function processIO() {
  return {
    env: process.env,
    stdout: process.stdout,
    stderr: process.stderr,
    stdin: process.stdin,
    fetch: globalThis.fetch,
    now: () => Date.now(),
    sleep: (ms, signal) => delay(ms, undefined, { signal }),
    onInterrupt: () => {
      const controller = new AbortController();
      process.once('SIGINT', () => controller.abort());
      return controller.signal;
    },
  };
}

export const positiveSeconds = (value) => {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new InvalidArgumentError('Must be a positive number of seconds.');
  }
  return seconds;
};

/**
 * The output format to use for errors Commander reports while parsing, before any
 * command runs. Mirrors resolveFormat() using only the raw arguments.
 */
export function formatFromArgs(args, stdout) {
  for (const [i, arg] of args.entries()) {
    if (arg === '--json') {
      return 'json';
    }
    const value = arg === '-o' || arg === '--output' ? args[i + 1] : /^(?:-o|--output=)(.+)$/.exec(arg)?.[1];
    if (FORMATS.includes(value)) {
      return value;
    }
  }
  return stdout.isTTY ? 'text' : 'json';
}

/** Builds the wlbot command tree. */
export function buildProgram(io, { errorFormat = 'text', color = true } = {}) {
  const program = new Command('wlbot');
  const chalk = createChalk(io, color);

  program
    .description('A command-line client for the Davis Instruments WeatherLink v2 API.')
    .usage('[options] <command>')
    .configureHelp({ showGlobalOptions: true })
    .configureOutput({
      writeOut: (text) => io.stdout.write(text),
      writeErr: (text) => io.stderr.write(text),
      outputError: (text, write) => {
        const message = text.replace(/^error:\s*/i, '').trim();
        const hint = legacyHint(message) ?? 'Run `wlbot --help` for usage.';
        write(errorFormat === 'json'
          ? `${toJson({ error: { code: 'usage', message, status: null, hint } })}\n`
          : `${chalk.red.bold('Error:')} ${message}\n${chalk.dim(hint)}\n`);
      },
    })
    .exitOverride()
    .showSuggestionAfterError();

  program.optionsGroup('Global Options:')
    .version(version, '-v, --version', 'print the wlbot version')
    .helpOption('-h, --help', 'show help for a command')
    .addOption(new Option('-o, --output <format>', 'output format (default: text on a terminal, json when piped)').choices(FORMATS))
    .addOption(new Option('--json', 'shorthand for --output json'))
    .addOption(new Option('-u, --units <system>', 'units for text output (default: the units setting)').choices(['imperial', 'metric']))
    .addOption(new Option('--timeout <seconds>', 'seconds to wait for each request').argParser(positiveSeconds).default(30))
    .addOption(new Option('--no-color', 'disable colored output'));

  program.commandsGroup('Weather data:');
  registerCurrentCommand(program, io);
  registerHistoricCommand(program, io);
  registerEtCommand(program, io);

  program.commandsGroup('Metadata:');
  registerListCommands(program, io);
  registerCatalogCommand(program, io);

  program.commandsGroup('Other:');
  registerStatusCommand(program, io);
  registerConfigCommand(program, io);
  registerCompletionCommand(program, io);
  program.helpCommand('help [command]', 'show help for a command');

  registerLegacyCommands(program);

  program.addHelpText('after', [
    '',
    'Output:',
    '  JSON output is the WeatherLink API response, unchanged. Errors go to stderr, so',
    '  stdout always holds exactly one JSON document: wlbot current --json | jq .sensors',
    '',
    'Exit codes:',
    '  0 success, 1 request failed (API or network error), 2 usage or configuration error',
    '',
    'Get started:',
    '  wlbot config set api-key <key>',
    '  wlbot config set api-secret',
    '  wlbot stations',
    '  wlbot config set station <station-id>',
    '  wlbot current',
  ].join('\n'));

  return program;
}

/**
 * Runs wlbot and returns its exit code. Pass `io` to replace parts of the process
 * (environment, streams, fetch, clock), as the tests do.
 *
 * @param {string[]} argv Arguments in process.argv form: node, script, then wlbot's arguments.
 * @param {Partial<import('./runtime.js').IO>} [io]
 */
export async function run(argv, io = {}) {
  const fullIO = { ...processIO(), ...io };
  const errorFormat = formatFromArgs(argv.slice(2), fullIO.stdout);
  const program = buildProgram(fullIO, { errorFormat, color: !argv.includes('--no-color') });

  try {
    await program.parseAsync(argv);
    return EXIT.OK;
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.exitCode === 0 ? EXIT.OK : EXIT.USAGE;
    }
    let format = errorFormat;
    try {
      format = resolveFormat(program.opts(), fullIO.stdout);
    } catch {
      // Conflicting format options; report in the format the arguments suggest.
    }
    return writeError(fullIO.stderr, error, { format, chalk: createChalk(fullIO, program.opts().color) });
  }
}
