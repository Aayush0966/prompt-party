// Pure relay logic: no Cloudflare imports, so tests/game.cjs can exercise it directly.
// The Durable Object in index.ts only wires sockets and HTTP to this class.

export const JOB_TIMEOUT_MS = 45_000;
export const WORKER_STALE_MS = 35_000;
export const ROOM_LIMIT_MAX = 40;
export const ROOM_LIMIT_WINDOW_MS = 60_000;
export const MAX_PROMPT_CHARS = 300;
export const MAX_IMAGE_CHARS = 90_000;

export type RelayError = 'bad-room-code' | 'bad-request' | 'rate-limited' | 'no-worker' | 'worker-failed';

export type Failure = { ok: false; status: number; error: RelayError };
export type GenerateResult = { ok: true; image: string } | Failure;

export interface WorkerSink {
  send(data: string): void;
  close(): void;
}

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

interface Worker {
  id: string;
  sink: WorkerSink;
  lastSeen: number;
  jobs: Set<string>;
}

interface Pending {
  workerId: string;
  resolve(result: GenerateResult): void;
  timer: unknown;
}

const STATUS: Record<RelayError, number> = {
  'bad-room-code': 403,
  'bad-request': 400,
  'rate-limited': 429,
  'no-worker': 503,
  'worker-failed': 503,
};

function fail(error: RelayError): Failure {
  return { ok: false, status: STATUS[error], error };
}

function validDimension(n: unknown): boolean {
  return Number.isInteger(n) && (n as number) >= 256 && (n as number) <= 1024 && (n as number) % 16 === 0;
}

function validJob(input: any): boolean {
  if (typeof input?.prompt !== 'string') return false;
  const prompt = input.prompt.trim();
  if (!prompt || prompt.length > MAX_PROMPT_CHARS) return false;
  if (input.mode !== 'text' && input.mode !== 'sketch') return false;
  if (input.mode === 'sketch' && (typeof input.image !== 'string' || !input.image || input.image.length > MAX_IMAGE_CHARS)) return false;
  if (!validDimension(input.width) || !validDimension(input.height)) return false;
  return Number.isSafeInteger(input.seed) && input.seed >= 0;
}

export class RelayCore {
  private workers = new Map<string, Worker>();
  private pending = new Map<string, Pending>();
  private cursor = 0;
  private seq = 0;
  // One room code per relay, so this window is effectively per room code.
  private hits: number[] = [];

  constructor(private readonly roomCode: string, private readonly clock: Clock) {}

  checkRoom(code: unknown): boolean {
    return typeof code === 'string' && code.length > 0 && code === this.roomCode;
  }

  /** Registers a worker socket. Returns false (and registers nothing) on a wrong room code. */
  connect(roomCode: unknown, id: string, sink: WorkerSink): boolean {
    if (!this.checkRoom(roomCode)) return false;
    this.workers.set(id, { id, sink, lastSeen: this.clock.now(), jobs: new Set() });
    return true;
  }

  /** Handles one JSON message from a worker: heartbeat, job result or job error. */
  receive(id: string, raw: string): void {
    const worker = this.workers.get(id);
    if (!worker) return;
    worker.lastSeen = this.clock.now();
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg?.type === 'ping') {
      worker.sink.send(JSON.stringify({ type: 'pong' }));
      return;
    }
    if (msg?.type !== 'result' && msg?.type !== 'error') return;
    const job = this.pending.get(msg.jobId);
    if (!job || job.workerId !== id) return;
    const ok = msg.type === 'result' && typeof msg.image === 'string' && msg.image.length > 0;
    this.settle(msg.jobId, ok ? { ok: true, image: msg.image } : fail('worker-failed'));
  }

  /** A worker socket closed or went silent: every job it still holds fails over to the caller. */
  disconnect(id: string): void {
    const worker = this.workers.get(id);
    if (!worker) return;
    this.workers.delete(id);
    for (const jobId of [...worker.jobs]) this.settle(jobId, fail('worker-failed'));
  }

  status(roomCode: unknown): { ok: true; online: number } | Failure {
    if (!this.checkRoom(roomCode)) return fail('bad-room-code');
    return { ok: true, online: this.live().length };
  }

  /** Forwards one image job to the least busy live worker. Resolves when the worker answers or the job fails. */
  generate(input: any): Promise<GenerateResult> {
    if (!this.checkRoom(input?.roomCode)) return Promise.resolve(fail('bad-room-code'));
    if (!validJob(input)) return Promise.resolve(fail('bad-request'));
    if (!this.allow()) return Promise.resolve(fail('rate-limited'));
    const worker = this.pick();
    if (!worker) return Promise.resolve(fail('no-worker'));

    const jobId = `j${++this.seq}`;
    const message: Record<string, unknown> = {
      type: 'job',
      jobId,
      prompt: input.prompt.trim(),
      mode: input.mode,
      width: input.width,
      height: input.height,
      seed: input.seed,
    };
    if (input.mode === 'sketch') message.image = input.image;

    return new Promise<GenerateResult>((resolve) => {
      const timer = this.clock.setTimeout(() => this.settle(jobId, fail('worker-failed')), JOB_TIMEOUT_MS);
      this.pending.set(jobId, { workerId: worker.id, resolve, timer });
      worker.jobs.add(jobId);
      worker.sink.send(JSON.stringify(message));
    });
  }

  private settle(jobId: string, result: GenerateResult): void {
    const job = this.pending.get(jobId);
    if (!job) return;
    this.pending.delete(jobId);
    this.clock.clearTimeout(job.timer);
    this.workers.get(job.workerId)?.jobs.delete(jobId);
    job.resolve(result);
  }

  private live(): Worker[] {
    const now = this.clock.now();
    for (const worker of [...this.workers.values()]) {
      if (now - worker.lastSeen > WORKER_STALE_MS) {
        worker.sink.close();
        this.disconnect(worker.id);
      }
    }
    return [...this.workers.values()];
  }

  // Least busy worker wins; ties rotate so idle friends share the load round-robin.
  private pick(): Worker | undefined {
    const list = this.live();
    if (!list.length) return undefined;
    const start = this.cursor++ % list.length;
    let best: Worker | undefined;
    for (let i = 0; i < list.length; i++) {
      const candidate = list[(start + i) % list.length];
      if (!best || candidate.jobs.size < best.jobs.size) best = candidate;
    }
    return best;
  }

  private allow(): boolean {
    const now = this.clock.now();
    this.hits = this.hits.filter((t) => now - t < ROOM_LIMIT_WINDOW_MS);
    if (this.hits.length >= ROOM_LIMIT_MAX) return false;
    this.hits.push(now);
    return true;
  }
}
