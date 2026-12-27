"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {RoomManager}=require("./roomManager");
const {checkpoints,paused}=require("./guandanRooms");
const B=require("../web/js/games/bluffCore");
const apply=(s,action,arg=[])=>B.act(s,s.actor,{seq:s.seq,round:s.round,action,arg});
for(const mode of B.modes){
  const s=B.fresh(mode,1423);
  assert.throws(()=>apply(s,"call"));
  if(mode==="bluffcard"){
    const id=s.players[s.actor].hand[0];
    assert.throws(()=>apply(s,"lay",[id,id]));
    assert.throws(()=>apply(s,"lay",[25]));
    for(let k=0;k<19;k++)apply(s,"lay",[s.players[s.actor].hand[0]]);
    assert.ok(B.view(s,s.actor).forced);
    assert.throws(()=>apply(s,"lay",[s.players[s.actor].hand[0]]));
  }else{
    apply(s,"bid",[2,3]);
    assert.throws(()=>apply(s,"bid",[2,3]));
    assert.throws(()=>apply(s,"bid",[17,2]));
    apply(s,"bid",[16,6]);
    assert.ok(B.view(s,s.actor).forced);
  }
  apply(s,"call");
  assert.equal(s.step,"wheel");
  assert.deepEqual(B.restore(B.snapshot(s),mode),s);
  assert.throws(()=>B.restore({...B.snapshot(s),deal:888},mode));
  apply(s,"spin");
  assert.equal(s.deal,2);
  let longest=0;
  for(let r=0;r<500;r++){
    const t=B.fresh(mode,r);
    while(t.phase!=="ended"){
      assert.ok(t.seq<1800&&t.deal<=23&&t.cursor<=t.random.length);
      const v=B.view(t,t.actor);
      assert.ok(!("random" in v||"moves" in v||"seed" in v||v.last?.ids));
      v.players.forEach((p,k)=>{assert.ok(!("mark" in p));if(k!==v.actor)assert.deepEqual(p.hand,[])});
      const m=B.suggest(t);
      B.act(t,t.actor,m);
    }
    assert.equal(t.players.filter(p=>!p.out).length,1);
    assert.equal(t.players.reduce((n,p)=>n+p.score,0),0);
    assert.deepEqual(B.restore(JSON.parse(JSON.stringify(B.snapshot(t))),mode),t);
    longest=Math.max(longest,t.seq);
  }
  const mgr=new RoomManager();
  assert.throws(()=>mgr.createRoom({gameType:mode,walletMode:"real",accountUsername:"one"}));
  const {room,player}=mgr.createRoom({gameType:mode,accountUsername:"one"});
  const code=room.roomCode,pid=player.playerId,ids=[pid];
  for(let i=1;i<4;i++){
    const p=mgr.joinRoom({roomCode:code,accountUsername:"other"+i}).player;
    ids.push(p.playerId);mgr.toggleReady(code,p.playerId,true);
  }
  mgr.startGame(code,pid);
  for(let j=0;j<7;j++){
    const e=room.engine,actor=e.state.turnSeat,m=e.decision();
    assert.throws(()=>mgr.submitAction(code,ids[(actor+1)%4],m));
    mgr.submitAction(code,ids[actor],m);
    assert.throws(()=>mgr.submitAction(code,ids[actor],m));
  }
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bluff-")),"test.json");
  assert.ok(checkpoints(mgr,file,assert.fail)());
  const fresh=new RoomManager();
  checkpoints(fresh,file,assert.fail);
  assert.ok(paused(fresh.getRoom(code)));
  const resumed=fresh.joinRoom({roomCode:code,accountUsername:"one"});
  assert.deepEqual(fresh.getGameView(code,pid).table,mgr.getGameView(code,pid).table);
  for(let j=0;j<1800&&resumed.room.engine.state.phase!=="ended";j++)fresh.autoActCurrentTurn(code);
  assert.equal(resumed.room.engine.state.phase,"ended");
  fresh.startNextHand(code,pid);
  assert.equal(resumed.room.engine.state.handNo,2);
  console.log(mode,"500 games and replays OK; longest",longest,"moves; private reconnect + next hand OK");
}
