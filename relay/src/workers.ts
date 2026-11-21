import { WORKER_STALE_MS } from './config';
import type { Clock, WorkerSink } from './types';

export interface Worker {
  id: string;
  name: string;
  sink: WorkerSink;
  lastSeen: number;
  jobs: Set<string>;
}

export class WorkerPool {
  private readonly workers = new Map<string, Worker>();
  private cursor = 0;

  constructor(private readonly clock: Clock) {}

  add(id: string, sink: WorkerSink, lastSeen: number, name?: string): void {
    const label = typeof name === 'string' && name.trim() ? name.trim() : id;
    this.workers.set(id, { id, name: label, sink, lastSeen, jobs: new Set() });
  }

  get(id: string): Worker | undefined {
    return this.workers.get(id);
  }

  remove(id: string): Worker | undefined {
    const worker = this.workers.get(id);
    this.workers.delete(id);
    return worker;
  }

  touch(id: string): void {
    const worker = this.workers.get(id);
    if (worker) worker.lastSeen = this.clock.now();
  }

  stale(): Worker[] {
    const now = this.clock.now();
    return [...this.workers.values()].filter((w) => now - w.lastSeen > WORKER_STALE_MS);
  }

  live(): Worker[] {
    return [...this.workers.values()];
  }

  // Rotating the start point spreads ties across friends. A preferred
  // worker name (the game's GPU_WORKER env) narrows the pool to the
  // live workers with that name; if none is online, any live worker
  // serves, so a party never breaks because one friend's PC is off.
  pick(preferredName?: string): Worker | undefined {
    const list = this.live();
    if (!list.length) return undefined;
    const wanted = preferredName?.trim().toLowerCase();
    const pool = wanted ? list.filter((w) => w.name.toLowerCase() === wanted) : [];
    const from = pool.length ? pool : list;
    const start = this.cursor++ % from.length;
    let best = from[start];
    for (let i = 1; i < from.length; i++) {
      const candidate = from[(start + i) % from.length];
      if (candidate.jobs.size < best.jobs.size) best = candidate;
    }
    return best;
  }
}
