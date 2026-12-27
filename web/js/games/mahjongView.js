import "./mahjongCore.js";
const M=globalThis.MahjongCore;
export const MahjongModes=M.modes;
let host=document.getElementById("mahjong-view"),net=null;
const seed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
const score=v=>v>0?"+"+v:String(v);
const f=t=>M.glyph(t);
const meldName={chi:"吃",pong:"碰",open:"明杠",added:"补杠",hidden:"暗杠"};
const seats=["你","下家","对家","上家"];
const seat=i=>s.players.length===3&&i===2?"上家":seats[i];
const hintName=["换给下家","对家互换","换给上家"];
let s=null, selected=[], auto=false, panel="", timer=null;
function el(tag,cls,...kids){
  const n=document.createElement(tag);
  n.className=cls;n.append(...kids);return n;
}
const box=(cls,...kids)=>el("div","mj-"+cls,...kids);
const b=text=>el("strong","",text);
const small=text=>el("small","",text);
function button(text,fn,cls="btn",disabled=false){
  const n=el("button","mj-"+cls,text);
  n.type="button";n.disabled=disabled;
  n.onclick=()=>{
    if(!host.contains(n))return;
    window.CasinoSound?.playChip(80);
    fn();
  };
  return n;
}
const dots={
  1:[[12,17]],2:[[12,9],[12,25]],3:[[6,7],[12,17],[18,27]],
  4:[[6,9],[18,9],[6,25],[18,25]],5:[[6,7],[18,7],[12,17],[6,27],[18,27]],
  6:[[6,7],[18,7],[6,17],[18,17],[6,27],[18,27]],
  7:[[5,5],[12,8],[19,11],[6,19],[18,19],[6,28],[18,28]],
  8:[5,13,21,29].flatMap(y=>[[6,y],[18,y]]),
  9:[7,17,27].flatMap(y=>[[4,y],[12,y],[20,y]])
};
// Keep the suit legible at discard size. Coins have an open centre and
// bamboo uses tall stalks in rows, independently of the coin dot pattern.
const bambooRows=[[1],[1,1],[1,2],[2,2],[2,1,2],[3,3],[1,3,3],[4,4],[3,3,3]];
function coinFace(n){
  const radius=n===1?10:n<=4?4.85:n<=6?4.25:3.32;
  return dots[n].map(([x,y],k)=>{
    const accent=n===1||n===5&&k===2||n===7&&k<3;
    const ink=accent?"#aa3325":"#154b95";
    const detail=n===1?'<circle r="4.8" fill="none" stroke="#154b95" stroke-width="1.5"/><path d="M-2 0H2M0-2V2" stroke="#aa3325" stroke-width="1.8"/>':"";
    return '<g transform="translate('+x+' '+y+')"><circle r="'+radius+'" fill="'+ink+'"/><circle r="'+radius*.61+'" fill="#fff9e7"/>'+detail+'</g>';
  }).join("");
}
function bambooFace(n){
  const rows=bambooRows[n-1],h=rows.length===1?25:rows.length===2?13:8.7;
  return rows.map((count,r)=>Array.from({length:count},(_,col)=>{
    const gap=Math.min(12,24/count),x=12+(col-(count-1)/2)*gap;
    const y=17+(r-(rows.length-1)/2)*(h+2);
    const w=n===1?6.3:count===4?3.5:4.1;
    const tilt=n===8?(col<2?-15:15)*(r?-1:1):0;
    const leaves=n===1?'<path d="M-2 -4 Q-11 -6 -10 -12 Q-3 -10 -2 -4 M2 2 Q11 0 11 -7 Q5 -6 2 2 M-2 9 Q-11 6 -11 0 Q-4 2 -2 9" fill="#087546"/>':"";
    return '<g transform="translate('+x+' '+y+') rotate('+tilt+')">'+leaves+
      '<rect x="'+(-w/2)+'" y="'+(-h/2)+'" width="'+w+'" height="'+h+'" rx=".55" fill="#00613b"/>'+
      '<path d="M-0.7 '+(-h*.4)+'v'+(h*.8)+'" stroke="#6abb65" stroke-width=".85"/>'+
      '<path d="M'+(-w*.67)+' 0h'+(w*1.34)+'" stroke="#003c27" stroke-width="1.7"/>'+
      '<path d="M'+(-w*.55)+' -1h'+(w*1.1)+'" stroke="#f9e7a9" stroke-width=".8"/></g>';
  }).join("")).join("");
}
export function symbol(t){
  const n=M.num(t);
  const tile=box("tile");
  tile.title=f(t);tile.setAttribute("aria-label",f(t));
  if(t<9)tile.append(b("一二三四五六七八九"[t]),el("i","","萬"));
  else if(t>=27){
    tile.classList.add("honor","t"+t);
    tile.append(t===33?el("i","white",""):"東南西北中發白"[t-27]);
  }else{
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 24 34");
    svg.setAttribute("aria-hidden","true");
    tile.classList.add(t<18?"coins":"bamboo");
    svg.innerHTML=t<18?coinFace(n):bambooFace(n);
    const label=el("span","mj-suit-name",f(t));
    label.setAttribute("aria-hidden","true");
    tile.append(svg,label);
  }
  return tile;
}
function tiles(list){return box("tiles",...list.map(symbol))}
const show=type=>{panel=type;render()};
const lobby=()=>window.CasinoShell.switchMode("mahjong");
function picker(){
  window.CasinoShell.setStats("桌规","4 种","模式","单机");
  const node=box("picker",small("JADE   •   PARLOR"),el("h2","","麻将馆"),box("subtitle","四种桌规独立存档　·　单机对战"));
  for(const mode of M.modes){
    const cfg=M.configs[mode];
    const btn=button(box("choice",b(cfg.name),small(cfg.desc)),()=>window.CasinoShell.switchMode(mode),"option");
    btn.dataset.mode=mode;
    btn.prepend(symbol(cfg.icon));
    btn.append(box("players",b(cfg.seats+" 人"),small(cfg.size+" 张")));
    node.append(btn);
  }
  node.append(small("入桌点「桌规」查看本桌胡牌和计分方式"));
  return node;
}
function ledger(){
  const rows=box("ledger");
  for(const p of s.players){
    const i=s.players.indexOf(p);
    rows.append(box("sum",seat(i)+(p.wins?" · 胡 "+p.wins+" 次":""),b(score(p.score-p.start)),small("累计 "+score(p.score))));
  }
  if(s.audit)rows.append(small("牌墙已空 · "+s.audit.map((x,i)=>seat(i)+["未清缺门","未听","已听或已胡"][x]).join("　")));
  if(s.fish!==null)rows.append(box("fish","摸鱼 ",symbol(s.fish),b("每家加付 "+(s.fish>=31?10:M.num(s.fish))+" 分")));
  for(const r of s.records.slice().reverse()){
    const label=r.type==="暗杠"&&s.phase!=="ended"&&r.i!==0?"暗牌":f(r.t);
    rows.append(box("entry",b(seat(r.i)+" "+r.type+" · "+label+"　+"+r.gain),
      small((r.from===null?"各家付":seat(r.from)+"付")+"　"+r.tags.map(([name,x])=>name+"×"+x).join(" "))));
  }
  if(!s.records.length)rows.append(small("本局还没有杠分或胡牌记录。"));
  return rows;
}
function guide(){
  const cfg=M.configs[s.mode];
  const sheet=box("sheet",button("‹　返回牌桌",()=>show("")),el("h2","",cfg.name+" · 本桌规则"));
  for(const txt of [...cfg.rules,
    "点一张手牌选中，再点同一张或「打出」。提示会选一张建议打出的牌。选牌后若能听，显示可胡的牌种。点各家的牌区可回看牌河和副露。",
    "普通胡每家 1 分。碰碰胡 ×2，七对、清一色或字一色 ×4。杠上开花、杠上炮、抢补杠、海底各 ×2。番型相乘，最高 32 倍。",
    s.mode==="mahstar"?"卡五星 ×2，小三元 ×4，大三元 ×8，手抓一 ×4。摸鱼另计。":s.mode==="mahclassic"?"十三幺 ×16，首局一号位坐庄。":s.mode==="mahred"?"无赖子 ×2，赖子不能在碰杠时替代实牌。":"手里四张相同的牌算带根 ×2，按本桌规则最多算一次。",
    "自摸三家付（三人桌两家付），点炮一家付，可一炮多响。过胡到自己摸牌后解除。胡牌优先，其次碰杠，再吃。",
    "暗杠各家付 2，明杠出牌者付 2，补杠各家付 1，可抢补杠。杠分即时结算。积分仅本桌有效，不计入酒馆金币。"
  ])sheet.append(el("p","",txt));
  sheet.append(button("知道了",()=>show(""),"gold"));
  return sheet;
}
function melds(p,i,ended=false){
  const node=box("melds");
  for(const m of p.melds)node.append(box("group",small(meldName[m.type]),
    i&&!ended&&m.type==="hidden"?b("▣ × 4"):tiles(m.tiles)));
  return node;
}
function inspect(ended){
  const wrap=box("sheet",ended?el("h2","",s.mode==="mahblood"?"血流结算":s.players.some(p=>p.wins)?"本局结算":"荒庄"):button("‹　回到牌桌",()=>show("")));
  if(ended&&net){
    const tool=box("tool",button("房间",()=>show("room")));
    if(net.host)tool.append(button("换玩法",net.back),button("下一局",net.next,"gold"));
    else tool.append(small("等待房主开始下一局"));
    wrap.append(tool);
  }else if(ended)wrap.append(box("tool",button("换桌",lobby),button("下一局",()=>{
    s=M.fresh(s.mode,seed(),s);selected=[];panel="";auto=false;save();render();
  },"gold")));
  wrap.append(ledger());
  s.players.forEach((p,i)=>{
    wrap.append(box("label",b(seat(i)+(p.shown?" · 亮倒":"")),small("牌河 "+p.river.length+" 张")));
    if(ended||i===0||p.shown)wrap.append(tiles(p.hand));
    wrap.append(melds(p,i,ended),box("river",tiles(p.river)));
  });
  return wrap;
}
function save(){window.CasinoShell.saveTable(s.mode,M.snapshot(s))}
function action(op,arg){
  if(net){
    if(net.mine)net.action({action:op,arg,round:s.round,seq:s.seq});
    return;
  }
  M.play(s,op,arg);
  selected=[];save();render();
}
function activeHuman(){
  return s.phase!=="playing"||s.pos===0&&!s.players[0].locked;
}
function schedule(){
  if(net||!s||panel||s.phase==="ended"||document.hidden||(!auto&&activeHuman()))return;
  timer=setTimeout(()=>{
    const old=s.records.length;
    M.bot(s);selected=[];save();
    if(s.records.length!==old)window.CasinoSound?.playChip(155);
    render();
  },auto?95:s.players[0].locked?360:610);
}
document.addEventListener("visibilitychange",()=>{
  clearTimeout(timer);
  if(s&&!document.hidden)schedule();
});
function row(p,i){
  const who=p.who;
  const name=(net&&i?(who.isAI?"机 · "+seat(i):who.nickname):seat(i))+(s.dealer===i?" · 庄":"");
  const lack=p.lack>=0?"缺"+"万筒条"[p.lack]:"";
  const label=[lack,p.shown?"亮倒":p.wins?"胡×"+p.wins:"",score(p.score)].filter(Boolean).join(" ");
  const r=button(box("meta",b(name),small(label)),()=>show("inspect"),"seat");
  if(net?i===s.actor:i===s.pos&&s.phase==="playing")r.classList.add("acting");
  const river=p.river.slice(-9);
  const seen=box("seen");
  if(i&&!p.shown)seen.append(box("backs",...p.hand.map(()=>el("i",""))));
  if(!river.length&&!i&&!p.melds.length)seen.append(small("我的牌河　·　点此查看明细"));
  if(river.length)seen.append(box("river",tiles(river)));
  r.append(seen);
  if(p.melds.length||p.shown) {
    const text=p.melds.map(m=>m.type==="hidden"&&i?"暗杠":meldName[m.type]+(m.type==="chi"?m.tiles.map(f).join(""):f(m.tiles[0]))).join("　");
    r.lastChild.append(small(text));
    if(p.shown)r.lastChild.append(tiles(p.hand));
  }
  return r;
}
function pick(j,t) {
  if(s.phase==="exchange"){
    if(selected.includes(j))selected=selected.filter(x=>x!==j);
    else if(!selected.length||M.family(s.players[0].hand[selected[0]])!==M.family(t))selected=[j];
    else if(selected.length<3)selected.push(j);
    else selected=[...selected.slice(1),j];
  }else if(selected.includes(j))return action("discard",t);
  else selected=[j];
  render(true);
}
function hint(){
  const p=s.players[0];
  selected=[];
  if(s.phase==="exchange"){
    for(const t of M.suggestExchange(p))selected.push(p.hand.findIndex((x,i)=>x===t&&!selected.includes(i)));
  }else selected=[p.hand.indexOf(M.suggest(s))];
  render(true);
}
function buttons(controls,ops){
  for(const op of ops){
    const t=+op.slice(3);
    const title=op.startsWith("chi")?"吃 "+[t,t+1,t+2].map(M.num).join(""):
      op.startsWith("hidden")?"暗杠 "+f(+op.slice(6)):op.startsWith("added")?"补杠 "+f(+op.slice(5)):
      ({hu:s.phase==="claim"?"胡":"自摸",pong:"碰",open:"杠"})[op];
    const item=button(title,()=>action(op),op==="hu"?"gold":"btn");
    item.dataset.op=op;
    controls.append(item);
  }
}
function controls(){
  const p=s.players[0], bar=box("actions"), info=box("prompt");
  const list=p.hand;
  if(net&&!net.mine){
    const doing={exchange:"换三张",lack:"定缺",claim:"响应",playing:"出牌"};
    info.append(b("等待"+seat(s.actor)+doing[s.phase]+"…"));
  }else if(auto)info.append("托管中 · 点「接管」恢复手动");
  else if(s.phase==="exchange"){
    info.append(b("换三张 · "+hintName[s.direction-1])," 选同门牌 "+selected.length+" / 3");
    bar.append(button("建议",hint,"hint"),button("确定换牌",()=>action("exchange",selected.map(j=>list[j])),"gold",selected.length!==3));
  }else if(s.phase==="lack"){
    info.append("换来 "+s.exchange.map(f).join(" ")+"　选一门定缺");
    for(const i of [0,1,2])bar.append(button("缺"+"万筒条"[i],()=>action("lack",i),M.familyMin(p)===i?"gold":"btn"));
  }else if(s.phase==="claim"){
    info.append(b(seat(s.pending.from)+(s.pending.rob?"补杠 ":"打出 ")+f(s.pending.t)),"　请响应");
    buttons(bar,s.pending.ops);
    bar.append(button("过",()=>action("pass"),"pass"));
  }else if(p.locked||s.pos!==0){
    info.append(p.locked?(p.shown?"已亮倒":"已胡牌")+" · 自动摸打，能胡必胡":seat(s.pos)+"正在出牌…");
    if(p.locked)info.append(small("点托管可加速到本局结束"));
  }else{
    const ops=M.own(s), t=list[selected[0]];
    const h=list.filter((_,i)=>i!==selected[0]);
    const w=selected.length?M.waits(s,p,h):[];
    if(w.length)info.append(b("打 "+f(t)+"　听 "+w.map(f).join(" ")));
    else if(selected.length)info.append("已选 "+f(t)+"　再点一次打出");
    else if(ops.includes("hu"))info.append(b("可以自摸！"));
    else if(list.some(x=>M.family(x)===p.lack))info.append("定缺优先 · 请先打完"+"万筒条"[p.lack]+"子");
    else info.append("轮到你 · 点牌选中，再点打出");
    buttons(bar,ops);
    if(s.mode==="mahstar"&&w.length&&s.wall.length)bar.append(button("亮倒",()=>action("show",t),"gold"));
    bar.append(button("提示",hint,"hint"),button("打出",()=>action("discard",t),"gold discard",!selected.length));
  }
  const hand=box("hand");
  const turn=(!net||net.mine)&&s.phase==="playing"&&s.pos===0&&!p.locked;
  const can=turn?M.allowed(s):[];
  const drawn=s.pos===0&&s.drawn!==null?p.hand.lastIndexOf(s.drawn):-1;
  const order=list.map((_,j)=>j).filter(j=>j!==drawn);
  if(drawn!==-1)order.push(drawn);
  for(const j of order){
    const t=list[j];
    const card=button(symbol(t),()=>pick(j,t),"tileBtn",auto||(net&&!net.mine)||!(s.phase==="exchange"||turn&&can.includes(t)));
    card.dataset.tile=t;
    card.setAttribute("aria-pressed",String(selected.includes(j)));
    card.setAttribute("aria-label",f(t));
    if(s.mode==="mahred"&&t===31)card.classList.add("wild");
    if(j===drawn)card.classList.add("drawn");
    hand.append(card);
  }
  return box("controls",info,hand,bar);
}
function table(){
  const nav=net?box("tool",button("房间",()=>show("room")),button("桌规",()=>show("guide")),
    button("明细",()=>show("inspect")),box("timer","")):
    box("tool",button("换桌",lobby),button("桌规",()=>show("guide")),
    button("明细",()=>show("inspect")),button(auto?"接管":"托管",()=>{auto=!auto;selected=[];render()},"auto"));
  const center=box("center",box("compass","東南西北"[(s.players.length-s.dealer)%s.players.length]),
    box("current",b("第 "+s.round+" 局 · 余 "+s.wall.length+" 张"),
    small(s.last?seat(s.last.from)+" "+s.last.action+" "+f(s.last.t):s.phase==="exchange"?"开局换牌":"庄家先行")));
  if(s.last)center.append(symbol(s.last.t));
  const num=s.records.length;
  if(num){
    const r=s.records[num-1];
    center.append(box("latest",b(seat(r.i)+" "+r.type),small("+"+r.gain+" 分")));
  }
  const felt=box("felt",...s.players.slice(1).map((p,i)=>row(p,i+1)),center,row(s.players[0],0));
  const board=box("table",nav,felt,controls());
  if(net){
    board.dataset.phase=s.phase;
    board.dataset.turn=net.mine?"you":"others";
    board.dataset.seq=s.seq;
    board.dataset.round=s.round;
    board.setAttribute("aria-label",M.configs[s.mode].name+" · 联机第 "+s.round+" 局");
  }
  return board;
}
function render(preserve=false){
  clearTimeout(timer);
  const scroll=preserve?host.scrollTop:0;
  if(!s){host.replaceChildren(picker());return}
  const p=s.players[0];
  if(!net)window.CasinoShell.setStats("第 "+s.round+" 局",score(p.score)+" 分","牌墙",s.wall.length+" 张");
  const page=panel==="room"?roomPanel():panel==="guide"?guide():panel==="inspect"?inspect(false):s.phase==="ended"?inspect(true):table();
  host.replaceChildren(page);host.scrollTop=scroll;
  if(net)updateClock();
  schedule();
}

// Drive the same controls from an authoritative private seat view. Rotate
// public seat indices once here so the local hand is always at the bottom.
function relative(state){
  const t=state.table,n=t.players.length,me=state.mySeat;
  const index=i=>i==null||i<0?i:(i+n-me)%n;
  const players=Array.from({length:n},(_,i)=>{
    const k=(i+me)%n,p=t.players[k],who=state.seats.find(x=>x.seatIndex===k);
    const hand=i&&!p.shown&&t.phase!=="ended"?Array(p.count).fill(null):p.hand;
    return {...p,hand,who};
  });
  return {...t,players,wall:{length:t.remaining},dealer:index(t.dealer),pos:index(t.pos),actor:index(t.actor),
    pending:t.pending&&{...t.pending,from:index(t.pending.from)},
    last:t.last&&{...t.last,from:index(t.last.from)},
    records:t.records.map(r=>({...r,i:index(r.i),from:index(r.from)})),
    audit:t.audit&&players.map((_,i)=>t.audit[(i+me)%n])};
}
function roomPanel(){
  const sheet=box("sheet",button("‹　回到牌桌",()=>show("")),el("h2","",M.configs[s.mode].name+" · "+net.state.roomCode));
  sheet.append(small(net.state.roomSaved?"已云存 · 返回主菜单后可用同一账号续局，主动退出将放弃座位。":
    "本桌只计积分。房间由房主服务托管，离开前请确认是否保留座位。"));
  s.players.forEach((p,i)=>{
    const w=p.who;
    sheet.append(box("sum",seat(i)+" · "+w.nickname,b(score(p.score)),small(
      w.isAI?"电脑":(w.isHost?"房主 · ":"")+(w.connected?"在线":"掉线托管"))));
  });
  if(net.host)sheet.append(button("全桌返回大厅",net.back));
  sheet.append(button("退出房间",net.quit));
  return sheet;
}
function updateClock(){
  const badge=host.querySelector(".mj-timer");
  if(!badge||!net)return;
  const deadline=net.state.turnDeadlineTs;
  badge.textContent=deadline?Math.max(0,Math.ceil((deadline-net.now())/1000))+" 秒":
    net.state.roomSaved?"已云存":"积分桌";
}
export function mahjongTable(root,callbacks){
  host=root;
  net={...callbacks};
  auto=false;selected=[];panel="";s=null;
  const clock=setInterval(updateClock,300);
  return {
    render(state){
      const changed=!s||state.table.seq!==s.seq||state.table.round!==s.round;
      net.state=state;
      net.host=state.hostId===state.myPlayerId;
      net.mine=state.legalActions.isMyTurn;
      if(changed){
        selected=[];
        if(net.mine||state.phase==="ended"||s?.round!==state.handNo)panel="";
        if(net.mine)window.CasinoSound?.playChip(140);
      }
      s=relative(state);
      render(!!panel);updateClock();
    },
    destroy(){
      clearInterval(clock);clearTimeout(timer);
      root.replaceChildren();net=null;s=null;selected=[];panel="";
      host=document.getElementById("mahjong-view");
    }
  };
}
export const MahjongGame={
  init(saved,mode){
    auto=false;selected=[];panel="";
    s=mode?(saved?M.restore(saved,mode):M.fresh(mode,seed())):null;
    if(s)save();
    render();
  },
  destroy(){
    clearTimeout(timer);s=null;host.replaceChildren();
  }
};
