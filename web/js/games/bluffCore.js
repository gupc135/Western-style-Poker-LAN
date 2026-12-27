// 吹牛B • one authoritative ruleset for the WebView, Node and the phone host.
(function(root){
"use strict";
const configs={
  bluffcard:{name:"吹牛B · 纸牌",seats:4,desc:"暗扣 1～3 张，警星百搭，下家可以揭穿"},
  bluffdice:{name:"吹牛B · 骰子",seats:4,desc:"每人四骰，幺点百搭，逐级叫点或开盅"}
};
const modes=Object.keys(configs), ranks=["A","K","Q","J","★"];
const card=id=>ranks[Math.floor(id/5)];
function check(ok){if(!ok)throw Error("牌局已变化或操作不合法，请重新选择")}
function live(s){return s.players.filter(p=>!p.out).length}
function next(s,i,needCards){
  for(let k=1;k<=4;k++){
    let j=(i+k)%4,p=s.players[j];
    if(!p.out&&(!needCards||p.hand.length))return j;
  }
  throw Error("无可行动座位");
}
// Every penalty consumes a chamber. Three eliminations always end the match,
// so at most 4*5 + 1 + 1 + 1 deals, even if everyone's mark is in slot six.
function ranges(mode){
  check(modes.includes(mode));
  const a=[6,6,6,6,4];
  for(let r=0;r<23;r++){
    if(mode==="bluffcard"){a.push(4);for(let k=24;k>1;k--)a.push(k)}
    else for(let k=0;k<16;k++)a.push(6);
  }
  return a;
}
function deal(s,i){
  s.deal++;s.actor=i;s.step="turn";s.last=null;s.history=[];
  const cards=s.mode==="bluffcard",deck=[];
  s.target=cards?ranks[s.random[s.cursor++]]:"";
  if(cards){
    for(let k=0;k<24;k++)deck.push(k);
    for(let k=23;k>0;k--){
      let j=s.random[s.cursor++],tmp=deck[k];deck[k]=deck[j];deck[j]=tmp;
    }
  }
  for(let p of s.players){
    p.hand=[];
    if(cards){if(!p.out)p.hand=deck.splice(0,5)}
    else for(let k=0;k<4;k++){let d=s.random[s.cursor++]+1;if(!p.out)p.hand.push(d)}
  }
}
function start(mode,prev,random){
  check(modes.includes(mode)&&(!prev||prev.phase==="ended"&&prev.mode===mode));
  const s={mode,random,cursor:5,round:prev?prev.round+1:1,seq:0,deal:0,phase:"playing",reveal:null,
    players:random.slice(0,4).map((mark,i)=>{
      const score=prev?prev.players[i].score:0;
      return {mark,score,start:score,used:0,out:false};
    })};
  deal(s,random[4]);return s;
}
function actor(s){return s.actor}
function forced(s){
  if(!s.last||s.step!=="turn")return false;
  if(s.mode==="bluffdice")return s.last.count===4*live(s)&&s.last.face===6;
  return s.players.filter(p=>p.hand.length>0).length===1;
}
function claims(s){
  const choices=[];
  for(let n=2;n<=live(s)*4;n++)for(let d=2;d<=6;d++){
    if(!s.last||n>s.last.count||n===s.last.count&&d>s.last.face)choices.push([n,d]);
  }
  return choices;
}
function challenge(s,i){
  const a=s.last, cards=s.mode==="bluffcard";
  let proof,actual=0;
  if(cards){
    proof=a.ids.map(card);
    actual=proof.filter(v=>v===s.target||v==="★").length;
  }else{
    proof=s.players.map(p=>p.hand.slice());
    for(let row of proof)actual+=row.filter(d=>d===1||d===a.face).length;
  }
  const loser=actual>=a.count?i:a.from;
  s.reveal={deal:s.deal,by:i,from:a.from,loser,actual,proof,target:s.target,face:a.face,count:a.count,result:"pending"};
  s.step="wheel";s.actor=loser;
}
function turnWheel(s,i){
  const p=s.players[i];
  p.out=p.used++===p.mark;
  s.reveal.result=p.out?"out":"safe";
  if(live(s)===1){
    s.phase="ended";s.step="ended";s.actor=-1;
    for(let seat of s.players)seat.score+=seat.out?-1:3;
  }else deal(s,p.out?next(s,i,false):i);
}
function act(s,i,m){
  check(m&&i===s.actor&&i>=0&&s.phase==="playing"&&m.round===s.round&&m.seq===s.seq);
  const p=s.players[i],a=m.arg;
  if(s.step==="wheel"){check(m.action==="spin");turnWheel(s,i)}
  else if(m.action==="call"){check(s.last);challenge(s,i)}
  else {
    check(!forced(s)&&Array.isArray(a));
    if(s.mode==="bluffcard"){
      check(m.action==="lay"&&a.length>=1&&a.length<=3&&a.every((id,k)=>
        Number.isInteger(id)&&p.hand.includes(id)&&a.indexOf(id)===k));
      p.hand=p.hand.filter(id=>!a.includes(id));
      s.last={from:i,count:a.length,face:0,ids:a.slice()};
    }else{
      check(m.action==="bid"&&a.length===2&&claims(s).some(c=>c[0]===a[0]&&c[1]===a[1]));
      s.last={from:i,count:a[0],face:a[1]};
    }
    s.history.push({from:i,count:s.last.count,face:s.last.face});
    s.actor=next(s,i,true);
  }
  s.seq++;
  if(s.moves)s.moves.push([m.action,Array.isArray(a)&&m.action!=="spin"&&m.action!=="call"?a.slice():[]]);
}
function view(s,i){
  check(Number.isInteger(i)&&i>=0&&i<4);
  return {mode:s.mode,round:s.round,seq:s.seq,phase:s.phase,step:s.step,actor:s.actor,
    deal:s.deal,target:s.target,forced:forced(s),history:s.history.slice(),last:s.history[s.history.length-1]||null,
    reveal:s.reveal,players:s.players.map((p,k)=>({
      score:p.score,used:p.used,out:p.out,count:p.hand.length,hand:k===i?p.hand.slice():[]
    }))};
}
// Only a seat's public projection enters the policy. Hidden hands and the
// wheel position never participate in bot decisions.
function choose(v,rng){
  const m={round:v.round,seq:v.seq},i=v.actor,hand=v.players[i].hand;
  const move=(action,arg)=>Object.assign(m,{action,arg:arg||[]});
  if(v.step==="wheel")return move("spin");
  if(v.forced)return move("call");
  const bias=[0,.1,-.07,.04][i],last=v.last;
  if(v.mode==="bluffcard"){
    const good=hand.filter(id=>card(id)===v.target||card(id)==="★");
    if(last&&rng()<.09+.105*last.count+good.length*.065+bias)return move("call");
    const pool=(good.length&&rng()>.32?good:hand).slice(),ids=[];
    let count=1+Math.floor(rng()*Math.min(3,pool.length));
    while(count--)ids.push(pool.splice(Math.floor(rng()*pool.length),1)[0]);
    return move("lay",ids);
  }
  const hidden=(live(v)-1)*4;
  const own=d=>hand.filter(x=>x===1||x===d).length;
  if(last&&rng()<.32+.22*(last.count-own(last.face)-hidden/3)+bias)return move("call");
  const legal=claims(v);
  let best=legal[0],value=-Infinity;
  for(let c of legal){
    const score=own(c[1])*.8-Math.abs(c[0]-Math.max(2,own(c[1])+hidden/4))+.95*rng();
    if(score>value){value=score;best=c}
  }
  return move("bid",best);
}
function suggest(s){return choose(view(s,s.actor),Math.random)}
// Local saves are bounded, replayable and independent of device time.
// Multiplayer uses host-provided secure random draws instead.
function fresh(mode,seed){
  check(Number.isInteger(seed)&&seed>=0&&seed<=4294967295);
  let x=seed;
  const draws=ranges(mode).map(n=>{x=(x*1664525+1013904223)>>>0;return Math.floor(x/4294967296*n)});
  const s=start(mode,null,draws);s.seed=seed;s.moves=[];return s;
}
function snapshot(s){
  return {v:1,mode:s.mode,phase:s.phase,deal:s.deal,seed:s.seed,moves:s.moves.slice()};
}
function restore(rec,mode){
  check(rec&&rec.v===1&&rec.mode===mode&&Array.isArray(rec.moves)&&rec.moves.length<=1800);
  const s=fresh(mode,rec.seed);
  for(let x of rec.moves){
    check(Array.isArray(x)&&x.length===2&&Array.isArray(x[1])&&x[1].length<=3);
    act(s,s.actor,{round:s.round,seq:s.seq,action:x[0],arg:x[1]});
  }
  check(rec.phase===s.phase&&rec.deal===s.deal);
  return s;
}
const api={configs,modes,card,ranges,start,actor,act,view,choose,suggest,claims,fresh,snapshot,restore};
if(typeof module!=="undefined"&&module.exports)module.exports=api;
else root.BluffCore=api;
})(globalThis);
