import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

export const VERSION = '1.0.0';

export const USAGE = `Usage: node worker/bin/prompt-party-worker.mjs --relay <url> --room <code> [options]

  --relay <url>      Relay address the host gave you (or PARTY_RELAY_URL)
  --room <code>      Room code the host gave you (or PARTY_ROOM_CODE)
  --name <name>      Name shown to the host (default: this computer's name)
  --comfy-dir <dir>  Where ComfyUI lives (default: ~/.prompt-party/ComfyUI, or COMFYUI_DIR)
  --port <port>      Local ComfyUI port (default: 8188)

Environment: PYTHON (python executable), TORCH_INDEX_URL (CUDA wheel index for PyTorch).`;

export function parseArgs(argv, env = process.env) {
  const opts = {
    relay: env.PARTY_RELAY_URL,
    room: env.PARTY_ROOM_CODE,
    name: hostname(),
    comfyDir: env.COMFYUI_DIR || join(homedir(), '.prompt-party', 'ComfyUI'),
    port: 8188,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new Error(`${flag} needs a value`);
      return next;
    };
    if (flag === '--help' || flag === '-h') opts.help = true;
    else if (flag === '--relay') opts.relay = value();
    else if (flag === '--room') opts.room = value();
    else if (flag === '--name') opts.name = value();
    else if (flag === '--comfy-dir') opts.comfyDir = value();
    else if (flag === '--port') opts.port = Number(value());
    else throw new Error(`unknown option ${flag}`);
  }
  if (!opts.help && (!opts.relay || !opts.room)) {
    throw new Error(`--relay and --room are required.\n\n${USAGE}`);
  }
  return opts;
}
