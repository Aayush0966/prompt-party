// No Cloudflare imports, so the relay rules run under plain Node tests.
import { JOB_TIMEOUT_MS, ROOM_LIMIT } from './config';
import { fail } from './errors';
import { SlidingWindowLimiter } from './rate-limit';
import { parseJob, roomCodeOf, type JobRequest } from './validate';
import { WorkerPool, type Worker } from './workers';
import type { Clock, GenerateOutcome, StatusOutcome, WorkerSink } from './types';

interface Pending {
  workerId: string;
  resolve(outcome: GenerateOutcome): void;
  timer: unknown;
}

interface WorkerMessage {
  type?: unknown;
  jobId?: unknown;
  image?: unknown;
}

function parseMessage(raw: string): WorkerMessage | null {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? (value as WorkerMessage) : null;
  } catch {
    return null;
  }
}

export class RelayCore {
  private readonly pool: WorkerPool;
  private readonly limiter: SlidingWindowLimiter;
  private readonly pending = new Map<string, Pending>();
  private seq = 0;

  constructor(
    private readonly roomCode: string,
    private readonly clock: Clock,
  ) {
    this.pool = new WorkerPool(clock);
    this.limiter = new SlidingWindowLimiter(ROOM_LIMIT.max, ROOM_LIMIT.windowMs, clock);
  }

  checkRoom(code: unknown): boolean {
    return typeof code === 'string' && code.length > 0 && code === this.roomCode;
  }

  connect(roomCode: unknown, id: string, sink: WorkerSink, lastSeen = this.clock.now()): boolean {
    if (!this.checkRoom(roomCode)) return false;
    this.register(id, sink, lastSeen);
    return true;
  }

  // Unchecked on purpose: callers check the room code first, and sockets rebuilt
  // after hibernation were already authorised when they connected.
  register(id: string, sink: WorkerSink, lastSeen: number): void {
    this.pool.add(id, sink, lastSeen);
  }

  receive(id: string, raw: string): void {
    const worker = this.pool.get(id);
    if (!worker) return;
    this.pool.touch(id);
    const msg = parseMessage(raw);
    if (msg?.type === 'ping') {
      this.send(worker, { type: 'pong' });
      return;
    }
    if (msg?.type !== 'result' && msg?.type !== 'error') return;
    const jobId = typeof msg.jobId === 'string' ? msg.jobId : '';
    const job = this.pending.get(jobId);
    if (!job || job.workerId !== id) return;
    const image = msg.type === 'result' && typeof msg.image === 'string' && msg.image.length > 0 ? msg.image : null;
    this.settle(jobId, image ? { ok: true, image } : fail('worker-failed'));
  }

  // Every job the socket still held fails now, so the caller can retry elsewhere
  // without waiting for the full job timeout.
  disconnect(id: string): void {
    const worker = this.pool.remove(id);
    if (!worker) return;
    for (const jobId of [...worker.jobs]) this.settle(jobId, fail('worker-failed'));
  }

  status(roomCode: unknown): StatusOutcome {
    if (!this.checkRoom(roomCode)) return fail('bad-room-code');
    this.sweep();
    return { ok: true, online: this.pool.live().length };
  }

  async generate(input: unknown): Promise<GenerateOutcome> {
    if (!this.checkRoom(roomCodeOf(input))) return fail('bad-room-code');
    const job = parseJob(input);
    if (!job) return fail('bad-request');
    if (!this.limiter.take()) return fail('rate-limited');
    this.sweep();
    const worker = this.pool.pick();
    if (!worker) return fail('no-worker');
    return this.dispatch(worker, job);
  }

  private dispatch(worker: Worker, job: JobRequest): Promise<GenerateOutcome> {
    const jobId = `j${++this.seq}`;
    return new Promise<GenerateOutcome>((resolve) => {
      const timer = this.clock.setTimeout(() => this.settle(jobId, fail('worker-failed')), JOB_TIMEOUT_MS);
      this.pending.set(jobId, { workerId: worker.id, resolve, timer });
      worker.jobs.add(jobId);
      this.send(worker, { type: 'job', jobId, ...job });
    });
  }

  private send(worker: Worker, message: object): void {
    try {
      worker.sink.send(JSON.stringify(message));
    } catch {
      this.disconnect(worker.id);
    }
  }

  private sweep(): void {
    for (const worker of this.pool.stale()) {
      try {
        worker.sink.close();
      } catch {
        // Already closed by the runtime; dropping the registry entry is what matters.
      }
      this.disconnect(worker.id);
    }
  }

  private settle(jobId: string, outcome: GenerateOutcome): void {
    const job = this.pending.get(jobId);
    if (!job) return;
    this.pending.delete(jobId);
    this.clock.clearTimeout(job.timer);
    this.pool.get(job.workerId)?.jobs.delete(jobId);
    job.resolve(outcome);
  }
}
