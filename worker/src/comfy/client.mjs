import { OUTPUT_NODE } from './graphs.mjs';

const CLIENT_ID = 'prompt-party-worker';
const RUN_TIMEOUT_MS = 180_000;
const POLL_MS = 400;
const READY_POLL_MS = 2_000;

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

  async waitUntilReady(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.ready()) return true;
      await sleep(READY_POLL_MS);
    }
    return false;
  }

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

  async run(graph) {
    const res = await fetch(`${this.base}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: graph, client_id: CLIENT_ID }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`ComfyUI rejected the workflow: ${JSON.stringify(json.node_errors ?? json).slice(0, 300)}`);
    return this.waitForImage(json.prompt_id);
  }

  async waitForImage(promptId) {
    const deadline = Date.now() + RUN_TIMEOUT_MS;
    for (;;) {
      if (Date.now() > deadline) throw new Error('ComfyUI took too long');
      await sleep(POLL_MS);
      const history = await (await fetch(`${this.base}/history/${promptId}`)).json();
      const entry = history[promptId];
      if (!entry) continue;
      if (entry.status?.status_str === 'error') throw new Error(`ComfyUI failed: ${JSON.stringify(entry.status.messages ?? '').slice(0, 300)}`);
      const image = entry.outputs?.[OUTPUT_NODE]?.images?.[0];
      if (image) return image;
      if (entry.status?.completed) throw new Error('ComfyUI finished without an image');
    }
  }

  // preview=jpeg asks ComfyUI to transcode, so the relay never carries PNG.
  async jpegBase64(image) {
    const query = new URLSearchParams({ filename: image.filename, type: image.type, preview: 'jpeg;92' });
    if (image.subfolder) query.set('subfolder', image.subfolder);
    const res = await fetch(`${this.base}/view?${query}`);
    if (!res.ok) throw new Error(`ComfyUI image fetch failed: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer()).toString('base64');
  }
}
