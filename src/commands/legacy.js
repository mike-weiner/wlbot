import { UsageError } from '../errors.js';

/** wlbot 1.x commands and their wlbot 2.0 replacements. */
export const RENAMED_COMMANDS = Object.freeze({
  'metadata mine': 'wlbot stations',
  'metadata stations': 'wlbot stations <station-ids...>',
  'metadata catalog': 'wlbot catalog',
  'weather current': 'wlbot current [station-id]',
  'weather historic': 'wlbot historic [station-id] --from <time> --to <time>',
});

/** Hints for errors a wlbot 1.x invocation produces, matched against Commander's error message. */
const ERROR_HINTS = [
  [/unknown option '(-r|--raw)'/, '--raw was replaced by --json (or --output json) in wlbot 2.0.'],
  [/unknown option '-V'/, 'Use -v or --version.'],
  [/unknown option '(-l|--list)'/, '`wlbot config --list` was replaced by `wlbot config show --show-secrets` in wlbot 2.0.'],
  [/too many arguments for 'historic'/, 'In wlbot 2.0 the range is given with options: wlbot historic [station-id] --from <time> --to <time>.'],
];

/** A hint for a Commander error message, if it looks like a wlbot 1.x invocation. */
export function legacyHint(message) {
  return ERROR_HINTS.find(([pattern]) => pattern.test(message))?.[1] ?? null;
}

/**
 * Registers the wlbot 1.x command groups as hidden commands that explain what
 * replaced them, instead of failing with "unknown command".
 */
export function registerLegacyCommands(program) {
  for (const group of ['metadata', 'weather']) {
    program.command(group, { hidden: true })
      .argument('[args...]')
      .allowUnknownOption()
      .helpOption(false)
      .action((args) => {
        const replacement = RENAMED_COMMANDS[`${group} ${args[0]}`];
        const message = replacement
          ? `\`wlbot ${group} ${args[0]}\` was replaced by \`${replacement}\` in wlbot 2.0.`
          : `\`wlbot ${group}\` was removed in wlbot 2.0.`;
        throw new UsageError(message, { code: 'removed_command', hint: 'Run `wlbot --help` to see the current commands.' });
      });
  }
}
