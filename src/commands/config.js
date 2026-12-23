import {
  SETTINGS, assertSettingKey, configFilePath, maskSecret, normalizeSetting, readConfigFile, writeConfigFile,
} from '../config.js';
import { UsageError } from '../errors.js';
import { toTable } from '../output.js';
import { action } from '../runtime.js';

/** Reads a value typed at the terminal without echoing it. */
export function promptHidden(io, question) {
  const { stdin, stderr } = io;
  stderr.write(question);
  return new Promise((resolve, reject) => {
    let value = '';
    const cleanup = () => {
      stdin.off('data', onData);
      stdin.setRawMode?.(false);
      stdin.pause();
      stderr.write('\n');
    };
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          cleanup();
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          reject(new UsageError('Cancelled.', { code: 'cancelled' }));
          return;
        }
        value = ch === '\u007f' || ch === '\b' ? value.slice(0, -1) : value + ch;
      }
    };
    stdin.setRawMode?.(true);
    stdin.setEncoding?.('utf8');
    stdin.on('data', onData);
    stdin.resume();
  });
}

async function readStdin(stdin) {
  let text = '';
  for await (const chunk of stdin) {
    text += chunk;
  }
  return text.trim();
}

function describeSettings(config, showSecrets) {
  return Object.fromEntries(Object.entries(config.settings).map(([key, { value, source }]) => [
    key,
    { value: SETTINGS[key].secret && !showSecrets ? maskSecret(value) : value ?? null, source },
  ]));
}

export function registerConfigCommand(program, io) {
  const config = program.command('config')
    .summary('Show and change wlbot settings.')
    .description([
      'Show and change wlbot settings.',
      '',
      'Each setting comes from its environment variable if set, else the config file, else its default:',
      ...Object.entries(SETTINGS).map(([key, spec]) => `  ${key.padEnd(11)} ${spec.env.padEnd(26)} ${spec.description}`),
    ].join('\n'));

  config.command('show', { isDefault: true })
    .summary('Show every setting, where it comes from and the config file path.')
    .option('--show-secrets', 'show the API key and secret in full')
    .action(action(io, async (ctx) => {
      const data = { file: ctx.config.file, settings: describeSettings(ctx.config, ctx.opts.showSecrets) };
      ctx.emit(data, {
        text: ({ file, settings }) => {
          const rows = Object.entries(settings).map(([key, { value, source }]) => ({ key, value, source }));
          return `${toTable(rows, [
            { key: 'key', label: 'Setting' },
            { key: 'value', label: 'Value', format: (value) => value ?? ctx.chalk.dim('(not set)') },
            { key: 'source', label: 'Source', format: (source, row) => (source === 'env' ? `env (${SETTINGS[row.key].env})` : source) },
          ], ctx.chalk)}\n\n${ctx.chalk.dim(`Config file: ${file}`)}`;
        },
        csv: ({ settings }) => Object.entries(settings).map(([key, { value, source }]) => ({ setting: key, value, source })),
      });
    }));

  config.command('set')
    .summary('Save a setting to the config file.')
    .description(`Save a setting to the config file.\n\nSettings: ${Object.keys(SETTINGS).join(', ')}.\nLeave out the value to type it at a hidden prompt or pipe it on stdin, which keeps secrets out of your shell history.`)
    .argument('<setting>', 'the setting to save')
    .argument('[value]', 'its value (default: read from a prompt or stdin)')
    .addHelpText('after', '\nExamples:\n  wlbot config set api-key abc123\n  wlbot config set api-secret          # prompts without echoing\n  wlbot config set station 12345\n  wlbot config set units metric')
    .action(action(io, async (ctx, key, rawValue) => {
      assertSettingKey(key);
      let input = rawValue;
      if (input === undefined) {
        input = io.stdin.isTTY ? await promptHidden(io, `${key}: `) : await readStdin(io.stdin);
      }
      const value = normalizeSetting(key, input);

      const file = configFilePath(io.env);
      const stored = readConfigFile(file);
      writeConfigFile(file, { ...stored, [key]: value });

      const { env } = SETTINGS[key];
      const overridden = Boolean(io.env[env]);
      ctx.emit({ file, setting: key, value: SETTINGS[key].secret ? maskSecret(value) : value, overridden_by_env: overridden }, {
        text: () => [
          `Saved ${key} to ${file}.`,
          ...(overridden ? [ctx.chalk.yellow(`Note: ${env} is set, so it takes precedence over the saved value.`)] : []),
        ].join('\n'),
      });
    }));

  config.command('unset')
    .summary('Remove a setting from the config file.')
    .argument('<setting>', 'the setting to remove')
    .action(action(io, async (ctx, key) => {
      assertSettingKey(key);
      const file = configFilePath(io.env);
      const stored = readConfigFile(file);
      const removed = Object.hasOwn(stored, key);
      if (removed) {
        delete stored[key];
        writeConfigFile(file, stored);
      }
      ctx.emit({ file, setting: key, removed }, {
        text: () => (removed ? `Removed ${key} from ${file}.` : `${key} was not set in ${file}.`),
      });
    }));

  config.command('path')
    .summary('Print the config file path.')
    .action(action(io, async (ctx) => {
      const file = configFilePath(io.env);
      ctx.emit({ file }, { text: () => file });
    }));
}
