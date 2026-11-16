'use client';

import { useEffect, useState } from 'react';

// Shows "GPUs online: N" for the host. Renders nothing when no relay is configured.
export default function GpuStatus() {
  const [status, setStatus] = useState<{ configured: boolean; online: number } | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch('/api/gpu-status', { cache: 'no-store' });
        const json = await res.json();
        if (alive) setStatus(json);
      } catch {
        // keep the last known count
      }
    };
    void load();
    const timer = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (!status?.configured) return null;
  return (
    <span className="chunk rounded-full px-4 py-1.5 text-base font-extrabold shadow-chunk-sm" role="status">
      GPUs online: {status.online}
    </span>
  );
}
