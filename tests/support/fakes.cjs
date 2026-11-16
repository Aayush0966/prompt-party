const SAMPLE_SKETCH = 'data:image/jpeg;base64,/9j/2Q==';
const offline = async () => { throw new Error('offline'); };

function fakeClock() {
  let now = 0, seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    pending: () => timers.size,
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
  };
}

function fakeSink() {
  const sink = { messages: [], closed: false, send(data) { sink.messages.push(JSON.parse(data)); }, close() { sink.closed = true; } };
  return sink;
}

module.exports = { SAMPLE_SKETCH, offline, fakeClock, fakeSink };
