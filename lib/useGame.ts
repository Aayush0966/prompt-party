'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase, supabaseConfigured } from './supabase';
import { clearRoomSession, readCheckpoint, readRoomSession, saveCheckpoint, saveRoomSession, type RoomSession } from './session';
import { clearInviteUrl, inviteCodeFromSearch, savedNickname } from './navigation';
import { HostEngine } from './engine';
import { chunkString } from './image';
import { randomCode, sleep, waitFor } from './util';
import type { GameMode, GameState, PrivateRound } from './types';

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
  submitGuess: (imgId: string, target: string) => void;
  startGame: () => void;
  skip: () => void;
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

function subscribe(ch: any) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Could not reach the game server.')), 10000);
    ch.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(t);
        resolve();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        clearTimeout(t);
        reject(new Error('Could not reach the game server.'));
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
  const recoveryStarted = useRef(false);
  const disconnectTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const idRef = useRef('');
  const hostIdRef = useRef('');
  const chRef = useRef<any>(null);
  const engineRef = useRef<HostEngine | null>(null);
  const bufs = useRef<Record<string, { n: number; parts: string[]; got: number }>>({});
  const gotState = useRef(false);
  const rejected = useRef(false);

  const applyState = useCallback((s: GameState) => {
    setView((prev) => {
      if (prev && prev.state.code === s.code && prev.state.rev > s.rev) return prev;
      return { state: s, deadline: Date.now() + s.endsIn };
    });
  }, []);

  const addMine = useCallback((id: string) => setMine((p) => (p.includes(id) ? p : [...p, id])), []);

  const handleImg = useCallback((m: any) => {
    const b = (bufs.current[m.id] = bufs.current[m.id] || { n: m.n, parts: [], got: 0 });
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

  const dispatchToHost = useCallback((eng: HostEngine, m: any) => {
    if (m.t === 'hello') eng.hello(m.id, m.name);
    else if (m.t === 'private-request') eng.requestPrivate(m.id, m.round);
    else if (m.t === 'prompt') eng.prompt(m.id, m.text);
    else if (m.t === 'sketch') eng.sketch(m.id, m.image);
    else if (m.t === 'sabotage') eng.sabotage(m.id, m.owner, m.twist, m.round);
    else if (m.t === 'chat') eng.chat(m.id, m.text);
    else if (m.t === 'vote') eng.vote(m.id, m.target);
    else if (m.t === 'guess') eng.guess(m.id, m.imgId, m.target);
    else if (m.t === 'leave') eng.leave(m.id);
  }, []);

  const teardown = useCallback(async () => {
    const ch = chRef.current;
    Object.values(disconnectTimers.current).forEach(clearTimeout);
    disconnectTimers.current = {};
    chRef.current = null;
    engineRef.current?.destroy();
    engineRef.current = null;
    gotState.current = false;
    hostIdRef.current = '';
    bufs.current = {};
    setView(null);
    setPrivateRound(null);
    setPendingSabotage(null);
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

  const openChannel = useCallback(
    (code: string, id: string) => {
      const sb = getSupabase()!;
      const flags = { synced: false };
      const ch = sb.channel(`pp-${code}`, {
        config: { broadcast: { self: false, ack: false }, presence: { key: id } },
      });

      ch.on('broadcast', { event: 'msg' }, ({ payload }: any) => {
        const m = payload;
        if (!m) return;
        const eng = engineRef.current;
        if (eng) {
          dispatchToHost(eng, m);
          return;
        }
        if (m.t === 'state') {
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
        else if (m.t === 'img') handleImg(m);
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
        setError('Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY to .env.local and restart.');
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
          await subscribe(ch);
          await waitFor(() => flags.synced, 1500);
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
            sendImage: async (imgId, data) => {
              const parts = chunkString(data);
              for (let i = 0; i < parts.length; i++) {
                const payload = { t: 'img', id: imgId, i, n: parts.length, data: parts[i] };
                let r = await ch.send({ type: 'broadcast', event: 'msg', payload });
                if (r !== 'ok') {
                  await sleep(150);
                  r = await ch.send({ type: 'broadcast', event: 'msg', payload });
                }
                await sleep(25);
              }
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
    [addMine, applyState, openChannel, teardown],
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
        setError('Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY to .env.local and restart.');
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
        await subscribe(ch);
        await waitFor(() => flags.synced, 3000);
        await waitFor(() => hostPresent(ch), 15000);
        if (!hostPresent(ch)) throw new Error(`No room "${code}" found. Check the code and try again.`);
        saveRoomSession({ code, name, role: 'player', mode: 'classic' });
        await ch.track({ id, name, host: false });
        await ch.send({ type: 'broadcast', event: 'msg', payload: { t: 'hello', id, name } });
        await waitFor(() => gotState.current || rejected.current, 5000);
        if (rejected.current) {
          setBusy(false);
          return;
        }
        if (!gotState.current) throw new Error('The host did not answer. Try again.');
        setBusy(false);
      } catch (e: any) {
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
  const submitGuess = useCallback(
    (imgId: string, target: string) => sendToHost({ t: 'guess', id: idRef.current, imgId, target }),
    [sendToHost],
  );
  const startGame = useCallback(() => engineRef.current?.start(), []);
  const skip = useCallback(() => engineRef.current?.skip(), []);
  const playAgain = useCallback(() => engineRef.current?.reset(), []);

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
  useEffect(() => {
    if (!pendingSabotage) return;
    if (phase !== 'sabotage' || pendingSabotage.round !== round || sabotageAccepted) {
      setPendingSabotage(null);
      return;
    }
    const deliver = () => sendToHost({ t: 'sabotage', id: idRef.current, ...pendingSabotage });
    deliver();
    const retry = setInterval(deliver, 1000);
    return () => clearInterval(retry);
  }, [pendingSabotage, phase, round, sabotageAccepted, sendToHost]);
  const requestRoundDetails = useCallback(() => {
    if (round) sendToHost({ t: 'private-request', id: idRef.current, round });
  }, [round, sendToHost]);

  useEffect(() => {
    const needsPrompts = phase === 'sabotage' && !(privateRound?.round === round && privateRound.prompts?.length);
    const needsWord = ['write', 'discuss', 'vote'].includes(phase || '') && ['draw', 'impostor'].includes(mode || '') && !(privateRound?.round === round && privateRound.word);
    if (!needsPrompts && !needsWord) return;
    requestRoundDetails();
    const retry = setInterval(requestRoundDetails, 1500);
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
    submitSketch: (image) => sendToHost({ t: 'sketch', id: idRef.current, image }),
    submitSabotage: (owner, twist) => { if (round && phase === 'sabotage') setPendingSabotage({ round, owner, twist }); },
    sendChat: (text) => sendToHost({ t: 'chat', id: idRef.current, text }),
    submitVote: (target) => sendToHost({ t: 'vote', id: idRef.current, target }),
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
    submitGuess,
    startGame,
    skip,
    playAgain,
    leave,
    clearError: () => setError(''),
  };
}
