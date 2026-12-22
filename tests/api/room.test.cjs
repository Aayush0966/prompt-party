require('../support/register.cjs');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execFileSync, spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:http');
const { mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { GET, POST } = require('../../app/api/room/route.ts');
const { HostEngine } = require('../../lib/engine.ts');
const { changeRoom } = require('../../lib/room-store.ts');
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));

const installed = ['redis-server','redis-cli'].every(bin => spawnSync(bin,['--version']).status === 0);
test('shared Redis REST: room, authenticated joins, private clues, round, leaderboard, recovery and final replay', {skip: !installed, timeout: 30000}, async () => {
  const root = mkdtempSync(join(tmpdir(),'pp-room-redis-'));
  const socket = join(root,'redis.sock');
  const redis = spawn('redis-server',['--port','0','--unixsocket',socket,'--unixsocketperm','700','--save','','--appendonly','no']);
  redis.stdout.resume(); redis.stderr.resume();
  const cmd = (...args) => JSON.parse(execFileSync('redis-cli',['-s',socket,'--json',...args.map(String)],{encoding:'utf8',timeout:2000,stdio:['ignore','pipe','pipe']}));
  const upstreamToken = 'isolated-local-test';
  const commands = [];
  const streams = new Set();
  const app = createServer(async (req,res) => {
    if (req.headers.authorization !== 'Bearer '+upstreamToken) return res.writeHead(401).end();
    if (req.url.startsWith('/subscribe/')) {
      const topic = decodeURIComponent(req.url.slice('/subscribe/'.length));
      const sub = spawn('redis-cli',['-s',socket,'--json','SUBSCRIBE',topic]);
      streams.add(sub); sub.stderr.resume();
      res.on('close',() => { streams.delete(sub); sub.kill(); });
      let data = '';
      sub.stdout.on('data',chunk => {
        data += chunk;
        while (data.includes('\n')) {
          const i = data.indexOf('\n');
          const line = data.slice(0,i);
          data = data.slice(i+1);
          // redis-cli 7.0 prints a "Reading messages..." banner before the JSON.
          if (!line.startsWith('[')) continue;
          const event = JSON.parse(line);
          res.write('data: '+event.join(',')+'\n\n');
        }
      });
      sub.on('exit',() => { if (!res.writableEnded) res.end(); });
      return;
    }
    try {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const args = JSON.parse(raw);
      commands.push(args);
      res.end(JSON.stringify({result:cmd(...args)}));
    } catch (e) { res.end(JSON.stringify({error:e.message})); }
  });
  const vars = ['UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','KV_REST_API_URL','KV_REST_API_TOKEN'];
  const env = Object.fromEntries(vars.map(k => [k,process.env[k]]));
  const code = 'SAME';
  const seat = who => ({ id:who,token:randomBytes(32).toString('hex') });
  const host = seat('player-host'), one = seat('player-guest-1'), two = seat('player-guest-2');
  const players = [host,one,two];
  const h = ({id,token}) => ({'x-party-player':id, authorization:'Bearer '+token});
  const req = (user,body) => POST(new Request('http://test.local/api/room',{method:'POST',headers:h(user),body:JSON.stringify({code,...body})}));
  const get = (user,params = '') => GET(new Request('http://test.local/api/room?code='+code+params,{headers:h(user)}));
  const json = async (promise,status=200) => {
    const r = await promise, b = await r.json();
    assert.equal(r.status,status,JSON.stringify(b));
    return b;
  };
  const snap = (user,params) => json(get(user,params));
  let engine, last, checkpoint, cursor = 0, notes = [];
  const options = {
    code, hostId:host.id, hostName:'Host', mode:'impostor', textOnly:true,
    onState: state => { last = state; }, onCheckpoint: s => { checkpoint = s; },
    send: m => notes.push(m), onImage:() => {}, sendImage:async () => {},
  };
  const save = () => json(req(host,{op:'publish',state:last,notes:notes.splice(0),ack:cursor,deadline:last.duration ? Date.now()+last.endsIn : 0}));
  const clock = s => ({gameId:s.gameId,round:s.round,phase:s.phase,current:s.current});
  const action = (u,key,a,clientState=last) => json(req(u,{op:'action',key,action:a,clock:clock(clientState)}));
  const drain = async () => {
    const s = await snap(host,'&after='+cursor);
    for (const record of s.actions) {
      const a = record.action;
      cursor = record.n;
      if (a.t === 'hello') engine.hello(a.id,a.name);
      else if (a.t === 'prompt') engine.prompt(a.id,a.text);
      else if (a.t === 'vote') engine.vote(a.id,a.target);
      else if (a.t === 'leave') engine.leave(a.id);
    }
    await save();
    return s.actions;
  };
  try {
    for (let i=0;;i++) {
      try { assert.equal(cmd('PING'),'PONG'); break; }
      catch (e) { if (i>75) throw e; await wait(25); }
    }
    app.listen(0,'127.0.0.1'); await once(app,'listening');
    // An incomplete primary pair must not override the complete Vercel pair.
    process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:1';
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    process.env.KV_REST_API_URL = ' http://127.0.0.1:'+app.address().port+'/ ';
    process.env.KV_REST_API_TOKEN = ' '+upstreamToken+' ';
    await json(req(host,{op:'create',name:'Host'}));
    await json(req(host,{op:'create',name:'Host'}),409);
    engine = new HostEngine(options);
    await save();
    const ttl = cmd('TTL','pp:room:'+code);
    assert.ok(ttl>10780 && ttl<=10800);
    await Promise.all([json(req(one,{op:'join',name:'One'})),json(req(two,{op:'join',name:'Two'}))]);
    assert.equal((await drain()).length,2,'concurrent joins survive a shared lock');
    const lobby = await snap(one);
    assert.equal(lobby.state.players.length,3);
    assert.equal(lobby.actions,undefined);
    await json(req({...one,token:two.token},{op:'join',name:'Spoof'}),403);
    await json(req(one,{op:'publish',state:last}),403);
    await json(get(seat('not-a-player')),403);
    await json(req(one,{op:'image',imgId:'secret',data:'data:image/png;base64,AA=='}),403);
    const acked = await snap(host);
    assert.deepEqual(acked.actions,[]);
    const previous = await snap(host);
    await assert.rejects(changeRoom(code,room=>{
      cmd('SET','pp:lock:'+code,'replacement','PX',9000);
      room.deadline = 999999;
      return {value:null};
    }), /Room is busy/);
    assert.equal((await snap(host)).deadline,previous.deadline);
    assert.equal(cmd('GET','pp:lock:'+code),'replacement');
    cmd('DEL','pp:lock:'+code);

    engine.start(); await save();
    assert.equal(last.phase,'write');
    const first = await snap(one);
    const others = await snap(two);
    assert.ok(first.notes[0]?.data.word,'only own clue is delivered before reveal');
    assert.deepEqual(first.state.descriptions,{});
    assert.equal(first.notes[0].to,one.id);
    assert.ok(others.notes.every(note => note.to === two.id));
    assert.deepEqual((await json(req(one,{op:'join',name:'One'}))).notes,first.notes,'same guest can restore without another seat');
    assert.equal((await snap(host)).actions.length,0);
    assert.ok(last.players.every(p => !('token' in p)));

    engine.prompt(host.id,'host clue');
    await Promise.all([action(one,'clue-1',{t:'prompt',id:host.id,text:'one clue'}),action(two,'clue-2',{t:'prompt',text:'two clue'})]);
    await action(one,'clue-1',{t:'prompt',text:'one duplicate'});
    const submitted = await drain();
    assert.deepEqual(submitted.map(x => x.action.id).sort(),[one.id,two.id].sort(),'actor inferred from credential and duplicates ignored');
    assert.equal((await snap(two)).state.phase,'discuss');
    engine.skip(); await save();
    assert.equal((await snap(one)).state.phase,'vote');
    const voteFor = players.find(p => p.id !== host.id).id;
    engine.vote(host.id,voteFor);
    await Promise.all([action(one,'vote-1',{t:'vote',target:host.id}),action(two,'vote-2',{t:'vote',target:voteFor})]);
    await drain();
    assert.equal(last.phase,'reveal');
    const acknowledged = await json(req(host,{op:'publish',state:last,deadline:1}));
    assert.equal(acknowledged.ok,true);
    assert.notEqual((await snap(one)).deadline,1,'retrying a publish cannot move the deadline');
    engine.skip(); await save();
    const board = await snap(two);
    assert.equal(board.state.phase,'scores');
    assert.ok(board.state.players.some(p=>p.score>0),'the remote player gets the scored leaderboard');
    engine.destroy(); engine = new HostEngine(options,checkpoint); engine.resume(); await save();
    assert.equal((await snap(one)).state.phase,'scores');
    assert.deepEqual((await snap(one)).state.players,board.state.players);
    await json(req(host,{op:'image',imgId:'example',data:'data:image/png;base64,AA=='}));
    const start = commands.length;
    assert.deepEqual((await snap(one,'&images=example,missing')).images,{example:'data:image/png;base64,AA=='});
    assert.deepEqual(commands.slice(start).map(c=>c[0]),['GET','MGET']);

    // Finish early, then prove Play again wakes a final-screen guest without
    // an ordinary room-read loop: the bridge listens to actual Redis PUB/SUB.
    await json(req(one,{op:'leave'}));
    await json(req(two,{op:'leave'}));
    await drain();
    assert.equal(last.phase,'final');
    const leftWake = await get(one,'&wake=1&rev='+last.rev);
    assert.equal(leftWake.status,403);
    // Keep one authorized observer of the final snapshot. An explicit leave
    // ends a real game; a state-only host publish is sufficient for testing
    // wake with that same authenticated member.
    const replayCode = 'WAKE';
    const replayHost = seat('replay-host'), observer = seat('replay-guest');
    const postReplay = (u,b) => json(POST(new Request('http://test.local/api/room',{method:'POST',headers:h(u),body:JSON.stringify({code:replayCode,...b})})));
    await postReplay(replayHost,{op:'create',name:'Host'});
    await postReplay(observer,{op:'join',name:'Guest'});
    const finalState = {...last,code:replayCode,hostId:replayHost.id};
    await postReplay(replayHost,{op:'publish',state:finalState});
    const pending = await GET(new Request('http://test.local/api/room?code=WAKE&wake=1&rev='+last.rev,{headers:h(observer)}));
    assert.equal(pending.status,200);
    await postReplay(replayHost,{op:'publish',state:{...finalState,rev:last.rev+1,phase:'lobby',gameId:'next'}});
    assert.match(await pending.text(),/data: changed/);
    await json(req(host,{op:'leave'}));
    assert.equal(cmd('GET','pp:room:'+code),null);
  } finally {
    engine?.destroy();
    for (const k of vars) env[k] === undefined ? delete process.env[k] : process.env[k] = env[k];
    for (const sub of streams) sub.kill();
    app.closeAllConnections();
    app.close();
    redis.kill();
    await once(redis,'exit').catch(()=>{});
    rmSync(root,{recursive:true,force:true});
  }
});
