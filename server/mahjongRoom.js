"use strict";
const { randomInt } = require("node:crypto");
const { configs, modes } = require("../web/js/games/mahjongCore");
const mahjong = require("../web/js/games/mahjongTable");
const bluff = require("../web/js/games/bluffCore");
const isBluff = type => bluff.modes.includes(type);
const { EngineError } = require("../engine/holdemEngine");
const isMahjong = type => modes.includes(type);
function fail(message) { throw new EngineError("MAHJONG_RULE",message); }

// Both embedded tables share a seat-view and action protocol.
class ScriptRoom {
  constructor(gameType, players=[]) {
    this.table = isBluff(gameType) ? bluff : mahjong;
    this.state = {gameType, phase:"idle", handNo:0, turnSeat:-1, players:players.slice().sort((a,b)=>a.seatIndex-b.seatIndex)};
  }
  startHand() {
    const s=this.state, cfg=this.table===bluff?bluff.configs[s.gameType]:configs[s.gameType];
    if(!["idle","ended"].includes(s.phase) || s.players.length!==cfg.seats ||
        s.players.some((p,i)=>p.seatIndex!==i)) fail("请在上局结束、人员入座后开局");
    const indices=[];
    if(this.table===bluff){
      for(const n of bluff.ranges(s.gameType))indices.push(randomInt(n));
    }else{
      for(let n=cfg.size;n>=2;n--)indices.push(randomInt(n));
      indices.push(randomInt(3));
    }
    s.table=this.table.start(s.gameType,s.table,indices);
    this.update("hand_started");
  }
  get actorSeat(){return this.state.turnSeat}
  getPlayerBySeat(i){return this.state.players[i]}
  getLegalActions(id){
    const s=this.state;
    return {isMyTurn:s.turnSeat>=0 && s.players[s.turnSeat].playerId===id,phase:s.phase};
  }
  update(event) {
    const s=this.state,t=s.table;
    s.turnSeat=this.table.actor(t);
    s.phase=t.phase;
    s.handNo=t.round;
    s.lastEvent={type:t.phase==="ended"?"hand_ended":event};
    s.winners=[];
    s.players.forEach((p,i)=>{
      const row=t.players[i];
      p.lastDelta=row.score-row.start;
      p.winner=t.phase==="ended"&&p.lastDelta>0;
      if(p.winner)s.winners.push({playerId:p.playerId,amount:p.lastDelta});
    });
  }
  applyAction(id,action,payload){
    if(!this.getLegalActions(id).isMyTurn || payload?.action!==action)fail("还没轮到你操作");
    try { this.table.act(this.state.table,this.actorSeat,payload); }
    catch(e){fail(e.message)}
    this.update("table_updated");
  }
  decision(){return this.table.suggest(this.state.table)}
  markPlayerLeft(id){
    const p=this.state.players.find(p=>p.playerId===id);
    if(p)Object.assign(p,{isAI:true,left:true,nickname:"托管牌手"});
  }
  rebuyPlayer(){fail("按本桌积分结算，无需补码")}
  getViewForPlayer(id){
    const {players,gameType,phase,handNo,turnSeat,lastEvent,winners}=this.state;
    const i=players.findIndex(p=>p.playerId===id);
    if(i<0)fail("你未入座");
    return {gameType,phase,handNo,turnSeat,actorSeat:turnSeat,lastEvent,winners,mySeat:i,myPlayerId:id,
      legalActions:this.getLegalActions(id),table:this.table.view(this.state.table,i),
      seats:players.map(({seatIndex,playerId,nickname,avatar,isAI,chips,winner,lastDelta})=>
        ({seatIndex,playerId,nickname,avatar,isAI,chips,winner,lastDelta}))};
  }
}
module.exports={ScriptRoom,MahjongRoom:ScriptRoom,isMahjong,isBluff,bluffModes:bluff.modes,modes,configs};
