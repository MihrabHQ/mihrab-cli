#!/usr/bin/env node
import { main } from '../dist/src/cli.js';

main(process.argv.slice(2)).then(
  code => {
    process.exitCode = code;
  },
  err => {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`mihrab: ${msg}\n`);
    process.exitCode = 1;
  },
);
