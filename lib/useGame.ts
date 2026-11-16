'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase, supabaseConfigured } from './supabase';
import { clearRoomSession, readCheckpoint, readRoomSession, saveCheckpoint, saveRoomSession, type RoomSession } from './session';
import { clearInviteUrl, inviteCodeFromSearch, savedNickname } from './navigation';
import { HostEngine } from './engine';
import { chunkString, shrinkImage } from './image';
import { isValidRevealView, type RevealView } from '@/lib/reveal-sync';
import { randomCode, sleep, waitFor } from './util';
import type { GameMode, GameState, PrivateRound } from './types';

export type { RevealView };

const IMG_BUFFER_TTL_MS = 10000;

export interface View {
  state: GameState;
  deadline: number;
}

export interface GameApi {
  privateRound: PrivateRound | null;
  inviteCode: string | null;
  restoring: boolean;
  reconnecting: boolean;
  requestRoundDetails: () => void;
  setMode: (mode: GameMode) => void;
  submitSketch: (image: string) => void;
  submitSabotage: (owner: string, twist: string) => void;
  submitVote: (target: string) => void;
  sendChat: (text: string) => void;
  revealView: RevealView | null;
  sendRevealView: (v: RevealView) => void;
  requestRevealView: () => void;
  selectAlbum: (index: number) => void;
  requestImage: (imgId: string) => void;
  view: View | null;
  images: Record<string, string>;
  mine: string[];
  meId: string;
  isHost: boolean;
  busy: boolean;
  error: string;
  closed: boolean;
  configured: boolean;
  createRoom: (name: string, mode?: GameMode) => Promise<void>;
  joinRoom: (code: string, name: string) => Promise<void>;
  submitPrompt: (text: string) => void;
  sendDraft: (text: string) => void;
  submitGuess: (imgId: string, target: string) => void;
  startGame: () => void;
  skip: () => void;
  retryGeneration: () => void;
  playAgain: () => void;
  leave: () => Promise<void>;
  clearError: () => void;
}

function getPlayerId() {
  let id = sessionStorage.getItem('pp_id');
  if (!id) {
    id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
    sessionStorage.setItem('pp_id', id);
  }
  return id;
}

function subscribe(ch: any, onClosed?: () => void) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Could not reach the game server.')), 10000);
    ch.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(t);
        resolve();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        clearTimeout(t);
        reject(new Error('Could not reach the game server.'));
      } else if (status === 'CLOSED') {
        // The socket dropped after subscribing: try to resubscribe instead
        // of leaving the player on a frozen screen.
        onClosed?.();
      }
    });
  });
}

export function useGame(): GameApi {
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [privateRound, setPrivateRound] = useState<PrivateRound | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  const [mine, setMine] = useState<string[]>([]);
  const [meId, setMeId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [closed, setClosed] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);
  const [pendingSabotage, setPendingSabotage] = useState<{ round: number; owner: string; twist: string } | null>(null);
  const [pendingVote, setPendingVote] = useState<{ round: number; target: string } | null>(null);
  const [revealView, setRevealView] = useState<RevealView | null>(null);
  const recoveryStarted = useRef(false);
  const disconnectTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const resubscribeAttempts = useRef(0);
  const sendQueue = useRef<Promise<void>>(Promise.resolve());

  const idRef = useRef('');
  const hostIdRef = useRef('');
  const chRef = useRef<any>(null);
  const engineRef = useRef<HostEngine | null>(null);
  const revealViewRef = useRef<RevealView | null>(null);
  const lastPhaseRef = useRef('');
  const bufs = useRef<Record<string, { n: number; parts: string[]; got: number }>>({});
  const sketchBufs = useRef<Record<string, { n: number; parts: string[]; got: number }>>({});
  const gotState = useRef(false);
  const rejected = useRef(false);

  const applyState = useCallback((s: GameState) => {
    setView((prev) => {
      // Strictly newer revisions only: an equal-rev replay used to replace
      // the view and extend the deadline.
      if (prev && prev.state.code === s.code && prev.state.rev >= s.rev) return prev;
      if (s.mode === 'classic' && s.phase === 'reveal' && lastPhaseRef.current && lastPhaseRef.current !== 'reveal') {
        setImages({});
      }
      lastPhaseRef.current = s.phase;
      return { state: s, deadline: Date.now() + s.endsIn };
    });
  }, []);

  const addMine = useCallback((id: string) => setMine((p) => (p.includes(id) ? p : [...p, id])), []);

  // Serialise all image sends through one queue so concurrent send loops
  // (generate + resend on join) cannot exceed the Realtime events/s cap.
  const enqueueSend = useCallback((fn: () => Promise<void>) => {
    sendQueue.current = sendQueue.current.then(fn, fn);
    return sendQueue.current;
  }, []);

  const handleImg = useCallback((m: any) => {
    // Validate chunk fields: a malformed {t:'img', n:1000000} used to create
    // a never-completing buffer, and a resend with a different n never
    // completed because b.n was never updated.
    if (typeof m.id !== 'string' || !Number.isInteger(m.n) || m.n < 1 || !Number.isInteger(m.i) || m.i < 0 || m.i >= m.n || typeof m.data !== 'string') return;
    let b = bufs.current[m.id];
    if (!b || b.n !== m.n) {
      b = bufs.current[m.id] = { n: m.n, parts: [], got: 0 };
      // A partial image is discarded after 10 s and re-requested instead of
      // sitting in memory forever with the picture never appearing.
      setTimeout(() => {
        if (bufs.current[m.id] && bufs.current[m.id].got < bufs.current[m.id].n) {
          delete bufs.current[m.id];
          chRef.current?.send({ type: 'broadcast', event: 'msg', payload: { t: 'img-request', id: idRef.current, imgId: m.id } });
        }
      }, IMG_BUFFER_TTL_MS);
    }
    if (b.parts[m.i] === undefined) {
      b.parts[m.i] = m.data;
      b.got++;
    }
    if (b.got === b.n) {
      const full = b.parts.join('');
      delete bufs.current[m.id];
      setImages((prev) => ({ ...prev, [m.id]: full }));
    }
  }, []);

  const dispatchToHost = useCallback((eng: HostEngine, m: any, senderPresent?: (id: string) => boolean) => {
    // Host-side mitigation for forged messages (B1): game inputs are only
    // accepted from a sender whose presence key is in the room. 'hello' is
    // exempt — presence tracking follows the hello for a brand-new joiner.
    // This stops guests impersonating each other; it cannot stop a
    // determined player with dev tools, which only a server-side engine could.
    if (m.t !== 'hello' && m.t !== 'state-request' && typeof m.id === 'string' && senderPresent && !senderPresent(m.id) && m.id !== idRef.current) return;
    if (m.t === 'hello') eng.hello(m.id, m.name);
    else if (m.t === 'private-request') eng.requestPrivate(m.id, m.round);
    else if (m.t === 'state-request') eng.snapshot && chRef.current?.send({ type: 'broadcast', event: 'msg', payload: { t: 'state', state: eng.snapshot() } });
    else if (m.t === 'img-request') eng.requestImage(m.id, typeof m.imgId === 'string' ? m.imgId : m.id);
    else if (m.t === 'reveal-view-request') {
      if (revealViewRef.current) {
        chRef.current?.send({ type: 'broadcast', event: 'msg', payload: { t: 'reveal-view', id: idRef.current, ...revealViewRef.current } });
      }
    }
    else if (m.t === 'prompt') eng.prompt(m.id, m.text);
    else if (m.t === 'draft') eng.draft(m.id, m.text, m.round);
    else if (m.t === 'sketch') eng.sketch(m.id, m.image);
    else if (m.t === 'sketch-chunk') {
      if (typeof m.sketchId !== 'string' || !Number.isInteger(m.n) || m.n < 1 || !Number.isInteger(m.i) || m.i < 0 || m.i >= m.n || typeof m.data !== 'string') return;
      const b = (sketchBufs.current[m.sketchId] = sketchBufs.current[m.sketchId] || { n: m.n, parts: [], got: 0 });
      if (b.n !== m.n) { b.n = m.n; b.parts = []; b.got = 0; }
      if (b.parts[m.i] === undefined) { b.parts[m.i] = m.data; b.got++; }
      if (b.got === b.n) {
        const full = b.parts.join('');
        delete sketchBufs.current[m.sketchId];
        eng.sketch(m.id, full);
      }
    }
    else if (m.t === 'sabotage') eng.sabotage(m.id, m.owner, m.twist, m.round);
    else if (m.t === 'chat') eng.chat(m.id, m.text);
    else if (m.t === 'vote') eng.vote(m.id, m.target);
    else if (m.t === 'guess') eng.guess(m.id, m.imgId, m.target, m.at);
    else if (m.t === 'leave') eng.leave(m.id);
  }, []);

  const teardown = useCallback(async () => {
    const ch = chRef.current;
    Object.values(disconnectTimers.current).forEach(clearTimeout);
    disconnectTimers.current = {};
    chRef.current = null;
    engineRef.current?.destroy();
    engineRef.current = null;
    revealViewRef.current = null;
    lastPhaseRef.current = '';
    gotState.current = false;
    hostIdRef.current = '';
    bufs.current = {};
    setView(null);
    setPrivateRound(null);
    setPendingSabotage(null);
    setPendingVote(null);
    setRevealView(null);
    setImages({});
    setMine([]);
    setClosed(false);
    setReconnecting(false);
    if (ch) {
      try {
        await ch.unsubscribe();
        getSupabase()?.removeChannel(ch);
      } catch {
        // already closed
      }
    }
  }, []);

  // Assigned after createRoom/joinRoom exist: reconnects the current session
  // when the realtime socket closes mid-game.
  const onClosedRef = useRef<() => void>(() => {});

  const openChannel = useCallback(
    (code: string, id: string) => {
      const sb = getSupabase()!;
      const flags = { synced: false };
      const ch = sb.channel(`pp-${code}`, {
        config: { broadcast: { self: false, ack: true }, presence: { key: id } },
      });
      const senderPresent = (pid: string) => {
        try { return Object.keys(ch.presenceState() || {}).includes(pid); } catch { return false; }
      };

      ch.on('broadcast', { event: 'msg' }, ({ payload }: any) => {
        const m = payload;
        if (!m) return;
        const eng = engineRef.current;
        if (eng) {
          dispatchToHost(eng, m, senderPresent);
          return;
        }
        if (m.t === 'state') {
          // Only accept state from the known host: a forged {t:'state'}
          // from any other client used to hijack every client's view.
          if (hostIdRef.current && m.state.hostId !== hostIdRef.current) return;
          if (m.state.players.some((p: any) => p.id === idRef.current)) {
            setClosed(false);
            setReconnecting(false);
            gotState.current = true;
            hostIdRef.current = m.state.hostId;
            applyState(m.state);
          }
        } else if (m.t === 'closed' && m.hostId === hostIdRef.current) {
          setReconnecting(false);
          setClosed(true);
          clearRoomSession();
        } else if (m.t === 'private' && m.to === idRef.current) setPrivateRound(m.data);
        else if (m.t === 'reveal-view') {
          if (m.id === hostIdRef.current && isValidRevealView(m)) {
            setRevealView({ album: m.album, count: m.count, seg: m.seg, segProgress: m.segProgress, focalFrac: m.focalFrac });
          }
        }
        else if (m.t === 'img') {
          if (!m.to || m.to === idRef.current) handleImg(m);
        }
        else if (m.t === 'mine') {
          if (m.to === idRef.current) addMine(m.id);
        } else if (m.t === 'reject' && m.to === idRef.current) {
          rejected.current = true;
          setError(m.reason || 'Could not join this room.');
          teardown();
        }
      });
      ch.on('presence', { event: 'sync' }, () => {
        flags.synced = true;
      });
      ch.on('presence', { event: 'join' }, ({ key }: any) => {
        clearTimeout(disconnectTimers.current[key]);
        delete disconnectTimers.current[key];
        if (!engineRef.current && key === hostIdRef.current) {
          setClosed(false);
          setReconnecting(false);
          ch.send({ type: 'broadcast', event: 'msg', payload: { t: 'hello', id: idRef.current, name: readRoomSession()?.name || 'Player' } });
        }
        if (engineRef.current && key !== idRef.current) engineRef.current.online(key);
      });
      ch.on('presence', { event: 'leave' }, ({ key }: any) => {
        if (key === idRef.current) return;
        clearTimeout(disconnectTimers.current[key]);
        if (!engineRef.current && key === hostIdRef.current) setReconnecting(true);
        // Refresh briefly removes presence. Explicit Leave still acts immediately.
        disconnectTimers.current[key] = setTimeout(() => {
          delete disconnectTimers.current[key];
          if (engineRef.current) engineRef.current.leave(key);
          else if (key === hostIdRef.current) { setReconnecting(false); setClosed(true); }
        }, 20000);
      });
      return { ch, flags };
    },
    [addMine, applyState, dispatchToHost, handleImg, teardown],
  );

  const hostPresent = (ch: any) =>
    (Object.values(ch.presenceState()) as any[][]).flat().some((p: any) => p && p.host);

  const createRoom = useCallback(
    async (name: string, mode: GameMode = 'classic', recovery?: { room: RoomSession; checkpoint: string }) => {
      setError('');
      if (!getSupabase()) {
        setError('This party is offline right now — try again in a bit.');
        return;
      }
      setBusy(true);
      const id = getPlayerId();
      idRef.current = id;
      setMeId(id);
      try {
        const sb = getSupabase()!;
        for (let attempt = 0; attempt < (recovery ? 1 : 6); attempt++) {
          const code = recovery?.room.code || randomCode();
          const { ch, flags } = openChannel(code, id);
          await subscribe(ch, () => onClosedRef.current());
          if (!(await waitFor(() => flags.synced, 1500))) throw new Error('Could not reach the game server.');
          if (hostPresent(ch) && !recovery) {
            await sb.removeChannel(ch);
            continue;
          }
          chRef.current = ch;
          hostIdRef.current = id;

          const send = (payload: any) => {
            ch.send({ type: 'broadcast', event: 'msg', payload });
            if (payload.t === 'private' && payload.to === id) setPrivateRound(payload.data);
            if (payload.t === 'mine' && payload.to === id) addMine(payload.id);
          };
          engineRef.current = new HostEngine({
            code,
            mode,
            hostId: id,
            hostName: name,
            onCheckpoint: saveCheckpoint,
            send,
            onState: (s) => {
              applyState(s);
              ch.send({ type: 'broadcast', event: 'msg', payload: { t: 'state', state: s } });
            },
            onImage: (imgId, data) => setImages((prev) => ({ ...prev, [imgId]: data })),
            sendImage: async (imgId, data, to) => {
              // One queue for all image sends, paced at ~60 ms per chunk:
              // 25 ms pacing plus concurrent send loops used to exceed the
              // 40 events/s Realtime cap and get broadcasts throttled.
              await enqueueSend(async () => {
                const parts = chunkString(data);
                for (let i = 0; i < parts.length; i++) {
                  const payload = to
                    ? { t: 'img', id: imgId, i, n: parts.length, data: parts[i], to }
                    : { t: 'img', id: imgId, i, n: parts.length, data: parts[i] };
                  let r = await ch.send({ type: 'broadcast', event: 'msg', payload });
                  if (r !== 'ok') {
                    await sleep(150);
                    r = await ch.send({ type: 'broadcast', event: 'msg', payload });
                  }
                  await sleep(60);
                }
              });
            },
          }, recovery?.checkpoint);
          saveRoomSession({ code, name, role: 'host', mode });
          await ch.track({ id, name, host: true });
          if (recovery) engineRef.current.resume();
          setBusy(false);
          return;
        }
        throw new Error('Could not find a free room code. Try again.');
      } catch (e: any) {
        await teardown();
        setError(e?.message || 'Could not connect.');
        setBusy(false);
      }
    },
    [addMine, applyState, enqueueSend, openChannel, teardown],
  );

  const joinRoom = useCallback(
    async (rawCode: string, name: string) => {
      setError('');
      const code = rawCode.toUpperCase().trim();
      if (!/^[A-Z]{4}$/.test(code)) {
        setError('Room codes have 4 letters.');
        return;
      }
      const sb = getSupabase();
      if (!sb) {
        setError('This party is offline right now — try again in a bit.');
        return;
      }
      setBusy(true);
      const id = getPlayerId();
      idRef.current = id;
      setMeId(id);
      gotState.current = false;
      rejected.current = false;
      try {
        const { ch, flags } = openChannel(code, id);
        chRef.current = ch;
        await subscribe(ch, () => onClosedRef.current());
        if (!(await waitFor(() => flags.synced, 3000))) throw new Error('Could not reach the game server.');
        await waitFor(() => hostPresent(ch), 15000);
        if (!hostPresent(ch)) throw new Error(`No room "${code}" found. Check the code and try again.`);
        await ch.track({ id, name, host: false });
        // Retry the hello until the host answers: a single un-acked hello
        // used to fail the join even though the player was already in the room.
        for (let attempt = 0; attempt < 3 && !gotState.current && !rejected.current; attempt++) {
          await ch.send({ type: 'broadcast', event: 'msg', payload: { t: 'hello', id, name } });
          await waitFor(() => gotState.current || rejected.current, 5000);
        }
        if (rejected.current) {
          setBusy(false);
          return;
        }
        if (!gotState.current) throw new Error('The host did not answer. Try again.');
        // Save the session only now that the join succeeded: a failed join
        // used to overwrite a good session and auto-rejoin the dead room.
        saveRoomSession({ code, name, role: 'player', mode: 'classic' });
        setBusy(false);
      } catch (e: any) {
        clearRoomSession();
        await teardown();
        setError(e?.message || 'Could not join.');
        setBusy(false);
      }
    },
    [openChannel, teardown],
  );

  const sendToHost = useCallback(
    (m: any) => {
      const eng = engineRef.current;
      if (eng) dispatchToHost(eng, m);
      else chRef.current?.send({ type: 'broadcast', event: 'msg', payload: m });
    },
    [dispatchToHost],
  );

  const submitPrompt = useCallback((text: string) => sendToHost({ t: 'prompt', id: idRef.current, text }), [sendToHost]);
  const sendDraft = useCallback(
    (text: string) => {
      if (view?.state.round) sendToHost({ t: 'draft', id: idRef.current, text, round: view.state.round });
    },
    [sendToHost, view?.state.round],
  );
  const submitGuess = useCallback(
    (imgId: string, target: string) => {
      // Client-side tap time: the host scores the speed bonus from when the
      // player tapped, not when the message arrived over the network.
      const at = view ? Math.max(0, Math.min(view.state.duration, view.state.duration - (view.deadline - Date.now()))) : undefined;
      sendToHost({ t: 'guess', id: idRef.current, imgId, target, at });
    },
    [sendToHost, view],
  );
  const startGame = useCallback(() => engineRef.current?.start(), []);
  const skip = useCallback(() => engineRef.current?.skip(), []);
  const retryGeneration = useCallback(() => engineRef.current?.retryGeneration(), []);
  const playAgain = useCallback(() => {
    // Clear saved drafts: draft keys are per game, and a stale draft from
    // game 1 used to restore into game 2 (e.g. locking a player out of
    // voting in Impostor round 1).
    try {
      for (const key of Object.keys(sessionStorage)) if (key.startsWith('pp_draft_')) sessionStorage.removeItem(key);
    } catch { /* Drafts are a convenience, not a requirement. */ }
    engineRef.current?.reset();
  }, []);

  const leave = useCallback(async () => {
    const ch = chRef.current;
    const wasHost = !!engineRef.current;
    // Stop timers and generation before removing the checkpoint so no late work
    // can save this room again after an intentional exit.
    engineRef.current?.destroy();
    clearRoomSession();
    clearInviteUrl();
    setInviteCode(null);
    setError('');
    setBusy(true);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      if (ch) await Promise.race([
        ch.send({ type: 'broadcast', event: 'msg', payload: wasHost ? { t: 'closed', hostId: idRef.current } : { t: 'leave', id: idRef.current } }),
        new Promise(resolve => { timeout = setTimeout(resolve, 1200); }),
      ]);
    } catch {
      // Leaving must still work when the realtime connection has failed.
    } finally {
      if (timeout) clearTimeout(timeout);
      await teardown();
      setRestoring(false);
      setBusy(false);
    }
  }, [teardown]);

  const phase = view?.state.phase;
  const round = view?.state.round;
  const mode = view?.state.mode;
  const sabotageAccepted = !!view?.state.submitted.includes(meId);
  const voteAccepted = !!view?.state.guessed.includes(meId);
  // Retry pollers are capped: the old ones retried forever with no max
  // attempts, backoff, or channel-health check.
  const sabotageAttempts = useRef(0);
  const voteAttempts = useRef(0);
  const detailsAttempts = useRef(0);
  useEffect(() => {
    if (!pendingSabotage) return;
    if (phase !== 'sabotage' || pendingSabotage.round !== round || sabotageAccepted) {
      setPendingSabotage(null);
      return;
    }
    sabotageAttempts.current = 0;
    const deliver = () => {
      if (sabotageAttempts.current++ >= 15) { setPendingSabotage(null); return; }
      sendToHost({ t: 'sabotage', id: idRef.current, ...pendingSabotage });
    };
    deliver();
    const retry = setInterval(deliver, 1000);
    return () => clearInterval(retry);
  }, [pendingSabotage, phase, round, sabotageAccepted, sendToHost]);
  // Votes retry like sabotages: a single dropped vote used to be lost
  // forever while the button stayed permanently locked.
  useEffect(() => {
    if (!pendingVote) return;
    if (phase !== 'vote' || pendingVote.round !== round || voteAccepted) {
      setPendingVote(null);
      return;
    }
    voteAttempts.current = 0;
    const deliver = () => {
      if (voteAttempts.current++ >= 15) { setPendingVote(null); return; }
      sendToHost({ t: 'vote', id: idRef.current, target: pendingVote.target });
    };
    deliver();
    const retry = setInterval(deliver, 1000);
    return () => clearInterval(retry);
  }, [pendingVote, phase, round, voteAccepted, sendToHost]);
  const requestRoundDetails = useCallback(() => {
    if (round) sendToHost({ t: 'private-request', id: idRef.current, round });
  }, [round, sendToHost]);

  const sendRevealView = useCallback((v: RevealView) => {
    revealViewRef.current = v;
    chRef.current?.send({ type: 'broadcast', event: 'msg', payload: { t: 'reveal-view', id: idRef.current, ...v } });
  }, []);

  const requestRevealView = useCallback(() => {
    sendToHost({ t: 'reveal-view-request', id: idRef.current });
  }, [sendToHost]);

  const selectAlbum = useCallback((index: number) => {
    engineRef.current?.selectAlbum(index);
  }, []);

  const requestImage = useCallback(
    (imgId: string) => {
      sendToHost({ t: 'img-request', id: idRef.current, imgId });
    },
    [sendToHost],
  );

  useEffect(() => {
    const needsPrompts = phase === 'sabotage' && !(privateRound?.round === round && privateRound.prompts?.length);
    const needsWord = ['write', 'discuss', 'vote'].includes(phase || '') && ['draw', 'impostor'].includes(mode || '') && !(privateRound?.round === round && privateRound.word);
    if (!needsPrompts && !needsWord) return;
    detailsAttempts.current = 0;
    const deliver = () => {
      if (detailsAttempts.current++ >= 10) return;
      requestRoundDetails();
    };
    deliver();
    const retry = setInterval(deliver, 1500);
    return () => clearInterval(retry);
  }, [phase, round, mode, privateRound, requestRoundDetails]);

  useEffect(() => {
    if (recoveryStarted.current) return;
    recoveryStarted.current = true;
    const room = readRoomSession();
    const invite = inviteCodeFromSearch(window.location?.search || '');
    setInviteCode(invite);
    if (invite && room?.code !== invite) {
      const name = savedNickname() || room?.name || '';
      if (name) void joinRoom(invite, name).finally(() => setRestoring(false));
      else setRestoring(false);
      return;
    }
    if (!room) { setRestoring(false); return; }
    const checkpoint = readCheckpoint();
    if (room.role === 'host' && !checkpoint) {
      setError('The saved room could not be recovered. Create a new room.');
      clearRoomSession();
      setRestoring(false);
      return;
    }
    const recover = room.role === 'host'
      ? createRoom(room.name, room.mode, { room, checkpoint: checkpoint! })
      : joinRoom(room.code, room.name);
    void recover.finally(() => setRestoring(false));
  }, [createRoom, joinRoom]);
  useEffect(() => {
    if (phase === 'lobby') {
      setImages({});
      setMine([]);
    }
    if (phase && phase !== 'reveal') {
      setRevealView(null);
      revealViewRef.current = null;
    }
  }, [phase]);

  useEffect(() => {
    const onPageHide = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      engineRef.current?.destroy();
      Object.values(disconnectTimers.current).forEach(clearTimeout);
      disconnectTimers.current = {};
    };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, []);

  return {
    privateRound,
    inviteCode,
    restoring,
    reconnecting,
    requestRoundDetails,
    setMode: (mode) => engineRef.current?.setMode(mode),
    submitSketch: (image) => {
      // Sketches used to go out as one unchunked broadcast with no size
      // check: anything over the payload limit was silently dropped and the
      // host never received it. Shrink, enforce the 90 kB limit in the UI,
      // and chunk like generated images; the host reassembles the parts.
      void (async () => {
        const shrunk = await shrinkImage(image);
        if (!shrunk) { setError('That sketch could not be read. Try drawing again.'); return; }
        const parts = chunkString(shrunk);
        const sketchId = `${idRef.current}-${round}`;
        for (let i = 0; i < parts.length; i++) {
          sendToHost({ t: 'sketch-chunk', id: idRef.current, sketchId, i, n: parts.length, data: parts[i] });
          await sleep(60);
        }
      })();
    },
    submitSabotage: (owner, twist) => { if (round && phase === 'sabotage') setPendingSabotage({ round, owner, twist }); },
    sendChat: (text) => sendToHost({ t: 'chat', id: idRef.current, text }),
    submitVote: (target) => { if (round && phase === 'vote') setPendingVote({ round, target }); },
    revealView,
    sendRevealView,
    requestRevealView,
    selectAlbum,
    requestImage,
    view,
    images,
    mine,
    meId,
    isHost: !!view && view.state.hostId === meId,
    busy,
    error,
    closed,
    configured: supabaseConfigured(),
    createRoom,
    joinRoom,
    submitPrompt,
    sendDraft,
    submitGuess,
    startGame,
    skip,
    retryGeneration,
    playAgain,
    leave,
    clearError: () => setError(''),
  };
}
