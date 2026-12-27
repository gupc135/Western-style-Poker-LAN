// Trusted multiplayer state. Run on the Node server or in the Android host's
// interpreter. Clients only receive a projection for their own seat.
(function(root){
"use strict";
let M=typeof module!=="undefined"?require("./mahjongCore"):root.MahjongCore;
function check(ok,msg="当前不能这样操作"){if(!ok)throw Error(msg)}
function start(mode,previous,indices){
  check(!previous||previous.phase==="ended","请先完成当前局");
  let next=0;
  let s=M.create(mode,0,previous,n=>{
    let i=indices[next++];check(Number.isInteger(i)&&i>=0&&i<n);return i;
  });
  s.online=true;
  s.seq=0;
  s.submitted=[];
  s.received=[];
  return s;
}
function actor(s){
  if(s.phase==="ended")return -1;
  if(s.phase==="exchange"||s.phase==="lack")return s.submitted.length;
  if(s.phase==="claim")return s.pending.responders[0].seat;
  return s.pos;
}
function prepare(s,i,op,arg){
  check(s.phase===op);
  if(op==="exchange"){
    check(Array.isArray(arg)&&arg.length===3&&arg.every(Number.isInteger),"请选择同门三张牌");
    let h=s.players[i].hand.slice();
    for(let t of arg){
      let j=h.indexOf(t);
      check(j>=0&&M.family(t)===M.family(arg[0]),"请选择手中同门三张牌");
      h.splice(j,1);
    }
    s.submitted.push(arg.slice());
  }else{
    check([0,1,2].includes(arg),"请选择缺门");
    s.submitted.push(arg);
  }
  if(s.submitted.length!==4)return;
  if(op==="exchange"){
    s.players.forEach((p,k)=>{
      s.submitted[k].forEach(t=>p.hand.splice(p.hand.indexOf(t),1));
      let received=s.submitted[(k+4-s.direction)%4];
      s.received.push(received);
      p.hand=p.hand.concat(received).sort((a,b)=>a-b);
    });
    s.phase="lack";
  }else{
    s.players.forEach((p,k)=>{p.lack=s.submitted[k]});
    M.draw(s,s.dealer);
  }
  s.submitted=[];
}
function claim(s,i,op){
  let q=s.pending;
  let ops=q.responders[0].ops;
  check(op==="pass"||ops.includes(op),"只能选择当前可用的吃碰杠胡或过");
  if(op==="hu")q.wins.push(i);
  else {
    if(ops.includes("hu"))s.players[i].passed=true;
    if(op!=="pass")q.picks.push({i,op});
  }
  q.responders.shift();
  // Resolve only after all seats have replied. Passing, priority and multiple
  // winners cannot depend on the order in which packets arrive.
  if(!q.responders.length)M.resolve(s,"pass");
}
function act(s,i,move){
  check(i>=0&&i===actor(s),"请等待轮到你操作");
  check(move.seq===s.seq&&move.round===s.round,"牌局已更新，请重新选择");
  let op=move.action,arg=move.arg;
  check(typeof op==="string"&&op.length<=10);
  if(s.phase==="exchange"||s.phase==="lack")prepare(s,i,op,arg);
  else if(s.phase==="claim")claim(s,i,op);
  else {
    check(op==="discard"||op==="show"||M.own(s).includes(op));
    M.act(s,op,arg);
  }
  // A revealed or blood-flow winning hand must win or discard its draw.
  while(s.phase==="playing"&&s.players[s.pos].locked){
    M.act(s,M.own(s).includes("hu")?"hu":"discard",s.drawn);
  }
  s.seq++;
}
function suggest(s){
  let i=actor(s);
  check(i>=0);
  let p=s.players[i],m={round:s.round,seq:s.seq};
  if(s.phase==="exchange"){m.action="exchange";m.arg=M.suggestExchange(p)}
  else if(s.phase==="lack"){m.action="lack";m.arg=M.familyMin(p)}
  else if(s.phase==="claim")m.action=M.aiClaim(s,i,s.pending.responders[0].ops,s.pending.t);
  else {
    let ops=M.own(s);
    if(ops.length)m.action=ops[0];
    else {
      m.action="discard";m.arg=M.suggest(s);
      if(s.mode==="mahstar"&&s.wall.length){
        let h=p.hand.slice();h.splice(h.indexOf(m.arg),1);
        if(M.waits(s,p,h).length)m.action="show";
      }
    }
  }
  return m;
}
function view(s,i){
  let ended=s.phase==="ended",a=actor(s);
  check(Number.isInteger(i)&&!!s.players[i]);
  let q=s.pending;
  // Never serialize the wall, RNG, hidden kongs, choices of other responders
  // or the tile just drawn by another player.
  return {
    mode:s.mode,round:s.round,seq:s.seq,phase:s.phase,dealer:s.dealer,pos:s.pos,actor:a,
    remaining:s.wall.length,drawn:i===s.pos?s.drawn:null,last:s.last,fish:s.fish,
    audit:s.audit,exchange:s.phase==="lack"?s.received[i]:[],direction:s.direction,
    pending:q?{from:q.from,t:q.t,rob:q.rob,ops:i===a?q.responders[0].ops:[]}:null,
    records:s.records.map(r=>!ended&&r.i!==i&&r.type==="暗杠"?
      {i:r.i,type:r.type,gain:r.gain,from:null,tags:[]}:r),
    players:s.players.map((p,k)=>({
      hand:ended||k===i||p.shown?p.hand:[],count:p.hand.length,
      river:p.river,lack:p.lack,score:p.score,start:p.start,wins:p.wins,shown:p.shown,locked:p.locked,
      melds:p.melds.map(m=>!ended&&k!==i&&m.type==="hidden"?{type:m.type,tiles:[]}:m)
    }))
  };
}
let api={act,start,actor,view,suggest};
if(typeof module!=="undefined"&&module.exports)module.exports=api;
else root.MahjongTable=api;
})(globalThis);
