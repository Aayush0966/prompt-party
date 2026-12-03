'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { clearRoomSession, readCheckpoint, readRoomSession, saveCheckpoint, saveRoomSession, type RoomSession } from './session';
import { clearInviteUrl, inviteCodeFromSearch, savedNickname } from './navigation';
import { HostEngine } from './engine';
import { shrinkImage } from './image';
import { randomCode, sleep, waitFor } from './util';
import { readRoom, roomRequest, RoomRequestError, waitForReplay } from './room-client';
import type { ActionRecord, Credentials, GuestAction, HostMessage, Snapshot } from './room-protocol';
import type { GameMode, GameState, PrivateRound } from './types';

export interface View {
  state: GameState;
  deadline: number;
}

export interface GameApi {
  privateRound: PrivateRound | null;
  /** Guest Star: my latest nearly-right guess, nudged privately by the host. */
  closeGuess: { text: string; round: number; current: number; key: number } | null;
  inviteCode: string | null;
  restoring: boolean;
  reconnecting: boolean;
  requestRoundDetails: () => void;
  setMode: (mode: GameMode) => void;
  /** True when the current game is text-only Impostor (no AI pictures). */
  textOnly: boolean;
  /** Host only, lobby only: play The Impostor with written clues, no pictures. */
  setTextOnly: (v: boolean) => void;
  /** Host only: when the AI limit kills an image round, replay it as text-only Impostor. */
  switchToTextImpostor: () => void;
  setGuestCategory: (key: string) => void;
  submitTextGuess: (text: string) => void;
  /** Guest Star: pick which dealt star to draw. */
  pickGuestTerm: (term: string) => void;
  submitSketch: (image: string) => void;
  submitVote: (target: string) => void;
  sendChat: (text: string) => void;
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
  createRoom: (name: string, mode?: GameMode, textOnly?: boolean) => Promise<void>;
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

const ACTIVE_MS = 2250;
const LOBBY_MS = 4000;
const DRAFT_MS = 5000;
type Run = {
  auth: Credentials;
  host: boolean;
  state: GameState | null;
  cursor: number;
  lastPoll: number;
  timers: Map<string, ReturnType<typeof setTimeout>>;
  read: AbortController | null;
  stop: boolean;
  ready: boolean;
  error: string;
  notesSeen: Set<string>;
  queuedState: { state: GameState; deadline: number } | null;
  queuedNotes: HostMessage[];
  nextAck: number;
  ackSent: number;
  writing: boolean;
  actions: Promise<unknown>;
  fetched: Set<string>;
  fetching: Set<string>;
  uploads: Map<string, Promise<unknown>>;
  draft: { action: PlayerAction; clock: NonNullable<ActionRecord['clock']> } | null;
};

function randomHex(bytes: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), x => x.toString(16).padStart(2,'0')).join('');
}
function localCredentials(code: string) {
  let id = sessionStorage.getItem('pp_id');
  if (!id || !/^[a-zA-Z0-9_-]{5,64}$/.test(id)) {
    id = 'pp_' + randomHex(16);
    sessionStorage.setItem('pp_id', id);
  }
  let token = sessionStorage.getItem('pp_room_auth');
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    token = randomHex(32);
    sessionStorage.setItem('pp_room_auth',token);
  }
  return { code, id, token };
}

function makeRun(auth: Credentials, host: boolean): Run {
  return { auth,host,state:null,cursor:0,lastPoll:0,timers:new Map(),read:null,stop:false,ready:false,error:'',
    notesSeen:new Set(),queuedState:null,queuedNotes:[],nextAck:0,ackSent:0,writing:false,actions:Promise.resolve(),
    fetched:new Set(),fetching:new Set(),uploads:new Map(),draft:null };
}
function clearTimer(run: Run, key: string) {
  const timer = run.timers.get(key);
  if (timer !== undefined) clearTimeout(timer);
  run.timers.delete(key);
}
function later(run: Run, key: string, delay: number, task: () => void) {
  clearTimer(run,key);
  if (!run.stop) run.timers.set(key,setTimeout(() => {
    run.timers.delete(key);
    if (!run.stop) task();
  },delay));
}
const visible = () => typeof document === 'undefined' || !document.hidden;
const clockOf = (s: GameState) => ({ gameId:s.gameId, round:s.round, phase:s.phase, current:s.current });
const forPhase = (clock: ActionRecord['clock'], s: GameState) => !clock ||
  (clock.gameId === s.gameId && clock.round === s.round && clock.phase === s.phase && clock.current === s.current);
type PlayerAction = Omit<GuestAction,'id'>;
const errorText = (e: unknown, fallback: string) => e instanceof Error ? e.message : fallback;

function actorAction(eng: HostEngine, m: GuestAction) {
  const { id } = m;
  switch (m.t) {
    case 'hello': eng.hello(id,m.name || 'Player'); break;
    case 'prompt': eng.prompt(id,m.text || ''); break;
    case 'draft': eng.draft(id,m.text || '',m.round); break;
    case 'sketch': eng.sketch(id,m.image || ''); break;
    case 'chat': eng.chat(id,m.text || ''); break;
    case 'vote': eng.vote(id,m.target || ''); break;
    case 'guess': eng.guess(id,m.imgId || '',m.target || '',m.at); break;
    case 'guess-text': eng.guessText(id,m.text || '',m.at); break;
    case 'pick': eng.pick(id,m.term || ''); break;
    case 'leave': eng.leave(id); break;
  }
}

export function useGame(): GameApi {
  const [inviteCode,setInviteCode] = useState<string|null>(null);
  const [privateRound,setPrivateRound] = useState<PrivateRound|null>(null);
  const [closeGuess,setCloseGuess] = useState<GameApi['closeGuess']>(null);
  const [view,setView] = useState<View|null>(null);
  const [images,setImages] = useState<Record<string,string>>({});
  const [mine,setMine] = useState<string[]>([]);
  const [meId,setMeId] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [closed,setClosed] = useState(false);
  const [restoring,setRestoring] = useState(true);
  const [reconnecting,setReconnecting] = useState(false);
  const [configured,setConfigured] = useState(true);
  const roomRef = useRef<Run|null>(null);
  const engineRef = useRef<HostEngine|null>(null);
  const started = useRef(false);
  const taskRef = useRef<(r: Run, now?: boolean) => void>(() => {});

  const stop = useCallback((run: Run|null) => {
    if (run) {
      run.stop = true;
      run.read?.abort();
      for (const timer of run.timers.values()) clearTimeout(timer);
      run.timers.clear();
    }
  },[]);

  const teardown = useCallback(() => {
    stop(roomRef.current);
    roomRef.current = null;
    engineRef.current?.destroy();
    engineRef.current = null;
    setView(null); setPrivateRound(null); setCloseGuess(null);
    setImages({}); setMine([]); setClosed(false); setReconnecting(false);
  },[stop]);

  const applyState = useCallback((run: Run, state: GameState, deadline: number) => {
    if (run.stop || (run.state && state.rev <= run.state.rev)) return;
    const changedGame = run.state?.gameId !== state.gameId;
    const changedRound = changedGame || run.state?.round !== state.round;
    if (changedRound) {
      setPrivateRound(null); setCloseGuess(null); setMine([]);
      run.notesSeen.clear();
      run.draft = null;
      clearTimer(run,'draft');
    }
    if (changedGame) { setImages({}); run.fetched.clear(); run.fetching.clear(); }
    run.state = state;
    setView({ state, deadline: deadline || Date.now() });
  },[]);

  const applyNote = useCallback((run: Run, note: HostMessage) => {
    if (run.stop || note.to !== run.auth.id) return;
    if (note.t === 'private') setPrivateRound(note.data);
    if (note.t === 'mine') setMine(old => old.includes(note.id) ? old : [...old,note.id]);
    if (note.t === 'close') setCloseGuess({ text:note.text,round:note.round,current:note.current,key:Date.now() });
    if (note.t === 'reject') run.error = note.reason || 'Could not join this room.';
  },[]);

  const fetchImages = useCallback(async (run: Run, all: string[]) => {
    if (run.stop || !visible() || run.host) return;
    const ids = [...new Set(all)].filter(id => !!id && !run.fetched.has(id) && !run.fetching.has(id)).slice(0,8);
    if (!ids.length) return;
    ids.forEach(id => run.fetching.add(id));
    try {
      const { images:data } = await roomRequest<{images:Record<string,string>}>(run.auth,undefined,`&images=${encodeURIComponent(ids.join(','))}`);
      if (run.stop || !Object.keys(data).length) return;
      Object.keys(data).forEach(id => run.fetched.add(id));
      setImages(old => ({ ...old,...data }));
    } catch { /* Try again on the next state poll if an image isn't here yet. */ }
    finally { ids.forEach(id => run.fetching.delete(id)); }
  },[]);

  const queuePublish = useCallback((run: Run) => {
    if (run.stop || run.writing || run.timers.has('write')) return;
    const flush = async () => {
      if (run.stop || run.writing || (!run.queuedState && !run.queuedNotes.length && run.nextAck <= run.ackSent)) return;
      run.writing = true;
      const state = run.queuedState;
      const notes = run.queuedNotes.splice(0);
      const ack = run.nextAck;
      run.queuedState = null;
      try {
        await roomRequest(run.auth,{op:'publish',...state,notes,ack});
        run.ackSent = Math.max(run.ackSent,ack);
        if (!run.stop) setReconnecting(false);
      } catch (e) {
        if (run.stop) return;
        if (e instanceof RoomRequestError && [403,404,409].includes(e.status)) {
          clearRoomSession(); stop(run); engineRef.current?.destroy(); setClosed(true); setReconnecting(false);
          return;
        }
        run.queuedState ||= state;
        run.queuedNotes.unshift(...notes);
        setReconnecting(true);
        later(run,'write',2500,() => { void flush(); });
      } finally {
        run.writing = false;
        if (!run.timers.has('write') && !run.stop && (run.queuedState || run.queuedNotes.length || run.nextAck > run.ackSent)) {
          later(run,'write',70,() => { void flush(); });
        }
      }
    };
    later(run,'write',70,() => { void flush(); });
  },[stop]);

  const accept = useCallback((run: Run, snap: Snapshot) => {
    if (run.stop) return;
    if (!run.host) {
      if (snap.state?.players.some(player => player.id === run.auth.id)) {
        run.ready = true;
        applyState(run,snap.state,snap.deadline);
      }
      for (const note of snap.notes) {
        const key = JSON.stringify(note);
        if (run.notesSeen.has(key)) continue;
        run.notesSeen.add(key);
        applyNote(run,note);
      }
      const state = run.state;
      if (state) void fetchImages(run,[state.targetImage,...state.gallery.slice(0,state.targetImage ? 7 : 8)]);
    } else {
      const eng = engineRef.current;
      if (eng) {
        for (const record of snap.actions || []) {
          if (record.n <= run.cursor) continue;
          run.cursor = record.n;
          if (forPhase(record.clock,eng.snapshot())) actorAction(eng,{ ...record.action, round:record.clock?.round });
        }
        if (run.cursor > run.nextAck) {
          run.nextAck = run.cursor;
          queuePublish(run);
        }
      }
    }
  },[applyNote,applyState,fetchImages,queuePublish]);

  const schedule = useCallback((run: Run, immediate = false) => {
    if (run.stop || !visible() || run.read) return;
    if (run.state?.phase === 'final') {
      clearTimer(run,'poll');
      if (run.host) return;
      // A guest waiting for Play again needs a wake-up, not a room poll.
      if (run.timers.has('wake')) return;
      const rev = run.state.rev;
      const wake = async () => {
        if (run.stop || run.read || !visible() || run.state?.phase !== 'final') return;
        const ctl = new AbortController();
        run.read = ctl;
        let notified = false;
        try { notified = await waitForReplay(run.auth,rev,ctl.signal); }
        catch (e) {
          if (e instanceof RoomRequestError && [403,404].includes(e.status) && !run.stop && !ctl.signal.aborted) {
            stop(run); clearRoomSession(); setReconnecting(false); setClosed(true);
          }
        }
        if (run.read === ctl) run.read = null;
        if (run.stop || ctl.signal.aborted || !visible()) return;
        if (notified) {
          const poll = async () => {
            if (run.stop || !visible() || run.read) return;
            const controller = new AbortController();
            run.read = controller;
            run.lastPoll = Date.now();
            try {
              accept(run,await readRoom(run.auth,run.cursor,controller.signal));
              if (!run.stop) setReconnecting(false);
            } catch (e) {
              if (e instanceof RoomRequestError && [403,404].includes(e.status) && !run.stop && !controller.signal.aborted) {
                stop(run); clearRoomSession(); setReconnecting(false); setClosed(true);
              }
            } finally {
              if (run.read === controller) run.read = null;
              taskRef.current(run);
            }
          };
          later(run,'poll',Math.max(0,ACTIVE_MS-(Date.now()-run.lastPoll)),() => { void poll(); });
        } else later(run,'wake',12000,() => { void wake(); });
      };
      later(run,'wake',0,() => { void wake(); });
      return;
    }
    clearTimer(run,'wake');
    const interval = run.state?.phase === 'lobby' ? LOBBY_MS : ACTIVE_MS;
    const delay = Math.max(0,(immediate ? ACTIVE_MS : interval) - (Date.now()-run.lastPoll));
    later(run,'poll',delay,() => {
      if (run.stop || !visible() || run.read || run.state?.phase === 'final') return;
      const ctl = new AbortController();
      run.read = ctl;
      run.lastPoll = Date.now();
      void readRoom(run.auth,run.cursor,ctl.signal).then(snap => {
        if (ctl.signal.aborted || run.stop) return;
        accept(run,snap);
        setReconnecting(false);
      }).catch(e => {
        if (ctl.signal.aborted || run.stop) return;
        if (e instanceof RoomRequestError && [403,404].includes(e.status)) {
          run.error = e.message;
          stop(run); clearRoomSession(); engineRef.current?.destroy(); setReconnecting(false);
          if (run.ready || run.host) setClosed(true);
        } else {
          if (run.ready || run.host) setReconnecting(true);
          // Retry slowly if the endpoint or shared Redis quota is down.
          run.lastPoll = Date.now() + 5000;
        }
      }).finally(() => {
        if (run.read === ctl) run.read = null;
        if (!ctl.signal.aborted) taskRef.current(run);
      });
    });
  },[accept,stop]);
  taskRef.current = schedule;

  const createRoom = useCallback(async (name: string, mode: GameMode = 'copy', textOnly = false, recovery?: { room: RoomSession; checkpoint: string }) => {
    setError(''); setBusy(true);
    try {
      for (let attempt=0; attempt<(recovery ? 1 : 6); attempt++) {
        const auth = localCredentials(recovery?.room.code || randomCode());
        let checkpoint = recovery?.checkpoint;
        let remote: Snapshot|undefined;
        if (recovery) {
          remote = await roomRequest<Snapshot>(auth,undefined);
          if (remote.state && remote.state.hostId !== auth.id) throw new Error('The saved room could not be recovered.');
          if (remote.state && checkpoint) {
            const saved = JSON.parse(checkpoint);
            if (saved?.data) saved.data.rev = Math.max(saved.data.rev || 0,remote.state.rev);
            checkpoint = JSON.stringify(saved);
          }
        } else {
          try { await roomRequest(auth,{ op:'create',name }); }
          catch (e) {
            if (e instanceof RoomRequestError && e.status === 409) continue;
            throw e;
          }
        }
        teardown();
        const run = makeRun(auth,true);
        roomRef.current = run;
        setMeId(auth.id);
        run.ready = true;
        engineRef.current = new HostEngine({
          code:auth.code,mode,hostId:auth.id,hostName:name,textOnly,
          onCheckpoint:saveCheckpoint,
          send: (note: HostMessage) => {
            if (note.to === auth.id) applyNote(run,note);
            run.queuedNotes.push(note);
            queuePublish(run);
          },
          onState: s => {
            const deadline = s.duration > 0 ? Date.now()+s.endsIn : 0;
            applyState(run,s,deadline);
            // The engine deals secrets before it emits the new round.
            const own = run.queuedNotes.findLast(note => note.t === 'private' && note.to === auth.id && note.data.round === s.round);
            if (own) applyNote(run,own);
            run.queuedState = { state:s,deadline };
            queuePublish(run);
            if (s.phase === 'lobby' || s.phase === 'scores' || s.phase === 'final') engineRef.current?.refillWords();
            taskRef.current(run);
          },
          onImage: (id,data) => { if (!run.stop) setImages(old => ({...old,[id]:data})); },
          sendImage: async (imgId,data) => {
            if (run.stop) return;
            let pending = run.uploads.get(imgId);
            if (!pending) {
              pending = roomRequest(auth,{op:'image',imgId,data}).catch(e => { run.uploads.delete(imgId); throw e; });
              run.uploads.set(imgId,pending);
            }
            await pending;
          },
        },checkpoint);
        saveRoomSession({code:auth.code,name,role:'host',mode});
        if (recovery) engineRef.current.resume();
        if (remote) accept(run,remote);
        if (!recovery) {
          // Publish the first snapshot before declaring the room ready. An
          // immediate invite must not race the initial lobby write.
          clearTimer(run,'write');
          const initial = run.queuedState;
          run.queuedState = null;
          await roomRequest(auth,{op:'publish',...initial});
        }
        engineRef.current.refillWords();
        taskRef.current(run);
        return;
      }
      throw new Error('Could not find a free room code. Try again.');
    } catch (e) { teardown(); setError(errorText(e,'Could not connect.')); }
    finally { setBusy(false); }
  },[accept,applyNote,applyState,queuePublish,teardown]);

  const joinRoom = useCallback(async (rawCode: string,name: string) => {
    setError('');
    const code = rawCode.toUpperCase().trim();
    if (!/^[A-Z]{4}$/.test(code)) { setError('Room codes have 4 letters.'); return; }
    setBusy(true);
    try {
      const auth = localCredentials(code);
      const snap = await roomRequest<Snapshot>(auth,{op:'join',name});
      teardown();
      const run = makeRun(auth,false);
      roomRef.current = run;
      setMeId(auth.id);
      run.lastPoll = Date.now();
      accept(run,snap);
      taskRef.current(run);
      const seen = run.ready || await waitFor(() => run.ready || !!run.error || run.stop,18000);
      if (!seen || !run.ready || run.error) throw new Error(run.error || 'The host did not answer. Try again.');
      saveRoomSession({code,name,role:'player',mode:snap.state?.mode || 'copy'});
    } catch (e) {
      clearRoomSession(); teardown(); setError(errorText(e,'Could not join.'));
    } finally { setBusy(false); }
  },[accept,teardown]);

  const sendToHost = useCallback((m: PlayerAction, original?: NonNullable<ActionRecord['clock']>) => {
    const run = roomRef.current;
    if (!run || run.stop || !run.state || run.state.phase === 'final') return;
    const state = run.state;
    if (original && !forPhase(original,state)) return;
    const clock = original || clockOf(state);
    const eng = engineRef.current;
    if (eng) { actorAction(eng,{...m,id:run.auth.id,round:clock.round}); return; }
    const key = randomHex(16);
    const deliver = async () => {
      for (let i=0;i<3;i++) {
        if (run.stop || !run.state || !forPhase(clock,run.state)) return;
        try { await roomRequest(run.auth,{op:'action',key,action:m,clock}); return; }
        catch (e) {
          if ((e instanceof RoomRequestError && e.status < 500) || i === 2) {
            if (!run.stop && m.t !== 'draft') setError(errorText(e,'Could not send that action.'));
            return;
          }
          await sleep(400*(i+1));
        }
      }
    };
    run.actions = run.actions.then(deliver,deliver);
  },[]);

  const sendDraft = useCallback((text: string) => {
    const run = roomRef.current;
    if (!run || run.stop || run.state?.phase !== 'write') return;
    if (run.host) { sendToHost({t:'draft',text}); return; }
    const draft = { action:{t:'draft',text}, clock:clockOf(run.state) };
    run.draft = draft;
    if (run.timers.has('draft')) return;
    later(run,'draft',DRAFT_MS,() => {
      const latest = run.draft;
      run.draft = null;
      if (latest && visible()) sendToHost(latest.action,latest.clock);
    });
  },[sendToHost]);

  const leave = useCallback(async () => {
    const run = roomRef.current;
    stop(run);
    engineRef.current?.destroy();
    clearRoomSession(); clearInviteUrl(); setInviteCode(null); setError(''); setBusy(true);
    try { if (run) await roomRequest(run.auth,{op:'leave'},'',AbortSignal.timeout(1200)); }
    catch { /* The menu remains accessible when the connection fails. */ }
    finally { teardown(); setRestoring(false); setBusy(false); }
  },[stop,teardown]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void fetch('/api/room',{cache:'no-store'}).then(res => res.json()).then(data => setConfigured(!!data.configured)).catch(() => setConfigured(false));
    const room = readRoomSession();
    const invite = inviteCodeFromSearch(window.location?.search || '');
    setInviteCode(invite);
    if (invite && room?.code !== invite) {
      const name = savedNickname() || room?.name || '';
      if (name) void joinRoom(invite,name).finally(() => setRestoring(false));
      else setRestoring(false);
      return;
    }
    if (!room) { setRestoring(false); return; }
    const checkpoint = readCheckpoint();
    if (room.role === 'host' && !checkpoint) {
      setError('The saved room could not be recovered. Create a new room.');
      clearRoomSession(); setRestoring(false);
      return;
    }
    const recover = room.role === 'host'
      ? createRoom(room.name,room.mode,false,{room,checkpoint:checkpoint!})
      : joinRoom(room.code,room.name);
    void recover.finally(() => setRestoring(false));
  },[createRoom,joinRoom]);

  useEffect(() => {
    const visibility = () => {
      const run = roomRef.current;
      if (!run || run.stop) return;
      if (visible()) taskRef.current(run,true);
      else {
        clearTimer(run,'poll'); clearTimer(run,'wake');
        run.read?.abort(); run.read = null;
      }
    };
    const pagehide = (event: PageTransitionEvent) => {
      if (!event.persisted) { stop(roomRef.current); engineRef.current?.destroy(); }
    };
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',pagehide);
    return () => {
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('pagehide',pagehide);
    };
  },[stop]);

  return {
    privateRound,closeGuess,inviteCode,restoring,reconnecting,view,images,mine,meId,busy,error,closed,configured,createRoom,joinRoom,leave,
    isHost: !!view && view.state.hostId === meId,
    textOnly: view?.state.textOnly ?? false,
    clearError: () => setError(''),
    // Per-player data already arrives alongside each room snapshot.
    requestRoundDetails: useCallback(() => {
      const run = roomRef.current;
      if (run && visible()) taskRef.current(run,true);
    },[]),
    requestImage: useCallback((id: string) => {
      const run = roomRef.current;
      if (!run || !visible()) return;
      if (run.host) engineRef.current?.resendImage(id);
      else void fetchImages(run,[id]);
    },[fetchImages]),
    setMode: mode => { engineRef.current?.setMode(mode); engineRef.current?.refillWords(); },
    setTextOnly: v => engineRef.current?.setTextOnly(v),
    switchToTextImpostor: () => engineRef.current?.switchToTextImpostor(),
    setGuestCategory: key => engineRef.current?.setGuestCategory(key),
    submitPrompt: text => { const run = roomRef.current; if (run) { run.draft = null; clearTimer(run,'draft'); } sendToHost({t:'prompt',text}); },
    sendDraft,
    submitGuess: (imgId,target) => {
      const at = view ? Math.max(0,Math.min(view.state.duration,view.state.duration-(view.deadline-Date.now()))) : undefined;
      sendToHost({t:'guess',imgId,target,at});
    },
    submitTextGuess: text => {
      const at = view ? Math.max(0,Math.min(view.state.duration,view.state.duration-(view.deadline-Date.now()))) : undefined;
      setCloseGuess(null); sendToHost({t:'guess-text',text,at});
    },
    pickGuestTerm: term => sendToHost({t:'pick',term}),
    submitSketch: image => {
      const run = roomRef.current;
      if (!run?.state) return;
      const clock = clockOf(run.state);
      void shrinkImage(image).then(shrunk => {
        if (run.stop) return;
        if (!shrunk || shrunk.length > 150_000) { setError('That sketch could not be read. Try drawing again.'); return; }
        sendToHost({t:'sketch',image:shrunk},clock);
      });
    },
    sendChat: text => sendToHost({t:'chat',text}),
    submitVote: target => sendToHost({t:'vote',target}),
    startGame: () => engineRef.current?.start(),
    skip: () => engineRef.current?.skip(),
    retryGeneration: () => engineRef.current?.retryGeneration(),
    playAgain: () => {
      try { for (const key of Object.keys(sessionStorage)) if (key.startsWith('pp_draft_')) sessionStorage.removeItem(key); } catch { /* Optional storage. */ }
      engineRef.current?.reset();
    },
  };
}
