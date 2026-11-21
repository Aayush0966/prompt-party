import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { MODELS, isComplete, modelPath } from './catalog.mjs';

const PROGRESS_STEP = 0.05;
const gb = (bytes) => `${(bytes / 1e9).toFixed(2)} GB`;

export async function ensureModels(comfyDir, log) {
  for (const model of MODELS) {
    if (isComplete(comfyDir, model)) {
      log(`Model ready: ${model.name}`);
      continue;
    }
    await download(model, modelPath(comfyDir, model), log);
  }
}

// Downloads into `<file>.part` and renames only after the size matches, so an
// interrupted run never leaves a file that looks complete.
async function download(model, dest, log) {
  mkdirSync(dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  let have = existsSync(part) ? statSync(part).size : 0;
  if (have > model.bytes) {
    rmSync(part);
    have = 0;
  }
  const res = await fetch(model.url, { headers: have ? { Range: `bytes=${have}-` } : {} });
  if (have && res.status === 200) have = 0;
  if (!res.ok && res.status !== 206) throw new Error(`Download of ${model.name} failed: HTTP ${res.status}`);

  log(`Downloading ${model.name} (${gb(model.bytes)})${have ? `, resuming at ${gb(have)}` : ''}`);
  let done = have;
  let nextReport = have + model.bytes * PROGRESS_STEP;
  const progress = new Transform({
    transform(chunk, _encoding, callback) {
      done += chunk.length;
      if (done >= nextReport) {
        log(`  ${model.name}: ${Math.floor((done / model.bytes) * 100)}%`);
        nextReport += model.bytes * PROGRESS_STEP;
      }
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body), progress, createWriteStream(part, { flags: have ? 'a' : 'w' }));

  const size = statSync(part).size;
  if (size !== model.bytes) throw new Error(`${model.name} is ${size} bytes, expected ${model.bytes}. Run the worker again to resume.`);
  renameSync(part, dest);
  log(`Model ready: ${model.name}`);
}
