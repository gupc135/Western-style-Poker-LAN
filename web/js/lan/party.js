// The last public report lives in this tab only. Join credentials stay in LanNetUtil.
const names = { bluffcard: "吹牛B · 纸牌", bluffdice: "吹牛B · 骰子", doudizhu: "斗地主" };
const get = id => document.getElementById(id);
function element(tag, text) {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}
function action(label, click) {
  const button = element("button", label);
  button.type = "button";
  button.onclick = click;
  return button;
}

export function installPartyPanel(client, owner, toast) {
  const dialog = get("party-dialog"), open = get("party-open"), hold = get("party-hold");
  const last = get("party-last"), lobby = get("party-lobby"), controls = get("party-controls");
  let room, viewer, scope, report, timer, offset, confirming;
  function tick() {
    const pending = room?.party?.waiting;
    if (!pending?.length) return "";
    const p = pending.reduce((a,b) => a.until < b.until ? a : b);
    const s = Math.max(0, Math.ceil((p.until - Date.now() - offset) / 1000));
    const time = Math.floor(s/60) + ":" + String(s%60).padStart(2,"0");
    const message = (room.party.active ? "已暂停 · " : "") + "等" + p.nickname +
      (pending.length > 1 ? "等 " + pending.length + " 人" : "") + "重连 · " + time;
    get("party-countdown").textContent = hold.textContent = message;
  }
  function draw() {
    const party = room?.party;
    const history = party?.history || report?.history || [];
    const completed = history.filter(row => !row.reason);
    const host = room?.seats.find(p => p.isHost)?.nickname;
    get("party-title").textContent = party ? "聚会 · " + room.roomCode : "上次聚会战报";
    get("party-summary").textContent = (party ? "房主 " + host + "　" : "本页最后收到的记录　") +
      "已完成 " + completed.length + " 局 · 作废 " + (history.length - completed.length) + " 局";
    const results = get("party-results");
    results.replaceChildren();
    // Aggregate wins by stable member number. Points stay in their own ruleset.
    const standings = new Map();
    for (const row of completed) for (const p of row.players) {
      if (p.isAI) continue;
      const score = standings.get(p.member) || { wins: 0, played: 0 };
      score.name = p.nickname;
      score.played++;
      if (p.won) score.wins++;
      standings.set(p.member, score);
    }
    for (const [id, s] of standings) {
      results.append(element("b", "#" + id + " " + s.name + "　" + s.wins + " 胜 / " + s.played + " 局"));
    }
    for (const row of history.slice().reverse()) {
      const entry = element("section","");
      entry.append(element("strong","第 " + row.number + " 局　" + names[row.gameType]));
      if (row.reason) entry.append(element("p", "作废 · " + row.reason + "，不计胜负"));
      else for (const p of row.players) {
        const line = element("div", (p.isAI ? "" : "#" + p.member + " ") + p.nickname);
        line.append(element(p.won ? "strong" : "span", (p.won ? "胜　" : "") + (p.delta > 0 ? "+" : "") + p.delta + " 分"));
        entry.append(line);
      }
      results.append(entry);
    }
    if (!history.length) results.append(element("p","还没有战报。每局结束后会在这里记下结果。"));
    controls.replaceChildren();
    if (!party) return;
    if (!party.active && !party.waiting.length && room.hostId === viewer) {
      if (history.length >= party.maxHands) controls.append(element("p","战报已满，请散场后新建聚会。"));
      if (confirming) {
        controls.append(element("p","确认结束整场聚会？所有人将离桌，本页可查看战报。"),
          action("取消", () => { confirming = false; draw(); }),
          action("确认散场", () => { if (client.isOpen()) client.send("end_party"); }));
        return;
      }
      for (const [mode, name] of Object.entries(names)) {
        if (mode === room.config.gameType) continue;
        const capacity = mode === "doudizhu" ? 3 : 4;
        const bots = capacity - room.humanCount;
        const button = action(name + (bots < 0 ? " · 超过 3 人" : " · " + capacity + " 人桌"), () => {
          dialog.close();
          window.CasinoShell.confirmRoomChange(() => {
            if (client.isOpen() && room?.party?.key === party.key) client.send("switch_game", { gameType: mode });
            else toast("房间已变化，请重新选择");
          }, name + "（" + room.humanCount + " 真人" + (bots ? " + " + bots + " AI" : "") + "）");
        });
        button.disabled = bots < 0;
        controls.append(button);
      }
      if (room.status === "playing") controls.append(action("回大厅等人", () => {
        dialog.close();
        window.CasinoShell.confirmRoomChange(() => {
          if (client.isOpen() && room?.party?.key === party.key) client.send("return_to_lobby");
        });
      }));
      controls.append(action("结束聚会", () => { confirming = true; draw(); }));
    }
    controls.append(action("退出并放弃座位", () => { dialog.close(); get("lan-leave-btn").click(); }));
  }
  function show() {
    if (!room?.party && (!report || report.owner !== owner())) return;
    confirming = false;
    draw();
    if (!dialog.open) dialog.showModal();
  }
  open.onclick = last.onclick = hold.onclick = lobby.onclick = show;
  get("party-close").onclick = () => dialog.close();
  function sync(next, playerId) {
    clearInterval(timer);
    const previous = room;
    room = next?.party ? next : null;
    viewer = playerId;
    const party = room?.party;
    client.partyKey = party?.key;
    if (party && previous?.party.id !== party.id) scope = owner();
    if (party?.history.length) report = { owner: scope, history: party.history };
    last.classList.toggle("hidden", !report || report.owner !== owner());
    for (const button of [open, lobby]) button.classList.toggle("hidden", !room);
    hold.classList.toggle("hidden", !party?.waiting.length);
    get("party-countdown").textContent = "";
    if (!room) {
      if (dialog.open) dialog.close();
      return;
    }
    if (previous && previous.hostId !== room.hostId)
      toast("房主已转让给 " + room.seats.find(p => p.isHost)?.nickname);
    if (previous?.party.key !== party.key) confirming = false;
    open.textContent = "聚会";
    open.title = "聚会战报 · " + party.history.length + " / " + party.maxHands + " 局";
    lobby.textContent = "聚会战报 · " + party.history.length + " 局　›";
    if (party.waiting.length) {
      offset = party.serverNow - Date.now();
      tick();
      timer = setInterval(tick, 1000);
    }
    if (dialog.open) draw();
  }
  function finish({ history }) {
    report = history.length ? { owner: scope, history } : null;
  }
  return { sync, show, finish };
}
