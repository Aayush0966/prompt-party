'use client';
import { useEffect, useState } from 'react';

export function useRoomDraft(key: string) {
  const [value, setValue] = useState(() => {
    try { return typeof window === 'undefined' ? '' : sessionStorage.getItem(`pp_draft_${key}`) || ''; } catch { return ''; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(`pp_draft_${key}`, value); } catch { /* The game remains usable without draft storage. */ }
  }, [key, value]);
  return [value, setValue] as const;
}
