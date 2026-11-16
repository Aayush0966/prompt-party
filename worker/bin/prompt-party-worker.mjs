#!/usr/bin/env node
// Run on the laptop that donates its GPU:
//   node worker/bin/prompt-party-worker.mjs --relay https://<relay> --room <ROOM_CODE>
import { USAGE, parseArgs } from '../src/config.mjs';
import { runWorker } from '../src/worker.mjs';

try {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
  } else {
    await runWorker(opts);
  }
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
