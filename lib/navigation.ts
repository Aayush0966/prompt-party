import { MAX_NAME_LENGTH } from './util';

export function inviteCodeFromSearch(search: string): string | null {
  const code = new URLSearchParams(search).get('join')?.trim().toUpperCase();
  return code && /^[A-Z]{4}$/.test(code) ? code : null;
}

export function savedNickname(): string {
  try { return (localStorage.getItem('pp_name') || '').trim().slice(0, MAX_NAME_LENGTH); } catch { return ''; }
}

export function clearInviteUrl() {
  if (typeof window === 'undefined' || !window.location) return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('join')) return;
  url.searchParams.delete('join');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}
