const { POST } = require('../../app/api/generate/route.ts');
const { generateLimiter } = require('../../lib/rate-limit.ts');

const RELAY = 'https://relay.test';
const CF = 'https://api.cloudflare.com';
const POLL = 'https://image.pollinations.ai';
const GPU_KEYS = ['RELAY_URL', 'PARTY_ROOM_CODE', 'GPU_WAIT_MS', 'GPU_WORKER', 'DEPLOY_ENV', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'];
const ok = (body) => async () => Response.json(body);
const fails = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const pollinationsJpeg = async () => new Response(Buffer.from('pollinations-jpeg'), { headers: { 'Content-Type': 'image/jpeg' } });
const gpuRequest = (ip, body) => new Request('http://localhost/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) });

// Route tests must never reach a real relay, Cloudflare or Pollinations.
function clearProviderEnv() {
  for (const key of ['RELAY_URL', 'PARTY_ROOM_CODE', 'GPU_WAIT_MS', 'GPU_WORKER', 'DEPLOY_ENV']) delete process.env[key];
}

// Unmatched URLs throw, like an outage, so a test can never reach the network.
async function withProviders(handlers, fn, env = {}) {
  const realFetch = global.fetch;
  const saved = Object.fromEntries(GPU_KEYS.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { RELAY_URL: RELAY, PARTY_ROOM_CODE: 'room-secret', DEPLOY_ENV: 'local', CLOUDFLARE_ACCOUNT_ID: 'test-account', CLOUDFLARE_API_TOKEN: 'test-token' }, env);
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const match = Object.keys(handlers).find((prefix) => String(url).startsWith(prefix));
    if (!match) throw new Error(`no provider at ${url}`);
    return handlers[match](init);
  };
  generateLimiter.reset();
  try {
    return await fn(calls);
  } finally {
    global.fetch = realFetch;
    generateLimiter.reset();
    for (const key of GPU_KEYS) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  }
}

module.exports = { RELAY, CF, POLL, ok, fails, pollinationsJpeg, gpuRequest, clearProviderEnv, withProviders };
