import "./guandanCore.js";
import "./bridgeCore.js";
const { BridgeEngine, bidName, contractName, directions, strains } = globalThis.BridgeRules;

const gd = globalThis.GuandanRules;
const suits = ["♠","♥","♣","♦"];
const positions = ["头游","二游","三游","末游"];
function node(cls, text, tag = "div") {
  const n = document.createElement(tag);
  n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function line(cls, ...children) {
  const n = node(cls);
  n.append(...children.filter(Boolean));
  return n;
}
function button(title, onClick, cls = "", disabled = false) {
  const n = node("pt-btn " + cls, title, "button");
  n.type = "button";
  n.onclick = onClick;
  n.disabled = disabled;
  return n;
}
function help(title, notes) {
  const dialog = node("pt-guide", null, "dialog");
  dialog.append(node("",title,"h3"), ...notes.map(note=>node("",note,"p")),
    button("回到牌桌",()=>dialog.close(),"pt-gold"));
  dialog.addEventListener("close",()=>dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
function face(c, symbols) {
  return c.s===4 ? gd.faces[c.r] : symbols[c.s]+gd.faces[c.r];
}
function red(c, symbols) {
  return c.r===17 || ["♦","♥"].includes(symbols[c.s]);
}
function minis(cards, symbols) {
  const row = node("pt-minis");
  for (const c of cards) row.append(node(red(c,symbols)?"pt-red":"",face(c,symbols),"span"));
  return row;
}
// Overlap large hands only within a row. The entire visible corner is tappable.
function handRows(cards, symbols, selected, allowed, choose, level) {
  const hand = node("pt-hand");
  const rows = Math.ceil(cards.length / 14);
  const count = Math.ceil(cards.length / rows);
  for (let i=0; i<cards.length; i+=count) {
    const part = cards.slice(i,i+count), row = node("pt-row");
    row.style.setProperty("--count",part.length);
    for (const c of part) {
      const wild = level && gd.wild(c,level);
      const b = button("",()=>choose(c.id),"pt-card",!allowed(c));
      b.dataset.card = c.id;
      b.setAttribute("aria-label",face(c,symbols)+(wild?" 逢人配":""));
      b.setAttribute("aria-pressed",selected.has(c.id));
      if (red(c,symbols)) b.classList.add("pt-red");
      if (wild) b.classList.add("pt-wild");
      b.append(node("",c.s===4?gd.faces[c.r][0]:gd.faces[c.r],"strong"),
        node("",symbols[c.s]||"王","span"));
      row.append(b);
    }
    hand.append(row);
  }
  return hand;
}
function header(title, detail, guide, room) {
  return line("pt-head",line("pt-legend",node("",title,"b"),node("",detail,"small")),
    room,button("玩法",guide,"pt-muted"));
}
const guideGd = ()=>help("掼蛋 · 对家搭档",[
  "你和对面组队。打完手牌争头游，搭档第二、第三或末游时分别升 3、2、1 级。打 A 时头游且搭档不垫底即可获胜。",
  "单张、对子、三张、三带对、五张顺子、三连对、两组三张连牌。跟出相同牌型并压过上家，也可过牌。有人出完且无人压过时，由搭档接风。",
  "红桃级牌可配非王牌。级牌仅次于王，组成顺子时按原点数。四王最大，同花顺压五张炸，六张炸压同花顺。点牌选中，再点取消。多种解释可点牌型切换。",
  "下一局自动进贡最大非逢人配的牌，受贡方选不超过 10 的非级牌归还。进贡方持两张大王可抗贡。",
  "联机娱乐房显示「已云存」时，返回主菜单可保留座位。全员断线后暂停，4 小时内用原账号重连。其他人还在玩时会托管。主动退出房间会放弃座位。"
]);
export function guandanTable(root, callbacks) {
  let state, selected = new Set(), choice = 0, hintIndex = 0, interval;
  function clear() {selected.clear();choice=0;hintIndex=0;}
  function render(s) {
    if (!state || s.handNo!==state.handNo || s.myCards.length!==state.myCards.length || s.phase!==state.phase) clear();
    state=s;
    clearInterval(interval);
    const me=s.mySeat, team=me%2, end=s.phase==="ended", give=s.phase==="returning";
    const mine=s.legalActions.isMyTurn, hand=s.myCards, lv=gd.faces[s.level];
    const table=node("pt-table pt-gd");
    table.dataset.phase=s.phase;
    table.dataset.turn=mine?"you":"others";
    const info="我方 "+gd.faces[s.teamLevels[team]]+"  ·  对方 "+gd.faces[s.teamLevels[1-team]]+(s.roomSaved?" · 已云存":"");
    table.append(header("第 "+s.handNo+" 局　打 "+lv,info,guideGd,
      callbacks.lobby && button("房间 "+s.roomCode,callbacks.lobby,"pt-muted")));
    const field=node("pt-field");
    for (const p of s.seats) {
      const i=p.seatIndex, rel=(i-me+4)%4;
      const place=s.out.indexOf(i);
      const name=["你","下家","搭档","上家"][rel];
      const seat=line("pt-seat pt-pos"+rel+(i===s.turnSeat?" pt-turn":"")+(rel%2===0?" pt-ally":""),
        node("",name+(rel?" · "+p.nickname:""),"b"),
        node("",(p.connected===false?"离线 · ":"")+(place<0?p.cardCount+" 张":positions[place])+"　"+p.chips+" 分","small"));
      if (s.moves[i]) seat.append(node("pt-move",s.moves[i].label));
      field.append(seat);
    }
    const center=node("pt-center");
    if (end) {
      center.append(node("",s.seats[me].winner?"我方胜出":"对方胜出","strong"),node("",s.message),
        node("",s.out.map(i=>s.seats[i].nickname).join(" › "),"small"));
    } else if (give) {
      center.append(node("","进贡 · 还牌","strong"),...s.exchanges.map(x=>node("",s.seats[x.from].nickname+" → "+
        s.seats[x.to].nickname+" "+face(x.card,suits)+(x.done?" ✓":""),"small")));
    } else if (s.lastPlay) {
      center.append(node("",s.seats[s.lastSeat].nickname+" · "+s.lastPlay.label,"strong"),minis(s.lastPlay.cards,suits));
    } else center.append(node("pt-emblem","♥ "+lv),node("",s.message,"small"));
    field.append(center);
    table.append(field);
    const clock=node("pt-clock","","span");
    if (!end && callbacks.now && s.turnDeadlineTs) {
      const tick=()=>{clock.textContent=" · "+Math.max(0,Math.ceil((s.turnDeadlineTs-callbacks.now())/1000))+" 秒";};
      tick();interval=setInterval(tick,500);
    }
    if (end) {
      const host=!callbacks.lobby || s.hostId===s.myPlayerId;
      table.append(line("pt-actions",callbacks.back && host && button("返回大厅",callbacks.back),
        host?button(s.matchWon?"新一场":"下一局",callbacks.next,"pt-gold"):node("","等待房主开下一局")));
    } else {
      const chosen=hand.filter(c=>selected.has(c.id));
      const options=give?[]:gd.plays(chosen,s.level,s.lastPlay,true).sort((a,b)=>b.tier-a.tier||b.strength-a.strength);
      const move=options[choice % options.length];
      const status=mine?(give?"选一张还牌":s.lastPlay?"轮到你跟牌":"由你领出"):"等待"+s.seats[s.turnSeat].nickname;
      const detail=give?"还贡":selected.size ? move?.label || "无法出牌" : "♥"+lv+" 逢人配";
      table.append(line("pt-cue",line("",node("",status,"span"),clock),options.length>1?
        button(detail+" ⇄",()=>{choice++;render(s);},"pt-flip"):node("",detail,"small")));
      table.append(handRows(hand,suits,selected,c=>!give || (mine && s.legalActions.returnIds.includes(c.id)),id=>{
        if (give) selected.clear();
        if (selected.has(id)) selected.delete(id); else selected.add(id);
        choice=0;hintIndex=0;render(s);
      },s.level));
      const send=action=>{clear();callbacks.action(action);};
      const hint=()=>{
        const hints=give?s.legalActions.returnIds.map(id=>({cardIds:[id]})):
          gd.plays(hand,s.level,s.lastPlay).sort((a,b)=>a.tier-b.tier||b.cardIds.length-a.cardIds.length||a.strength-b.strength);
        if (!hints.length) return window.CasinoShell.toast("没有能压过的牌，可以过牌");
        const next=hints[hintIndex++ % hints.length];
        selected=new Set(next.cardIds);
        choice=0;
        if (!give) {
          const opts=gd.plays(hand.filter(c=>selected.has(c.id)),s.level,s.lastPlay,true)
            .sort((a,b)=>b.tier-a.tier||b.strength-a.strength);
          choice=Math.max(0,opts.findIndex(a=>a.code===next.code));
        }
        render(s);
      };
      table.append(line("pt-actions",button("清选",()=>{clear();render(s);},"",!selected.size),
        button("提示",hint,"pt-hint",!mine),
        !give && button("过牌",()=>send({action:"pass"}),"pt-pass",!s.legalActions.canPass || !mine),
        button(give?"还牌":"出牌",()=>send({action:give?"return":"play",cardIds:[...selected],code:move?.code}),
          "pt-gold pt-play",!mine || (give?selected.size!==1:!move))));
    }
    root.replaceChildren(table);
  }
  return {render,destroy(){clearInterval(interval);root.replaceChildren();}};
}

const guideBridge = online=>help("桥牌 · 南北对东西",[
  (online?"南北对东西，座位按南、西、北、东排列。":"你坐南家，和北家搭档。")+"先叫牌，数字表示承诺在 6 墩基础上多拿几墩。花色从低到高为 ♣ ♦ ♥ ♠ NT（无将）。可提高阶数，或在同阶叫更高花色。",
  "可以不叫、对敌方定约加倍或对加倍再加倍。连续三家不叫后，定约方最早叫出该花色的人坐庄。开局四家都不叫则流局。",
  "庄家左手首攻后摊开明手。"+(online?"只有庄家可以操作明手。明手玩家可以观察对局。":"我方坐庄时你操作南北两手，防守时只操作南家。")+"有首引花色必须跟出，缺门可垫牌或将吃。点击手牌直接打出。",
  "每副共 13 墩，最大将牌或首引花色最大牌赢墩。按复式桥牌局况、定约、超墩和宕墩计分。双方分数累计显示。"
]);
// Re-use the offline renderer, but construct it exclusively from the viewer's
// projected hand and the public dummy. Bids and card IDs are checked on the host.
export function bridgeTable(root, callbacks) {
  const engine=new BridgeEngine();
  engine.humanTurn=()=>engine.state.legalActions.isMyTurn;
  engine.legal=()=>engine.state.legalActions.values;
  const table=bridgeView(root,engine,value=>callbacks.action({
    action:engine.state.phase==="auction"?"call":"play",value,
  }),callbacks.next,callbacks);
  return {destroy:table.destroy,render(s) {
    engine.state={...s,played:{length:s.playedCount},players:s.seats.map((seat,i)=>({
      ...seat,cards:i===s.mySeat?s.myCards:i===s.dummy?s.dummyCards:[],
    }))};
    table.render();
  }};
}
function bridgeView(root, engine, act, next, online=null) {
  let level=1, bidAt=-2, hint=null, interval;
  function render(reset=true) {
    const s=engine.state, mine=engine.humanTurn(), end=s.phase==="ended", auction=s.phase==="auction";
    const legal=engine.legal();
    const me=online?s.mySeat:0;
    clearInterval(interval);
    if (reset) hint=null;
    if (bidAt!==s.bid) {level=Math.min(7,Math.floor((s.bid+1)/5)+1);bidAt=s.bid;}
    const table=node("pt-table pt-bridge");
    table.dataset.phase=s.phase;
    table.dataset.turn=mine?"you":"others";
    const vulnerability=["双方无局","南北有局","东西有局","双方有局"][Number(s.vulnerable[0])+2*Number(s.vulnerable[1])];
    table.append(header("第 "+s.handNo+" 副 · "+vulnerability,
      "南北 "+s.totals[0]+"　东西 "+s.totals[1]+(s.roomSaved?" · 已云存":""),()=>guideBridge(online),
      button("叫牌表",()=>help("本副叫牌",s.auction.length?s.auction.map(x=>directions[x.seat]+"　"+bidName(x.action)):["尚未叫牌"]),"pt-muted")));
    if (online) table.firstChild.insertBefore(button("房间 "+s.roomCode,online.lobby,"pt-muted"),table.firstChild.children[1]);
    const field=node("pt-field");
    const onTable=s.trick.length?s.trick:s.lastTrick;
    for (let i=0;i<4;i++) {
      const call=s.auction.slice().reverse().find(x=>x.seat===i);
      const rel=(i-me+4)%4;
      const role=i===s.declarer?"庄家":i===s.dummy?"明手":["你","对方","搭档","对方"][rel];
      const pos=line("pt-seat pt-pos"+rel+(s.turnSeat===i?" pt-turn":"")+(rel%2===0?" pt-ally":""),
        node("",directions[i]+(online && !rel && role!=="你"?"家你":"")+" · "+role,"b"));
      if (online && rel) pos.append(node("",(s.seats[i].connected===false?"离线 ":"")+s.seats[i].nickname,"small"));
      if (auction) pos.append(node("pt-move",call?bidName(call.action):"—"));
      else {
        const card=onTable.find(x=>x.seat===i)?.card;
        if (card) pos.append(minis([card],strains));
      }
      field.append(pos);
    }
    const center=line("pt-center",node("",end?s.message:contractName(s),"strong"),
      node("",auction?directions[s.dealer]+"家发牌":("南北 "+s.tricks[0]+" ∶ "+s.tricks[1]+" 东西"),"small"));
    if (!auction && !end) center.append(node("",(s.trick.length?"本墩":s.played.length?"上一墩":"首攻")+" · 目标 "+(Math.floor(s.bid/5)+7)+" 墩","small"));
    field.append(center);
    table.append(field);
    if (end) {
      const host=!online || s.hostId===s.myPlayerId;
      table.append(line("pt-actions",online && host && button("返回大厅",online.back),
        host?button("下一副",next,"pt-gold"):node("","等待房主发牌")));
      root.replaceChildren(table);
      return;
    }
    const cue=mine?(auction?"轮到"+directions[me]+"家叫牌":"请打"+directions[s.turnSeat]+"家手牌"):
      online && me===s.dummy?"你是明手 · 庄家操作":directions[s.turnSeat]+"家"+(auction?"叫牌中":"出牌中");
    const turn=mine&&!auction?s.turnSeat:me;
    const pick=button("提示",()=>{
      hint=engine.suggest();
      if (auction && typeof hint==="number") level=Math.floor(hint/5)+1;
      render(false);
    },"pt-hint",!mine);
    if (!auction && s.played.length) {
      const other=online ? (turn===s.dummy?me:s.dummy) : (s.declarer%2===0?2-turn:s.dummy);
      if (other!==turn) table.append(line("pt-dummy",node("",directions[other]+" · "+(other===s.dummy?"明手":"庄家"),"b"),
        minis(s.players[other].cards,strains)));
    }
    const pts=s.players[me].cards.reduce((p,c)=>p+Math.max(0,c.r-10),0);
    const cueEl=node("",cue,"b");
    if (online && s.turnDeadlineTs) {
      const tick=()=>{cueEl.textContent=cue+" · "+Math.max(0,Math.ceil((s.turnDeadlineTs-online.now())/1000))+"s";};
      tick();interval=setInterval(tick,500);
    }
    table.append(line("pt-cue",cueEl,node("",auction?"大牌点 "+pts:
      (s.trick.length?"首引 "+strains[s.trick[0].card.s]:"自由首引"),"span"),pick));
    table.append(handRows(s.players[turn].cards,strains,new Set([hint]),c=>auction || (mine && legal.includes(c.id)),
      id=>{if (auction) window.CasinoShell.toast("先选择阶数和花色叫牌，或点不叫");else act(id);}));
    if (auction) {
      const levels=node("pt-bids");
      for (let n=1;n<=7;n++) {
        levels.append(button(n+"",()=>{level=n;render(false);},n===level?"pt-on":"",n*5-1<=s.bid || !mine));
      }
      const call=value=>button(bidName(value),()=>act(value),"pt-call"+(hint===value?" pt-gold":""),
        !mine || !legal.includes(value));
      table.append(levels,line("pt-bids",...strains.map((_,i)=>call((level-1)*5+i))),
        line("pt-actions",call("pass"),call("double"),call("redouble")));
    } else table.append(node("pt-caption","点亮的手牌可直接打出 · "+(s.bid%5===4?"本副无将":strains[s.bid%5]+" 为将牌")));
    root.replaceChildren(table);
  }
  return {render,destroy:()=>{clearInterval(interval);root.replaceChildren();}};
}

function practice(mode) {
  const bridge=mode==="bridge";
  let timer, view;
  return {
    init(saved) {
      const root=document.getElementById(mode+"-view");
      const engine=bridge?new BridgeEngine():new gd.GuandanEngine();
      if (saved) engine.state=saved;
      else engine.startHand();
      const s=engine.state;
      const next=()=>{engine.startHand();refresh();};
      function move(action) {
        try {
          if (bridge) engine.act(action);
          else engine.applyAction(s.players[s.turnSeat].playerId,action.action,action);
        } catch (e) {window.CasinoShell.toast(e.message);return;}
        refresh();
        if (s.phase==="ended" && (!bridge || s.bid>=0)) {
          window.ProfileClient?.reportOfflineHandResult?.({gameType:mode,won:bridge?s.score>0:s.players[0].winner,delta:0});
        }
      }
      function refresh() {
        clearTimeout(timer);
        window.CasinoShell.saveTable(mode,s);
        if (bridge) {
          window.CasinoShell.setStats("定约",contractName(s),"墩数",s.tricks.join(" ∶ "));
          view.render();
        } else {
          window.CasinoShell.setStats("级牌",gd.faces[s.level],"积分",String(s.players[0].chips));
          view.render(engine.getViewForPlayer("you"));
        }
        if (s.phase==="ended" || (bridge ? engine.humanTurn() : s.turnSeat===0)) return;
        timer=setTimeout(()=>move(bridge?engine.suggest():gd.suggest(s,s.players[s.turnSeat])),
          bridge && s.phase==="playing" && !s.trick.length ? 1150 : 620);
      }
      view=bridge?bridgeView(root,engine,move,next):guandanTable(root,{action:move,next});
      refresh();
    },
    destroy() {clearTimeout(timer);view?.destroy();view=null;},
  };
}
export const GuandanGame=practice("guandan");
export const BridgeGame=practice("bridge");
