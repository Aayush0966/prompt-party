import { VERSION } from './config.mjs';

const HEARTBEAT_MS = 15_000;
const FIRST_RETRY_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const HINT_AFTER_FAILURES = 3;
const WS_OPEN = 1;

export function socketUrl(relay, room, name) {
  const url = new URL(relay);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  url.pathname = '/worker';
  url.search = `?room=${encodeURIComponent(room)}&name=${encodeURIComponent(name)}`;
  return url.toString();
}

// Dials out so the friend's router never needs an open port.
export function connectRelay({ relay, room, name, runJob, log }) {
  let delay = FIRST_RETRY_MS;
  let failures = 0;

  const open = () => {
    const ws = new WebSocket(socketUrl(relay, room, name));
    let heartbeat;

    const send = (message) => {
      if (ws.readyState === WS_OPEN) ws.send(JSON.stringify(message));
    };

    ws.onopen = () => {
      delay = FIRST_RETRY_MS;
      failures = 0;
      log(`Connected to the relay as "${name}". Waiting for jobs.`);
      send({ type: 'hello', name, version: VERSION });
      heartbeat = setInterval(() => send({ type: 'ping' }), HEARTBEAT_MS);
    };

    ws.onmessage = (event) => {
      const msg = parse(String(event.data));
      if (msg?.type !== 'job') return;
      const started = Date.now();
      runJob(msg)
        .then((image) => {
          send({ type: 'result', jobId: msg.jobId, image });
          log(`Job ${msg.jobId} (${msg.mode}) done in ${seconds(Date.now() - started)}s`);
        })
        .catch((err) => {
          log(`Job ${msg.jobId} failed: ${err.message}`);
          send({ type: 'error', jobId: msg.jobId, error: String(err.message).slice(0, 200) });
        });
    };

    // Reconnect lives in onclose: browsers and Node fire it after every error.
    ws.onclose = () => {
      clearInterval(heartbeat);
      failures++;
      if (failures === HINT_AFTER_FAILURES) log('Still cannot reach the relay. Check --relay and --room with the host.');
      log(`Disconnected from the relay. Retrying in ${delay / 1000}s.`);
      setTimeout(open, delay);
      delay = Math.min(delay * 2, MAX_BACKOFF_MS);
    };
  };

  open();
}

function parse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const seconds = (ms) => (ms / 1000).toFixed(1);
