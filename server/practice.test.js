"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = name => import("data:text/javascript;base64," +
  fs.readFileSync(path.join(__dirname, "../web/js", name + ".js")).toString("base64"));

async function main() {
  const { dealDomino, moves, playDomino, botMove, strike, knifeRound } = await load("games/saloonCore");
  const { SaveSlots, validSlot } = await load("shared/saveSlots");
  const { restoreEngine } = await load("shared/engineResume");
  const memory = new Map();
  const local = { getItem: k => memory.get(k), setItem: (k,v) => memory.set(k,v) };
  const client = { isLoggedIn: () => false };
  const slots = new SaveSlots(client, local);
  for (const mode of ["doudizhu","niuniu","zhajinhua","tuolaji","tractor"]) {
    const core = await load("games/" + mode + "Core");
    const Engine = core[Object.keys(core).find(k => k.startsWith("Offline") && k.endsWith("Engine"))];
    const game = new Engine({seatCount: 6});
    game.startHand();
    for (let i = 0; i < 8; ++i) {
      slots.checkpoint(mode,game.state,null);
      const restored = new Engine();
      restoreEngine(restored, slots.read(mode).slot.state);
      assert.deepEqual(restored.getView(), game.getView());
      if (restored.isAITurn?.()) game.stepAI();
      else if (restored.getPendingAIPlayers?.().length) game.stepOneAI();
      else break;
    }
  }
  let seed = 208;
  function random() {
    seed = Math.imul(1664525, seed) + 1013904223 >>> 0;
    return seed / 4294967296;
  }
  let s = dealDomino(null,random);
  for (let n = 0; n < 120; ++n) {
    for (let i=0; i<100 && s.phase === "playing"; ++i) {
      const available = moves(s);
      const move = s.turn ? botMove(s) : available[Math.floor(random()*available.length)];
      if (available.length) assert.equal(playDomino(s), false);
      assert.equal(playDomino(s, move), true);
      for (let j = 1; j < s.line.length; j++) assert.equal(s.line[j-1][1], s.line[j][0]);
      const slot = slots.checkpoint("domino",s,null);
      assert.ok(validSlot(slot, "domino"));
      s = slots.read("domino").slot.state;
    }
    assert.equal(s.phase, "ended");
    s = dealDomino(s,random);
  }
  const k = knifeRound();
  k.phase = "running";
  for (let i=0; i<k.goal; ++i) assert.equal(strike(k,k.target,0.5,random),true);
  assert.equal(k.phase,"finished");
  const harder = knifeRound(k);
  assert.equal(harder.level,2);
  assert.ok(harder.period < k.period);
  harder.phase = "running";
  for(let i=0;i<3;++i) strike(harder,-1,0);
  assert.equal(harder.phase,"finished");
  assert.equal(knifeRound(harder).level,1);
  slots.checkpoint("knife",harder,null);
  assert.equal(memory.size,7);
  assert.equal(slots.read("domino").slot.state.phase,"ended");
  console.log("PASS: engine rehydration, isolated slots, 120 domino rounds, knife progression and timeouts");
}
main().catch(err => {console.error(err.message.slice(0,550), err.stack.split("\n").filter(l => l.includes("practice.test.js:")));process.exitCode=1});
