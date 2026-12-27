// Use block-scoped let, including loop locals, for Rhino and Node parity.
// Shared tabletop rules. Tiles 0..26 are characters, circles, bamboo. 27..33 are honors.
(function(root) {
"use strict";
let configs={
  mahclassic:{name:"经典麻将",seats:4,size:136,icon:27,desc:"万筒条与风箭 · 可吃碰杠",
    rules:["四人推倒胡，含东南西北中发白，无花牌。上家打出的牌可以吃。","四副面子加一对将，另认七对和十三幺。自摸各付，点炮一家付，可一炮多响。"]},
  mahblood:{name:"血流成河",seats:4,size:108,icon:18,desc:"换三张 · 定缺 · 一胡到底",
    rules:["四人万筒条。选同门三张按本局方向交换，再选一门定缺。有缺先打，缺门未清不能胡，不吃牌。","胡牌后锁手，摸到能胡的牌自动再胡，其他牌自动打出。不能再碰杠。全桌一直打到牌墙耗尽。","末局未打清缺门者赔每位合规玩家 8 分。未听且已打清缺门者赔每位听牌或已胡的玩家 2 分。"]},
  mahred:{name:"红中赖子",seats:4,size:112,icon:31,desc:"红中万能 · 可抢补杠",
    rules:["四人万筒条加四张红中。红中可替代任意数牌组成将、刻、顺或七对。","不吃牌，不用红中碰杠。红中可打出但无人能接。支持自摸、点炮和抢补杠。无红中胡牌翻倍。"]},
  mahstar:{name:"武汉卡五星",seats:3,size:84,icon:13,desc:"条筒中发白 · 亮倒 · 摸鱼",
    rules:["本桌采用湖北三人玩法。只用筒、条和中发白，不吃牌。用手里同门的四和六胡到五，才能算卡五星。","听牌时可亮倒，公开手牌并锁手，之后摸啥打啥，能胡必胡。亮倒胡牌翻倍，流局亮倒者付每个未亮者 1 分。","自摸后牌墙有余牌时再摸一张鱼，数牌按点数、中发白算 10，每位对手加付对应分数。"]},
};
let modes=Object.keys(configs);
let family=t=>Math.floor(t/9);
let num=t=>t%9+1;
let glyph=t=>t<27?num(t)+"万筒条"[family(t)]:"东南西北中发白"[t-27];
let sort=h=>h.sort((a,b)=>a-b);
let distinct=h=>[...new Set(h)];
let count=(a,t)=>a.reduce((n,x)=>n+(x===t),0);
let red=31;
let types={};
for(let mode of modes) types[mode]=Array.from({length:34},(_,i)=>i).filter(t=>
  mode==="mahclassic" || (mode==="mahstar"?(t>=9&&t<27)||t>=31:t<27||mode==="mahred"&&t===red));
function remove(h,t) {
  let i=h.indexOf(t);
  if(i===-1)throw Error("牌不在手中");
  h.splice(i,1);
}
function counts(h){
  let c=new Uint8Array(34);
  for(let t of h)c[t]++;
  return c;
}
// At least one meld consumes the lowest remaining natural tile. A joker can
// occupy either lower position of a sequence, including 8,9 waiting for 7.
function groups(c,wild,setsOnly=false) {
  let i=0;
  while(i<34&&!c[i])++i;
  if(i===34)return wild%3===0;
  let take=Math.min(3,c[i]);
  if(3-take<=wild){
    c[i]-=take;
    let ok=groups(c,wild-3+take,setsOnly);
    c[i]+=take;
    if(ok)return true;
  }
  if(setsOnly||i>=27)return false;
  for(let a=i;a>=i-2;a--){
    if(a<0||a%9>6||family(a)!==family(i))continue;
    let used=[];
    for(let j=a;j<a+3;j++)if(c[j]){c[j]--;used.push(j)}
    let left=wild-3+used.length;
    let sequence=left>=0&&groups(c,left);
    for(let t of used)c[t]++;
    if(sequence)return true;
  }
  return false;
}
function normal(c,w,only=false){
  for(let i=0;i<34;i++)if(c[i]){
    let k=Math.min(c[i],2);
    if(k+w<2)continue;
    c[i]-=k;
    let ok=groups(c,w+k-2,only);
    c[i]+=k;
    if(ok)return true;
  }
  return w>=2&&groups(c,w-2,only);
}
let orphans=[0,8,9,17,18,26,27,28,29,30,31,32,33];
function judge(mode,tiles,melds=[],lack=-1,winning=null){
  if(tiles.length!==14-3*melds.length || tiles.some(t=>family(t)===lack))return null;
  let c=counts(tiles);
  let wild=mode==="mahred"?c[red]:0;
  if(wild)c[red]=0;
  let seven=!melds.length&&c.reduce((n,k)=>n+k%2,0)<=wild;
  let thirteen=mode==="mahclassic"&&!melds.length&&orphans.every(t=>c[t]);
  if(!seven&&!thirteen&&!normal(c,wild))return null;
  let tags=[];
  let add=(label,factor=2)=>tags.push([label,factor]);
  if(thirteen)add("十三幺",16);
  else if(seven)add("七对",4);
  else if(melds.every(m=>m.type!=="chi")&&normal(c,wild,true))add("碰碰胡");
  let all=tiles.concat(melds.flatMap(m=>m.tiles)).filter(t=>mode!=="mahred"||t!==red);
  let suits=distinct(all.map(family));
  if(suits.length===1)add(suits[0]===3?"字一色":"清一色",4);
  if(mode==="mahstar"){
    if(winning!=null&&winning<27&&num(winning)===5&&c[winning-1]&&c[winning+1]){
      let rest=tiles.slice();
      for(let t of [winning-1,winning,winning+1])remove(rest,t);
      if(normal(counts(rest),0))add("卡五星");
    }
    let dragons=[31,32,33].map(t=>count(all,t));
    if(dragons.every(n=>n>=3))add("大三元",8);
    else if(dragons.filter(n=>n>=3).length===2&&dragons.includes(2))add("小三元",4);
    if(melds.length===4)add("手抓一",4);
  }
  if(mode==="mahred"&&!wild)add("无赖子");
  if(mode==="mahblood"&&c.includes(4))add("带根");
  return tags;
}
function waits(s,p,h=p.hand){
  if(h.length%3!==1)return [];
  let all=h.concat(p.melds.flatMap(m=>m.tiles));
  return types[s.mode].filter(t=>count(all,t)<4&&judge(s.mode,[...h,t],p.melds,p.lack,t));
}
function rand(s,n){
  s.rng=(Math.imul(s.rng,1664525)+1013904223)>>>0;
  return Math.floor(s.rng/4294967296*n);
}
function create(mode,seed,prior=null,shuffleIndex=null) {
  let n=configs[mode].seats;
  let s={mode,version:1,rng:seed,round:(prior?.round||0)+1,
    dealer:prior?.nextDealer??0,phase:mode==="mahblood"?"exchange":"playing",
    wall:types[mode].flatMap(t=>[t,t,t,t]),players:[],discardedWins:[],records:[],
    draws:0,drawn:null,pending:null,last:null,afterKong:false,exchange:[],direction:1,fish:null};
  for(let i=s.wall.length-1;i>0;i--){
    let j=shuffleIndex ? shuffleIndex(i+1) : rand(s,i+1);[s.wall[i],s.wall[j]]=[s.wall[j],s.wall[i]];
  }
  s.direction=(shuffleIndex ? shuffleIndex(3) : rand(s,3))+1;
  for(let i=0;i<n;i++){
    let total=prior ? prior.players[i].score : 0;
    s.players.push({hand:sort(s.wall.splice(0,13)),river:[],melds:[],lack:-1,shown:false,
      score:total,start:total,wins:0,locked:false,passed:false});
  }
  s.pos=s.dealer;
  if(s.phase==="playing")draw(s,s.dealer);
  return s;
}
function draw(s,i,gang=false) {
  if(!s.wall.length){finish(s);return}
  s.drawn=gang?s.wall.pop():s.wall.shift();
  let p=s.players[i];
  p.hand.push(s.drawn);sort(p.hand);
  p.passed=false;
  s.pos=i;s.phase="playing";s.draws++;s.afterKong=gang;s.pending=null;
}
function split(h){
  return [0,1,2].map(k=>h.filter(t=>family(t)===k)).sort((a,b)=>a.length-b.length);
}
function suggestExchange(p){
  return split(p.hand).find(list=>list.length>=3).slice(0,3);
}
function exchange(s,ids){
  let parts=s.players.map((p,i)=>i?suggestExchange(p):ids);
  let copies=s.players.map(p=>p.hand.slice());
  if(ids.length!==3||distinct(ids.map(family)).length!==1)throw Error("请选择同门三张牌");
  parts.forEach((tiles,i)=>tiles.forEach(t=>remove(copies[i],t)));
  parts.forEach((tiles,i)=>tiles.forEach(t=>copies[(i+s.direction)%4].push(t)));
  s.players.forEach((p,i)=>{p.hand=sort(copies[i]);if(i)p.lack=familyMin(p)});
  s.exchange=parts[4-s.direction];s.phase="lack";
}
function familyMin(p) {
  let n=[0,1,2].map(f=>p.hand.filter(t=>family(t)===f).length);
  return n.indexOf(Math.min.apply(null,n));
}
function transfer(s,to,from,amount){
  s.players[to].score+=amount;s.players[from].score-=amount;
}
function pay(s,to,from,amount){
  let all=from===null;
  s.players.forEach((p,i)=>{if(i!==to&&(all||i===from))transfer(s,to,i,amount)});
  return amount*(all?s.players.length-1:1);
}
function finish(s,winners=[],from=null) {
  s.phase="ended";s.pending=null;s.drawn=null;
  s.nextDealer=winners.length===1?winners[0]:winners.length>1?from:(s.dealer+1)%s.players.length;
  if(winners.length)return;
  if(s.mode==="mahblood"){
    let states=s.players.map(p=>p.hand.some(t=>family(t)===p.lack)?0:p.wins||waits(s,p).length?2:1);
    states.forEach((v,i)=>states.forEach((other,j)=>{
      if(v===0&&other>0)transfer(s,j,i,8);
      if(v===1&&other===2)transfer(s,j,i,2);
    }));
    s.audit=states;
  }
  if(s.mode==="mahstar")s.players.forEach((p,i)=>{
    if(p.shown)s.players.forEach((q,j)=>{if(!q.shown)transfer(s,j,i,1)});
  });
}
function win(s,winners,t,from,rob=false){
  let self=from===null;
  let fish=self&&s.mode==="mahstar"&&s.wall.length?s.wall[s.wall.length-1]:null;
  for(let i of winners){
    let p=s.players[i];
    let tags=judge(s.mode,self?p.hand:[...p.hand,t],p.melds,p.lack,t);
    if(!tags)throw Error("未成胡牌");
    if(p.shown)tags.push(["亮倒",2]);
    if(rob)tags.push(["抢杠胡",2]);
    else if(s.afterKong)tags.push([self?"杠上开花":"杠上炮",2]);
    if(!s.wall.length)tags.push(["海底",2]);
    if(!tags.length)tags.push(["平胡",1]);
    let factor=Math.min(32,tags.reduce((v,x)=>v*x[1],1));
    let amount=factor+(fish===null?0:fish>=31?10:num(fish));
    let gain=pay(s,i,from,amount);
    p.wins++;
    s.records.push({type:self?"自摸":rob?"抢杠":"胡牌",i,t,from,gain,tags});
    if(s.mode==="mahblood")p.locked=true;
  }
  s.fish=fish;
  if(fish!==null)s.wall.pop();
  if(!self)s.discardedWins.push(t);
  if(s.mode!=="mahblood"){finish(s,winners,from);return}
  if(self){remove(s.players[winners[0]].hand,t);s.discardedWins.push(t);}
  draw(s,((self?winners[0]:from)+1)%4);
}
function kong(s,i,t,type,from=null){
  let p=s.players[i];
  if(type==="added"){
    let old=p.melds.find(m=>m.type==="pong"&&m.tiles[0]===t);
    old.type=type;old.tiles.push(t);
  }else{
    for(let n=0;n<(type==="hidden"?4:3);n++)remove(p.hand,t);
    p.melds.push({type,tiles:[t,t,t,t],from});
  }
  let gain=pay(s,i,from,type==="hidden"||type==="open"?2:1);
  s.records.push({type:{hidden:"暗杠",open:"明杠",added:"补杠"}[type],i,t,from,gain,tags:[]});
  draw(s,i,true);
}
function allowed(s) {
  let p=s.players[s.pos];
  if(p.locked)return [s.drawn];
  let lack=p.hand.filter(t=>family(t)===p.lack);
  return distinct(lack.length?lack:p.hand);
}
function own(s){
  if(s.phase!=="playing"||s.drawn===null)return [];
  let p=s.players[s.pos],a=[];
  if(judge(s.mode,p.hand,p.melds,p.lack,s.drawn))a.push("hu");
  if(p.locked||!s.wall.length||p.hand.some(t=>family(t)===p.lack))return a;
  for(let t of distinct(p.hand)){
    if(t===red&&s.mode==="mahred")continue;
    if(count(p.hand,t)===4)a.push("hidden"+t);
    if(p.melds.some(m=>m.type==="pong"&&m.tiles[0]===t))a.push("added"+t);
  }
  return a;
}
function choices(s,i,t,from,rob){
  let p=s.players[i],out=[];
  if(s.mode==="mahred"&&t===red||family(t)===p.lack)return out;
  if(!p.passed&&judge(s.mode,[...p.hand,t],p.melds,p.lack,t))out.push("hu");
  if(rob||p.locked||!s.wall.length||p.hand.some(x=>family(x)===p.lack))return out;
  let n=count(p.hand,t);
  if(n>=3)out.push("open");
  if(n>=2)out.push("pong");
  if(s.mode==="mahclassic"&&i===(from+1)%4&&t<27){
    for(let a=t-2;a<=t;a++)if(a>=0&&a%9<=6&&family(a)===family(t)&&
        [a,a+1,a+2].every(x=>x===t||p.hand.includes(x)))out.push("chi"+a);
  }
  return out;
}
function aiClaim(s,i,ops,t){
  if(ops.includes("hu"))return "hu";
  if(ops.includes("open"))return "open";
  let h=s.players[i].hand;
  if(ops.includes("pong")&&(t>=27||!neighbors(h,t)||count(h,t)>2||s.mode==="mahblood"))return "pong";
  return ops.find(op=>op.startsWith("chi")&&[+op.slice(3),+op.slice(3)+1,+op.slice(3)+2]
    .every(x=>x===t||count(h,x)===1))||"pass";
}
function offer(s,t,rob) {
  let n=s.players.length,from=s.pos;
  let wins=[],picks=[],responders=[];
  let ops=[];
  for(let d=1;d<n;d++){
    let i=(from+d)%n;
    let a=choices(s,i,t,from,rob);
    if(!a.length)continue;
    if(s.online&&!s.players[i].locked){responders.push({seat:i,ops:a});continue}
    if(!i&&!s.players[0].locked){ops=a;continue}
    let op=aiClaim(s,i,a,t);
    if(op==="hu")wins.push(i);
    else if(op!=="pass")picks.push({i,op});
  }
  if(wins.length)ops=ops.filter(x=>x==="hu");
  if(picks.some(x=>!x.op.startsWith("chi")))ops=ops.filter(x=>!x.startsWith("chi"));
  s.pending={from,t,rob,ops,picks,wins};
  s.phase="claim";
  if(responders.length)s.pending.responders=responders;
  else if(!ops.length)resolve(s,"pass");
}
function resolve(s,choice) {
  let {t,from,rob,ops,picks,wins}=s.pending;
  s.pending=null;
  if(choice==="hu")wins.push(0);
  else if(ops.includes("hu"))s.players[0].passed=true;
  if(wins.length){
    if(!rob)s.players[from].river.pop();
    win(s,wins,t,from,rob);return;
  }
  if(rob){kong(s,from,t,"added");return}
  if(choice!=="pass")picks.push({i:0,op:choice});
  if(!picks.length){draw(s,(from+1)%s.players.length);return}
  let {i,op}=picks.find(x=>!x.op.startsWith("chi"))||picks[0];
  s.players[from].river.pop();
  if(op==="open"){kong(s,i,t,"open",from);return}
  let p=s.players[i];
  let start=+op.slice(3);
  let tiles=op==="pong"?[t,t,t]:[start,start+1,start+2];
  let needed=tiles.slice();remove(needed,t);
  needed.forEach(x=>remove(p.hand,x));
  p.melds.push({type:op==="pong"?"pong":"chi",tiles,from});
  s.pos=i;s.phase="playing";s.drawn=null;s.afterKong=false;
  s.last={from:i,t,action:op==="pong"?"碰":"吃"};
}
function discard(s,t,show=false) {
  let p=s.players[s.pos];
  if(!allowed(s).includes(t)||p.locked&&own(s).includes("hu"))throw Error("请优先处理当前操作");
  let hand=p.hand.slice();remove(hand,t);
  if(show){
    if(s.mode!=="mahstar"||p.locked||!s.wall.length||!waits(s,p,hand).length)throw Error("尚未听牌");
    p.shown=true;p.locked=true;
  }
  p.hand=hand;p.river.push(t);
  s.drawn=null;s.last={from:s.pos,t,action:show?"亮倒":"打出"};
  offer(s,t,false);
}
function act(s,op,arg) {
  if(s.phase==="exchange"&&op==="exchange"){exchange(s,arg);return}
  if(s.phase==="lack"&&op==="lack"&&[0,1,2].includes(arg)){
    s.players[0].lack=arg;draw(s,s.dealer);return;
  }
  if(s.phase==="claim"&&(op==="pass"||s.pending.ops.includes(op))){resolve(s,op);return}
  if(s.phase!=="playing")throw Error("请等待当前操作");
  if(op==="discard"||op==="show"){discard(s,arg,op==="show");return}
  if(!own(s).includes(op))throw Error("不可用的动作");
  if(op==="hu"){win(s,[s.pos],s.drawn,null);return}
  let t=Number(op.replace(/^\D+/,""));
  if(op.startsWith("hidden")){kong(s,s.pos,t,"hidden");return}
  remove(s.players[s.pos].hand,t);
  s.drawn=null;s.last={from:s.pos,t,action:"补杠"};
  offer(s,t,true);
}
function neighbors(h,t){
  if(t>=27)return 0;
  return [-2,-1,1,2].reduce((v,k)=>v+(family(t+k)===family(t)&&h.includes(t+k)?3-Math.abs(k):0),0);
}
// A public-information discard heuristic. It sees its own hand and exposed tiles only.
function suggest(s) {
  let p=s.players[s.pos];
  let list=allowed(s);
  if(list.length===1)return list[0];
  let best=-Infinity,choice=list[0];
  for(let t of list){
    let h=p.hand.slice();remove(h,t);
    let hot=waits(s,p,h);
    let safe=s.players.some((q,i)=>i!==s.pos&&q.shown&&waits(s,q).includes(t))?-500:0;
    let weight=hot.length*22 + safe - (s.mode==="mahred"&&t===red?120:0) -
      count(h,t)*4 - neighbors(h,t) + (t>=27?1:num(t)===1||num(t)===9?0.5:0);
    if(weight>best){best=weight;choice=t}
  }
  return choice;
}
function snapshot(s) {
  // Persist a bounded action history, never hands or callbacks supplied by the client.
  return {v:1,mode:s.mode,phase:s.phase,round:s.round,draws:s.draws,deal:s.deal,log:s.log};
}
function fresh(mode,seed,prior=null){
  let s=create(mode,seed,prior);
  s.deal={seed,dealer:s.dealer,scores:s.players.map(p=>p.start)};
  s.log=[];
  return s;
}
function play(s,op,arg){
  act(s,op,arg);
  s.log.push(arg===undefined?[op]:[op,arg]);
}
function bot(s){
  let {phase}=s, p=s.players[s.pos];
  if(phase==="exchange")return play(s,"exchange",suggestExchange(s.players[0]));
  if(phase==="lack")return play(s,"lack",familyMin(s.players[0]));
  if(phase==="claim")return play(s,aiClaim(s,0,s.pending.ops,s.pending.t));
  if(phase!=="playing")throw Error("本局已结束");
  let ops=own(s);
  if(ops.length)return play(s,ops[0]);
  let t=suggest(s);
  if(s.mode==="mahstar"&&!p.locked&&s.wall.length){
    let h=p.hand.slice();remove(h,t);
    if(waits(s,p,h).length)return play(s,"show",t);
  }
  play(s,"discard",t);
}
function restore(rec,mode) {
  if(!modes.includes(mode)||!rec||rec.mode!==mode||rec.v!==1||!Number.isInteger(rec.round)||
    rec.round<1||rec.round>1000000||!Array.isArray(rec.log)||rec.log.length>320)throw Error("不支持的麻将存档");
  let {seed,dealer,scores}=rec.deal;
  let n=configs[mode].seats;
  if(!Number.isInteger(seed)||seed<0||seed>4294967295||!Number.isInteger(dealer)||dealer<0||dealer>=n||
     !Array.isArray(scores)||scores.length!==n||scores.some(v=>!Number.isSafeInteger(v)||Math.abs(v)>1e9)||
     scores.reduce((a,b)=>a+b,0)!==0)throw Error("牌局数据有误");
  let s=fresh(mode,seed,{round:rec.round-1,nextDealer:dealer,players:scores.map(score=>({score}))});
  for(let a of rec.log){
    if(!Array.isArray(a)||!a.length||a.length>2||typeof a[0]!=="string"||a[0].length>10||
       (a.length===2&&!(Number.isInteger(a[1])||a[0]==="exchange"&&Array.isArray(a[1])&&a[1].length===3&&a[1].every(Number.isInteger))))throw Error("操作记录有误");
    play(s,a[0],a[1]);
  }
  if(s.phase!==rec.phase||s.draws!==rec.draws)throw Error("进度不一致");
  return s;
}
let api={create,draw,act,resolve,aiClaim,configs,modes,types,glyph,num,family,counts,judge,waits,allowed,own,choices,
  suggest,suggestExchange,familyMin,fresh,play,bot,snapshot,restore};
if(typeof module!=="undefined"&&module.exports)module.exports=api;
else root.MahjongCore=api;
})(globalThis);
