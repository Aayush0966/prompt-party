import { WORKER_STALE_MS } from './config';
import type { Clock, WorkerSink } from './types';

export interface Worker {
  id: string;
  sink: WorkerSink;
  lastSeen: number;
  jobs: Set<string>;
}

export class WorkerPool {
  private readonly workers = new Map<string, Worker>();
  private cursor = 0;

  constructor(private readonly clock: Clock) {}

  add(id: string, sink: WorkerSink, lastSeen: number): void {
    this.workers.set(id, { id, sink, lastSeen, jobs: new Set() });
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

  // Rotating the start point spreads ties across friends.
  pick(): Worker | undefined {
    const list = this.live();
    if (!list.length) return undefined;
    const start = this.cursor++ % list.length;
    let best = list[start];
    for (let i = 1; i < list.length; i++) {
      const candidate = list[(start + i) % list.length];
      if (candidate.jobs.size < best.jobs.size) best = candidate;
    }
    return best;
  }
}
