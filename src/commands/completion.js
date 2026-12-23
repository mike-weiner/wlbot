import { SETTINGS } from '../config.js';
import { UsageError } from '../errors.js';
import { SERVICES } from './status.js';

export const SHELLS = ['bash', 'zsh', 'fish'];

/** Extra words to complete for a command's positional arguments. */
const ARGUMENT_WORDS = {
  status: Object.keys(SERVICES),
  'config set': Object.keys(SETTINGS),
  'config unset': Object.keys(SETTINGS),
  completion: SHELLS,
};

const flagsOf = (option) => [option.short, option.long].filter(Boolean);

/** Walks the command tree into a flat list of command paths with their options and subcommands. */
export function describeTree(program) {
  const nodes = [];
  const visit = (command, path) => {
    const help = command.createHelp();
    const subs = help.visibleCommands(command).filter((sub) => sub.parent === command);
    nodes.push({
      path,
      description: command.summary() || command.description().split('\n')[0],
      names: subs.flatMap((sub) => [sub.name(), ...sub.aliases()]),
      subs,
      options: help.visibleOptions(command),
    });
    for (const sub of subs) {
      visit(sub, path ? `${path} ${sub.name()}` : sub.name());
    }
  };
  visit(program, '');
  return nodes;
}

const quoteWords = (words) => words.join(' ').replaceAll('"', '');
const casePattern = (values) => values.map((value) => `"${value}"`).join('|');

function bashScript(program) {
  const nodes = describeTree(program);
  const globalOptions = nodes[0].options;
  const valueOptions = nodes.flatMap((node) => node.options).filter((option) => option.required || option.optional);
  const choiceOptions = valueOptions.filter((option) => option.argChoices?.length);
  const paths = nodes.map((node) => node.path).filter(Boolean);
  const aliasPaths = nodes.flatMap((node) => node.subs.flatMap((sub) => sub.aliases().map((alias) => [node.path ? `${node.path} ${alias}` : alias, node.path ? `${node.path} ${sub.name()}` : sub.name()])));

  const lines = [
    '# wlbot completion for bash. Add to ~/.bashrc:  source <(wlbot completion bash)',
    '_wlbot() {',
    '  local cur="${COMP_WORDS[COMP_CWORD]}" prev="${COMP_WORDS[COMP_CWORD-1]}"',
    '  local path="" next word skip=0 i words',
    '  for ((i = 1; i < COMP_CWORD; i++)); do',
    '    word="${COMP_WORDS[i]}"',
    '    if ((skip)); then skip=0; continue; fi',
    '    case "$word" in',
    `      ${casePattern([...new Set(valueOptions.flatMap(flagsOf))])}) skip=1 ;;`,
    '      -*) ;;',
    '      *)',
    '        next="${path:+$path }$word"',
    '        case "$next" in',
    ...aliasPaths.map(([alias, real]) => `          "${alias}") path="${real}" ;;`),
    `          ${casePattern(paths)}) path="$next" ;;`,
    '        esac ;;',
    '    esac',
    '  done',
    '  case "$prev" in',
    ...choiceOptions.map((option) => `    ${casePattern(flagsOf(option))}) COMPREPLY=($(compgen -W "${quoteWords(option.argChoices)}" -- "$cur")); return ;;`),
    `    ${casePattern([...new Set(valueOptions.filter((option) => !option.argChoices?.length).flatMap(flagsOf))])}) return ;;`,
    '  esac',
    '  case "$path" in',
    ...nodes.map((node) => {
      const options = node.path ? [...node.options, ...globalOptions] : node.options;
      const words = [...node.names, ...(ARGUMENT_WORDS[node.path] ?? []), ...new Set(options.flatMap(flagsOf))];
      return `    "${node.path}") words="${quoteWords(words)}" ;;`;
    }),
    '  esac',
    '  COMPREPLY=($(compgen -W "$words" -- "$cur"))',
    '}',
    'complete -F _wlbot wlbot',
  ];
  return `${lines.join('\n')}\n`;
}

function zshScript(program) {
  return [
    '#compdef wlbot',
    '# wlbot completion for zsh. Add to ~/.zshrc:  source <(wlbot completion zsh)',
    'autoload -U +X bashcompinit && bashcompinit',
    bashScript(program).split('\n').slice(1).join('\n'),
  ].join('\n');
}

const fishQuote = (text) => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

function fishScript(program) {
  const nodes = describeTree(program);
  const lines = ['# wlbot completion for fish. Save to ~/.config/fish/completions/wlbot.fish:  wlbot completion fish > ~/.config/fish/completions/wlbot.fish', 'complete -c wlbot -f'];
  for (const node of nodes) {
    const parts = node.path ? node.path.split(' ') : [];
    const childNames = node.subs.map((sub) => sub.name());
    const conditions = [
      parts.length === 0 ? '__fish_use_subcommand' : `__fish_seen_subcommand_from ${parts.at(-1)}`,
      ...(parts.length && childNames.length ? [`not __fish_seen_subcommand_from ${childNames.join(' ')}`] : []),
    ];
    const condition = conditions.join('; and ');
    for (const sub of node.subs) {
      lines.push(`complete -c wlbot -n ${fishQuote(condition)} -a ${fishQuote(sub.name())} -d ${fishQuote(sub.summary() || sub.description().split('\n')[0])}`);
    }
    for (const word of ARGUMENT_WORDS[node.path] ?? []) {
      lines.push(`complete -c wlbot -n ${fishQuote(`__fish_seen_subcommand_from ${parts.at(-1)}`)} -a ${fishQuote(word)}`);
    }
    for (const option of node.options) {
      const flags = [option.short && `-s ${option.short.slice(1)}`, option.long && `-l ${option.long.slice(2)}`].filter(Boolean).join(' ');
      const value = option.argChoices?.length ? ` -x -a ${fishQuote(option.argChoices.join(' '))}` : option.required || option.optional ? ' -r' : '';
      const scope = node.path ? ` -n ${fishQuote(`__fish_seen_subcommand_from ${parts.at(-1)}`)}` : '';
      lines.push(`complete -c wlbot${scope} ${flags}${value} -d ${fishQuote(option.description)}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export function registerCompletionCommand(program, io) {
  program.command('completion')
    .summary('Print a shell completion script for bash, zsh or fish.')
    .argument('<shell>', `the shell: ${SHELLS.join(', ')}`)
    .addHelpText('after', '\nExamples:\n  source <(wlbot completion bash)     # in ~/.bashrc\n  source <(wlbot completion zsh)      # in ~/.zshrc\n  wlbot completion fish > ~/.config/fish/completions/wlbot.fish')
    .action((shell) => {
      const generate = { bash: bashScript, zsh: zshScript, fish: fishScript }[shell];
      if (!generate) {
        throw new UsageError(`Unsupported shell "${shell}". Choose from ${SHELLS.join(', ')}.`);
      }
      io.stdout.write(generate(program));
    });
}
