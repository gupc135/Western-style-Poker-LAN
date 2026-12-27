"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const bridge = require("../web/js/games/bridgeCore");
const gd = require("../web/js/games/guandanCore");
const load = file => import("data:text/javascript;base64," +
  fs.readFileSync(path.join(__dirname, "../web/js", file + ".js")).toString("base64"));

async function run() {
  const { courses } = await load("shared/lessons");
  const { salons } = await load("shared/salons");
  const modes = salons.flatMap(s => s.games);
  assert.deepEqual(Object.keys(courses).sort(), modes.sort());
  for (const [mode, course] of Object.entries(courses)) {
    assert.equal(course.steps.length, ["bridge", "guandan", "tractor"].includes(mode) ? 9 : 1, mode);
    for (const q of course.steps) {
      assert.ok(q.title && q.note && q.question && q.why, mode);
      if (q.cards) {
        assert.ok(q.retry && q.answer.length > 0 && q.answer.length < q.cards.length, mode);
        assert.equal(new Set(q.answer).size, q.answer.length);
        assert.ok(q.answer.every(i => Number.isInteger(i) && q.cards[i]), q.title);
      } else {
        assert.ok(q.options.length > 1 && q.options[q.correct], q.title);
      }
    }
  }

  // Play representative tutorial answers through the actual rules engines.
  const result = courses.bridge.steps.at(-1);
  assert.equal(bridge.bidName(14), result.scene[0][1]);
  assert.equal(bridge.duplicateScore(14, 1, false, 9), parseInt(result.options[result.correct], 10) + 300);
  const picked = q => q.answer.map(i => q.cards[i]);
  const { createTractorDeck, classifyTractorPlay } = await load("games/tractorCore");
  const pack = createTractorDeck(() => 0);
  const run = picked(courses.tractor.steps[6]).map(face => {
    const i = pack.findIndex(c => c.suit + c.label === face);
    assert.ok(i >= 0, face);
    return pack.splice(i, 1)[0];
  });
  assert.equal(classifyTractorPlay(run, 5, "♥").type, "tractor");
  assert.equal(classifyTractorPlay(run, 2, "♥"), null);
  const wild = picked(courses.guandan.steps[4]).map(face =>
    gd.deck().find(c => c.s === "♠♥♣♦".indexOf(face[0]) && c.r === Number(face.slice(1))));
  assert.ok(gd.plays(wild, 2, null, true).some(p => p.type === "straight"));
  assert.ok(!gd.plays(wild, 3, null, true).some(p => p.type === "straight"));
  console.log("PASS: tutorial catalog, answer integrity and example hands");
}
run().catch(e => { console.error(e.message); process.exitCode = 1; });
