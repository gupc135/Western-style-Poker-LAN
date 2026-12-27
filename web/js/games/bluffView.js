import "./bluffCore.js";
const B=globalThis.BluffCore;
export const BluffModes=B.modes;
const shell=()=>window.CasinoShell;
const seed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
function el(tag,cls,...kids){
  const n=document.createElement(tag);
  n.className="bf-"+cls;
  n.append(...kids);return n;
}
const div=(cls,...kids)=>el("div",cls,...kids);
const note=text=>el("small","note",text);
const title=text=>el("strong","title",text);
function button(label,fn,kind="btn",disabled=false){
  const b=el("button",kind,label);
  b.type="button";b.disabled=disabled;
  b.onclick=()=>{if(b.isConnected&&!disabled){shell().sound?.playChip(110);fn()}};
  return b;
}
function wheel(used,mark=false){
  const n=div("wheel",el("b","star",mark?"✕":"★"));
  for(let k=0;k<6;k++){
    const hole=el("i",k<used?"spent":"hole");
    hole.style.setProperty("--k",k);n.append(hole);
  }
  n.setAttribute("aria-label",mark?"已出局":"还剩 "+(6-used)+" 格");
  return n;
}
function die(d,hi=false){
  const n=div("die"+(hi?" lit":""));
  const pattern=[[],[4],[0,8],[0,4,8],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]][d];
  for(const pos of pattern){
    const pip=document.createElement("i");
    pip.style.gridArea=Math.floor(pos/3)+1+" / "+(pos%3+1);n.append(pip);
  }
  n.setAttribute("aria-label",d+" 点");
  return n;
}
function picker(){
  const sheet=div("picker",div("cap","✦　HIGH BLUFF　✦"),el("h2","headline","吹牛B"),
    note("四人入座　·　下家质疑　·　最后一人胜出"));
  const choices=div("choices");
  for(const mode of B.modes){
    const cards=mode==="bluffcard";
    const sample=cards?div("samples",...["A","★","K"].map(x=>div("face",x))):
      div("samples",die(5,true),die(1),die(4,true));
    const b=button(div("choice",sample,title(cards?"暗扣纸牌":"吹牛骰子"),
      note(cards?"藏起假牌，骗过下家":"越叫越高，随时开盅")),
      ()=>shell().switchMode(mode),"option");
    b.dataset.mode=mode;choices.append(b);
  }
  sheet.append(choices,note("两种玩法各自保存进度，登录后自动同步。"));
  return sheet;
}
function controller(root,net){
  let s=null,t=null,seat=0,game=null,selected=[],bid=[],panel="",timer,clock,auto=false;
  function name(i){
    if(i===seat)return "你";
    return net?game.seats.find(p=>p.seatIndex===i)?.nickname||"牌手"+(i+1):["你","铁皮杰克","红围巾","老怀特"][i];
  }
  const cards=()=>t.mode==="bluffcard";
  const mine=()=>seat===t.actor;
  const show=p=>{panel=p;render()};
  function reset(){
    selected=[];
    bid=t.mode==="bluffdice"&&t.step==="turn"?(B.claims(t)[0]||[]):[];
  }
  function save(){
    shell().saveTable(s.mode,B.snapshot(s));
  }
  function local(state){
    s=state;t=B.view(s,seat);reset();save();render();
  }
  function send(action,arg=[]){
    if(!mine())return;
    const m={action,arg,seq:t.seq,round:t.round};
    if(net)net.action(m);
    else{B.act(s,seat,m);local(s)}
  }
  function proof(r){
    const heading=name(r.by)+" 质疑 "+name(r.from);
    const sheet=div("proof",note(heading));
    if(cards()){
      sheet.append(div("samples",...r.proof.map(v=>div("face"+(v===r.target||v==="★"?"":" fake"),v))),
        note("目标 "+r.target+"　·　"+r.actual+" / "+r.count+" 张有效"));
    }else{
      const rows=div("revealed");
      r.proof.forEach((row,i)=>{
        if(!row.length)return;
        rows.append(div("roll",note(name(i)),...row.map(d=>die(d,d===1||d===r.face))));
      });
      sheet.append(rows,note("叫 "+r.count+" 个 "+r.face+" 点　·　实际 "+r.actual+" 个（含幺点）"));
    }
    sheet.append(title(name(r.loser)+(r.loser===r.by?" 质疑失败":" 被揭穿了")));
    return sheet;
  }
  function sheet(){
    const page=div("sheet",button("‹　回到桌上",()=>show("")),title(
      panel==="guide"?B.configs[t.mode].name:panel==="room"?"房间 "+game.roomCode:"上一轮揭晓"));
    if(panel==="guide"){
      const rules=cards()?[
        "四种牌面 A、K、Q、J 各 5 张，另有 4 张百搭警星。每轮随机指定一种目标，每人发 5 张，余牌封存。",
        "每手暗扣 1～3 张，声称全部是目标牌。下家可继续扣牌，或只翻上一手。混入一张假牌即被揭穿，全部符合则质疑者输。",
        "空手跳过，若只剩一人持牌，必须质疑上一手。"
      ]:[
        "每轮每人暗摇 4 颗骰子。叫全桌至少有几个某点数，从 2 个起叫，可叫 2～6 点。幺点算百搭。",
        "加叫时增加数量，或同数量提高点数。也可开盅质疑上家。达到或超过叫数则质疑者输，否则上家输。叫到上限必须开盅。"
      ];
      for(const r of [...rules,"每人有一只六格通缉轮，随机一格藏有通缉令。输家按顺序转一格，命中即出局，安全则剩余格数减少。每次揭晓后重新发牌或摇骰，由输家或其下一位在桌者先手。",
        "最后留桌者胜出，胜者 +3 分，其余各 −1 分，不影响酒馆金币。"])page.append(el("p","rule",r));
    }else if(panel==="room"){
      page.append(note(game.party?"聚会房 · 掉线保座 3 分钟，超时本局作废，房主离线自动转让。":game.roomSaved?"已云存 · 返回主菜单可保留座位，主动退出会放弃座位。":"局域网或游客桌 · 房主服务停止后牌局结束。"));
      for(const p of game.seats)page.append(div("line",p.nickname,note(p.isAI?"电脑":p.connected?"在线":game.party?"保座中":"托管"),t.players[p.seatIndex].score+" 分"));
      if(game.party)page.append(button("聚会战报",net.party));
      else if(game.hostId===game.myPlayerId)page.append(button("全桌返回大厅",net.back));
      page.append(button("退出房间",net.quit,"danger"));
    }else if(t.reveal)page.append(proof(t.reveal),note(t.reveal.result==="out"?"抽到通缉令，出局":"安全过关"));
    return page;
  }
  function rivals(){
    return div("rivals",...[1,2,3].map(k=>{
      const i=(seat+k)%4,p=t.players[i];
      return div("rival"+(p.out?" out":t.actor===i?" active":""),title(name(i)),note(
        p.out?"已出局":(t.actor===i?"▶ ":"")+p.count+(cards()?" 张":" 骰")+" · 余 "+(6-p.used)+" 格"));
    }));
  }
  function recap(){
    const r=t.reveal;
    return r&&r.result!=="pending"?button("上轮 · "+name(r.loser)+(r.result==="out"?" 出局":" 安全")+"　›",()=>show("proof"),"link"):null;
  }
  function board(){
    const p=t.players[seat],r=t.reveal;
    if(t.phase==="ended"){
      const win=t.players.findIndex(x=>!x.out);
      const page=div("end",wheel(t.players[win].used),title(name(win)+" 留到了最后"),note("本局已结算 · 仅计桌分"));
      for(let i=0;i<4;i++)page.append(div("line",name(i),note(i===win?"+3 分":"−1 分"),"共 "+t.players[i].score+" 分"));
      if(!net)page.append(button("再来一局",()=>{auto=false;local(B.fresh(t.mode,seed()))},"gold"));
      else page.append(game.hostId===game.myPlayerId?button("再来一局",net.next,"gold"):note("等待房主再开一局"));
      if(net&&game.party)page.append(button("聚会战报 · 换桌",net.party));
      if(recap())page.append(recap());
      return page;
    }
    if(t.step==="wheel"){
      const loser=t.players[r.loser];
      return div("showdown",proof(r),div("penalty",wheel(loser.used),note("通缉令概率　1 / "+(6-loser.used)),
        mine()?button("转动通缉轮",()=>send("spin"),"danger"):title("等"+name(r.loser)+"转轮")));
    }
    const l=t.last;
    const center=div("center",div("emblem",wheel(p.used,p.out),note(p.out?"观战":"你的通缉轮")),
      div("claim",div("cap",cards()?"目标牌　"+t.target+"　·　★ 百搭":"幺点百搭　·　全桌 "+t.players.reduce((a,b)=>a+b.count,0)+" 骰"),
        title(l?name(l.from)+(cards()?" 扣了 "+l.count+" 张 "+t.target:" 叫 "+l.count+" 个 "+l.face+" 点"):"等"+name(t.actor)+"先"+(cards()?"扣牌":"叫点")),
        note(p.out?"你已出局，正在观战":mine()?(t.forced?"已到上限，必须质疑":cards()?"选 1～3 张扣下，或质疑上家":"提高叫价，或质疑上家"):"轮到 "+name(t.actor))));
    const recent=recap();if(recent)center.lastChild.append(recent);
    const controls=div("controls");
    if(!p.out){
      if(cards()){
        const hand=div("hand");
        for(const id of p.hand){
          const v=B.card(id),chosen=selected.includes(id);
          const b=button(div("face"+(v===t.target||v==="★"?" good":""),v),
            ()=>{selected=chosen?selected.filter(n=>n!==id):selected.concat(id);render()},
            "card"+(chosen?" selected":""),!mine()||t.forced||!chosen&&selected.length>=3);
          b.setAttribute("aria-pressed",String(chosen));hand.append(b);
        }
        controls.append(hand);
      }else{
        controls.append(div("hand",...p.hand.map(d=>die(d,d===1))));
        if(mine()&&!t.forced){
          const options=B.claims(t);
          const faces=div("faces",button("−",()=>{bid=options.filter(c=>c[0]===bid[0]-1).pop();render()},"btn",bid[0]===options[0][0]),
            title(bid[0]+" 个"),button("＋",()=>{bid=[bid[0]+1,bid[1]];render()},"btn",bid[0]===options[options.length-1][0]));
          for(let d=2;d<=6;d++){
            const b=button(die(d),()=>{bid=[bid[0],d];render()},"pip"+(bid[1]===d?" chosen":""),!options.some(c=>c[0]===bid[0]&&c[1]===d));
            b.setAttribute("aria-label",d+" 点");faces.append(b);
          }
          controls.append(faces);
        }
      }
    }
    if(mine()){
      const row=div("actions");
      if(l)row.append(button(cards()?"质疑 · 翻牌":"质疑 · 开盅",()=>send("call"),"danger"));
      if(!t.forced)row.append(cards()?button(selected.length?"暗扣 "+selected.length+" 张":"请选择手牌",()=>send("lay",selected),"gold",!selected.length):
        button("叫 "+bid[0]+" 个 "+bid[1]+" 点",()=>send("bid",bid),"gold"));
      controls.append(row);
    }
    return div("play",center,controls);
  }
  function updateClock(){
    const badge=root.querySelector(".bf-clock");
    if(badge&&game)badge.textContent=game.turnDeadlineTs?Math.max(0,Math.ceil((game.turnDeadlineTs-net.now())/1000))+" 秒":game.roomSaved?"已云存":"积分桌";
  }
  function render(){
    clearTimeout(timer);
    if(!t){root.replaceChildren(picker());return}
    if(!net)shell().setStats("第 "+t.deal+" 轮",cards()?"暗扣纸牌":"吹牛骰子","通缉轮",t.players[seat].out?"出局":"余 "+(6-t.players[seat].used)+" 格");
    const toolbar=div("bar",net?button("房间",()=>show("room")):button("换桌",()=>shell().switchMode("bluff")),
      note("第 "+t.deal+" 轮"),net?div("clock"):button(auto?"接管":"托管",()=>{auto=!auto;render()}),
      button("桌规",()=>show("guide")));
    const page=panel?sheet():div("table",toolbar,rivals(),board());
    Object.assign(page.dataset,{mode:t.mode,seq:t.seq,round:t.round,step:t.step,turn:mine()?"you":"others"});
    root.replaceChildren(page);updateClock();
    if(!net&&!panel&&t.phase!=="ended"&&(!mine()||auto)){
      timer=setTimeout(()=>{
        if(!s)return;
        B.act(s,s.actor,B.suggest(s));local(s);
      },t.players[seat].out?240:t.step==="wheel"?1850:820);
    }
  }
  if(net)clock=setInterval(updateClock,300);
  return {
    init(saved,mode){if(mode)local(saved?B.restore(saved,mode):B.fresh(mode,seed()));else render()},
    render(state){
      const changed=!t||state.table.seq!==t.seq||state.table.round!==t.round;
      game=state;t=state.table;seat=state.mySeat;
      if(changed){reset();if(mine()||t.phase==="ended"||panel==="proof")panel="";if(mine())shell().sound?.playChip(140)}
      render();
    },
    destroy(){clearTimeout(timer);clearInterval(clock);root.replaceChildren();s=t=game=null}
  };
}
let solo;
export const BluffGame={
  init(saved,mode){solo=controller(document.getElementById("bluff-view"));solo.init(saved,mode)},
  destroy(){solo?.destroy();solo=null}
};
export const bluffTable=controller;
