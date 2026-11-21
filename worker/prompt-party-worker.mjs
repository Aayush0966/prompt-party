#!/usr/bin/env node
// Prompt Party GPU worker. Run it on the laptop that donates its GPU:
//
//   node worker/prompt-party-worker.mjs --relay https://<relay> --room <ROOM_CODE>
//
// First run clones ComfyUI, builds its Python environment and downloads the
// FLUX.2 klein 4B files (about 12.5 GB; resumable). Then it starts ComfyUI on
// 127.0.0.1 and dials OUT to the relay. No inbound port is opened.
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { ComfyClient, ensureComfyUI, generateImage, startComfyUI } from './comfy.mjs';
import { ensureModels } from './models.mjs';

const VERSION = '1.0.0';
const HEARTBEAT_MS = 15_000;
const MAX_BACKOFF_MS = 30_000;
const WS_OPEN = 1;

const USAGE = `Usage: node worker/prompt-party-worker.mjs --relay <url> --room <code> [options]

  --relay <url>      Relay address the host gave you (or PARTY_RELAY_URL)
  --room <code>      Room code the host gave you (or PARTY_ROOM_CODE)
  --name <name>      Name shown to the host (default: this computer's name)
  --comfy-dir <dir>  Where ComfyUI lives (default: ~/.prompt-party/ComfyUI, or COMFYUI_DIR)
  --port <port>      Local ComfyUI port (default: 8188)

Environment: PYTHON (python executable), TORCH_INDEX_URL (CUDA wheel index for PyTorch).`;

function parseArgs(argv) {
  const opts = {
    relay: process.env.PARTY_RELAY_URL,
    room: process.env.PARTY_ROOM_CODE,
    name: hostname(),
    comfyDir: process.env.COMFYUI_DIR || join(homedir(), '.prompt-party', 'ComfyUI'),
    port: 8188,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${flag} needs a value`);
      return v;
    };
    if (flag === '--help' || flag === '-h') opts.help = true;
    else if (flag === '--relay') opts.relay = value();
    else if (flag === '--room') opts.room = value();
    else if (flag === '--name') opts.name = value();
    else if (flag === '--comfy-dir') opts.comfyDir = value();
    else if (flag === '--port') opts.port = Number(value());
    else throw new Error(`unknown option ${flag}`);
  }
  return opts;
}

function socketUrl(relay, room, name) {
  const url = new URL(relay);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  url.pathname = '/worker';
  url.search = `?room=${encodeURIComponent(room)}&name=${encodeURIComponent(name)}`;
  return url.toString();
}

function connectRelay({ relay, room, name, client, log }) {
  let delay = 1000;
  let failures = 0;

  const open = () => {
    const ws = new WebSocket(socketUrl(relay, room, name));
    let heartbeat;

    const send = (message) => {
      if (ws.readyState === WS_OPEN) ws.send(JSON.stringify(message));
    };

    ws.onopen = () => {
      delay = 1000;
      failures = 0;
      log(`Connected to the relay as "${name}". Waiting for jobs.`);
      send({ type: 'hello', name, version: VERSION });
      heartbeat = setInterval(() => send({ type: 'ping' }), HEARTBEAT_MS);
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg.type === 'pong') return;
      if (msg.type !== 'job') return;
      const started = Date.now();
      generateImage(client, msg)
        .then((image) => {
          send({ type: 'result', jobId: msg.jobId, image });
          log(`Job ${msg.jobId} (${msg.mode}) done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
        })
        .catch((err) => {
          log(`Job ${msg.jobId} failed: ${err.message}`);
          send({ type: 'error', jobId: msg.jobId, error: String(err.message).slice(0, 200) });
        });
    };

    ws.onclose = () => {
      clearInterval(heartbeat);
      failures++;
      if (failures === 3) log('Still cannot reach the relay. Check --relay and --room with the host.');
      log(`Disconnected from the relay. Retrying in ${delay / 1000}s.`);
      setTimeout(open, delay);
      delay = Math.min(delay * 2, MAX_BACKOFF_MS);
    };

    ws.onerror = () => {
      // onclose always follows; it handles the retry.
    };
  };

  open();
}

async function waitForComfyUI(client, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await client.ready()) return true;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return false;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node 22 or newer is required (global WebSocket).');
  if (!opts.relay || !opts.room) throw new Error(`--relay and --room are required.\n\n${USAGE}`);

  const log = (message) => console.log(`[${new Date().toLocaleTimeString()}] ${message}`);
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
  if (!(await waitForComfyUI(client, 5 * 60_000))) throw new Error(`ComfyUI did not start. See ${logFile}`);
  log('ComfyUI is ready.');

  // Loading the models into VRAM takes ~20 s on the first job. Pay that now, before
  // the relay can route a real prompt here, so the game's 25 s wait is never used up.
  log('Warming up the model (the first run takes a while)...');
  const warmStart = Date.now();
  try {
    await generateImage(client, { jobId: 'warm-up', mode: 'text', prompt: 'warm-up', width: 512, height: 512, seed: 1 });
    log(`Warm-up done in ${((Date.now() - warmStart) / 1000).toFixed(1)}s`);
  } catch (err) {
    log(`Warm-up failed: ${err.message}. The first real job may be slow.`);
  }

  connectRelay({ relay: opts.relay, room: opts.room, name: opts.name, client, log });
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
