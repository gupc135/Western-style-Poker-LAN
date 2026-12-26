"use strict";
const { BridgeEngine } = require("../web/js/games/bridgeCore");
const { EngineError } = require("../engine/holdemEngine");

function fail(message) {
  throw new EngineError("BRIDGE_RULE",message);
}
class BridgeRoom extends BridgeEngine {
  constructor({ players = [], random = Math.random } = {}) {
    super(random);
    this.state.players = players.slice().sort((a,b) => a.seatIndex - b.seatIndex);
  }
  startHand() {
    const s=this.state;
    if (s.players.length!==4 || !["idle","ended"].includes(s.phase)) fail("桥牌需四人入座，上副结束后才能发牌");
    const roster = s.players;
    super.startHand();
    s.players = roster.map(({playerId,seatIndex,nickname,avatar,isAI,left,chips},i)=>({
      playerId,seatIndex,nickname,avatar,isAI,left:!!left,chips,cards:s.players[i].cards,winner:false
    }));
    s.winners=[];
    s.lastEvent={type:"hand_started"};
  }
  // The seat whose cards are being played is not necessarily the acting player.
  get actorSeat() {
    const s=this.state;
    return s.phase==="playing" && s.turnSeat===s.dummy ? s.declarer : s.turnSeat;
  }
  getPlayerBySeat(i) { return this.state.players[i]; }
  getLegalActions(id) {
    const mine = this.getPlayerBySeat(this.actorSeat)?.playerId===id && this.actorSeat>=0;
    return {isMyTurn:mine,phase:this.state.phase,values:mine ? this.legal() : []};
  }
  applyAction(id,action,payload) {
    const s=this.state, legal=this.getLegalActions(id);
    if (!legal.isMyTurn) fail("请等待轮到你操作，明手由庄家出牌");
    if (action!==(s.phase==="auction"?"call":"play") || !legal.values.includes(payload?.value))
      fail("叫牌或出牌不合法，请检查定约与跟牌花色");
    const seatIndex=s.turnSeat;
    this.act(payload.value);
    s.lastEvent={type:action,seatIndex};
    if (s.phase==="ended") {
      for(const p of s.players) {
        p.winner = s.score!==0 && p.seatIndex%2===(s.score>0?0:1);
        if (p.winner) s.winners.push({playerId:p.playerId,amount:0});
      }
      s.lastEvent={type:"hand_ended",winners:s.winners};
    }
  }
  decision() {
    return {action:this.state.phase==="auction"?"call":"play", value:this.suggest()};
  }
  markPlayerLeft(id) {
    const p=this.state.players.find(p=>p.playerId===id);
    if (p) Object.assign(p,{isAI:true,left:true,nickname:"托管牌手"});
  }
  rebuyPlayer() { fail("桥牌按定约计分，无需补码"); }
  getViewForPlayer(id) {
    const s=this.state, me=s.players.find(p=>p.playerId===id);
    const {gameType,phase,turnSeat,handNo,dealer,totals,vulnerable,auction,bid,bidder,factor,declarer,
      dummy,trick,lastTrick,tricks,score,message,winners,lastEvent} = s;
    return {gameType,phase,turnSeat,handNo,dealer,totals,vulnerable,auction,bid,bidder,factor,declarer,
      dummy,trick,lastTrick,tricks,score,message,winners,lastEvent,actorSeat:this.actorSeat,
      legalActions:this.getLegalActions(id),myPlayerId:id,mySeat:me?.seatIndex,myCards:me?.cards||[],
      playedCount:s.played.length,dummyCards:s.played.length && dummy>=0 ? s.players[dummy].cards : [],
      seats:s.players.map(({playerId,seatIndex,nickname,avatar,isAI,chips,cards,winner})=>
        ({playerId,seatIndex,nickname,avatar,isAI,chips,cardCount:cards.length,winner}))};
  }
}
module.exports={BridgeRoom};
