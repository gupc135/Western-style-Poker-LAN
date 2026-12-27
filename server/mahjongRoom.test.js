"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {RoomManager}=require("./roomManager");
const {modes,configs}=require("./mahjongRoom");
const {checkpoints,paused}=require("./guandanRooms");
const T=require("../web/js/games/mahjongTable");
function checkView(v,i){
  const t=v.table;
  for(const key of ["wall","submitted","received","rng","deal","log"])assert.ok(!(key in t));
  assert.ok(v.seats.every(p=>!p.hand&&!p.cards));
  for(const [k,p] of t.players.entries()){
    if(i===k||p.shown)continue;
    assert.deepEqual(p.hand,[]);
    for(const m of p.melds)if(m.type==="hidden")assert.deepEqual(m.tiles,[]);
  }
  if(i!==t.pos)assert.equal(t.drawn,null);
  if(t.pending){
    assert.ok(!("responders" in t.pending));
    if(i!==t.actor)assert.deepEqual(t.pending.ops,[]);
  }
  for(const r of t.records)if(r.type==="暗杠"&&r.i!==i)assert.ok(!("t" in r));
}
for (const gameType of modes){
  const n=configs[gameType].seats;
  const mgr=new RoomManager();
  assert.throws(()=>mgr.createRoom({gameType,walletMode:"real",accountUsername:"one"}));
  const {room,player}=mgr.createRoom({gameType,accountUsername:"one"});
  const code=room.roomCode,pid=player.playerId,ids=[pid];
  assert.equal(mgr.serializeRoom(room).totalSeated,n);
  for(let i=1;i<n;i++){
    const p=mgr.joinRoom({roomCode:code,accountUsername:"other"+i}).player;
    ids.push(p.playerId);
    mgr.toggleReady(code,p.playerId,true);
  }
  if(n===4)assert.throws(()=>mgr.updateRoomConfig(code,pid,{gameType:"mahstar"}));
  mgr.startGame(code,pid);
  for(let j=0;j<8;j++){
    const s=room.engine.state, actor=s.turnSeat;
    const move=room.engine.decision();
    const view=mgr.getGameView(code,ids[actor]);
    const prev=JSON.stringify(s);
    assert.throws(()=>mgr.submitAction(code,ids[(actor+1)%n],move));
    assert.throws(()=>mgr.submitAction(code,ids[actor],{...move,arg:[99,99,99],action:"exchange"}));
    assert.equal(prev,JSON.stringify(s));
    assert.equal(view.mySeat,actor);
    mgr.submitAction(code,ids[actor],move);
    assert.throws(()=>mgr.submitAction(code,ids[actor],move));
    if(s.phase==="ended")break;
  }
  const name=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"mahjong-")),"profiles.json");
  const save=checkpoints(mgr,name,assert.fail);
  assert.ok(save());
  const fresh=new RoomManager();
  checkpoints(fresh,name,assert.fail);
  assert.ok(paused(fresh.getRoom(code)));
  const resumed=fresh.joinRoom({roomCode:code,accountUsername:"one"});
  assert.equal(resumed.player.playerId,pid);
  assert.deepEqual(fresh.getGameView(code,pid).table,mgr.getGameView(code,pid).table);
  for(let j=0;j<400&&resumed.room.engine.state.phase!=="ended";j++)fresh.autoActCurrentTurn(code);
  assert.equal(resumed.room.engine.state.phase,"ended");
  fresh.startNextHand(code,pid);
  assert.equal(resumed.room.engine.state.handNo,2);
  let claims=0;
  for(let j=0;j<30;j++){
    const m=new RoomManager(), r=m.createRoom({gameType});
    const c=r.room.roomCode;
    m.startGame(c,r.player.playerId);
    const engine=r.room.engine,s=engine.state;
    let steps=0;
    while(s.phase!=="ended"){
      assert.ok(++steps<400);
      if(s.phase==="claim")claims++;
      if(steps%7===1||s.phase==="claim")for(let i=0;i<n;i++)checkView(engine.getViewForPlayer(s.players[i].playerId),i);
      assert.equal(s.table.players.reduce((v,p)=>v+p.score,0),0);
      if(m.getCurrentTurnPlayer(r.room).isAI)m.stepAIIfNeeded(c);
      else m.autoActCurrentTurn(c);
    }
    assert.equal(s.table.players.reduce((v,p)=>v+p.score,0),0);
  }
  console.log("PASS",gameType,n,"seats, restart, next hand, privacy, stale actions, 30 games and",claims,"responses");
}
// Earlier players cannot take a lower-priority claim while another seat can win.
const blocked={phase:"claim",seq:0,round:1,players:[{},{},{},{}],
  pending:{ops:[],picks:[],wins:[],responders:[{seat:1,ops:["chi0"]},{seat:2,ops:["hu"]}]}};
T.act(blocked,1,{seq:0,round:1,action:"chi0"});
assert.equal(T.actor(blocked),2);
assert.equal(blocked.phase,"claim");
