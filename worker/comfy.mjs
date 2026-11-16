// ComfyUI side of the worker: install, start, the FLUX.2 klein 4B graphs, and
// the HTTP calls that run a job. Graphs follow ComfyUI's own FLUX.2 Klein 4B
// distilled templates: euler sampler, 4 steps, CFG 1.0 (guidance 1.0).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const COMFY_REPO = 'https://github.com/comfyanonymous/ComfyUI.git';
const UNET = 'flux-2-klein-4b-fp8.safetensors';
const TEXT_ENCODER = 'qwen_3_4b.safetensors';
const VAE = 'flux2-vae.safetensors';
const STEPS = 4;
const CFG = 1.0;
export const OUTPUT_NODE = '13';
const RUN_TIMEOUT_MS = 180_000;
const CLIENT_ID = 'prompt-party-worker';

// ---------- graphs (ComfyUI API format) ----------

function baseNodes({ prompt, width, height, seed }) {
  return {
    1: { class_type: 'UNETLoader', inputs: { unet_name: UNET, weight_dtype: 'default' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: TEXT_ENCODER, type: 'flux2', device: 'default' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: VAE } },
    4: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['2', 0] } },
    5: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['4', 0] } },
    6: { class_type: 'EmptyFlux2LatentImage', inputs: { width, height, batch_size: 1 } },
    7: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    8: { class_type: 'Flux2Scheduler', inputs: { steps: STEPS, width, height } },
    9: { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['4', 0], negative: ['5', 0], cfg: CFG } },
    10: { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    11: {
      class_type: 'SamplerCustomAdvanced',
      inputs: { noise: ['10', 0], guider: ['9', 0], sampler: ['7', 0], sigmas: ['8', 0], latent_image: ['6', 0] },
    },
    12: { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    13: { class_type: 'PreviewImage', inputs: { images: ['12', 0] } },
  };
}

/** Text-to-image. */
export function textGraph(job) {
  return baseNodes(job);
}

/**
 * Img2img on a sketch: the sketch is encoded and attached as a reference latent
 * to both the positive and negative conditioning (the official FLUX.2 edit pattern).
 */
export function sketchGraph({ imageName, width, height, ...rest }) {
  const graph = baseNodes({ ...rest, width, height });
  graph[20] = { class_type: 'LoadImage', inputs: { image: imageName } };
  graph[21] = { class_type: 'ImageScale', inputs: { image: ['20', 0], upscale_method: 'lanczos', width, height, crop: 'center' } };
  graph[22] = { class_type: 'VAEEncode', inputs: { pixels: ['21', 0], vae: ['3', 0] } };
  graph[23] = { class_type: 'ReferenceLatent', inputs: { conditioning: ['4', 0], latent: ['22', 0] } };
  graph[24] = { class_type: 'ReferenceLatent', inputs: { conditioning: ['5', 0], latent: ['22', 0] } };
  graph[9].inputs.positive = ['23', 0];
  graph[9].inputs.negative = ['24', 0];
  return graph;
}

// ---------- install / start ----------

export function pythonCommand() {
  return process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
}

export function venvPython(dir) {
  return process.platform === 'win32' ? join(dir, '.venv', 'Scripts', 'python.exe') : join(dir, '.venv', 'bin', 'python');
}

function run(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', cwd });
  if (result.status !== 0) throw new Error(`"${cmd} ${args.join(' ')}" failed${result.error ? `: ${result.error.message}` : ` (exit ${result.status})`}`);
}

/** Clones ComfyUI and builds its virtualenv once. Returns the venv's python. */
export function ensureComfyUI(dir, log) {
  if (!existsSync(join(dir, 'main.py'))) {
    log(`Cloning ComfyUI into ${dir}`);
    run('git', ['clone', '--depth', '1', COMFY_REPO, dir]);
  }
  const py = venvPython(dir);
  const stamp = join(dir, '.venv', '.prompt-party-ready');
  if (!existsSync(stamp)) {
    if (!existsSync(py)) run(pythonCommand(), ['-m', 'venv', join(dir, '.venv')]);
    if (spawnSync(py, ['-c', 'import torch']).status !== 0) {
      log('Installing PyTorch (large download)');
      const args = ['-m', 'pip', 'install', 'torch', 'torchvision'];
      if (process.env.TORCH_INDEX_URL) args.push('--index-url', process.env.TORCH_INDEX_URL);
      run(py, args);
    }
    log('Installing ComfyUI requirements');
    run(py, ['-m', 'pip', 'install', '-r', join(dir, 'requirements.txt')]);
    writeFileSync(stamp, new Date().toISOString());
  }
  const cuda = spawnSync(py, ['-c', 'import torch, sys; sys.exit(0 if torch.cuda.is_available() else 1)']);
  if (cuda.status !== 0) {
    log('WARNING: PyTorch cannot see a CUDA GPU. Generation will be very slow or fail. Reinstall torch with TORCH_INDEX_URL set to the CUDA index from pytorch.org.');
  }
  return py;
}

/** Starts ComfyUI on 127.0.0.1 only. Output goes to a log file next to ComfyUI. */
export function startComfyUI(py, dir, port) {
  const logFile = join(dir, 'prompt-party-comfyui.log');
  const out = openSync(logFile, 'a');
  const child = spawn(py, ['main.py', '--listen', '127.0.0.1', '--port', String(port), '--disable-auto-launch'], {
    cwd: dir,
    stdio: ['ignore', out, out],
  });
  return { child, logFile };
}

// ---------- HTTP client ----------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class ComfyClient {
  constructor(baseUrl) {
    this.base = baseUrl.replace(/\/+$/, '');
  }

  async ready() {
    try {
      const res = await fetch(`${this.base}/system_stats`, { signal: AbortSignal.timeout(2000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** Uploads a sketch to ComfyUI's input folder. Returns the name LoadImage expects. */
  async upload(bytes, filename) {
    const form = new FormData();
    form.append('image', new Blob([bytes], { type: 'image/jpeg' }), filename);
    form.append('type', 'input');
    form.append('overwrite', 'true');
    const res = await fetch(`${this.base}/upload/image`, { method: 'POST', body: form });
    if (!res.ok) throw new Error(`ComfyUI upload failed: HTTP ${res.status}`);
    const json = await res.json();
    return json.subfolder ? `${json.subfolder}/${json.name}` : json.name;
  }

  /** Queues a graph and waits for its preview image. */
  async run(graph) {
    const res = await fetch(`${this.base}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: graph, client_id: CLIENT_ID }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`ComfyUI rejected the workflow: ${JSON.stringify(json.node_errors ?? json).slice(0, 300)}`);

    const id = json.prompt_id;
    const deadline = Date.now() + RUN_TIMEOUT_MS;
    for (;;) {
      if (Date.now() > deadline) throw new Error('ComfyUI took too long');
      await sleep(400);
      const history = await (await fetch(`${this.base}/history/${id}`)).json();
      const entry = history[id];
      if (!entry) continue;
      if (entry.status?.status_str === 'error') throw new Error(`ComfyUI failed: ${JSON.stringify(entry.status.messages ?? '').slice(0, 300)}`);
      const image = entry.outputs?.[OUTPUT_NODE]?.images?.[0];
      if (image) return image;
      if (entry.status?.completed) throw new Error('ComfyUI finished without an image');
    }
  }

  /** Fetches a finished image as JPEG, base64-encoded. ComfyUI transcodes it for us. */
  async jpegBase64(image) {
    const query = new URLSearchParams({ filename: image.filename, type: image.type, preview: 'jpeg;92' });
    if (image.subfolder) query.set('subfolder', image.subfolder);
    const res = await fetch(`${this.base}/view?${query}`);
    if (!res.ok) throw new Error(`ComfyUI image fetch failed: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer()).toString('base64');
  }
}

/** Runs one relay job end to end. Returns the JPEG as base64. */
export async function generateImage(client, job) {
  if (typeof job.prompt !== 'string' || !job.prompt.trim()) throw new Error('empty prompt');
  const dims = { width: job.width, height: job.height, seed: job.seed, prompt: job.prompt.trim() };
  let graph;
  if (job.mode === 'sketch') {
    if (typeof job.image !== 'string' || !job.image) throw new Error('sketch job without an image');
    const name = await client.upload(Buffer.from(job.image, 'base64'), `sketch-${String(job.jobId).replace(/[^\w-]/g, '')}.jpg`);
    graph = sketchGraph({ ...dims, imageName: name });
  } else if (job.mode === 'text') {
    graph = textGraph(dims);
  } else {
    throw new Error(`unknown mode ${job.mode}`);
  }
  const image = await client.run(graph);
  return client.jpegBase64(image);
}
