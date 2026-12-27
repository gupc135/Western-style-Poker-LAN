// A run is deterministic given the seed and a short sequence of decisions.
// The same rules validate saves on Node and replay them in the WebView.
(function (root) {
"use strict";
const SUITS = "♠♥♦♣";
const RANKS = ["2","3","4","5","6","7","8","9","10","J","Q","K","A"];
const rank = id => id % 13 + 2;
const suit = id => SUITS[Math.floor(id/13)];
const face = id => RANKS[id%13];
const card = id => suit(id)+face(id);
const names = ["高牌","一对","两对","三条","顺子","同花","葫芦","四条","同花顺","皇家同花顺"];
const points = [6,13,21,28,37,43,50,72,105,150];
const places = ["落日驿站","响尾峡谷","断桥哨所","淘金渡口","风沙小镇","最后的酒馆"];
const goals = [134,185,224,263,300,343];
const roles = [
  ["赏金猎手","每次接力再得 6 分","♠"],
  ["驿站牌客","一对、两对额外得 6 分","♦"],
  ["快枪手","命中弹巢再得 8 分，每桌多转一次","✦"],
];
const barrels = [
  ["赤霞","打出至少 3 张红牌","♥",8],
  ["夜骑","打出至少 3 张黑牌","♠",8],
  ["双响","打出一对或两对","Ⅱ",10],
  ["回声","至少 1 张旧牌参与计分","↻",12],
  ["远射","打出 A、K 或 Q","A",7],
  ["突围","打出两对或更强牌型","★",13],
];
// Only one pass over gear. Effects never enqueue another effect.
const gear = [
  ["银马刺","接力时多得 8 分",5,c=>c.link?8:0],
  ["双筒镜","双接力多得 16 分",6,c=>c.link===2?16:0],
  ["红头巾","每张打出的红牌得 2 分",6,c=>2*c.red],
  ["黑斗篷","每张打出的黑牌得 2 分",6,c=>2*(5-c.red)],
  ["旧警徽","一对多得 10 分",4,c=>c.kind===1?10:0],
  ["双马镫","两对多得 14 分",5,c=>c.kind===2?14:0],
  ["悬赏令","三条或更强多得 16 分",5,c=>c.kind>=3?16:0],
  ["金弹壳","命中弹巢多得 9 分",5,c=>c.hit?9:0],
  ["暗格","弹巢落空时得 5 分",4,c=>c.hit?0:5],
  ["顺风旗","连续两手同牌型得 12 分",4,c=>c.repeat?12:0],
  ["快马","两手牌型不同得 7 分，首手除外",5,c=>c.changed?7:0],
  ["小镇酒券","每张 2 至 6 得 3 分",6,c=>3*c.low],
  ["王冠","每张 J、Q、K 得 4 分",5,c=>4*c.court],
  ["王牌袖扣","打出 A 得 12 分",4,c=>c.ace?12:0],
  ["破晓","每桌前两手多得 12 分",5,c=>c.turn<=2?12:0],
  ["落日","每桌最后两手多得 15 分",5,c=>c.turn>=5?15:0],
  ["铜哨","接力且命中弹巢得 17 分",6,c=>c.hit&&c.link?17:0],
  ["急救箱","高牌额外得 17 分",4,c=>c.kind===0?17:0],
  ["三叶草","打出 3 种花色得 9 分",5,c=>c.suits===3?9:0],
  ["彩绘鞍","打出全部 4 种花色得 16 分",4,c=>c.suits===4?16:0],
  ["聚光灯","打出最多 2 种花色得 15 分",4,c=>c.suits<=2?15:0],
  ["金砂","得分牌中每张方块得 7 分",5,c=>7*c.diamonds],
  ["长鞭","接力连续第二手起得 12 分",5,c=>c.streak>=2?12:0],
  ["独行客","没有接力时得 7 分",5,c=>c.link?0:7],
];
function hand(five) {
  const groups = new Map();
  for (const id of five) groups.set(rank(id),(groups.get(rank(id))||0)+1);
  const vals = [...groups.keys()].sort((a,b)=>a-b);
  const top = Math.max(...groups.values());
  const pairs = vals.filter(v=>groups.get(v)===2).length;
  const straight = vals.length===5 && (vals[4]-vals[0]===4 || vals.join()==="2,3,4,5,14");
  const flush = five.every(id=>suit(id)===suit(five[0]));
  const kind = flush && straight ? (vals[0]===10?9:8)
    : top===4?7 : top===3 && pairs?6 : flush?5 : straight?4
    : top===3?3 : pairs || 0;
  const counted = five.filter(id=>kind===0 ? rank(id)===vals[4]
    : kind<=3 || kind===7 ? groups.get(rank(id))>1 : true);
  return {kind,counted};
}

function random(s,n) {
  s.rng = (Math.imul(s.rng,1664525)+1013904223)>>>0;
  return Math.floor(s.rng/4294967296*n);
}
function shuffle(s,a) {
  for (let i=a.length-1;i>0;i--) {
    const j=random(s,i+1);
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}
function sorted(a) {
  return a.sort((x,y)=>rank(y)-rank(x)||x-y);
}
function deal(s,risk) {
  s.round++;
  const deck=shuffle(s,Array.from({length:52},(_,i)=>i));
  const wheel=shuffle(s,[0,1,2,3,4,5]);
  // No impossible relay on the opening hand.
  if (wheel[0]===3) [wheel[0],wheel[1]]=[wheel[1],wheel[0]];
  Object.assign(s,{phase:"playing",risk,turn:1,score:0,target:goal(s.round,risk),
    deck,cards:sorted(deck.splice(0,7)),carry:[],wheel,barrel:0,spins:s.role===2?2:1,
    streak:0,last:null,offers:[],refreshed:false});
}
function goal(round,risk) {
  return goals[round-1]+(risk?20:0);
}
function fresh(seed) {
  return {seed,rng:seed,log:[],phase:"ready",round:0,role:null,score:0,total:0,cash:2,kit:[],
    relays:0,hits:0,peak:0,marks:[],history:[]};
}
function preview(s,keep) {
  const five=s.cards.filter(id=>!keep.includes(id));
  if (keep.length!==2 || five.length!==5) return null;
  const {kind,counted}=hand(five);
  const red=five.filter(id=>"♥♦".includes(suit(id))).length;
  const link=counted.filter(id=>s.carry.includes(id)).length;
  const barrel=s.wheel[s.barrel];
  const hit=[red>=3,red<=2,kind===1||kind===2,link>0,five.some(id=>rank(id)>=12),kind>=2][barrel];
  const streak=link?s.streak+1:0;
  const c={kind,red,link,hit,turn:s.turn,streak,repeat:s.last?.kind===kind,
    changed:!!s.last && s.last.kind!==kind,low:five.filter(id=>rank(id)<=6).length,
    suits:new Set(five.map(suit)).size,court:five.filter(id=>[11,12,13].includes(rank(id))).length,
    ace:five.some(id=>rank(id)===14),diamonds:counted.filter(id=>suit(id)==="♦").length};
  const lines=[[names[kind],points[kind]]];
  if(link) lines.push([link===2?"双接力":"接力",link===2?16:6]);
  if(hit) lines.push([barrels[barrel][0],barrels[barrel][3]]);
  const badges=s.history.filter(row=>row.risk).length;
  if(badges && link) lines.push(["险路徽章",badges*2]);
  const roleBonus=[link?6:0,kind===1||kind===2?6:0,hit?8:0][s.role];
  if(roleBonus) lines.push([roles[s.role][0],roleBonus]);
  for (const i of s.kit) {
    const [name,,,bonus]=gear[i];
    const amount=bonus(c);
    if(amount) lines.push([name,amount]);
  }
  return {kind,counted,five,link,hit,streak,lines,sum:lines.reduce((a,b)=>a+b[1],0)};
}
function suggest(s) {
  let best=null;
  for(let i=0;i<6;i++) for(let j=i+1;j<7;j++){
    const keep=[s.cards[i],s.cards[j]],p=preview(s,keep);
    const pair=rank(keep[0])===rank(keep[1]);
    const matching=keep.filter(x=>s.deck.slice(0,2).some(y=>rank(x)===rank(y))).length;
    const value=p.sum+(s.turn===6||p.sum+s.score>=s.target?0:(pair?5:0)+matching*3);
    if(!best||value>best.value) best={keep,value};
  }
  return best.keep;
}
function offers(s) {
  const pool=gear.map((_,i)=>i).filter(i=>!s.kit.includes(i)&&!s.offers.includes(i));
  s.offers=shuffle(s,pool).slice(0,3);
}
function advance(s,move) {
  if(typeof move!=="string"||move.length>8) throw Error("操作无效");
  if(s.phase==="ready" && /^role[012]$/.test(move)) {
    s.role=+move[4];
    deal(s,false);
  } else if(s.phase==="playing" && move==="spin" && s.spins>0) {
    s.barrel=(s.barrel+1)%6;
    s.spins--;
  } else if(s.phase==="playing" && /^p[0-6][0-6]$/.test(move) && move[1]<move[2]) {
    const keep=[s.cards[+move[1]],s.cards[+move[2]]];
    const play=preview(s,keep);
    s.last=play;
    s.marks=[];
    s.score+=play.sum;
    s.total+=play.sum;
    s.peak=Math.max(s.peak,play.sum);
    s.streak=play.streak;
    if(play.link)s.relays++;
    if(play.hit)s.hits++;
    if(s.score>=s.target||s.turn===6) {
      const win=s.score>=s.target;
      const pay=win?4+(6-s.turn)+(s.risk?3:0):0;
      s.cash+=pay;
      s.history.push({score:s.score,target:s.target,turn:s.turn,risk:s.risk,pay});
      s.phase=!win?"lost":s.round===6?"won":"shop";
      if(s.phase==="shop")offers(s);
    } else {
      s.turn++;
      s.carry=keep;
      s.cards=sorted(keep.concat(s.deck.splice(0,5)));
      s.barrel=(s.barrel+1)%6;
    }
  } else if(s.phase==="shop" && move==="refresh" && !s.refreshed && s.cash>=2) {
    s.cash-=2;
    s.refreshed=true;
    offers(s);
  } else if(s.phase==="shop" && (move==="skip" || /^buy[012]$/.test(move))) {
    if(move!=="skip") {
      const id=s.offers[+move[3]],cost=gear[id][2];
      if(s.cash<cost) throw Error("银票不足");
      s.cash-=cost;
      s.kit.push(id);
    }
    if(s.round===5)deal(s,false);
    else s.phase="route";
  } else if(s.phase==="route" && (move==="safe" || move==="risk")) {
    deal(s,move==="risk");
  } else throw Error("当前阶段无法操作");
  s.log.push(move);
}
function shot(s) {
  return "p"+s.marks.map(id=>s.cards.indexOf(id)).sort().join("");
}
function snapshot(s) {
  return {format:1,seed:s.seed,log:s.log.slice(),marks:s.marks.slice(),phase:s.phase,round:s.round,score:s.score};
}
function restore(rec) {
  if(!rec||rec.format!==1||!Number.isInteger(rec.seed)||rec.seed<0||rec.seed>4294967295||
     !Array.isArray(rec.log)||rec.log.length>70||!Array.isArray(rec.marks)||rec.marks.length>2||
     new Set(rec.marks).size!==rec.marks.length)throw Error("旅程记录错误");
  const state=fresh(rec.seed);
  for(const m of rec.log)advance(state,m);
  if(rec.phase!==state.phase || rec.round!==state.round || rec.score!==state.score ||
    rec.marks.some(id=>state.phase!=="playing"||!state.cards.includes(id)))throw Error("旅程记录不一致");
  state.marks=rec.marks.slice();
  return state;
}
const api={SUITS,rank,suit,face,card,names,points,places,roles,barrels,gear,hand,goal,fresh,advance,
  shot,snapshot,restore,suggest,preview};
if(typeof module!=="undefined"&&module.exports) module.exports=api;
else root.GamblerCore=api;
})(globalThis);
