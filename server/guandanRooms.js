"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { GuandanEngine } = require("../web/js/games/guandanCore");
const { BridgeRoom } = require("./bridgeRoom");
const { ScriptRoom, modes:mahjongModes, configs, isMahjong, isBluff, bluffModes } = require("./mahjongRoom");
const paired = type => type === "guandan" || type === "bridge" || isMahjong(type) || isBluff(type);

// Live room checkpoints stay in the server's private data directory. Only authenticated
// casual tables get the longer lifetime. Never hydrate wallet transactions or locks.
const retentionMs = 4 * 60 * 60 * 1000;
function casual(room) {
  return !room.party && room.status === "playing" && paired(room.config.gameType) &&
    room.config.walletMode === "casual" && !!room.engine;
}
function persistent(room) {
  return casual(room) && [...room.players.values()].some(p => p.accountUsername);
}
function paused(room) {
  return casual(room) && ![...room.players.values()].some(p => p.connected);
}
function checkpoints(manager, profilePath, log) {
  const file = profilePath + ".guandan";
  let saved = false;
  if (fs.existsSync(file)) {
    try {
      const {v, tables} = JSON.parse(fs.readFileSync(file, "utf8"));
      if (v !== 1 || !Array.isArray(tables)) throw Error("Unknown checkpoint format");
      saved = true;
      for (const entry of tables) {
        if (Date.now()-entry.lastActivityAt >= retentionMs || manager.rooms.size>=manager.maxRooms) continue;
        const {state,players,...attrs} = entry;
        if (!paired(state?.gameType) || attrs.config.gameType !== state.gameType) continue;
        const mahjong = isMahjong(state.gameType);
        const bluff = isBluff(state.gameType);
        if (bluff && (state.table?.mode!==state.gameType || state.phase!==state.table.phase ||
            state.table.round!==state.handNo || state.table.actor!==state.turnSeat)) continue;
        const phases = bluff ? ["playing","ended"] : mahjong ? ["exchange","lack","playing","claim","ended"] :
          state.gameType==="bridge" ? ["auction","playing","ended"] : ["playing","returning","ended"];
        if (state.players?.length !== (mahjong ? configs[state.gameType].seats : 4) || !phases.includes(state.phase)) continue;
        if (mahjong && (state.table?.mode!==state.gameType || state.table.phase!==state.phase || !state.table.online)) continue;
        const engine = mahjong || bluff ? new ScriptRoom(state.gameType) :
          state.gameType === "bridge" ? new BridgeRoom() : new GuandanEngine({startingChips:attrs.config.startingChips});
        engine.state = state;
        const room = {...attrs, engine, status:"playing", turnDeadlineTs:null, _deadlinePhaseKey:null,
          players:new Map(players.map(p=>[p.playerId,{...p,connected:false}])),
          tableLockKeys:new Map(),settledHandUids:new Set(state.phase==="ended" ? [attrs.currentHandUid] : [])};
        if (persistent(room) && room.players.has(room.hostId)) manager.rooms.set(room.roomCode,room);
      }
    } catch (e) {
      log("error","guandan_restore_failed",{reason:e.code || "invalid"});
      // Preserve the original for recovery instead of overwriting a damaged checkpoint.
      return () => false;
    }
  }
  return function save() {
    const tables = [];
    for (const room of manager.rooms.values()) {
      if (!persistent(room)) continue;
      const {roomCode,hostId,createdAt,lastActivityAt,config,currentHandUid,handStartChips,tavernOwner,tavernSnapshot} = room;
      tables.push({roomCode,hostId,createdAt,lastActivityAt,config,currentHandUid,handStartChips,tavernOwner,
        tavernSnapshot,players:[...room.players.values()],state:room.engine.state});
    }
    if (!tables.length && !saved) return true;
    try {
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file+".tmp",JSON.stringify({v:1,tables}),{mode:0o600});
      fs.renameSync(file+".tmp",file);
      saved = !!tables.length;
      return true;
    } catch (e) {
      log("error","guandan_save_failed",{reason:e.code || "storage"});
      return false;
    }
  };
}
module.exports = {mahjongModes, bluffModes, paired, checkpoints, paused, persistent, retentionMs};
