"use strict";

const { randomUUID } = require("node:crypto");
const modes = ["bluffcard", "bluffdice", "doudizhu"];
const holdMs = 180000;
const maxHands = 100;

// Another room can eventually reuse this room code. The action key is scoped
// to this particular line-up, table and hand. It is never a reconnect token.
function create() {
  return { id: randomUUID(), key: randomUUID(), history: [], nextMember: 1, hand: null };
}

function refresh(room, resetReady = false) {
  if (!room.party) return;
  room.party.key = randomUUID();
  if (resetReady) {
    for (const p of room.players.values()) {
      p.ready = p.playerId === room.hostId;
      p.partyMember ??= room.party.nextMember++;
    }
  }
}

function waiting(room) {
  return room?.party ? [...room.players.values()].filter(p => !p.connected) : [];
}

function begin(room) {
  if (!room.party) return;
  refresh(room);
  room.party.hand = {
    uid: room.currentHandUid,
    gameType: room.config.gameType,
    roster: room.engine.state.players.map(p => ({
      playerId: p.playerId, nickname: p.nickname, isAI: !!p.isAI,
      member: room.players.get(p.playerId)?.partyMember ?? null
    }))
  };
}

// Capture a public result before a seat can move. No wallet/profile events,
// raw hand IDs, account names, card data or reconnect tokens in the report.
function finish(room, reason = "") {
  const hand = room.party?.hand;
  if (!hand || hand.uid !== room.currentHandUid) return false;
  const state = room.engine.state;
  if (state.phase === "ended") reason = "";
  else if (!reason) return false;
  const byId = new Map(state.players.map(p => [p.playerId, p]));
  const players = hand.roster.map(({ playerId, ...info }) => {
    if (reason) return info;
    const player = byId.get(playerId);
    return { ...info, won: !!player.winner,
      delta: hand.gameType === "doudizhu" ? player.deltaChips : player.lastDelta };
  });
  room.party.history.push({ number: room.party.history.length + 1, gameType: hand.gameType, reason, players });
  room.party.hand = null;
  refresh(room);
  return true;
}

function snapshot(room) {
  const { id, key, history } = room.party;
  return { id, key, history, active: !!room.party.hand, maxHands, serverNow: Date.now(),
    waiting: waiting(room).map(p => ({ nickname: p.nickname, until: p.holdUntil })) };
}

module.exports = { modes, holdMs, maxHands, create, refresh, begin, finish, waiting, snapshot };
