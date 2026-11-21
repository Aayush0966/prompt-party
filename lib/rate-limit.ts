export interface RateLimitOptions {
  max: number;
  windowMs: number;
}

// In-memory and per instance: serverless instances do not share counters, so this
// is a brake on abuse, not an exact quota.
export class IpRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly options: RateLimitOptions) {}

  // Retry-After seconds when over the limit; null when allowed and recorded.
  check(key: string, now = Date.now()): number | null {
    const { max, windowMs } = this.options;
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      this.hits.set(key, recent);
      return Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) this.prune(now);
    return null;
  }

  reset(): void {
    this.hits.clear();
  }

  private prune(now: number): void {
    const { windowMs } = this.options;
    for (const [key, times] of this.hits) {
      if (times.length === 0 || now - times[times.length - 1] >= windowMs) this.hits.delete(key);
    }
  }
}

// A round fires up to 8 images at once, so the window allows short bursts.
export const generateLimiter = new IpRateLimiter({ max: 20, windowMs: 60_000 });
