"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  const web = path.join(__dirname, "../web");
  const source = fs.readFileSync(path.join(web, "js/shared/bgm.js"));
  const { BgmPlayer, ROOM_MUSIC } = await import("data:text/javascript;base64," + source.toString("base64"));
  const saved = new Map();
  global.window = {
    location: new URL("file:///android_asset/web/index.html"),
    localStorage: {
      getItem: key => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    },
  };
  global.Audio = class {
    play() { return Promise.resolve(); }
    pause() {}
    removeAttribute() {}
    load() {}
  };
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const player = () => {
    const p = new BgmPlayer({ muted: false, unlock() {} });
    // Browser smoke tests cover synthesis. These tests only need the transport.
    p.startBuiltinTrack = () => { p.isPlaying = true; };
    return p;
  };
  for (const [theme, songs] of Object.entries(ROOM_MUSIC)) {
    assert.ok(songs.length >= 3 && songs.length <= 5);
    const ids = songs.map(t => t.id || t.file);
    assert.equal(new Set(ids).size, songs.length);
    for (const song of songs) {
      if (song.file) assert.ok(fs.statSync(path.join(web, song.file)).size > 0);
    }
    let last;
    for (let round = 0; round < 30; round++) {
      const played = [];
      for (const _ of songs) {
        // Each new WebView must pick up exactly where this theme left off.
        const p = player();
        p.setTheme(theme);
        await p.startRandomTrack();
        const track = p.currentTrack;
        const id = track.id || track.file;
        assert.notEqual(id, last);
        last = id;
        played.push(id);
        p.markHeard();
        p.pausePlayback();
      }
      assert.deepEqual(played.sort(), [...ids].sort());
    }
  }

  const p = player();
  await p.startRandomTrack();
  const first = p.currentTitle;
  const oldEnd = p.audioEl.onended, oldError = p.audioEl.onerror;
  p.setTheme("club");
  await tick();
  const club = p.currentTitle;
  oldError();
  oldEnd();
  await tick();
  assert.equal(p.currentTitle, club);
  assert.equal(p.failedFiles.size, 0);
  p.setTheme("western");
  await tick();
  assert.equal(p.currentTitle, first, "brief lobby entry must not consume a song");
  p.toggle();
  p.toggle();
  await tick();
  assert.equal(p.currentTitle, first);
  p.nextTrack();
  await tick();
  assert.notEqual(p.currentTitle, first);
  const next = p.currentTitle;
  p.audioEl.onended();
  await tick();
  assert.notEqual(p.currentTitle, next);
  for (let i = 0; i < ROOM_MUSIC.western.length; i++) {
    p.audioEl.onerror();
    await tick();
  }
  assert.equal(p.currentMode, "builtin");
  assert.ok(p.isPlaying);
  p.pausePlayback();
  saved.set("wsp_bgm_queue_v1_club", "{broken");
  const fresh = player();
  fresh.setTheme("club");
  await fresh.startRandomTrack();
  assert.equal(fresh.currentMode, "external");
  fresh.pausePlayback();
  console.log("PASS: 4 local playlists, 30 cycles each, reload, skip, pause, late callbacks and fallback");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
