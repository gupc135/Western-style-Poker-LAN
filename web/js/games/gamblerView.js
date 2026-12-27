import "./gamblerCore.js";

const G = globalThis.GamblerCore;
const root = document.getElementById("gambler-view");
let run, sheet, flash, board;
function el(tag, cls, ...items) {
  const node=document.createElement(tag);
  node.className=cls;
  node.append(...items);
  return node;
}
const box=(cls,...items)=>el("div","rg-"+cls,...items);
const b=text=>el("strong","",text);
const fine=text=>el("small","",text);
function button(cls,text,callback,disabled=false) {
  const node=el("button","rg-"+cls,text);
  node.type="button";
  node.disabled=disabled;
  node.onclick=()=>{
    if(!root.contains(node)||!run)return;
    window.CasinoSound?.playChip(100);
    callback();
  };
  return node;
}
function persist() {
  window.CasinoShell.saveTable("gambler",G.snapshot(run));
}
function newRun() {
  run=G.fresh(crypto.getRandomValues(new Uint32Array(1))[0]);
  sheet=null;
  persist();
  render();
}
function act(move) {
  G.advance(run,move);
  persist();
  flash=move[0]==="p"||move==="spin";
  render();
  flash=false;
}
function toggle(id) {
  const marks=run.marks;
  if(marks.includes(id)) marks.splice(marks.indexOf(id),1);
  else {
    if(marks.length===2) marks.shift();
    marks.push(id);
  }
  persist();
  render(true);
}
function openSheet(type) {
  sheet=type;
  render();
}
function wheel() {
  const dial=box("drum");
  dial.setAttribute("aria-hidden","true");
  for(let i=0;i<6;i++) {
    const pos=(i+run.barrel)%6;
    const t=G.barrels[run.wheel[pos]];
    const hole=box("hole"+(i===0?" now":i===1?" next":""),t[2]);
    const angle=i*Math.PI/3;
    hole.style.left=(50+32*Math.sin(angle))+"%";
    hole.style.top=(50-32*Math.cos(angle))+"%";
    dial.append(hole);
  }
  dial.append(box("hub","✦"));
  return dial;
}
function trail() {
  const node=box("trail");
  G.places.forEach((name,i)=>{
    const done=run.history[i]?.score>=run.history[i]?.target;
    node.append(el("span",done?"done":run.round===i+1?"hot":"",done?"✓":i===5?"★":String(i+1)));
  });
  return node;
}
function welcome() {
  const section=box("welcome",fine("THE LAST SALOON"),el("h2","","荒野赌徒"),
    box("sub","六桌闯关　✦　每桌六手"),trail(),
    box("paper",b("七张留二，五张出手"),el("p","","点两张牌留到下一手。让它们凑成对子、顺子等牌型，接力就有加分。再看准弹巢，冲过目标分！")),
    box("label","选择一位牌手出发"));
  G.roles.forEach(([name,text,sign],i)=>{
    const pick=button("role",box("roleText",b(name),fine(text)),()=>act("role"+i));
    pick.dataset.role=i;
    pick.prepend(box("emblem",sign));
    pick.append(b("›"));
    section.append(pick);
  });
  return section;
}
function scoreLine(p) {
  return p.lines.map(([name,n])=>name+" +"+n).join("　");
}
function playing() {
  const s=run;
  const current=G.barrels[s.wheel[s.barrel]],next=G.barrels[s.wheel[(s.barrel+1)%6]];
  const p=G.preview(s,s.marks);
  const left=6-s.turn,final=left===0;
  const bar=box("bar");
  const portion=el("i","");portion.style.width=Math.min(100,100*s.score/s.target)+"%";
  const pending=el("i","pending");pending.style.width=Math.min(100-s.score/s.target*100,(p?.sum||0)/s.target*100)+"%";
  bar.append(portion,pending);
  const top=box("status",
    box("town",fine((s.risk?"险路":"第 "+s.round+" 桌")+" · "+(s.round===6?"终局":"第 "+s.turn+" 手 / 6")),
      b(G.places[s.round-1])),
    box("score",b(String(s.score)),fine(" / "+s.target+" 分")));
  const header=box("ledger",top,bar,trail());
  const spin=button("spin","转一格 · "+s.spins,()=>act("spin"),!s.spins);
  const drum=box("wheel",wheel(),box("condition",
    box("bonus",b(current[0]),el("em","","+"+current[3])),fine(current[1]),
    box("upcoming",final?"最后一手":("下格　"+next[2]+" "+next[0]))),spin);
  if(p?.hit)drum.classList.add("match");
  if(flash)drum.classList.add("fired");
  const last=s.last?button("receipt","上手　"+G.names[s.last.kind]+(s.last.link?" · 接力":"")+"　+"+s.last.sum+"　›",()=>openSheet("receipt")):fine("首次出牌后开启接力");
  const peek=box("peek",last);
  if(!final){
    const visible=box("revealed",fine("下手补牌"));
    for(const id of s.deck.slice(0,2))visible.append(el("span",red(id)?"red":"",G.card(id)));
    peek.append(visible);
  } else peek.append(b("决胜手"));
  const hand=box("cards");
  for(const id of s.cards){
    const marked=s.marks.includes(id),relay=s.carry.includes(id);
    const node=button("card","",()=>toggle(id));
    node.dataset.card=id;
    node.setAttribute("aria-pressed",String(marked));
    node.setAttribute("aria-label",G.card(id)+(relay?" 接力牌":"")+(marked?" 已留":""));
    if(red(id))node.classList.add("red");
    if(relay)node.classList.add("came");
    if(p?.counted.includes(id))node.classList.add("scored");
    node.append(b(G.face(id)),el("span","",G.suit(id)),fine(marked?(final?"弃":"留"):relay?"接":""));
    hand.append(node);
  }
  const remain=s.target-s.score;
  const message=p?box("result",box("points",b(G.names[p.kind]+"　+"+p.sum),
    el("span","",p.sum>=remain?"达标！":"还差 "+(remain-p.sum)+" 分")),
    fine(scoreLine(p))):box("result",b(final?"点两张不出的牌":"点两张留给下一手"),fine(
      s.carry.length?"青色标「接」的旧牌参与成牌，单张 +6，双张 +16":"其余五张打出。金色标记留牌，再点可取消。"));
  const hint=button("hint","提示",()=>{ s.marks=G.suggest(s);persist();render(true); });
  const fire=button("fire",p?"出牌　+"+p.sum:(final?"选弃牌 ":"选留牌 ")+s.marks.length+" / 2",()=>act(G.shot(s)),!p);
  const clear=button("clear","清选",()=>{s.marks=[];persist();render(true);},!s.marks.length);
  return box("play",header,drum,peek,hand,message,box("actions",clear,hint,fire));
}
function red(id){return "♥♦".includes(G.suit(id))}
function supply(){
  const s=run;
  const record=s.history.at(-1);
  const list=box("shop",fine("POST  /  0"+s.round),el("h2","","驿站补给"),
    box("sub",G.places[s.round-1]+"　"+s.score+" / "+s.target+" 分　银票 +"+record.pay),
    button("receipt","尾手 "+G.names[s.last.kind]+"  +"+s.last.sum+"　查看结算 ›",()=>openSheet("receipt")),
    box("label","银票 "+s.cash+"　·　选购一件，整趟生效"));
  s.offers.forEach((id,i)=>{
    const [name,text,cost]=G.gear[id];
    const item=button("goods",box("roleText",b(name),fine(text)),()=>act("buy"+i),cost>s.cash);
    item.append(b(cost+" 票"));
    list.append(item);
  });
  list.append(box("pair",button("plain",s.refreshed?"已换货":"换货 · 2 票",()=>act("refresh"),s.refreshed||s.cash<2),
    button("plain","不买，继续 ›",()=>act("skip"))));
  return list;
}
function route(){
  const s=run;
  return box("route",fine("CHOOSE YOUR TRAIL"),el("h2","","下一站 · "+G.places[s.round]),trail(),
    box("paper",b("携带 "+s.kit.length+" 件装备　·　"+s.cash+" 银票"),fine(s.kit.map(i=>G.gear[i][0]).join(" ／ ")||"轻装上路")),
    button("way",box("roleText",b("河谷大道　"+G.goal(s.round+1,false)+" 分"),fine("标准目标，过关至少领 4 张银票")),()=>act("safe")),
    button("way risk",box("roleText",b("悬赏险路　"+G.goal(s.round+1,true)+" 分"),fine("多挣 3 票，往后每次接力再加 2 分")),()=>act("risk")));
}
function end() {
  const s=run,won=s.phase==="won";
  const node=box("end",fine(won?"LEGEND OF THE WEST":"END OF THE TRAIL"),
    el("h2","",won?"酒馆传奇":"止步"+G.places[s.round-1]),trail(),
    b(won?"六桌全部达标":"还差 "+(s.target-s.score)+" 分"),
    button("receipt","尾手 "+G.names[s.last.kind]+"  +"+s.last.sum+"　查看结算 ›",()=>openSheet("receipt")),
    box("paper",b("总分 "+s.total+"　·　最高单手 "+s.peak),fine("留牌接力 "+s.relays+" 次　·　命中弹巢 "+s.hits+" 次")));
  for(const [i,r] of s.history.entries())node.append(box("row",G.places[i]+(r.risk?" · 险路":""),b(r.score+" / "+r.target)));
  node.append(button("fire","再来一趟",newRun));
  return node;
}
function overlay() {
  const s=run, close=()=>openSheet(null);
  const page=box("help",button("plain","‹　回到旅程",close));
  if(sheet==="receipt"){
    page.append(el("h2","","上手结算"),b(s.last.five.map(G.card).join("　")));
    for(const [name,n] of s.last.lines) page.append(box("row",name,b("+"+n)));
    page.append(box("row","合计",b("+"+s.last.sum)));
  } else if(sheet==="bag"){
    page.append(el("h2","",G.roles[s.role][0]),fine(G.roles[s.role][1]),b("局内银票 "+s.cash+"　·　总分 "+s.total),
      fine("险路徽章 "+s.history.filter(r=>r.risk).length+" 枚，每枚为后续接力加 2 分。"));
    if(!s.kit.length)page.append(box("paper","过关后可在驿站用银票换装备。"));
    for(const id of s.kit)page.append(box("paper",b(G.gear[id][0]),fine(G.gear[id][1])));
    page.append(button("plain","放弃本趟",()=>openSheet("confirm")));
  } else if(sheet==="confirm") {
    page.append(b("放弃后将重置本趟分数、装备和银票。"),button("fire","确认重新出发",newRun));
  } else {
    page.append(el("h2","","赌徒手册"));
    for(const [title,text] of [
      ["① 七张留二","点两张留牌，打出另外五张。补五张前能预见其中两张。每桌最多六手，最后一手选两张弃掉。"],
      ["② 让旧牌得分","上手留下的牌标「接」。参与牌型的牌下方有金线，含一张旧牌加 6 分，两张加 16 分。对子旁的散牌不算，高牌只算最大的一张。"],
      ["③ 看准弹巢","顶部亮格是当前奖励。每手后转一格，右上方为下格。点「转一格」可提前跳过当前格，不消耗出牌次数。弹巢和接力能同时得分。"],
      ["④ 六桌闯关","提前达标每省一手多得 1 张银票。买装备、选路线，过第五桌后直奔决战。银票只在本趟使用，进度随操作自动保存。"],
    ])page.append(box("paper",b(title),fine(text)));
    G.names.forEach((name,i)=>page.append(box("row",name,b(G.points[i]+" 分"))));
    page.append(button("plain","回到旅程",close));
  }
  return page;
}
function render(preserve=false) {
  const top=preserve?root.scrollTop:0;
  const s=run;
  const controls=box("nav",button("plain","玩法",()=>openSheet("guide")));
  if(s.round) controls.append(button("plain","行囊 "+s.kit.length+"　·　银票 "+s.cash,()=>openSheet("bag")));
  else controls.append(b("✦　西部手记　✦"));
  const scene={ready:welcome,playing,shop:supply,route,lost:end,won:end}[s.phase];
  board=box("board",...(sheet?[overlay()]:[controls,scene()]));
  root.replaceChildren(board);
  root.scrollTop=top;
  window.CasinoShell.setStats("旅程",s.round?s.round+" / 6":"待出发","累计",s.total+" 分");
}
export const GamblerGame={
  init(saved) {
    if(!saved)return newRun();
    run=G.restore(saved);
    sheet=null;
    render();
  },
  destroy() {
    root.replaceChildren();
    run=null;
    board=null;
    sheet=null;
  }
};
