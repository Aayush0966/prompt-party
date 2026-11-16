import { ComfyClient } from './comfy/client.mjs';
import { ensureComfyUI, startComfyUI } from './comfy/install.mjs';
import { generateImage } from './comfy/jobs.mjs';
import { VERSION } from './config.mjs';
import { log } from './log.mjs';
import { connectRelay } from './relay-client.mjs';
import { ensureModels } from './models/download.mjs';

const STARTUP_TIMEOUT_MS = 5 * 60_000;
const WARM_UP_JOB = { jobId: 'warm-up', mode: 'text', prompt: 'warm-up', width: 512, height: 512, seed: 1 };

export async function runWorker(opts) {
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node 22 or newer is required (global WebSocket).');
  log(`Prompt Party GPU worker ${VERSION}`);

  const py = ensureComfyUI(opts.comfyDir, log);
  await ensureModels(opts.comfyDir, log);

  const { child, logFile } = startComfyUI(py, opts.comfyDir, opts.port);
  const stop = () => {
    child.kill();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', (code) => {
    log(`ComfyUI exited (code ${code}). See ${logFile}`);
    process.exit(1);
  });

  const client = new ComfyClient(`http://127.0.0.1:${opts.port}`);
  log(`Starting ComfyUI (log: ${logFile})`);
  if (!(await client.waitUntilReady(STARTUP_TIMEOUT_MS))) throw new Error(`ComfyUI did not start. See ${logFile}`);
  log('ComfyUI is ready.');

  await warmUp(client);

  connectRelay({
    relay: opts.relay,
    room: opts.room,
    name: opts.name,
    runJob: (job) => generateImage(client, job),
    log,
  });
}

// Loading weights into VRAM costs ~20 s on the first job. Paying it before the
// relay can route a real prompt keeps that cost out of the game's wait.
async function warmUp(client) {
  log('Warming up the model (the first run takes a while)...');
  const started = Date.now();
  try {
    await generateImage(client, WARM_UP_JOB);
    log(`Warm-up done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } catch (err) {
    log(`Warm-up failed: ${err.message}. The first real job may be slow.`);
  }
}
