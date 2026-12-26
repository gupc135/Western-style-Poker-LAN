"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const gd = require("../web/js/games/guandanCore");
const { RoomManager } = require("./roomManager");
const { checkpoints, paused, retentionMs } = require("./guandanRooms");
const load = name => import("data:text/javascript;base64," +
  fs.readFileSync(path.join(__dirname, "../web/js", name + ".js")).toString("base64"));
let seed=464654;
const random = () => (seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296;

function guandan(valid) {
  const deck=gd.deck();
  const types=(...ids)=>gd.plays(ids.map(i=>deck[i]),2,null,true);
  assert.equal(new Set(deck.map(c=>c.id)).size,108);
  assert.equal(types(52,53,106,107)[0].type,"four");
  assert.equal(types(13,52).length,0);
  assert.ok(types(13,4,17,30).some(p=>p.type==="bomb"));
  assert.ok(types(12,0,1,2,3).some(p=>p.type==="flush"));
  assert.ok(types(12,0,14,2,3).some(p=>p.type==="straight"));
  assert.ok(types(3,16,29,52,106).some(p=>p.type==="full"));
  const flush=types(4,5,6,7,8)[0], five=types(3,16,29,42,57)[0], six=types(3,16,29,42,57,70)[0];
  assert.ok(gd.beats(flush,five) && gd.beats(six,flush));
  assert.ok(gd.beats(types(0)[0],types(12)[0]) && !gd.beats(types(0)[0],types(52)[0]));
  const e=new gd.GuandanEngine({random});
  let actions=0, tributes=0;
  for(let i=0;i<100;i++){
    e.startHand();
    const s=e.state;
    if (i===0) {
      const p=s.players[s.turnSeat], id=p.cards[0].id;
      assert.throws(()=>e.applyAction(p.playerId,"pass",{}),gd.RuleError);
      assert.throws(()=>e.applyAction(p.playerId,"play",{cardIds:[id,id]}),gd.RuleError);
      assert.throws(()=>e.applyAction(p.playerId,"play",{cardIds:[109]}),gd.RuleError);
    }
    while(s.phase!=="ended"){
      if(s.phase==="returning") tributes++;
      const p=s.players[s.turnSeat], move=gd.suggest(s,p);
      if (actions%17===0 || s.phase==="returning") {
        assert.ok(valid(s));
        const replay=new gd.GuandanEngine();
        replay.state=structuredClone(s);
        replay.applyAction(p.playerId,move.action,move);
        e.applyAction(p.playerId,move.action,move);
        assert.deepEqual(replay.state,s);
      } else e.applyAction(p.playerId,move.action,move);
      assert.ok(++actions<30000);
    }
    assert.ok(valid(s));
    assert.equal(s.players.reduce((a,p)=>a+p.chips,0),4000);
    assert.equal(s.winners.length,2);
  }
  assert.ok(tributes>50);
  console.log("PASS: 100 Guandan deals,",actions,"actions,",tributes,"returns");
}
function rooms() {
  const r=new RoomManager(), {room,player}=r.createRoom({gameType:"guandan",accountUsername:"first"});
  const roomCode=room.roomCode;
  const peer=r.joinRoom({roomCode,accountUsername:"second"}).player;
  r.toggleReady(roomCode,peer.playerId,true);
  r.startGame(roomCode,player.playerId);
  const v=r.getGameView(roomCode,player.playerId);
  assert.equal(v.myCards.length,27);
  assert.ok(!v.players && v.seats.every(p=>!p.cards));
  assert.ok(!r.getGameView(roomCode,peer.playerId).myCards.some(c=>v.myCards.some(d=>d.id===c.id)));
  r.markDisconnected(roomCode,player.playerId);
  r.markDisconnected(roomCode,peer.playerId);
  assert.ok(paused(room));
  const name=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"poker-practice-")),"profiles.json");
  const save=checkpoints(r,name,assert.fail);
  assert.ok(save());
  const fresh=new RoomManager(), persist=checkpoints(fresh,name,assert.fail);
  const restored=fresh.getRoom(roomCode);
  assert.deepEqual(restored.engine.state,JSON.parse(JSON.stringify(room.engine.state)));
  assert.equal(fresh.listRooms("first")[0].resumeSeat,true);
  assert.equal(fresh.listRooms("other")[0].resumeSeat,false);
  assert.equal(fresh.expired(restored,restored.lastActivityAt+retentionMs),true);
  assert.equal(fresh.expired(restored,restored.lastActivityAt+retentionMs-1),false);
  assert.throws(()=>fresh.joinRoom({roomCode,accountUsername:"other",reconnectToken:player.reconnectToken}));
  const rejoin=fresh.joinRoom({roomCode,accountUsername:"first"});
  assert.equal(rejoin.player.playerId,player.playerId);
  assert.notEqual(rejoin.player.reconnectToken,player.reconnectToken);
  assert.deepEqual(fresh.getGameView(roomCode,player.playerId).myCards,v.myCards);
  const s=restored.engine.state;
  let turn=0;
  while(s.phase!=="ended"){
    const p=s.players[s.turnSeat];
    if (p.isAI) fresh.stepAIIfNeeded(roomCode);
    else if (p.playerId===peer.playerId) fresh.autoActCurrentTurn(roomCode,"disconnect");
    else fresh.submitAction(roomCode,p.playerId,gd.suggest(s,p));
    assert.ok(++turn<350);
  }
  fresh.returnToLobby(roomCode,player.playerId);
  persist();
  const restarted=new RoomManager();
  checkpoints(restarted,name,assert.fail);
  assert.equal(restarted.rooms.size,0);
  console.log("PASS: 2 humans + 2 AI, hidden hands, reconnect, restart, expiry, timeout and lobby");
}
function bridgeRooms() {
  const mgr=new RoomManager();
  assert.throws(()=>mgr.createRoom({gameType:"bridge",walletMode:"real",accountUsername:"one"}));
  const {room,player}=mgr.createRoom({gameType:"guandan",accountUsername:"one"});
  const roomCode=room.roomCode, roster=[player];
  mgr.updateRoomConfig(roomCode,player.playerId,{gameType:"bridge"});
  for (let i=1;i<4;i++) {
    const p=mgr.joinRoom({roomCode,accountUsername:"user"+i}).player;
    roster.push(p);
    mgr.toggleReady(roomCode,p.playerId,true);
  }
  assert.equal(mgr.serializeRoom(room).totalSeated,4);
  mgr.startGame(roomCode,player.playerId);
  const state=room.engine.state;
  const act=(type,value)=>mgr.submitAction(roomCode,mgr.getCurrentTurnPlayer(room).playerId,{action:type,value});
  for (const bid of [3,"pass",8,"double","redouble","pass","pass","pass"]) act("call",bid);
  assert.equal(state.declarer,2);
  assert.equal(state.dummy,0);
  for (const p of roster) {
    const v=mgr.getGameView(roomCode,p.playerId);
    assert.ok(!v.players && v.seats.every(s=>!s.cards));
    assert.equal(v.dummyCards.length,0);
    assert.equal(v.myCards.length,13);
  }
  act("play",room.engine.suggest());
  assert.equal(mgr.getCurrentTurnPlayer(room).seatIndex,2);
  const dummyView=mgr.getGameView(roomCode,player.playerId);
  assert.equal(dummyView.dummyCards.length,13);
  assert.deepEqual(dummyView.legalActions.values,[]);
  const decision=room.engine.decision();
  assert.throws(()=>mgr.submitAction(roomCode,player.playerId,decision));
  assert.throws(()=>act("play",99));
  assert.throws(()=>act("call",decision.value));
  const name=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"bridge-practice-")),"profiles.json");
  const save=checkpoints(mgr,name,assert.fail);
  assert.ok(save());
  const fresh=new RoomManager();
  checkpoints(fresh,name,assert.fail);
  const resumed=fresh.joinRoom({roomCode,accountUsername:"user2"});
  assert.equal(resumed.player.playerId,roster[2].playerId);
  assert.deepEqual(fresh.getGameView(roomCode,resumed.player.playerId).myCards,state.players[2].cards);
  fresh.submitAction(roomCode,resumed.player.playerId,decision);
  const active=resumed.room.engine.state;
  assert.equal(active.players[0].cards.length,12);
  for(let i=0;i<50;i++)fresh.autoActCurrentTurn(roomCode);
  assert.equal(active.phase,"ended");
  assert.equal(active.played.length,52);
  assert.equal(active.tricks[0]+active.tricks[1],13);
  assert.ok(active.players.every(p=>p.chips===room.config.startingChips));
  assert.equal(active.winners.length,2);
  fresh.startNextHand(roomCode,player.playerId);
  assert.equal(active.dealer,3);
  assert.equal(active.handNo,2);
  console.log("PASS: online bridge private views, declarer control, reconnect, restart, 13 tricks and next board");
}
async function main(){
  const { BridgeEngine, duplicateScore:score }=require("../web/js/games/bridgeCore");
  const { validSlot }=await load("shared/saveSlots");
  const valid=s=>validSlot({v:1,mode:s.gameType,at:42,info:"",id:"practice-test",state:s},s.gameType);
  guandan(valid);
  rooms();
  bridgeRooms();
  assert.equal(score(14,1,false,9),400);
  assert.equal(score(18,1,true,10),620);
  assert.equal(score(28,1,true,12),1430);
  assert.equal(score(34,1,false,13),1520);
  assert.equal(score(6,2,false,9),280);
  assert.equal(score(18,2,false,6),-800);
  assert.equal(score(18,4,true,8),-1000);
  const e=new BridgeEngine(random);
  e.startHand();
  for(const a of ["pass","pass","pass","pass"])e.act(a);
  assert.ok(e.state.phase==="ended" && !e.state.score);
  e.startHand();
  for(const a of [3,"pass",8,"double","redouble","pass","pass","pass"])e.act(a);
  const s=e.state;
  assert.equal(s.declarer,s.dealer);
  assert.equal(s.dummy,(s.dealer+2)%4);
  assert.equal(s.factor,4);
  const lead=s.players[s.turnSeat].cards[0];
  e.act(lead.id);
  const held=s.players[s.turnSeat].cards;
  assert.ok(held.some(c=>c.s===lead.s));
  assert.throws(()=>e.act(held.find(c=>c.s!==lead.s).id));
  for(let deal=0;deal<100;deal++){
    const engine=new BridgeEngine(random);
    engine.startHand();
    let n=0;
    while(engine.state.phase!=="ended"){
      const action=engine.suggest();
      assert.ok(engine.legal().includes(action));
      engine.act(action);
      assert.ok(++n<160);
      if(n%7===0) {
        assert.ok(valid(engine.state));
        engine.state=JSON.parse(JSON.stringify(engine.state));
      }
    }
    assert.ok(valid(engine.state));
    if(engine.state.bid>=0) assert.equal(engine.state.tricks.reduce((a,b)=>a+b),13);
  }
  console.log("PASS: 100 bridge boards, scoring, doubles, strain, follow suit and restore");
}
main().catch(e=>{console.error(e.message.slice(0,400),e.stack.split("\n").filter(l=>l.includes("partnership.test.js:")));process.exitCode=1;});
