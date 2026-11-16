const { HostEngine } = require('../../lib/engine.ts');

function fixture(mode = 'classic', count = 3) {
  const realSet = global.setTimeout, realClear = global.clearTimeout, realFetch = global.fetch, realNow = Date.now;
  let clock = 100000, seq = 0;
  const timers = new Map(), messages = [], requests = [];
  global.setTimeout = (fn, ms) => { timers.set(++seq, { fn, at: clock + ms }); return seq; };
  global.clearTimeout = id => timers.delete(id);
  Date.now = () => clock;
  global.fetch = async (_url, init) => { requests.push(JSON.parse(init.body)); return { json: async () => ({ image: 'data:image/svg+xml,test', demo: false }) }; };
  const options = { code: 'ABCD', hostId: 'p0', hostName: 'Host', mode, onState() {}, onImage() {}, sendImage: async () => {}, send: m => messages.push(m) };
  const engine = new HostEngine(options);
  const ids = Array.from({ length: count }, (_, i) => `p${i}`);
  ids.slice(1).forEach(id => engine.hello(id, id));
  const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const advance = async ms => {
    await flush();
    const end = clock + ms;
    for (;;) {
      const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); clock = next[1].at; next[1].fn(); await flush();
    }
    clock = end; await flush();
  };
  const own = id => messages.findLast(m => m.t === 'mine' && m.to === id)?.id;
  const owner = image => messages.findLast(m => m.t === 'mine' && m.id === image)?.to;
  const secret = id => messages.findLast(m => m.t === 'private' && m.to === id)?.data;
  return { engine, options, ids, messages, requests, advance, own, owner, secret, restore() { engine.destroy(); global.setTimeout = realSet; global.clearTimeout = realClear; global.fetch = realFetch; Date.now = realNow; } };
}

module.exports = { fixture };
