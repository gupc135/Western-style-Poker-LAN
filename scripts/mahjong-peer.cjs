"use strict";
// Pair with PublicLobbyTest: one Android UI, one WLAN/WSS WebView guest and
// one or two external Node clients. Only join the supplied practice room.
const WS = require("ws");
const assert = require("node:assert/strict");
const T = require("../web/js/games/mahjongTable");
const M = require("../web/js/games/mahjongCore");
const B = require("../web/js/games/bluffCore");
const [mode,code,primary,fallback] = process.argv.slice(2);
const bluff=B.modes.includes(mode);
const {configs,modes}=bluff?B:M;
assert.ok(modes.includes(mode));
assert.match(code,/^[A-Z0-9]{4}$/);
const n = configs[mode].seats;
let leaving=false;
const sockets=new Set(), scores=new Map(), next=new Set();
const timer=setTimeout(()=>stop(new Error("table timeout")),105000);
function stop(err){
  if(leaving)return;
  leaving=true;
  clearTimeout(timer);
  if(err){process.exitCode=1;console.error(mode,String(err.message).slice(0,130))}
  for(const ws of sockets){
    if(ws.readyState===1){
      ws.send(JSON.stringify({type:"leave_room",payload:{}}));
      ws.close(1000);
    }else if(ws.readyState===0)ws.terminate();
  }
}
function join(k,endpoint,backup){
  const origin=new URL(endpoint);
  const tls=origin.protocol==="wss:";
  origin.protocol=tls?"https:":"http:";
  const ws=new WS(endpoint,{origin:origin.origin,headers:{"User-Agent":"Mozilla/5.0 WesternPoker/TableTest"},
    handshakeTimeout:3200,...(tls?{minVersion:"TLSv1.3",ecdhCurve:"X25519"}:{})});
  sockets.add(ws);
  let joined=false, last=-1, full=false;
  const send=(type,payload={})=>ws.send(JSON.stringify({type,payload}));
  ws.on("error",e=>{
    if(leaving)return;
    if(!joined&&backup){sockets.delete(ws);join(k,backup)}
    else stop(e);
  });
  ws.on("close",()=>{if(sockets.has(ws)&&!leaving)stop(new Error("unexpected close"))});
  ws.on("message",data=>{
    if(leaving)return;
    try{
      const {type,payload:p}=JSON.parse(data);
      if(type==="error")throw Error(p.code);
      if(type==="connected"){
        assert.ok(p.teamGames.includes(mode));
        send("join_room",{nickname:"联机验证"+k,roomCode:code});
      }
      if(type==="room_joined"){
        joined=true;
        assert.equal(p.room.config.gameType,mode);
        assert.notEqual(p.room.config.walletMode,"real");
        assert.equal(p.room.config.maxSeats,n);
        if(k===2)console.log(mode, tls?"WSS":endpoint===fallback?"USB relay":"Wi-Fi","peer joined");
        send("toggle_ready",{ready:true});
      }
      if(type==="room_state"){
        const room=p.room;
        if(room.humanCount===n&&room.canStart&&!full){full=true;console.log(mode,k,"table ready")}
        if(full&&room.humanCount<n&&!scores.size)return stop(new Error("table closed before settlement"));
      }
      if(type!=="game_state")return;
      assert.equal(p.gameType,mode);
      const s=p.table;
      if(s.round===2){
        next.add(k);
        if(next.size===n-2){
          assert.equal(scores.size,n-2);
          assert.equal(new Set(scores.values()).size,1);
          console.log(mode,n,"seats, private views and score agreed",scores.get(2),"next round OK");
          stop();
        }
        return;
      }
      if(s.phase==="ended"){
        const totals=s.players.map(x=>x.score);
        assert.equal(totals.reduce((a,b)=>a+b,0),0);
        scores.set(k,totals.join("/"));
        return;
      }
      assert.ok(!s.wall&&!s.received&&!s.rng&&!s.submitted&&!s.pending?.responders);
      assert.ok(s.players.every((q,i)=>i===p.mySeat||q.shown||!q.hand.length));
      if(p.legalActions.isMyTurn&&last!==s.seq){
        last=s.seq;
        if(bluff){
          assert.ok(!s.random && !s.last?.ids && !s.moves && s.players.every(q=>q.mark==null));
          const move=B.choose(s,Math.random);
          setTimeout(()=>{if(!leaving&&ws.readyState===1)send("player_action",move)},120);
          return;
        }
        s.wall={length:s.remaining};
        if(s.phase==="claim")s.pending.responders=[{seat:p.mySeat,ops:s.pending.ops}];
        if(s.phase==="exchange"||s.phase==="lack")s.submitted=Array(p.mySeat);
        send("player_action",T.suggest(s));
      }
    }catch(e){stop(e)}
  });
}
for(let i=2;i<n;i++)join(i,primary,fallback);
