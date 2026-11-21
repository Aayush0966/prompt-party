// FLUX.2 klein 4B model files for ComfyUI. Sizes are exact so a finished
// download can be told apart from a partial one; partial downloads resume.
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const MODELS = [
  {
    folder: 'diffusion_models',
    name: 'flux-2-klein-4b-fp8.safetensors',
    bytes: 4070624520,
    url: 'https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8/resolve/main/flux-2-klein-4b-fp8.safetensors',
  },
  {
    folder: 'text_encoders',
    name: 'qwen_3_4b.safetensors',
    bytes: 8044982048,
    url: 'https://huggingface.co/Comfy-Org/Flux-2-Klein-4B/resolve/main/split_files/text_encoders/qwen_3_4b.safetensors',
  },
  {
    folder: 'vae',
    name: 'flux2-vae.safetensors',
    bytes: 336211292,
    url: 'https://huggingface.co/Comfy-Org/Flux-2-Klein-4B/resolve/main/split_files/vae/flux2-vae.safetensors',
  },
];

export function modelPath(comfyDir, model) {
  return join(comfyDir, 'models', model.folder, model.name);
}

export function isComplete(comfyDir, model) {
  const file = modelPath(comfyDir, model);
  return existsSync(file) && statSync(file).size === model.bytes;
}

const gb = (bytes) => `${(bytes / 1e9).toFixed(2)} GB`;

export async function ensureModels(comfyDir, log = console.log) {
  for (const model of MODELS) {
    if (isComplete(comfyDir, model)) {
      log(`Model ready: ${model.name}`);
      continue;
    }
    await download(model, modelPath(comfyDir, model), log);
  }
}

async function download(model, dest, log) {
  mkdirSync(dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  let have = existsSync(part) ? statSync(part).size : 0;
  if (have > model.bytes) {
    rmSync(part);
    have = 0;
  }
  const res = await fetch(model.url, { headers: have ? { Range: `bytes=${have}-` } : {} });
  if (have && res.status === 200) have = 0; // server ignored Range: start over
  if (!res.ok && res.status !== 206) throw new Error(`Download of ${model.name} failed: HTTP ${res.status}`);

  log(`Downloading ${model.name} (${gb(model.bytes)})${have ? `, resuming at ${gb(have)}` : ''}`);
  let done = have;
  let nextReport = have + model.bytes * 0.05;
  const progress = new Transform({
    transform(chunk, _encoding, callback) {
      done += chunk.length;
      if (done >= nextReport) {
        log(`  ${model.name}: ${Math.floor((done / model.bytes) * 100)}%`);
        nextReport += model.bytes * 0.05;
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
