import { spawn, spawnSync } from 'node:child_process';
import { existsSync, openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const COMFY_REPO = 'https://github.com/comfyanonymous/ComfyUI.git';

export function pythonCommand() {
  return process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
}

export function venvPython(dir) {
  return process.platform === 'win32' ? join(dir, '.venv', 'Scripts', 'python.exe') : join(dir, '.venv', 'bin', 'python');
}

function run(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', cwd });
  if (result.status !== 0) {
    throw new Error(`"${cmd} ${args.join(' ')}" failed${result.error ? `: ${result.error.message}` : ` (exit ${result.status})`}`);
  }
}

// The stamp file marks a finished install; a crash mid-install leaves no stamp,
// so the next run repeats the pip steps instead of trusting a half-built venv.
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

// Bound to 127.0.0.1 so ComfyUI is never reachable from the LAN.
export function startComfyUI(py, dir, port) {
  const logFile = join(dir, 'prompt-party-comfyui.log');
  const out = openSync(logFile, 'a');
  const child = spawn(py, ['main.py', '--listen', '127.0.0.1', '--port', String(port), '--disable-auto-launch'], {
    cwd: dir,
    stdio: ['ignore', out, out],
  });
  return { child, logFile };
}
