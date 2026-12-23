import { CliError, UsageError } from '../errors.js';
import { toTable } from '../output.js';
import { action } from '../runtime.js';

/** Davis Instruments' public status page (hostedstatus.com) for WeatherLink services. */
export const STATUS_URL = 'https://0886445102835570.hostedstatus.com/1.0/status/600712dea9c1290530967bc6';

/** wlbot's short service names and the names Davis's status page uses. */
export const SERVICES = Object.freeze({
  api: 'APIs and Data Feeds',
  dataingest: 'Data Ingestion',
  mobile: 'Mobile Applications',
  syscomms: 'System Communication',
  website: 'WeatherLink Website',
});

/** Fetches the status of every WeatherLink service. */
export async function fetchServices(io, timeoutMs) {
  let response;
  try {
    response = await io.fetch(STATUS_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw new CliError(timedOut
      ? `The status page did not answer within ${timeoutMs / 1000}s.`
      : `Could not reach the Davis status page: ${error?.cause?.code || error?.message}.`, { code: timedOut ? 'timeout' : 'network', cause: error });
  }
  if (!response.ok) {
    throw new CliError(`The Davis status page returned HTTP ${response.status}.`, { code: 'api_error', status: response.status });
  }
  let body;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  if (!Array.isArray(body?.result?.status)) {
    throw new CliError('The Davis status page returned data in an unexpected format.', { code: 'bad_response' });
  }
  return body.result.status;
}

export function registerStatusCommand(program, io) {
  program.command('status')
    .summary('Show whether Davis Instruments\' WeatherLink services are up.')
    .argument('[services...]', `services to show: ${Object.keys(SERVICES).join(', ')} (default: all)`)
    .action(action(io, async (ctx, names) => {
      const unknown = names.filter((name) => !Object.hasOwn(SERVICES, name.toLowerCase()) && name.toLowerCase() !== 'all');
      if (unknown.length) {
        throw new UsageError(`Unknown service: ${unknown.join(', ')}. Choose from ${Object.keys(SERVICES).join(', ')}.`);
      }

      const spinner = ctx.spinner('Checking WeatherLink status');
      let all;
      try {
        all = await fetchServices(io, ctx.opts.timeout * 1000);
      } finally {
        spinner.stop();
      }

      const wanted = names.map((name) => name.toLowerCase()).filter((name) => name !== 'all');
      const services = wanted.length ? all.filter((service) => wanted.some((name) => SERVICES[name] === service.name)) : all;
      if (services.length === 0) {
        throw new CliError(`The status page no longer lists ${wanted.map((name) => SERVICES[name]).join(', ')}.`, { code: 'bad_response' });
      }

      const color = (row) => {
        const code = Number(row.status_code);
        if (code === 100) {
          return ctx.chalk.green(row.status);
        }
        return code >= 400 ? ctx.chalk.red(row.status) : ctx.chalk.yellow(row.status);
      };
      ctx.emit({ services }, {
        text: (data) => toTable(data.services, [
          { key: 'name', label: 'Service' },
          { key: 'status', label: 'Status', format: (_, row) => color(row) },
        ], ctx.chalk),
        csv: (data) => data.services.map(({ name, status, status_code }) => ({ name, status, status_code })),
      });
    }));
}
