"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { once } = require("node:events");
const WebSocket = require("ws");
const { createLanServer } = require("./index");
const { RoomManager } = require("./roomManager");
const { persistent } = require("./guandanRooms");
const party = require("./party");

const setup = { party: true, partyVersion: 1, gameType: "bluffcard" };

function playToEnd(manager, room) {
  let moves = 0;
  while (room.engine.state.phase !== "ended") {
    assert(++moves < 1000);
    assert(manager.stepAIIfNeeded(room.roomCode) || manager.autoActCurrentTurn(room.roomCode));
  }
}

function rules() {
  const m = new RoomManager({ partyEnabled: true });
  assert.throws(() => new RoomManager({ partyEnabled: false }).createRoom(setup), { code: "PARTY_DISABLED" });
  assert.throws(() => m.createRoom({ ...setup, gameType: "holdem" }), { code: "PARTY_MODE" });
  assert.throws(() => m.createRoom({ ...setup, gameType: "doudizhu", walletMode: "real" }), { code: "PARTY_CASUAL" });
  const { room: r, player: a } = m.createRoom({ ...setup, nickname: "甲", accountUsername: "hidden_user" });
  const code = r.roomCode;
  const join = (nickname, extra) => m.joinRoom({ nickname, roomCode: code, partyVersion: 1, ...extra }).player;
  const b = join("乙"), c = join("丙");
  assert.equal(m.listRooms().length, 0);
  assert.throws(() => join("丁", { partyVersion: 0 }), { code: "PARTY_VERSION" });
  assert.throws(() => join("甲", { accountUsername: a.accountUsername }), { code: "ALREADY_SEATED" });
  assert.throws(() => join("甲", { reconnectToken: a.reconnectToken }), { code: "ACCOUNT_CHANGED" });
  assert.throws(() => m.updateRoomConfig(code, a.playerId, { walletMode: "real" }), { code: "BLUFF_POINTS_ONLY" });
  const ready = () => {
    for (const p of r.players.values()) m.toggleReady(code, p.playerId, true);
    m.startGame(code, r.hostId);
  };
  const members = [1, 2, 3];
  for (const gameType of party.modes) {
    if (gameType !== setup.gameType) m.updateRoomConfig(code, r.hostId, { gameType });
    assert.throws(() => m.startGame(code, r.hostId), { code: "PLAYERS_NOT_READY" });
    ready();
    assert(!persistent(r));
    assert.throws(() => m.returnToLobby(code, r.hostId), { code: "GAME_IN_PROGRESS" });
    const key = r.party.key;
    playToEnd(m, r);
    assert(party.finish(r));
    assert(!party.finish(r));
    assert.notEqual(key, r.party.key);
    const last = r.party.history.at(-1);
    assert.equal(last.gameType, gameType);
    assert.deepEqual(last.players.filter(p => !p.isAI).map(p => p.member), members);
    assert.equal(last.players.length, gameType === "doudizhu" ? 3 : 4);
    assert(last.players.some(p => p.won));
    assert(last.players.every(p => Number.isFinite(p.delta)));
    assert(!JSON.stringify(m.serializeRoom(r)).includes("hidden_user"));
    assert(!JSON.stringify(last).includes(a.reconnectToken));
  }
  m.startNextHand(code, r.hostId);
  assert.throws(() => m.startNextHand(code, r.hostId), { code: "GAME_IN_PROGRESS" });
  const before = Date.now();
  m.markDisconnected(code, a.playerId);
  const until = a.holdUntil;
  assert(until >= before + 180000 && until <= Date.now() + 180000);
  m.markDisconnected(code, a.playerId);
  assert.equal(until, a.holdUntil);
  assert.equal(r.hostId, b.playerId);
  assert(!m.autoActCurrentTurn(code));
  assert(!m.stepAIIfNeeded(code));
  assert.throws(() => m.submitAction(code,b.playerId,"pass"), { code: "PARTY_PAUSED" });
  assert(!m.expirePartySeats(r, until));
  assert.equal(join("甲", { accountUsername: a.accountUsername, reconnectToken: a.reconnectToken }), a);
  assert.equal(r.hostId, b.playerId);
  assert(!m.expirePartySeats(r, until + 1));
  m.markDisconnected(code, a.playerId);
  m.markDisconnected(code, c.playerId);
  c.holdUntil = a.holdUntil + 1000;
  assert(m.expirePartySeats(r, a.holdUntil + 1));
  assert.equal(r.status, "lobby");
  assert.equal(r.party.history.length, 4);
  assert.match(r.party.history.at(-1).reason, /3 分钟/);
  assert(!r.party.history.at(-1).players.some(p => "won" in p || "delta" in p));
  assert.equal(c.seatIndex, 1);
  assert.equal(party.waiting(r).length, 1);
  assert.equal(join("丙", { reconnectToken: c.reconnectToken }), c);
  m.updateRoomConfig(code, r.hostId, { gameType: "bluffdice" });
  const d = join("甲");
  assert.notEqual(d.partyMember, a.partyMember);
  assert.throws(() => join("甲", { reconnectToken: a.reconnectToken }), { code: "PARTY_EXPIRED" });
  join("丁");
  const snapshot = JSON.stringify([r.config, r.party, ...r.players.values()]);
  assert.throws(() => m.updateRoomConfig(code, r.hostId, { gameType: "doudizhu" }), { code: "TOO_MANY_HUMANS_FOR_DDZ" });
  assert.equal(JSON.stringify([r.config, r.party, ...r.players.values()]), snapshot);
  ready();
  m.leaveRoom(code, d.playerId);
  assert.equal(r.party.history.length, 5);
  assert.equal(r.party.history[0].players[0].member, 1);
  for (const p of r.players.values()) m.markDisconnected(code, p.playerId);
  join("丙", { reconnectToken: c.reconnectToken });
  assert.equal(r.hostId, c.playerId);
  m.markDisconnected(code, c.playerId);
  m.expirePartySeats(r, Date.now() + 180001);
  assert.equal(m.getRoom(code), null);
  const plain = m.createRoom({ gameType: "bluffcard", accountUsername: "ordinary" }).room;
  assert.throws(() => m.joinRoom({ roomCode: plain.roomCode, partyId: r.party.id,
    reconnectToken: b.reconnectToken, partyVersion: 1 }), { code: "PARTY_EXPIRED" });
  assert.equal(plain.players.size, 1);
  m.startGame(plain.roomCode, plain.hostId);
  m.markDisconnected(plain.roomCode, plain.hostId);
  assert(persistent(plain));
  assert(!m.serializeRoom(plain).party);
  assert.equal(m.listRooms().length, 1);
}

function tenHands() {
  const m = new RoomManager({ partyEnabled: true });
  const { room: r } = m.createRoom(setup);
  const code = r.roomCode;
  for (const nickname of ["乙","丙"]) m.joinRoom({ nickname, roomCode: code, partyVersion: 1 });
  for (let i = 0; i < 10; i++) {
    const gameType = i % 2 ? "bluffdice" : "bluffcard";
    m.updateRoomConfig(code, r.hostId, { gameType });
    for (const p of r.players.values()) m.toggleReady(code, p.playerId, true);
    m.startGame(code, r.hostId);
    for (let n = 0; r.engine.state.phase !== "ended"; n++) {
      assert(n < 1000);
      const actor = m.getCurrentTurnPlayer(r);
      if (actor.isAI) assert(m.stepAIIfNeeded(code));
      else m.submitAction(code, actor.playerId, { ...r.engine.decision(), partyKey: r.party.key });
    }
    assert(party.finish(r));
    const row = r.party.history[i];
    assert.equal(row.number, i + 1);
    assert.equal(row.gameType, gameType);
    assert.deepEqual(row.players.map(p => p.member), [1, 2, 3, null]);
    assert.equal(row.players.reduce((total, p) => total + p.delta, 0), 0);
    assert.equal(row.players.filter(p => p.won).length, 1);
  }
  assert.equal(r.party.history.length, 10);
}

function peer(port) {
  const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
  const queue = [];
  ws.on("message", data => queue.push(JSON.parse(data)));
  return {
    send(type, payload = {}) { ws.send(JSON.stringify({ type, payload })); },
    close() { ws.close(); },
    async read(type, accept = () => true) {
      const signal = AbortSignal.timeout(3000);
      while (true) {
        const i = queue.findIndex(m => m.type === type && accept(m.payload));
        if (i !== -1) return queue.splice(i, 1)[0].payload;
        if (queue.some(m => m.type === "error")) throw Error(JSON.stringify(queue.find(m => m.type === "error")));
        await once(ws, "message", { signal });
      }
    }
  };
}

async function sockets() {
  const profileStorePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "party-")), "profiles.json");
  const server = createLanServer({ host: "127.0.0.1", port: 0, profileStorePath, enableBeacon: false,
    accessCode: "", silent: true, partyEnabled: true, aiDelayMs: 30000 });
  const { roomManager: m, profileStore: store } = server;
  const { token } = store.register({ username: "party_test", password: "test-only" });
  const original = JSON.stringify(store.accounts.get("party_test"));
  const { port } = await server.start();
  try {
    const api = await fetch("http://127.0.0.1:" + port + "/api/rooms");
    assert.deepEqual((await api.json()).partyModes, party.modes);
    const a = peer(port), b = peer(port);
    assert.equal((await a.read("connected")).partyVersion, 1);
    await b.read("connected");
    a.send("create_room", { ...setup, authToken: token, gameType: "doudizhu" });
    const host = await a.read("room_joined");
    const roomCode = host.roomCode;
    const r = m.getRoom(roomCode);
    assert.equal(r.tavernOwner, null);
    b.send("join_room", { roomCode });
    assert.equal((await b.read("error")).code, "PARTY_VERSION");
    b.send("join_room", { roomCode, partyVersion: 1 });
    const guest = await b.read("room_joined");
    const key = guest.room.party.key;
    b.send("toggle_ready", { partyKey: key });
    await a.read("room_state", p => p.room.canStart);
    a.send("start_game", { partyKey: key });
    const first = await b.read("game_state");
    assert.equal(first.gameType, "doudizhu");
    a.send("player_action", { partyKey: key, action: "bid", bid: 1 });
    assert.equal((await a.read("error")).code, "PARTY_STALE");
    a.send("send_interaction", { interactionId: "beer", authToken: token });
    assert.equal((await a.read("error")).code, "PARTY_CASUAL");
    a.close();
    const paused = await b.read("room_state", p => p.room.party.waiting.length);
    assert.equal(paused.room.hostId, guest.playerId);
    assert.equal(r.turnDeadlineTs, null);
    b.send("next_hand", { partyKey: paused.room.party.key });
    assert.equal((await b.read("error")).code, "PARTY_PAUSED");
    const back = peer(port);
    await back.read("connected");
    back.send("join_room", { partyVersion: 1, roomCode, authToken: token, reconnectToken: host.reconnectToken });
    assert.equal((await back.read("room_joined")).playerId, host.playerId);
    await back.read("game_state");
    assert.equal(r.hostId, guest.playerId);
    assert(!party.waiting(r).length);
    playToEnd(m, r);
    // The close path must publish the finished hand exactly once, then pause between hands.
    back.close();
    const done = await b.read("room_state", p => p.room.party.history.length === 1);
    assert(!done.room.party.history[0].reason);
    const again = peer(port);
    await again.read("connected");
    again.send("join_room", { partyVersion: 1, roomCode, authToken: token, reconnectToken: host.reconnectToken });
    const rejoined = await again.read("room_joined");
    b.send("switch_game", { partyKey: rejoined.room.party.key, gameType: "bluffdice" });
    const next = await again.read("room_state", p => p.room.config.gameType === "bluffdice");
    again.send("toggle_ready", { partyKey: next.room.party.key });
    const ready = await b.read("room_state", p => p.room.config.gameType === "bluffdice" && p.room.canStart);
    b.send("start_game", { partyKey: ready.room.party.key });
    await again.read("game_state", g => g.gameType === "bluffdice");
    // Shorten only the last test deadline, exercising the production timer callback.
    const disconnect = m.markDisconnected.bind(m);
    m.markDisconnected = (code, id) => {
      const room = disconnect(code,id);
      room.players.get(id).holdUntil = Date.now() + 10;
      return room;
    };
    again.close();
    const expired = await b.read("room_state", p => p.room.party.history.length === 2);
    assert.equal(expired.room.status, "lobby");
    assert.equal(expired.room.humanCount, 1);
    assert(expired.room.party.history[1].reason);
    b.send("end_party", { partyKey: expired.room.party.key });
    assert.deepEqual((await b.read("party_ended")).history, expired.room.party.history);
    assert.equal(m.getRoom(roomCode), null);
    assert.equal(JSON.stringify(store.accounts.get("party_test")), original);
  } finally {
    await server.stop();
  }
}

rules();
tenHands();
sockets().then(() => console.log("Party rules, reconnect, hand reports, expiry and loopback WS passed."))
  .catch(error => { console.error(error); process.exitCode = 1; });
