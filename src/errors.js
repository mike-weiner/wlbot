/**
 * Exit codes used by every wlbot command.
 *
 *   0  success
 *   1  the request failed (API error, network error, unexpected response)
 *   2  the command was used incorrectly (bad arguments, missing or invalid configuration)
 */
export const EXIT = Object.freeze({ OK: 0, ERROR: 1, USAGE: 2 });

/** An error wlbot reports to the user: a message, an optional hint and an exit code. */
export class CliError extends Error {
  constructor(message, { exitCode = EXIT.ERROR, code = 'error', status = null, hint = null, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'CliError';
    this.exitCode = exitCode;
    this.code = code;
    this.status = status;
    this.hint = hint;
  }

  /** The shape written to stderr when output is JSON. */
  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        status: this.status,
        ...(this.hint ? { hint: this.hint } : {}),
      },
    };
  }
}

/** The command was used incorrectly. Exits with 2. */
export class UsageError extends CliError {
  constructor(message, { code = 'usage', hint = null } = {}) {
    super(message, { exitCode: EXIT.USAGE, code, hint });
    this.name = 'UsageError';
  }
}
