const { generateLimiter, wordsLimiter } = require('../../lib/rate-limit.ts');

const CF = 'https://api.cloudflare.com';
const ENV_KEYS = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'];

// Runs fn with fetch stubbed by URL prefix. Unmatched URLs throw, like an
// outage, so a test can never reach the network.
async function withProviders(handlers, fn, env = {}) {
  const realFetch = global.fetch;
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { CLOUDFLARE_ACCOUNT_ID: 'test-account', CLOUDFLARE_API_TOKEN: 'test-token' }, env);
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const match = Object.keys(handlers).find((prefix) => String(url).startsWith(prefix));
    if (!match) throw new Error(`no provider at ${url}`);
    return handlers[match](init);
  };
  generateLimiter.reset();
  wordsLimiter.reset();
  try {
    return await fn(calls);
  } finally {
    global.fetch = realFetch;
    generateLimiter.reset();
    wordsLimiter.reset();
    for (const key of ENV_KEYS) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  }
}

module.exports = { CF, withProviders };
