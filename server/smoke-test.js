"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { WebSocket } = require("ws");
const { createLanServer } = require("./index");
const { RoomManager, RoomError, getAIProfileForSeat } = require("./roomManager");

function httpJson(url, { method = "GET", headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const reqHeaders = { ...headers };
    let data = null;
    if (body !== null) {
      data = JSON.stringify(body);
      reqHeaders["Content-Type"] = "application/json";
      reqHeaders["Content-Length"] = Buffer.byteLength(data);
    }
    const req = http.request(
      { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: reqHeaders },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, body: raw, json });
        });
      }
    );
    req.on("error", reject);
    if (data !== null) req.write(data);
    req.end();
  });
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
      })
      .on("error", reject);
  });
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];

    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw));
      if (waiters.length > 0) {
        const next = waiters.shift();
        next(msg);
      } else {
        queue.push(msg);
      }
    });

    ws.nextMessage = (timeoutMs = 4000) => {
      if (queue.length > 0) return Promise.resolve(queue.shift());
      const callerStack = new Error("WebSocket message timeout").stack;
      return new Promise((res, rej) => {
        const timer = setTimeout(() => {
          const err = new Error("WebSocket message timeout");
          err.stack = callerStack;
          rej(err);
        }, timeoutMs);
        waiters.push((msg) => {
          clearTimeout(timer);
          res(msg);
        });
      });
    };

    ws.waitFor = async (predicate, desc = "condition", timeoutMs = 4000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const msg = await ws.nextMessage(Math.max(100, deadline - Date.now()));
        if (predicate(msg)) return msg;
      }
      throw new Error(`Timeout waiting for WS ${desc}`);
    };

    ws.waitForType = (type, timeoutMs = 4000) =>
      ws.waitFor((m) => m.type === type, `type=${type}`, timeoutMs);

    ws.sendJson = (type, payload = {}, reqId) => {
      ws.send(JSON.stringify(reqId !== undefined ? { type, payload, reqId } : { type, payload }));
    };

    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

function testRoomManagerUnitInvariants() {
  const rm = new RoomManager({ emptyRoomTtlMs: 1000, idleRoomTtlMs: 5000 });
  const { room, player: host } = rm.createRoom({
    nickname: "房主",
    maxSeats: 6,
    fillWithAI: true,
    aiCount: 2,
    turnTimeoutSec: 25,
  });
  assert.strictEqual(room.config.turnTimeoutSec, 25);

  const { player: p2 } = rm.joinRoom({ roomCode: room.roomCode, nickname: "玩家2" });
  const { player: p3 } = rm.joinRoom({ roomCode: room.roomCode, nickname: "玩家3" });
  // 人为制造非连续座位 [0, 2, 5]，验证缩容至 3 座不会撞座
  p2.seatIndex = 2;
  p3.seatIndex = 5;
  rm.updateRoomConfig(room.roomCode, host.playerId, { maxSeats: 3, fillWithAI: false });
  const seatIndices = Array.from(room.players.values())
    .map((p) => p.seatIndex)
    .sort((a, b) => a - b);
  assert.deepStrictEqual(seatIndices, [0, 1, 2], "缩容时真人座位必须按序紧缩为 0..humanCount-1");

  // 验证大厅预览与开局引擎 AI 角色名册按座位严格一致
  rm.updateRoomConfig(room.roomCode, host.playerId, {
    maxSeats: 5,
    fillWithAI: true,
    aiCount: 2,
  });
  rm.toggleReady(room.roomCode, p2.playerId, true);
  rm.toggleReady(room.roomCode, p3.playerId, true);
  const preview = rm.serializeRoom(room);
  const previewAIs = preview.seats.filter((s) => s.isAI);
  assert.strictEqual(previewAIs.length, 2);
  rm.startGame(room.roomCode, host.playerId);
  for (const aiSeat of previewAIs) {
    const ep = room.engine.getPlayerBySeat(aiSeat.seatIndex);
    assert.strictEqual(ep.nickname, aiSeat.nickname);
    assert.strictEqual(ep.avatar, aiSeat.avatar);
    assert.strictEqual(ep.aiProfile.name, getAIProfileForSeat(aiSeat.seatIndex).name);
  }

  // 验证房主掉线顺延与空闲房间 TTL 清理
  rm.markDisconnected(room.roomCode, host.playerId);
  const transfer = rm.transferHostIfOffline(room.roomCode);
  assert.ok(transfer && transfer.newHost.playerId === p2.playerId);
  const pruned = rm.pruneIdleRooms(Date.now() + 10000);
  assert.deepStrictEqual(pruned, [room.roomCode]);
  assert.strictEqual(rm.getRoom(room.roomCode), null);

  // 多游戏房间切换与引擎生命周期不变量测试（Hold'em -> DDZ -> NiuNiu）
  const { room: mgRoom, player: mgHost } = rm.createRoom({
    nickname: "多戏房主",
    gameType: "holdem",
    maxSeats: 6,
    baseBet: 10,
    fillWithAI: true,
    aiCount: 1,
    turnTimeoutSec: 0,
  });
  const { player: mgGuest } = rm.joinRoom({ roomCode: mgRoom.roomCode, nickname: "多戏访客" });
  rm.toggleReady(mgRoom.roomCode, mgGuest.playerId, true);

  const listBefore = rm.listRooms();
  const summary = listBefore.find((r) => r.roomCode === mgRoom.roomCode);
  assert.strictEqual(summary.gameType, "holdem");
  assert.strictEqual(summary.baseBet, 10);

  // 开一局德州 -> 非房主不能 returnToLobby -> 房主 returnToLobby 回大厅
  rm.startGame(mgRoom.roomCode, mgHost.playerId);
  assert.strictEqual(rm.getGameView(mgRoom.roomCode, mgHost.playerId).gameType, "holdem");
  assert.throws(() => rm.returnToLobby(mgRoom.roomCode, mgGuest.playerId), RoomError);
  rm.returnToLobby(mgRoom.roomCode, mgHost.playerId);
  assert.strictEqual(mgRoom.status, "lobby");
  assert.strictEqual(mgRoom.engine, null);
  assert.strictEqual(mgGuest.ready, true);

  // 切到斗地主：保留房间号和 2 名真人，自动 3 座 + 1 AI
  rm.updateRoomConfig(mgRoom.roomCode, mgHost.playerId, { gameType: "doudizhu" });
  assert.strictEqual(mgRoom.config.gameType, "doudizhu");
  assert.strictEqual(mgRoom.config.maxSeats, 3);
  assert.strictEqual(mgRoom.config.fillWithAI, true);
  assert.strictEqual(mgRoom.config.aiCount, 1);
  assert.strictEqual(rm.serializeRoom(mgRoom).canStart, true);

  // 开打一局斗地主直至结束，校验筹码守恒
  rm.startGame(mgRoom.roomCode, mgHost.playerId);
  let ddzSteps = 0;
  while (mgRoom.engine.state.phase !== "ended" && ddzSteps < 400) {
    ddzSteps += 1;
    const tp = rm.getCurrentTurnPlayer(mgRoom);
    assert.ok(tp);
    if (tp.isAI) {
      rm.stepAIIfNeeded(mgRoom.roomCode);
    } else {
      const legal = mgRoom.engine.getLegalActions(tp.playerId);
      if (legal.phase === "bidding") {
        const bid = legal.validBids.includes(3) ? 3 : 0;
        rm.submitAction(mgRoom.roomCode, tp.playerId, { action: "bid", bid });
      } else if (legal.canPlay && legal.hintCardIds.length > 0) {
        rm.submitAction(mgRoom.roomCode, tp.playerId, {
          action: "play",
          cardIds: legal.hintCardIds,
        });
      } else {
        rm.submitAction(mgRoom.roomCode, tp.playerId, { action: "pass" });
      }
    }
  }
  assert.strictEqual(mgRoom.engine.state.phase, "ended");
  assert.strictEqual(
    mgRoom.engine.state.players.reduce((s, p) => s + p.chips, 0),
    3000
  );

  // 在结算态直接切到斗牛：应自动回到 lobby 并恢复 maxSeats = 6
  rm.updateRoomConfig(mgRoom.roomCode, mgHost.playerId, { gameType: "niuniu" });
  assert.strictEqual(mgRoom.status, "lobby");
  assert.strictEqual(mgRoom.engine, null);
  assert.strictEqual(mgRoom.config.gameType, "niuniu");
  assert.strictEqual(mgRoom.config.maxSeats, 6);

  // 再加 2 个真人（共 4 真人），尝试切斗地主应报 TOO_MANY_HUMANS_FOR_DDZ
  const { player: mg3 } = rm.joinRoom({ roomCode: mgRoom.roomCode, nickname: "访客3" });
  const { player: mg4 } = rm.joinRoom({ roomCode: mgRoom.roomCode, nickname: "访客4" });
  rm.toggleReady(mgRoom.roomCode, mg3.playerId, true);
  rm.toggleReady(mgRoom.roomCode, mg4.playerId, true);
  assert.throws(
    () => rm.updateRoomConfig(mgRoom.roomCode, mgHost.playerId, { gameType: "doudizhu" }),
    (err) => err instanceof RoomError && err.code === "TOO_MANY_HUMANS_FOR_DDZ"
  );

  // 4 真人 + 1 AI 完整打完一局斗牛，验证筹码守恒
  rm.startGame(mgRoom.roomCode, mgHost.playerId);
  assert.strictEqual(rm.getGameView(mgRoom.roomCode, mgHost.playerId).gameType, "niuniu");
  let nnGuard = 0;
  while (mgRoom.engine.state.phase !== "ended" && nnGuard < 30) {
    nnGuard += 1;
    while (rm.getPendingAIPlayers(mgRoom).length > 0) {
      rm.stepAIIfNeeded(mgRoom.roomCode);
    }
    for (const hp of rm.getPendingHumanPlayers(mgRoom)) {
      if (mgRoom.engine.state.phase === "robbing") {
        rm.submitAction(mgRoom.roomCode, hp.playerId, { action: "rob", mult: 1 });
      } else if (mgRoom.engine.state.phase === "betting") {
        rm.submitAction(mgRoom.roomCode, hp.playerId, { action: "bet", mult: 2 });
      }
    }
  }
  assert.strictEqual(mgRoom.engine.state.phase, "ended");
  assert.strictEqual(
    mgRoom.engine.state.players.reduce((s, p) => s + p.chips, 0),
    5000
  );

  // 回到大厅后再加 1 个真人（共 5 真人），切升级 80 分应报 TOO_MANY_HUMANS_FOR_TRACTOR
  rm.returnToLobby(mgRoom.roomCode, mgHost.playerId);
  const { player: mg5 } = rm.joinRoom({ roomCode: mgRoom.roomCode, nickname: "访客5" });
  rm.toggleReady(mgRoom.roomCode, mg5.playerId, true);
  assert.throws(
    () => rm.updateRoomConfig(mgRoom.roomCode, mgHost.playerId, { gameType: "tractor" }),
    (err) => err instanceof RoomError && err.code === "TOO_MANY_HUMANS_FOR_TRACTOR"
  );

  // 炸金花 5 真人 + 1 AI 可正常切换并完赛
  assert.strictEqual(mgRoom.config.ddzBidMode, "rob", "默认 ddzBidMode 应为 rob");
  assert.strictEqual(mgRoom.config.tuolajiMode, "dream", "默认 tuolajiMode 应为 dream");
  rm.updateRoomConfig(mgRoom.roomCode, mgHost.playerId, { gameType: "zhajinhua" });
  assert.strictEqual(mgRoom.config.gameType, "zhajinhua");
  rm.startGame(mgRoom.roomCode, mgHost.playerId);
  let zjhGuard = 0;
  while (mgRoom.engine.state.phase !== "ended" && zjhGuard < 200) {
    zjhGuard += 1;
    const tp = rm.getCurrentTurnPlayer(mgRoom);
    if (tp.isAI) {
      rm.stepAIIfNeeded(mgRoom.roomCode);
    } else {
      const legal = mgRoom.engine.getLegalActions(tp.playerId);
      if (legal.canCompare) {
        rm.submitAction(mgRoom.roomCode, tp.playerId, {
          action: "compare",
          targetSeat: legal.compareTargets[0],
        });
      } else if (legal.canCall) {
        rm.submitAction(mgRoom.roomCode, tp.playerId, { action: "call" });
      } else {
        rm.submitAction(mgRoom.roomCode, tp.playerId, { action: "fold" });
      }
    }
  }
  assert.strictEqual(mgRoom.engine.state.phase, "ended");
  assert.strictEqual(
    mgRoom.engine.state.players.reduce((s, p) => s + p.chips, 0),
    mgRoom.engine.state.players.length * mgRoom.config.startingChips
  );

  // 离开 2 名真人回到 3 人后切换 tractor，自动补 AI 到 4 座
  rm.returnToLobby(mgRoom.roomCode, mgHost.playerId);
  rm.leaveRoom(mgRoom.roomCode, mg5.playerId);
  rm.leaveRoom(mgRoom.roomCode, mg4.playerId);
  rm.updateRoomConfig(mgRoom.roomCode, mgHost.playerId, { gameType: "tractor" });
  assert.strictEqual(mgRoom.config.maxSeats, 4);
  assert.strictEqual(mgRoom.config.aiCount, 1);
  assert.strictEqual(rm.serializeRoom(mgRoom).totalSeated, 4);
  assert.strictEqual(rm.serializeRoom(mgRoom).canStart, true);
}

async function run() {
  testRoomManagerUnitInvariants();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wsp-smoke-"));
  const server = createLanServer({
    port: 0,
    host: "127.0.0.1",
    aiDelayMs: 15,
    runoutDelayMs: 15,
    disconnectGraceMs: 60,
    hostTransferGraceMs: 60,
    turnTimeoutUnitMs: 25,
    emoteCooldownMs: 1500,
    rateLimitMaxMessages: 500,
    profileStorePath: path.join(tmpDir, "profiles.json"),
    adminGrantCode: "SMOKE-ADMIN",
    accessCode: "",
    maxRooms: 30,
    enableBeacon: false,
    silent: true,
  });
  const { port } = await server.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  try {
    // 1. 静态托管、健康检查、/api/rooms 与非法 URL 防崩服
    const health = await httpGet(`${baseUrl}/api/health`);
    assert.strictEqual(health.status, 200);
    const healthJson = JSON.parse(health.body);
    assert.strictEqual(healthJson.ok, true);
    assert.strictEqual(healthJson.version, "3.0.0");
    assert.strictEqual(healthJson.requiresAccessCode, false);
    assert.deepStrictEqual(healthJson.limits, { minSeats: 2, maxSeats: 8 });

    const roomsEmpty = await httpGet(`${baseUrl}/api/rooms`);
    assert.strictEqual(roomsEmpty.status, 200);
    assert.deepStrictEqual(JSON.parse(roomsEmpty.body), {
      ok: true, rooms: [], partyVersion: 1, partyModes: ["bluffcard", "bluffdice", "doudizhu"],
    });

    const badUrl = await httpGet(`${baseUrl}/%E0%A4%A`);
    assert.strictEqual(badUrl.status, 400, "非法百分号编码路径必须返回 400 而不崩服");

    const indexRes = await httpGet(`${baseUrl}/`);
    assert.strictEqual(indexRes.status, 200);
    assert.ok(indexRes.body.includes("<html"), "静态根目录 ../web 应正常托管 index.html");
    const lanCssRes = await httpGet(`${baseUrl}/lan/lan.css`);
    assert.strictEqual(lanCssRes.status, 200);

    // 2. 房主建房 + /api/rooms + WS list_rooms + send_emote（截断与冷却）
    const hostWs = await connectWs(wsUrl);
    await hostWs.waitForType("connected");
    hostWs.sendJson(
      "create_room",
      { nickname: "亚瑟", maxSeats: 6, fillWithAI: true, aiCount: 2, turnTimeoutSec: 30 },
      "req-1"
    );
    const created = await hostWs.waitForType("room_joined");
    const roomCode = created.payload.roomCode;
    const hostId = created.payload.playerId;

    const apiRooms = JSON.parse((await httpGet(`${baseUrl}/api/rooms`)).body);
    assert.strictEqual(apiRooms.ok, true);
    assert.strictEqual(apiRooms.rooms.length, 1);
    assert.strictEqual(apiRooms.rooms[0].roomCode, roomCode);
    assert.strictEqual(apiRooms.rooms[0].hostNickname, "亚瑟");

    const guestWs = await connectWs(wsUrl);
    await guestWs.waitForType("connected");
    guestWs.sendJson("list_rooms", {}, "req-list");
    const roomListMsg = await guestWs.waitForType("room_list");
    assert.strictEqual(roomListMsg.payload.rooms.length, 1);
    assert.strictEqual(roomListMsg.payload.rooms[0].roomCode, roomCode);

    guestWs.sendJson("join_room", { roomCode, nickname: "约翰" }, "req-2");
    const joined = await guestWs.waitForType("room_joined");
    const guestId = joined.payload.playerId;
    const guestToken = joined.payload.reconnectToken;
    await hostWs.waitForType("room_state");

    // 快捷表情与安全截断 + 冷却限频
    hostWs.sendJson(
      "send_emote",
      { emoji: "🤠🔥😎🎉💀", text: "   一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十   " },
      "req-emote-1"
    );
    const [hostEmote, guestEmote] = await Promise.all([
      hostWs.waitForType("emote"),
      guestWs.waitForType("emote"),
    ]);
    assert.strictEqual(hostEmote.payload.playerId, hostId);
    assert.strictEqual(Array.from(hostEmote.payload.emoji).length, 4);
    assert.strictEqual(Array.from(hostEmote.payload.text).length, 24);
    assert.strictEqual(guestEmote.payload.text, hostEmote.payload.text);

    hostWs.sendJson("send_emote", { emoji: "🃏", text: "连发测试" }, "req-emote-2");
    const cooldownErr = await hostWs.waitForType("error");
    assert.strictEqual(cooldownErr.payload.code, "EMOTE_COOLDOWN");

    guestWs.sendJson("toggle_ready", { ready: true }, "req-3");
    const readyRoom = await hostWs.waitForType("room_state");
    assert.strictEqual(readyRoom.payload.room.totalSeated, 4);
    assert.strictEqual(readyRoom.payload.room.canStart, true);

    // 3. 2 真人 + 2 AI 完整牌局 + 脱敏 + 断线重连 + 下一手
    hostWs.sendJson("start_game", {}, "req-4");
    const hostGame = await hostWs.waitForType("game_state");
    const guestGame = await guestWs.waitForType("game_state");

    assert.strictEqual(hostGame.payload.handNo, 1);
    assert.strictEqual(hostGame.payload.turnTimeoutSec, 30);
    assert.strictEqual(hostGame.payload.seats.length, 4);
    for (const s of hostGame.payload.seats) {
      if (s.playerId === hostId) {
        assert.strictEqual(s.cards.length, 2);
        assert.strictEqual(s.cards[0].hidden, undefined);
      } else {
        assert.strictEqual(s.cards[0].hidden, true);
      }
    }

    let latestHost = hostGame.payload;
    let latestGuest = guestGame.payload;
    let steps = 0;

    while (latestHost.phase !== "ended" && steps < 80) {
      steps += 1;
      if (latestHost.legalActions && latestHost.legalActions.isMyTurn) {
        const act = latestHost.legalActions.canCheck ? "check" : "call";
        hostWs.sendJson("player_action", { action: act });
      } else if (latestGuest.legalActions && latestGuest.legalActions.isMyTurn) {
        const act = latestGuest.legalActions.canCheck ? "check" : "call";
        guestWs.sendJson("player_action", { action: act });
      }
      const [hMsg, gMsg] = await Promise.all([
        hostWs.waitForType("game_state"),
        guestWs.waitForType("game_state"),
      ]);
      latestHost = hMsg.payload;
      latestGuest = gMsg.payload;
    }

    assert.strictEqual(latestHost.phase, "ended", "第一手应正常结算结束");
    const sumChips = latestHost.seats.reduce((s, p) => s + p.chips, 0);
    assert.strictEqual(sumChips, 4000, "4 人联机牌局总筹码必须守恒");

    guestWs.close();
    const guestWs2 = await connectWs(wsUrl);
    await guestWs2.waitForType("connected");
    guestWs2.sendJson("join_room", { roomCode, reconnectToken: guestToken }, "req-5");
    const rejoined = await guestWs2.waitForType("room_joined");
    assert.strictEqual(rejoined.payload.reconnected, true);
    const recoveredState = await guestWs2.waitForType("game_state");
    assert.strictEqual(recoveredState.payload.handNo, 1);

    hostWs.sendJson("next_hand", {}, "req-6");
    const hand2Host = await hostWs.waitForType("game_state");
    const hand2Guest = await guestWs2.waitForType("game_state");
    assert.strictEqual(hand2Host.payload.handNo, 2);
    assert.strictEqual(hand2Guest.payload.handNo, 2);
    hostWs.close();
    guestWs2.close();

    // 4. 全下逐街跑马验证（preflop all-in -> flop -> turn -> river -> ended）
    const rHost = await connectWs(wsUrl);
    await rHost.waitForType("connected");
    rHost.sendJson("create_room", {
      nickname: "跑马甲",
      maxSeats: 2,
      fillWithAI: false,
      turnTimeoutSec: 0,
    });
    const rCreated = await rHost.waitForType("room_joined");
    const rCode = rCreated.payload.roomCode;

    const rGuest = await connectWs(wsUrl);
    await rGuest.waitForType("connected");
    rGuest.sendJson("join_room", { roomCode: rCode, nickname: "跑马乙" });
    await rGuest.waitForType("room_joined");
    rGuest.sendJson("toggle_ready", { ready: true });
    await rHost.waitFor((m) => m.type === "room_state" && m.payload.room.canStart);

    rHost.sendJson("start_game", {});
    const rInitHost = await rHost.waitForType("game_state");
    await rGuest.waitForType("game_state");
    assert.strictEqual(rInitHost.payload.legalActions.isMyTurn, true);

    rHost.sendJson("player_action", { action: "allin" });
    await rHost.waitForType("game_state");
    await rGuest.waitForType("game_state");

    rGuest.sendJson("player_action", { action: "call" });
    const runoutFrames = [];
    while (runoutFrames.length < 10) {
      const f = await rHost.waitForType("game_state");
      runoutFrames.push(f.payload);
      if (f.payload.phase === "ended") break;
    }
    const phases = runoutFrames.map((f) => `${f.phase}:${f.board.length}:${f.runout}`);
    assert.ok(phases.includes("preflop:0:true"), `应先广播亮牌跑马起点, got ${phases.join(",")}`);
    assert.ok(phases.includes("flop:3:true"), `应逐街发出 FLOP, got ${phases.join(",")}`);
    assert.ok(phases.includes("turn:4:true"), `应逐街发出 TURN, got ${phases.join(",")}`);
    assert.ok(phases.includes("river:5:true"), `应逐街发出 RIVER, got ${phases.join(",")}`);
    assert.strictEqual(runoutFrames[runoutFrames.length - 1].phase, "ended");
    assert.strictEqual(runoutFrames[runoutFrames.length - 1].runout, false);
    const rSum = runoutFrames[runoutFrames.length - 1].seats.reduce((s, p) => s + p.chips, 0);
    assert.strictEqual(rSum, 2000);
    rHost.close();
    rGuest.close();

    // 5. 局中主动离场防卡死验证
    const lHost = await connectWs(wsUrl);
    await lHost.waitForType("connected");
    lHost.sendJson("create_room", {
      nickname: "离场甲",
      maxSeats: 2,
      fillWithAI: false,
      turnTimeoutSec: 0,
    });
    const lCode = (await lHost.waitForType("room_joined")).payload.roomCode;
    const lGuest = await connectWs(wsUrl);
    await lGuest.waitForType("connected");
    lGuest.sendJson("join_room", { roomCode: lCode, nickname: "离场乙" });
    await lGuest.waitForType("room_joined");
    lGuest.sendJson("toggle_ready", { ready: true });
    await lHost.waitFor((m) => m.type === "room_state" && m.payload.room.canStart);

    lHost.sendJson("start_game", {});
    await lHost.waitForType("game_state");
    await lGuest.waitForType("game_state");

    // 轮到 lHost（小盲）行动时直接 leave_room -> lGuest 立即获胜结算且接管房主
    lHost.sendJson("leave_room", {});
    const afterLeaveGame = await lGuest.waitForType("game_state");
    assert.strictEqual(afterLeaveGame.payload.phase, "ended");
    assert.strictEqual(afterLeaveGame.payload.seats.find((s) => s.nickname === "离场乙").winner, true);
    lHost.close();
    lGuest.close();

    // 6. 超时自动托管（超时弃牌）+ 断线宽限自动托管（断线弃牌）+ 房主离线顺延验证
    const tHost = await connectWs(wsUrl);
    await tHost.waitForType("connected");
    tHost.sendJson("create_room", {
      nickname: "超时甲",
      maxSeats: 2,
      fillWithAI: false,
      turnTimeoutSec: 10, // turnTimeoutUnitMs=12 => 120ms 触发超时托管
    });
    const tCode = (await tHost.waitForType("room_joined")).payload.roomCode;
    const tGuest = await connectWs(wsUrl);
    await tGuest.waitForType("connected");
    tGuest.sendJson("join_room", { roomCode: tCode, nickname: "超时乙" });
    const tGuestJoined = await tGuest.waitForType("room_joined");
    const tGuestId = tGuestJoined.payload.playerId;
    tGuest.sendJson("toggle_ready", { ready: true });
    await tHost.waitFor((m) => m.type === "room_state" && m.payload.room.canStart);

    // 第 1 手：tHost（小盲）不操作 -> 自动超时弃牌结束
    tHost.sendJson("start_game", {});
    const tStart = await tHost.waitForType("game_state");
    assert.ok(tStart.payload.turnDeadlineTs > Date.now() - 1000, "应下发有效的 turnDeadlineTs");
    const tTimeoutEnd = await tHost.waitFor(
      (m) => m.type === "game_state" && m.payload.phase === "ended",
      "timeout auto fold",
      2000
    );
    assert.strictEqual(
      tTimeoutEnd.payload.seats.find((s) => s.nickname === "超时甲").actionText,
      "超时弃牌"
    );

    // 第 2 手：轮到 tGuest（庄家/小盲）行动时直接断线 -> 80ms 后自动断线弃牌结束
    tHost.sendJson("next_hand", {});
    const tHand2 = await tHost.waitFor(
      (m) => m.type === "game_state" && m.payload.handNo === 2 && m.payload.phase === "preflop",
      "hand 2 preflop"
    );
    assert.strictEqual(tHand2.payload.turnSeat, 1);
    tGuest.close();
    const tDisconnectEnd = await tHost.waitFor(
      (m) => m.type === "game_state" && m.payload.handNo === 2 && m.payload.phase === "ended",
      "disconnect auto fold",
      2000
    );
    assert.strictEqual(
      tDisconnectEnd.payload.seats.find((s) => s.playerId === tGuestId).actionText,
      "断线弃牌"
    );

    // 重连 tGuest 后，让 tHost 在结算态断线 -> 80ms 后房主应自动顺延给 tGuest
    const tGuest2 = await connectWs(wsUrl);
    await tGuest2.waitForType("connected");
    tGuest2.sendJson("join_room", {
      roomCode: tCode,
      reconnectToken: tGuestJoined.payload.reconnectToken,
    });
    await tGuest2.waitForType("room_joined");
    tHost.close();
    const transferred = await tGuest2.waitFor(
      (m) => m.type === "room_state" && m.payload.room.hostId === tGuestId,
      "host offline auto transfer",
      2000
    );
    assert.strictEqual(transferred.payload.room.hostId, tGuestId);
    tGuest2.close();

    // 7. 同房间多游戏无缝切换端到端测试：Hold'em -> return_to_lobby -> 斗地主 -> return_to_lobby -> 斗牛
    const mHost = await connectWs(wsUrl);
    await mHost.waitForType("connected");
    mHost.sendJson("create_room", {
      nickname: "全能房主",
      gameType: "holdem",
      maxSeats: 6,
      baseBet: 10,
      fillWithAI: true,
      aiCount: 1,
      turnTimeoutSec: 0,
    });
    const mCreated = await mHost.waitForType("room_joined");
    const mCode = mCreated.payload.roomCode;
    assert.strictEqual(mCreated.payload.room.config.gameType, "holdem");

    const mGuest = await connectWs(wsUrl);
    await mGuest.waitForType("connected");
    mGuest.sendJson("join_room", { roomCode: mCode, nickname: "全能牌友" });
    await mGuest.waitForType("room_joined");
    mGuest.sendJson("toggle_ready", { ready: true });
    await mHost.waitFor((m) => m.type === "room_state" && m.payload.room.canStart);

    // 7a. 开一局德州 -> 房主 return_to_lobby 回到大厅
    mHost.sendJson("start_game", {});
    const mHoldemState = await mHost.waitForType("game_state");
    await mGuest.waitForType("game_state");
    assert.strictEqual(mHoldemState.payload.gameType, "holdem");

    mHost.sendJson("return_to_lobby", {});
    const [mLobbyH, mLobbyG] = await Promise.all([
      mHost.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
      mGuest.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
    ]);
    assert.strictEqual(mLobbyH.payload.room.roomCode, mCode);
    assert.strictEqual(mLobbyG.payload.room.humanCount, 2);

    // 7b. 同房间 switch_game 到斗地主（默认 rob 叫抢模式）-> 保留房间号与2真人、自动缩容 3 座补 1 AI -> 完整完赛
    mHost.sendJson("switch_game", { gameType: "doudizhu", ddzBidMode: "rob" });
    const [mDdzRoomH, mDdzRoomG] = await Promise.all([
      mHost.waitFor(
        (m) => m.type === "room_state" && m.payload.room.config.gameType === "doudizhu"
      ),
      mGuest.waitFor(
        (m) => m.type === "room_state" && m.payload.room.config.gameType === "doudizhu"
      ),
    ]);
    assert.strictEqual(mDdzRoomH.payload.room.roomCode, mCode);
    assert.strictEqual(mDdzRoomH.payload.room.config.ddzBidMode, "rob");
    assert.strictEqual(mDdzRoomH.payload.room.config.maxSeats, 3);
    assert.strictEqual(mDdzRoomH.payload.room.totalSeated, 3);
    assert.strictEqual(mDdzRoomH.payload.room.canStart, true);
    assert.strictEqual(mDdzRoomG.payload.room.humanCount, 2);

    mHost.sendJson("start_game", {});
    let ddzH = (await mHost.waitForType("game_state")).payload;
    let ddzG = (await mGuest.waitForType("game_state")).payload;
    assert.strictEqual(ddzH.gameType, "doudizhu");
    assert.strictEqual(ddzH.ddzBidMode, "rob");
    assert.strictEqual(ddzH.phase, "bidding");

    let ddzStep = 0;
    while (ddzH.phase !== "ended" && ddzStep < 300) {
      ddzStep += 1;
      if (ddzH.legalActions && ddzH.legalActions.isMyTurn) {
        if (ddzH.phase === "bidding") {
          mHost.sendJson("player_action", { action: "bid", bid: 1 });
        } else if (ddzH.legalActions.canPlay && ddzH.legalActions.hintCardIds.length > 0) {
          mHost.sendJson("player_action", {
            action: "play",
            cardIds: ddzH.legalActions.hintCardIds,
          });
        } else {
          mHost.sendJson("player_action", { action: "pass" });
        }
      } else if (ddzG.legalActions && ddzG.legalActions.isMyTurn) {
        if (ddzG.phase === "bidding") {
          mGuest.sendJson("player_action", { action: "bid", bid: 0 });
        } else if (ddzG.legalActions.canPlay && ddzG.legalActions.hintCardIds.length > 0) {
          mGuest.sendJson("player_action", {
            action: "play",
            cardIds: ddzG.legalActions.hintCardIds,
          });
        } else {
          mGuest.sendJson("player_action", { action: "pass" });
        }
      }
      const [nextH, nextG] = await Promise.all([
        mHost.waitForType("game_state"),
        mGuest.waitForType("game_state"),
      ]);
      ddzH = nextH.payload;
      ddzG = nextG.payload;
    }
    assert.strictEqual(ddzH.phase, "ended", "斗地主 WS 整局应正常结算");
    assert.strictEqual(
      ddzH.seats.reduce((s, p) => s + p.chips, 0),
      3000,
      "斗地主 WS 整局总筹码守恒"
    );

    // 7c. return_to_lobby -> switch_game 到斗牛 -> 完整跑完抢庄/下注/结算
    mHost.sendJson("return_to_lobby", {});
    await Promise.all([
      mHost.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
      mGuest.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
    ]);

    mHost.sendJson("switch_game", { gameType: "niuniu" });
    const [mNnRoomH] = await Promise.all([
      mHost.waitFor(
        (m) => m.type === "room_state" && m.payload.room.config.gameType === "niuniu"
      ),
      mGuest.waitFor(
        (m) => m.type === "room_state" && m.payload.room.config.gameType === "niuniu"
      ),
    ]);
    assert.strictEqual(mNnRoomH.payload.room.roomCode, mCode);
    assert.strictEqual(mNnRoomH.payload.room.config.maxSeats, 6);
    assert.strictEqual(mNnRoomH.payload.room.canStart, true);

    mHost.sendJson("start_game", {});
    let nnH = (await mHost.waitForType("game_state")).payload;
    let nnG = (await mGuest.waitForType("game_state")).payload;
    assert.strictEqual(nnH.gameType, "niuniu");
    assert.strictEqual(nnH.phase, "robbing");

    let hostRobSent = false;
    let guestRobSent = false;
    let hostBetSent = false;
    let guestBetSent = false;
    let nnStep = 0;

    while (nnH.phase !== "ended" && nnStep < 40) {
      nnStep += 1;
      if (nnH.phase === "robbing") {
        if (!hostRobSent && nnH.legalActions.canRob) {
          hostRobSent = true;
          mHost.sendJson("player_action", { action: "rob", mult: 2 });
        }
        if (!guestRobSent && nnG.legalActions.canRob) {
          guestRobSent = true;
          mGuest.sendJson("player_action", { action: "rob", mult: 1 });
        }
      } else if (nnH.phase === "betting") {
        if (!hostBetSent && nnH.legalActions.canBet) {
          hostBetSent = true;
          mHost.sendJson("player_action", { action: "bet", mult: 2 });
        }
        if (!guestBetSent && nnG.legalActions.canBet) {
          guestBetSent = true;
          mGuest.sendJson("player_action", { action: "bet", mult: 2 });
        }
      }
      const [nextH, nextG] = await Promise.all([
        mHost.waitForType("game_state"),
        mGuest.waitForType("game_state"),
      ]);
      nnH = nextH.payload;
      nnG = nextG.payload;
    }

    assert.strictEqual(nnH.phase, "ended", "斗牛 WS 整局应正常结算");
    assert.strictEqual(nnH.revealAll, true);
    assert.ok(nnH.seats.every((s) => s.cards.length === 5 && s.cards.every((c) => !c.hidden)));
    assert.strictEqual(
      nnH.seats.reduce((s, p) => s + p.chips, 0),
      3000,
      "斗牛 WS 整局总筹码守恒"
    );

    // 7d. return_to_lobby -> switch_game 到炸金花 -> 完整完赛
    mHost.sendJson("return_to_lobby", {});
    await Promise.all([
      mHost.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
      mGuest.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
    ]);
    mHost.sendJson("switch_game", { gameType: "zhajinhua" });
    await Promise.all([
      mHost.waitFor(
        (m) => m.type === "room_state" && m.payload.room.config.gameType === "zhajinhua"
      ),
      mGuest.waitFor(
        (m) => m.type === "room_state" && m.payload.room.config.gameType === "zhajinhua"
      ),
    ]);
    mHost.sendJson("start_game", {});
    let zjhH = (await mHost.waitForType("game_state")).payload;
    let zjhG = (await mGuest.waitForType("game_state")).payload;
    assert.strictEqual(zjhH.gameType, "zhajinhua");
    assert.strictEqual(zjhH.phase, "betting");

    // 验证非当前行动者也能提前 look（看牌不消耗回合、不报错）
    if (!zjhH.legalActions.isMyTurn && zjhH.legalActions.canLook) {
      mHost.sendJson("player_action", { action: "look" });
      const [reH, reG] = await Promise.all([
        mHost.waitForType("game_state"),
        mGuest.waitForType("game_state"),
      ]);
      zjhH = reH.payload;
      zjhG = reG.payload;
    } else if (!zjhG.legalActions.isMyTurn && zjhG.legalActions.canLook) {
      mGuest.sendJson("player_action", { action: "look" });
      const [reH, reG] = await Promise.all([
        mHost.waitForType("game_state"),
        mGuest.waitForType("game_state"),
      ]);
      zjhH = reH.payload;
      zjhG = reG.payload;
    }

    let zjhStep = 0;
    while (zjhH.phase !== "ended" && zjhStep < 120) {
      zjhStep += 1;
      if (zjhH.legalActions && zjhH.legalActions.isMyTurn) {
        if (zjhH.legalActions.canLook) {
          mHost.sendJson("player_action", { action: "look" });
        } else if (zjhH.legalActions.canCompare) {
          mHost.sendJson("player_action", {
            action: "compare",
            targetSeat: zjhH.legalActions.compareTargets[0],
          });
        } else {
          mHost.sendJson("player_action", { action: "call" });
        }
      } else if (zjhG.legalActions && zjhG.legalActions.isMyTurn) {
        if (zjhG.legalActions.canCompare) {
          mGuest.sendJson("player_action", {
            action: "compare",
            targetSeat: zjhG.legalActions.compareTargets[0],
          });
        } else {
          mGuest.sendJson("player_action", { action: "call" });
        }
      }
      const [nextH, nextG] = await Promise.all([
        mHost.waitForType("game_state"),
        mGuest.waitForType("game_state"),
      ]);
      zjhH = nextH.payload;
      zjhG = nextG.payload;
    }
    assert.strictEqual(zjhH.phase, "ended", "炸金花 WS 整局应正常结算");
    assert.strictEqual(
      zjhH.seats.reduce((s, p) => s + p.chips, 0),
      zjhH.seats.length * 1000,
      "炸金花 WS 整局总筹码守恒"
    );

    // 7e. return_to_lobby -> switch_game 到标准拖拉机 classic -> 完整完赛
    mHost.sendJson("return_to_lobby", {});
    await Promise.all([
      mHost.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
      mGuest.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
    ]);
    mHost.sendJson("switch_game", { gameType: "tuolaji", tuolajiMode: "classic" });
    const [mTlClassicRoom] = await Promise.all([
      mHost.waitFor(
        (m) =>
          m.type === "room_state" &&
          m.payload.room.config.gameType === "tuolaji" &&
          m.payload.room.config.tuolajiMode === "classic"
      ),
      mGuest.waitFor(
        (m) =>
          m.type === "room_state" &&
          m.payload.room.config.gameType === "tuolaji" &&
          m.payload.room.config.tuolajiMode === "classic"
      ),
    ]);
    assert.strictEqual(mTlClassicRoom.payload.room.config.tuolajiMode, "classic");
    mHost.sendJson("start_game", {});
    let tlcH = (await mHost.waitForType("game_state")).payload;
    let tlcG = (await mGuest.waitForType("game_state")).payload;
    assert.strictEqual(tlcH.gameType, "tuolaji");
    assert.strictEqual(tlcH.tuolajiMode, "classic");
    assert.strictEqual(tlcH.phase, "betting");

    let tlcStep = 0;
    while (tlcH.phase !== "ended" && tlcStep < 120) {
      tlcStep += 1;
      if (tlcH.legalActions && tlcH.legalActions.isMyTurn) {
        if (tlcH.legalActions.canLook) {
          mHost.sendJson("player_action", { action: "look" });
        } else if (tlcH.legalActions.canCompare) {
          mHost.sendJson("player_action", {
            action: "compare",
            targetSeat: tlcH.legalActions.compareTargets[0],
          });
        } else {
          mHost.sendJson("player_action", { action: "call" });
        }
      } else if (tlcG.legalActions && tlcG.legalActions.isMyTurn) {
        if (tlcG.legalActions.canCompare) {
          mGuest.sendJson("player_action", {
            action: "compare",
            targetSeat: tlcG.legalActions.compareTargets[0],
          });
        } else {
          mGuest.sendJson("player_action", { action: "call" });
        }
      }
      const [nextH, nextG] = await Promise.all([
        mHost.waitForType("game_state"),
        mGuest.waitForType("game_state"),
      ]);
      tlcH = nextH.payload;
      tlcG = nextG.payload;
    }
    assert.strictEqual(tlcH.phase, "ended", "标准拖拉机 WS 整局应正常结算");
    assert.strictEqual(
      tlcH.seats.reduce((s, p) => s + p.chips, 0),
      tlcH.seats.length * 1000,
      "标准拖拉机 WS 整局总筹码守恒"
    );

    // 7f. return_to_lobby -> switch_game 到梦幻拖拉机 dream -> 完整完赛
    mHost.sendJson("return_to_lobby", {});
    await Promise.all([
      mHost.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
      mGuest.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
    ]);
    mHost.sendJson("switch_game", { gameType: "tuolaji", tuolajiMode: "dream" });
    const [mTlDreamRoom] = await Promise.all([
      mHost.waitFor(
        (m) =>
          m.type === "room_state" &&
          m.payload.room.config.gameType === "tuolaji" &&
          m.payload.room.config.tuolajiMode === "dream"
      ),
      mGuest.waitFor(
        (m) =>
          m.type === "room_state" &&
          m.payload.room.config.gameType === "tuolaji" &&
          m.payload.room.config.tuolajiMode === "dream"
      ),
    ]);
    assert.strictEqual(mTlDreamRoom.payload.room.config.tuolajiMode, "dream");
    mHost.sendJson("start_game", {});
    let tldH = (await mHost.waitForType("game_state")).payload;
    let tldG = (await mGuest.waitForType("game_state")).payload;
    assert.strictEqual(tldH.gameType, "tuolaji");
    assert.strictEqual(tldH.tuolajiMode, "dream");
    assert.strictEqual(tldH.phase, "betting");

    let hostDreamBetSent = false;
    let guestDreamBetSent = false;
    let tldStep = 0;
    while (tldH.phase !== "ended" && tldStep < 80) {
      tldStep += 1;
      if (tldH.phase === "betting") {
        if (!hostDreamBetSent && tldH.legalActions.canBet) {
          hostDreamBetSent = true;
          mHost.sendJson("player_action", { action: "bet", mult: 2 });
        }
        if (!guestDreamBetSent && tldG.legalActions.canBet) {
          guestDreamBetSent = true;
          mGuest.sendJson("player_action", { action: "bet", mult: 2 });
        }
      } else if (tldH.phase === "opening") {
        if (tldH.legalActions && tldH.legalActions.canOpen) {
          if (tldH.legalActions.canOpenAll) {
            mHost.sendJson("player_action", { action: "open_all" });
          } else {
            mHost.sendJson("player_action", {
              action: "open",
              targetSeat: tldH.legalActions.openTargets[0],
            });
          }
        } else if (tldG.legalActions && tldG.legalActions.canOpen) {
          if (tldG.legalActions.canOpenAll) {
            mGuest.sendJson("player_action", { action: "open_all" });
          } else {
            mGuest.sendJson("player_action", {
              action: "open",
              targetSeat: tldG.legalActions.openTargets[0],
            });
          }
        }
      }
      const [nextH, nextG] = await Promise.all([
        mHost.waitForType("game_state"),
        mGuest.waitForType("game_state"),
      ]);
      tldH = nextH.payload;
      tldG = nextG.payload;
    }
    assert.strictEqual(tldH.phase, "ended", "梦幻拖拉机 WS 整局应正常结算");
    assert.strictEqual(tldH.revealAll, true);
    assert.strictEqual(
      tldH.seats.reduce((s, p) => s + p.chips, 0),
      tldH.seats.length * 1000,
      "梦幻拖拉机 WS 整局总筹码守恒"
    );

    // 7g. return_to_lobby -> switch_game 到升级 80 分（自动 4 座补 2 AI）-> 完整完赛
    mHost.sendJson("return_to_lobby", {});
    await Promise.all([
      mHost.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
      mGuest.waitFor((m) => m.type === "room_state" && m.payload.room.status === "lobby"),
    ]);
    mHost.sendJson("switch_game", { gameType: "tractor" });
    const [mTrRoomH] = await Promise.all([
      mHost.waitFor(
        (m) => m.type === "room_state" && m.payload.room.config.gameType === "tractor"
      ),
      mGuest.waitFor(
        (m) => m.type === "room_state" && m.payload.room.config.gameType === "tractor"
      ),
    ]);
    assert.strictEqual(mTrRoomH.payload.room.config.maxSeats, 4);
    assert.strictEqual(mTrRoomH.payload.room.totalSeated, 4);
    assert.strictEqual(mTrRoomH.payload.room.canStart, true);

    mHost.sendJson("start_game", {});
    let trH = (await mHost.waitForType("game_state")).payload;
    let trG = (await mGuest.waitForType("game_state")).payload;
    assert.strictEqual(trH.gameType, "tractor");
    assert.strictEqual(trH.phase, "calling");

    let trStep = 0;
    while (trH.phase !== "ended" && trStep < 260) {
      trStep += 1;
      const sendTractorAuto = (ws, view) => {
        const la = view.legalActions;
        if (view.phase === "calling") {
          ws.sendJson("player_action", { action: "pass_call" });
        } else if (view.phase === "burying") {
          ws.sendJson("player_action", { action: "bury", cardIds: la.hintBuryIds });
        } else if (view.phase === "playing") {
          ws.sendJson("player_action", { action: "play", cardIds: la.hintCardIds });
        }
      };
      if (trH.legalActions && trH.legalActions.isMyTurn) {
        sendTractorAuto(mHost, trH);
      } else if (trG.legalActions && trG.legalActions.isMyTurn) {
        sendTractorAuto(mGuest, trG);
      }
      const [nextH, nextG] = await Promise.all([
        mHost.waitForType("game_state"),
        mGuest.waitForType("game_state"),
      ]);
      trH = nextH.payload;
      trG = nextG.payload;
    }
    assert.strictEqual(trH.phase, "ended", "升级 80 分 WS 整局应正常结算");
    assert.ok(trH.trickNo >= 1 && trH.trickNo <= 25, "升级墩数应在 1..25 之间");
    assert.ok(trH.seats.every((s) => s.cardCount === 0), "升级结束时所有玩家手牌应恰好出空");
    assert.strictEqual(
      trH.seats.reduce((s, p) => s + p.chips, 0),
      4000,
      "升级 80 分 WS 整局总筹码守恒"
    );

    mHost.close();
    mGuest.close();

    console.log(
      "PASS: /api/rooms、list_rooms、send_emote、400防崩服、全下逐街跑马、离场防死锁、超时/断线托管、房主顺延与 6 大玩法(德州/斗地主rob/斗牛/炸金花/拖拉机classic&dream/升级80分)同房切换全流程通过！"
    );
  } finally {
    await server.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 8. 公网口令加固 + 最大房间上限 + 云存档/抢劫/真金库联机结算回归
  const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), "wsp-cloud-smoke-"));
  const cloudServer = createLanServer({
    port: 0,
    host: "127.0.0.1",
    aiDelayMs: 10,
    runoutDelayMs: 10,
    disconnectGraceMs: 60,
    hostTransferGraceMs: 60,
    turnTimeoutUnitMs: 25,
    profileStorePath: path.join(tmpDir2, "profiles.json"),
    accessCode: "OPEN-SESAME",
    adminGrantCode: "CLOUD-ADMIN",
    maxRooms: 1,
    enableBeacon: false,
    silent: true,
  });
  const { port: cPort } = await cloudServer.start();
  const cBase = `http://127.0.0.1:${cPort}`;
  const cWsUrl = `ws://127.0.0.1:${cPort}/ws`;
  try {
    const ch = await httpJson(`${cBase}/api/health`);
    assert.strictEqual(ch.json.requiresAccessCode, true);
    assert.strictEqual(ch.json.maxRooms, 1);

    const cat = await httpJson(`${cBase}/api/economy/catalog`);
    assert.strictEqual(cat.status, 200);
    assert.strictEqual(cat.json.catalog.achievements.length, 23);

    // 未带口令被拦截
    const denied = await httpJson(`${cBase}/api/rooms`);
    assert.strictEqual(denied.status, 403);

    // 带口令注册 + 每日抢劫 + 管理员发币 + 排行榜
    const reg = await httpJson(`${cBase}/api/auth/register`, {
      method: "POST",
      headers: { "X-Access-Code": "OPEN-SESAME" },
      body: { username: "SmokeHero", password: "pw1234", nickname: "测试牛仔", avatar: "🤠" },
    });
    assert.strictEqual(reg.status, 201);
    const token = reg.json.token;

    const rob = await httpJson(`${cBase}/api/profile/rob`, {
      method: "POST",
      headers: { "X-Access-Code": "OPEN-SESAME", Authorization: `Bearer ${token}` },
    });
    assert.strictEqual(rob.status, 200);
    assert.ok(rob.json.amount >= 1000);

    const lb = await httpJson(`${cBase}/api/leaderboard?sort=coins`, {
      headers: { "X-Access-Code": "OPEN-SESAME" },
    });
    assert.strictEqual(lb.status, 200);
    assert.strictEqual(lb.json.items[0].username, "SmokeHero");

    // WS 无口令拦截、有口令建房成功、第 2 间房触发 ROOM_LIMIT_REACHED
    const cws1 = await connectWs(cWsUrl);
    await cws1.waitForType("connected");
    cws1.sendJson("list_rooms", {});
    const wsErr = await cws1.waitForType("error");
    assert.strictEqual(wsErr.payload.code, "ACCESS_CODE_REQUIRED");

    cws1.sendJson("create_room", {
      accessCode: "OPEN-SESAME",
      authToken: token,
      nickname: "测试牛仔",
      gameType: "holdem",
      walletMode: "real",
      maxSeats: 2,
      fillWithAI: true,
      aiCount: 1,
      startingChips: 500,
    });
    const cJoined = await cws1.waitForType("room_joined");
    assert.strictEqual(cJoined.payload.room.config.walletMode, "real");
    assert.strictEqual(cJoined.payload.room.seats[0].accountUsername, "smokehero");

    const cws2 = await connectWs(cWsUrl);
    await cws2.waitForType("connected");
    cws2.sendJson("create_room", { accessCode: "OPEN-SESAME", nickname: "路人" });
    const limitErr = await cws2.waitForType("error");
    assert.strictEqual(limitErr.payload.code, "ROOM_LIMIT_REACHED");

    // 真金库联机德州打完 1 手，验证收到 profile_update
    cws1.sendJson("start_game", {});
    let gs = (await cws1.waitForType("game_state")).payload;
    let steps = 0;
    let gotProfileUpdate = false;
    cws1.on("message", (raw) => {
      try {
        const m = JSON.parse(String(raw));
        if (m.type === "profile_update") gotProfileUpdate = true;
      } catch {}
    });
    while (gs.phase !== "ended" && steps < 40) {
      steps += 1;
      if (gs.legalActions && gs.legalActions.isMyTurn) {
        cws1.sendJson("player_action", { action: "fold" });
      }
      gs = (await cws1.waitForType("game_state")).payload;
    }
    assert.strictEqual(gs.phase, "ended");
    await new Promise((r) => setTimeout(r, 80));
    assert.strictEqual(gotProfileUpdate, true, "真金库联机手牌结束后应推送 profile_update");

    cws1.close();
    cws2.close();
    console.log("PASS: 公网口令加固、最大房间上限、云存档/抢劫/排行榜/真金库联机结算全部通过！");
  } finally {
    await cloudServer.stop();
    fs.rmSync(tmpDir2, { recursive: true, force: true });
  }

  // 9. 核心修复回归：德州 5/10 盲注小盲弃牌严格 -5/+5 + 未登录禁入金币房 + 双账号酒馆人气 + 真实引擎事件
  const tmpDir3 = fs.mkdtempSync(path.join(os.tmpdir(), "wsp-blind-smoke-"));
  const blindServer = createLanServer({
    port: 0,
    host: "127.0.0.1",
    aiDelayMs: 10,
    runoutDelayMs: 10,
    disconnectGraceMs: 60,
    hostTransferGraceMs: 60,
    turnTimeoutUnitMs: 25,
    profileStorePath: path.join(tmpDir3, "profiles.json"),
    accessCode: "",
    adminGrantCode: "BLIND-ADMIN",
    maxRooms: 10,
    enableBeacon: false,
    silent: true,
  });
  const { port: bPort } = await blindServer.start();
  const bBase = `http://127.0.0.1:${bPort}`;
  const bWs = `ws://127.0.0.1:${bPort}/ws`;
  try {
    const regA = (
      await httpJson(`${bBase}/api/auth/register`, {
        method: "POST",
        body: { username: "BlindA", password: "pw1234", nickname: "小盲甲", avatar: "🤠" },
      })
    ).json;
    const regB = (
      await httpJson(`${bBase}/api/auth/register`, {
        method: "POST",
        body: { username: "BlindB", password: "pw1234", nickname: "大盲乙", avatar: "🎯" },
      })
    ).json;
    const tokA = regA.token;
    const tokB = regB.token;

    // 装修酒馆 A
    await httpJson(`${bBase}/api/profile/tavern/rename`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokA}` },
      body: { name: "甲哥酒馆" },
    });

    const wA = await connectWs(bWs);
    const wB = await connectWs(bWs);
    const wGuest = await connectWs(bWs);
    await Promise.all([wA.waitForType("connected"), wB.waitForType("connected"), wGuest.waitForType("connected")]);

    // A 建纯真人金币房（5/10 盲注，初始各带 1000）
    wA.sendJson("create_room", {
      authToken: tokA,
      nickname: "小盲甲",
      gameType: "holdem",
      walletMode: "real",
      tavernOwner: "BlindA",
      maxSeats: 2,
      smallBlind: 5,
      bigBlind: 10,
      startingChips: 1000,
      fillWithAI: false,
    });
    const jA = (await wA.waitForType("room_joined")).payload;
    const rCode = jA.roomCode;
    assert.strictEqual(jA.room.tavern.name, "甲哥酒馆");
    assert.strictEqual(jA.room.tavern.cash, undefined, "公开酒馆快照绝不能泄露现金余额");

    // 未登录游客禁止加入金币房
    wGuest.sendJson("join_room", { roomCode: rCode, nickname: "蹭局游客" });
    const gErr = await wGuest.waitForType("error");
    assert.strictEqual(gErr.payload.code, "AUTH_REQUIRED_FOR_GOLD_ROOM");

    // B 登录加入并准备
    wB.sendJson("join_room", { roomCode: rCode, authToken: tokB, nickname: "大盲乙" });
    await wB.waitForType("room_joined");
    wB.sendJson("toggle_ready", { ready: true });
    await Promise.all([
      wA.waitFor((m) => m.type === "room_state" && m.payload.room.canStart),
      wB.waitFor((m) => m.type === "room_state" && m.payload.room.canStart),
    ]);

    // 开局 -> 谁先行动（二人局庄家=小盲）直接弃牌
    wA.sendJson("start_game", {});
    let gsA = (await wA.waitForType("game_state")).payload;
    let gsB = (await wB.waitForType("game_state")).payload;

    // 确认已锁定各 $1,000（现金 $2,000 - $1,000 = $1,000）
    assert.strictEqual((await httpJson(`${bBase}/api/profile`, { headers: { Authorization: `Bearer ${tokA}` } })).json.profile.cash, 1000);
    assert.strictEqual((await httpJson(`${bBase}/api/profile`, { headers: { Authorization: `Bearer ${tokB}` } })).json.profile.cash, 1000);

    const sbIsA = Boolean(gsA.legalActions && gsA.legalActions.isMyTurn);
    const sbWs = sbIsA ? wA : wB;
    const sbName = sbIsA ? "BlindA" : "BlindB";
    const bbName = sbIsA ? "BlindB" : "BlindA";
    sbWs.sendJson("player_action", { action: "fold" });

    await Promise.all([
      wA.waitFor((m) => m.type === "game_state" && m.payload.phase === "ended"),
      wB.waitFor((m) => m.type === "game_state" && m.payload.phase === "ended"),
    ]);
    await new Promise((r) => setTimeout(r, 60));

    // 断言精确 -5 / +5（不是错误的 0 / +15！）
    const profSB = blindServer.profileStore.getPublicProfile(sbName);
    const profBB = blindServer.profileStore.getPublicProfile(bbName);
    assert.strictEqual(profSB.stats.real.pureHumanNetProfit, -5, "小盲直接弃牌净额必须严格等于 -5");
    assert.strictEqual(profBB.stats.real.pureHumanNetProfit, 5, "大盲直接赢下盲注净额必须严格等于 +5");
    assert.ok(profBB.achievements.includes("first_win"), "大盲应独立触发首胜成就");

    // 断言酒馆人气增加（10 有效到访 + 2 完赛 = 12）
    const pubTav = blindServer.profileStore.getPublicTavern("blinda");
    assert.strictEqual(pubTav.popularity, 12);
    assert.strictEqual(pubTav.uniqueVisitorCount, 1);

    // 离桌退款验证（纯真人总资产守恒：除独立系统奖励外本金严格 4000）
    wA.sendJson("leave_room", {});
    wB.sendJson("leave_room", {});
    await new Promise((r) => setTimeout(r, 60));
    const afterA = blindServer.profileStore.getPublicProfile("blinda");
    const afterB = blindServer.profileStore.getPublicProfile("blindb");
    assert.strictEqual(afterA.lockedChips, 0);
    assert.strictEqual(afterB.lockedChips, 0);
    // 甲：初始2000 -5(或+5) +120(酒馆接待) + (赢家200首胜)
    const sbFinal = sbIsA ? afterA : afterB;
    const bbFinal = sbIsA ? afterB : afterA;
    assert.strictEqual(sbFinal.cash, 2000 - 5 + (sbIsA ? 120 : 60), "小盲离桌现金核对准确");
    assert.strictEqual(bbFinal.cash, 2000 + 5 + 200 + (sbIsA ? 60 : 120), "大盲离桌现金含首胜奖励与迎客礼核对准确");

    // 验证真实引擎特殊事件（炸金花 235 反杀豹子 + 梦幻拖拉机通开 + 升级 80 分抠底）
    const { ZhajinhuaEngine } = require("../engine/zhajinhuaEngine");
    const { TuolajiEngine } = require("../engine/tuolajiEngine");
    const { TractorEngine } = require("../engine/tractorEngine");

    const mk = (suit, label, value) => ({ suit, label, value, id: `${suit}${label}` });
    const zjh = new ZhajinhuaEngine({
      baseBet: 10,
      startingChips: 1000,
      players: [
        { playerId: "z0", seatIndex: 0, nickname: "A", chips: 1000 },
        { playerId: "z1", seatIndex: 1, nickname: "B", chips: 1000 },
      ],
      deckFactory: () => [
        // reverse popped: active[0] gets AAA, active[1] gets 异花235
        mk("♦", "5", 5), mk("♣", "A", 14),
        mk("♥", "3", 3), mk("♥", "A", 14),
        mk("♠", "2", 2), mk("♠", "A", 14),
      ],
    });
    zjh.startHand();
    const firstTurnZ = zjh.state.turnSeat;
    const otherZ = firstTurnZ === 0 ? 1 : 0;
    zjh.applyAction(zjh.getPlayerBySeat(firstTurnZ).playerId, "compare", { targetSeat: otherZ });
    assert.ok(
      zjh.state.handSpecialEvents.some((e) => e.type === "235_kill" && e.playerId === "z1"),
      "炸金花真实 235 反杀豹子必须精确记在赢家 z1 身上"
    );

    const tlj = new TuolajiEngine({
      tuolajiMode: "dream",
      baseBet: 10,
      startingChips: 1000,
      players: [
        { playerId: "t0", seatIndex: 0, nickname: "庄", chips: 1000 },
        { playerId: "t1", seatIndex: 1, nickname: "闲1", chips: 1000 },
        { playerId: "t2", seatIndex: 2, nickname: "闲2", chips: 1000 },
      ],
      deckFactory: () => [
        mk("♣", "3", 3), mk("♦", "4", 4), mk("♥", "K", 13),
        mk("♠", "2", 2), mk("♣", "6", 6), mk("♠", "K", 13),
      ],
    });
    tlj.startHand();
    tlj.applyAction("t1", "bet", { mult: 1 });
    tlj.applyAction("t2", "bet", { mult: 1 });
    // t0 是庄家：手动保证 t0 拿双 K 豹子且通开全胜
    tlj.state.players[0].cards = [mk("♠", "A", 14), mk("♥", "A", 14)];
    const { evaluateDreamHand } = require("../engine/tuolajiEngine");
    tlj.state.players[0].handEval = evaluateDreamHand(tlj.state.players[0].cards);
    tlj.applyAction("t0", "open_all", {});
    assert.ok(
      tlj.state.handSpecialEvents.some((e) => e.type === "open_all_win" && e.playerId === "t0"),
      "梦幻拖拉机通开全胜必须精确记在庄家 t0 身上"
    );

    // 升级 80 分抠底事件验证
    const tr = new TractorEngine({
      baseBet: 10,
      startingChips: 1000,
      players: [
        { playerId: "r0", seatIndex: 0, nickname: "P0", chips: 1000 },
        { playerId: "r1", seatIndex: 1, nickname: "P1", chips: 1000 },
        { playerId: "r2", seatIndex: 2, nickname: "P2", chips: 1000 },
        { playerId: "r3", seatIndex: 3, nickname: "P3", chips: 1000 },
      ],
    });
    tr.startHand();
    tr.state.bankerTeam = 0;
    tr.state.kittyCards = [mk("♠", "K", 13), mk("♥", "10", 10)];
    tr._finishHand(tr.getPlayerBySeat(1), true, { type: "single", pairCount: 0 });
    assert.ok(
      tr.state.handSpecialEvents.some((e) => e.type === "tractor_kou_di" && e.playerId === "r1"),
      "升级 80 分闲家末墩抠底必须记录 tractor_kou_di"
    );

    wA.close();
    wB.close();
    wGuest.close();
    console.log("PASS: 德州5/10盲注严格(-5/+5)、金币房准入拦截、双账号酒馆与真实引擎特殊成就事件全部通过！");
  } finally {
    await blindServer.stop();
    fs.rmSync(tmpDir3, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
