#!/usr/bin/env node

import { run } from './src/cli.js';

// `wlbot historic --output csv | head` closes stdout early; that is not an error.
process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') {
    process.exit(0);
  }
  throw error;
});

process.exitCode = await run(process.argv);
