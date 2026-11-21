// Pure relay logic: no Cloudflare imports, so tests/game.cjs can exercise it directly.
// The Durable Object in index.ts only wires sockets and HTTP to this class.

export const WORKER_STALE_MS = 35_000;

export type RelayError = 'bad-room-code' | 'bad-request' | 'no-worker' | 'worker-failed';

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
  name: string;
  sink: WorkerSink;
  lastSeen: number;
  jobs: Set<string>;
}

interface Pending {
  workerId: string;
  resolve(result: GenerateResult): void;
}

const STATUS: Record<RelayError, number> = {
  'bad-room-code': 403,
  'bad-request': 400,
  'no-worker': 503,
  'worker-failed': 503,
};

function fail(error: RelayError): Failure {
  return { ok: false, status: STATUS[error], error };
}

function validDimension(n: unknown): boolean {
  return Number.isInteger(n) && (n as number) >= 64 && (n as number) <= 2048 && (n as number) % 16 === 0;
}

function validJob(input: any): boolean {
  if (typeof input?.prompt !== 'string') return false;
  const prompt = input.prompt.trim();
  if (!prompt) return false;
  if (input.mode !== 'text' && input.mode !== 'sketch') return false;
  if (input.mode === 'sketch' && (typeof input.image !== 'string' || !input.image)) return false;
  if (!validDimension(input.width) || !validDimension(input.height)) return false;
  return Number.isSafeInteger(input.seed) && input.seed >= 0;
}

export class RelayCore {
  private workers = new Map<string, Worker>();
  private pending = new Map<string, Pending>();
  private cursor = 0;
  private seq = 0;

  constructor(private readonly roomCode: string, private readonly clock: Clock) {}

  checkRoom(code: unknown): boolean {
    return typeof code === 'string' && code.length > 0 && code === this.roomCode;
  }

  /** Registers a worker socket. Returns false (and registers nothing) on a wrong room code. */
  connect(roomCode: unknown, id: string, sink: WorkerSink, name?: string): boolean {
    if (!this.checkRoom(roomCode)) return false;
    const label = typeof name === 'string' && name.trim() ? name.trim() : id;
    this.workers.set(id, { id, name: label, sink, lastSeen: this.clock.now(), jobs: new Set() });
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

  /** Forwards one image job to the least busy live worker. Resolves when the worker answers or the worker disconnects. */
  generate(input: any): Promise<GenerateResult> {
    if (!this.checkRoom(input?.roomCode)) return Promise.resolve(fail('bad-room-code'));
    if (!validJob(input)) return Promise.resolve(fail('bad-request'));
    const worker = this.pick(typeof input?.worker === 'string' ? input.worker : undefined);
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
      this.pending.set(jobId, { workerId: worker.id, resolve });
      worker.jobs.add(jobId);
      worker.sink.send(JSON.stringify(message));
    });
  }

  private settle(jobId: string, result: GenerateResult): void {
    const job = this.pending.get(jobId);
    if (!job) return;
    this.pending.delete(jobId);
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
  // A job may name a preferred worker (the game's GPU_WORKER env): the least
  // busy live worker with that name wins. If that worker is offline the job
  // falls back to any live worker, so a party never breaks because one
  // friend's PC is off.
  private pick(preferredName?: string): Worker | undefined {
    const list = this.live();
    if (!list.length) return undefined;
    const wanted = preferredName?.trim().toLowerCase();
    const pool = wanted ? list.filter((w) => w.name.toLowerCase() === wanted) : [];
    return this.leastBusy(pool.length ? pool : list);
  }

  private leastBusy(list: Worker[]): Worker {
    const start = this.cursor++ % list.length;
    let best = list[start];
    for (let i = 1; i < list.length; i++) {
      const candidate = list[(start + i) % list.length];
      if (candidate.jobs.size < best.jobs.size) best = candidate;
    }
    return best;
  }
}
