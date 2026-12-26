(function(root) {
"use strict";
// South, West, North, East. Bids 0..34 run from 1 club to 7 no trump.
const strains = ["♣","♦","♥","♠","NT"];
const directions = ["南","西","北","东"];
function bidName(bid) {
  return ({pass:"不叫",double:"加倍",redouble:"再加倍"})[bid] ||
    (Math.floor(bid / 5) + 1) + strains[bid % 5];
}
function contractName(s) {
  return s.bid < 0 ? "未定约" : bidName(s.bid) + ["",""," X",""," XX"][s.factor];
}
function duplicateScore(bid, factor, vulnerable, made) {
  const strain = bid % 5, level = Math.floor(bid / 5) + 1;
  const extra = made - (level + 6);
  if (extra < 0) {
    const down = -extra;
    if (factor === 1) return -down * (vulnerable ? 100 : 50);
    const penalty = vulnerable ? 200 + (down - 1) * 300 :
      100 + Math.min(2, down - 1) * 200 + Math.max(0, down - 3) * 300;
    return -penalty * (factor / 2);
  }
  const rate = strain < 2 ? 20 : 30;
  const points = (level * rate + (strain === 4 ? 10 : 0)) * factor;
  const bonus = points >= 100 ? (vulnerable ? 500 : 300) : 50;
  const slam = level === 7 ? (vulnerable ? 1500 : 1000) : level === 6 ? (vulnerable ? 750 : 500) : 0;
  const over = factor === 1 ? rate : (vulnerable ? 200 : 100) * factor / 2;
  return points + bonus + slam + extra * over + (factor === 1 ? 0 : factor * 25);
}
function best(trick, trumps) {
  const lead = trick[0].card.s;
  const value = c => (c.s === trumps ? 40 : c.s === lead ? 20 : 0) + c.r;
  return trick.reduce((a,b)=>value(b.card)>value(a.card)?b:a);
}
class BridgeEngine {
  constructor(random = Math.random) {
    this.random = random;
    this.state = {gameType:"bridge", handNo:0, phase:"idle", totals:[0,0]};
  }
  startHand() {
    const s = this.state;
    if (!["idle","ended"].includes(s.phase)) throw Error("本副牌尚未结束");
    const board = s.handNo % 16, dealer = (board + 2) % 4;
    // 0: neither, 1: N/S, 2: E/W, 3: both.
    const vulnerability = (board + Math.floor(board/4)) % 4;
    const deck = Array.from({length:52},(_,id)=>({id,s:Math.floor(id/13),r:id%13+2}));
    for (let i = 51; i > 0; i--) {
      const j = Math.floor(this.random() * (i+1));
      [deck[i],deck[j]] = [deck[j],deck[i]];
    }
    Object.assign(s, {handNo:s.handNo+1, dealer, turnSeat:dealer, phase:"auction",
      vulnerable:[!!(vulnerability&1),!!(vulnerability&2)], auction:[], bid:-1, bidder:-1, factor:1, passes:0,
      declarer:-1, dummy:-1, trick:[], lastTrick:[], played:[], tricks:[0,0], message:"", score:0,
      players:directions.map((nickname,i)=>({nickname,playerId:i?"ai"+i:"you",seatIndex:i,
        cards:deck.splice(0,13).sort((a,b)=>b.id-a.id),chips:0}))});
  }
  humanTurn() {
    const s=this.state;
    // If North declares, the user directs both partnership hands after the opening lead.
    return s.phase==="auction" ? s.turnSeat===0 : s.phase==="playing" && s.turnSeat%2===0 &&
      (s.turnSeat===0 || s.declarer%2===0);
  }
  legal() {
    const s=this.state;
    if (s.phase==="auction") {
      const bids=Array.from({length:34-s.bid},(_,i)=>s.bid+1+i);
      const opponent = s.bid>=0 && s.bidder%2!==s.turnSeat%2;
      if (opponent && s.factor===1) bids.push("double");
      if (!opponent && s.factor===2) bids.push("redouble");
      return ["pass",...bids];
    }
    if (s.phase!=="playing") return [];
    const cards=s.players[s.turnSeat].cards, follow=cards.filter(c=>c.s===s.trick[0]?.card.s);
    return (follow.length ? follow : cards).map(c=>c.id);
  }
  act(action) {
    const s=this.state, seat=s.turnSeat;
    if (!this.legal().includes(action)) throw Error(s.phase==="auction"?"请叫更高的定约":"有首引花色时必须跟牌");
    if (s.phase==="auction") {
      s.auction.push({seat,action});
      if (action==="pass") s.passes++;
      else {
        s.passes=0;
        if (typeof action==="number") Object.assign(s,{bid:action,bidder:seat,factor:1});
        else s.factor*=2;
      }
      s.turnSeat=(seat+1)%4;
      if (s.passes===4 && s.bid<0) Object.assign(s,{phase:"ended",turnSeat:-1,message:"四家不叫 · 流局"});
      if (s.passes===3 && s.bid>=0) {
        const first = s.auction.find(x=>x.seat%2===s.bidder%2 &&
          typeof x.action==="number" && x.action%5===s.bid%5);
        Object.assign(s,{phase:"playing", declarer:first.seat, dummy:(first.seat+2)%4, turnSeat:(first.seat+1)%4});
      }
      return;
    }
    const hand=s.players[seat].cards;
    const card=hand.splice(hand.findIndex(c=>c.id===action),1)[0];
    s.played.push(card);
    s.trick.push({seat,card});
    if (s.trick.length<4) {s.turnSeat=(seat+1)%4;return;}
    s.turnSeat=best(s.trick,s.bid%5).seat;
    s.tricks[s.turnSeat%2]++;
    s.lastTrick=s.trick;
    s.trick=[];
    if (s.played.length<52) return;
    const side=s.declarer%2, won=s.tricks[side], diff=won-7-Math.floor(s.bid/5);
    s.score=duplicateScore(s.bid,s.factor,s.vulnerable[side],won)*(side===0?1:-1);
    s.totals[s.score>0?0:1]+=Math.abs(s.score);
    s.phase="ended";s.turnSeat=-1;
    s.message=directions[s.declarer]+"家 "+contractName(s)+" · "+(diff===0?"完成":diff>0?"超 "+diff+" 墩":"宕 "+(-diff)+" 墩")+
      " · 南北 "+(s.score>0?"+":"")+s.score;
  }
  suggest() {
    const s=this.state, seat=s.turnSeat, hand=s.players[seat].cards;
    const options=this.legal();
    if (s.phase==="auction") {
      const points=hand.reduce((sum,c)=>sum+Math.max(0,c.r-10),0);
      const counts=[0,1,2,3].map(i=>hand.filter(c=>c.s===i).length);
      const suit=counts.lastIndexOf(Math.max(...counts));
      const balanced=Math.min(...counts)>=2 && counts.filter(n=>n===2).length<=1;
      const opened=s.auction.some(b=>b.seat===seat && typeof b.action==="number");
      const partner=s.auction.find(b=>b.seat===(seat+2)%4 && typeof b.action==="number");
      if (opened) return "pass";
      if (partner) {
        const tr=partner.action%5;
        if (tr===4 && points>=9 && options.includes(14)) return 14;
        if (tr!==4 && counts[tr]>=3 && points>=6) {
          const raise=tr+5*(points>=13?(tr<2?4:3):points>=10?2:1);
          if (options.includes(raise)) return raise;
        }
        if (points>=9 && counts[suit]>=5 && options.includes(suit)) return suit;
        if (points>=6 && options.includes(4)) return 4;
        return "pass";
      }
      if (points>=15 && points<=17 && balanced && options.includes(4)) return 4;
      if (points>=20 && balanced && options.includes(9)) return 9;
      if (points>=12 && options.includes(suit)) return suit;
      if (points>=14 && counts[suit]>=5 && options.includes(5+suit)) return 5+suit;
      return points>=17 && options.includes("double") ? "double" : "pass";
    }
    const tr=s.bid%5;
    const available=hand.filter(c=>options.includes(c.id)).sort((a,b)=>
      Number(a.s===tr)-Number(b.s===tr)||a.r-b.r);
    if (!s.trick.length) return (available.find(c=>c.r===14)||available[0]).id;
    if (best(s.trick,tr).seat%2!==seat%2) {
      const winner=available.find(card=>best([...s.trick,{seat,card}],tr).seat===seat);
      if (winner) return winner.id;
    }
    return available[0].id;
  }
}
const api = { BridgeEngine, strains, directions, bidName, contractName, duplicateScore };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.BridgeRules = api;
})(globalThis);
