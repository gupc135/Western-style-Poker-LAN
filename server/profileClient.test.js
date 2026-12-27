"use strict";

// Exercise the production browser module in memory. No network, disk profiles or credentials.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  const data = new Map();
  const origin = "https://cards.example";
  global.window = {
    location: new URL(origin),
    localStorage: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: key => data.delete(key),
    },
  };
  const source = fs.readFileSync(path.join(__dirname, "../web/js/shared/profileClient.js"));
  const { ProfileClient: client, cachedSlotClient } = await import("data:text/javascript;base64," + source.toString("base64"));
  // The offline Compose reader must resolve precisely the same cached account as the game.
  data.set("wsp_cloud_auth_v2", JSON.stringify({ origin, token: "test", profile: { username: "Ada" } }));
  assert.equal(cachedSlotClient(origin).getProfile().username, "Ada");
  assert.equal(cachedSlotClient(origin).isLoggedIn(), true);
  assert.equal(cachedSlotClient("https://other.example").isLoggedIn(), false);
  assert.equal(cachedSlotClient("https://other.example").getProfile().username, undefined);
  data.delete("wsp_cloud_auth_v2");
  assert.equal(cachedSlotClient(origin).isLoggedIn(), false);
  // Simulate a guest closing and reopening the app with the same local storage.
  const initial = client.getCash();
  await client.reportOfflineHandResult({ gameType: "blackjack", won: true, delta: 25 });
  await client.claimDailyRob();
  const { ProfileClient: reopened } = await import("data:text/javascript;base64," + source.toString("base64") + "#reopened");
  assert.equal(reopened.getCash(), initial + 25 + 1000);
  await assert.rejects(reopened.claimDailyRob(), { code: "ROB_ALREADY_CLAIMED" });
  const wsClient = fs.readFileSync(path.join(__dirname, "../web/js/lan/wsClient.js"));
  const { normalizeWsUrl, wsUrlToHttpBase, LanWsClient } = await import("data:text/javascript;base64," + wsClient.toString("base64"));
  assert.equal(normalizeWsUrl("http://47.95.31.200:3000"), "wss://47.95.31.200/ws");
  assert.equal(wsUrlToHttpBase("ws://47.95.31.200:3000/ws"), "https://47.95.31.200");
  assert.equal(normalizeWsUrl("192.168.1.20:3000"), "ws://192.168.1.20:3000/ws");
  window.AndroidLanBridge = { getDefaultServerUrl: () => "wss://47.95.31.200/ws" };
  assert.equal(normalizeWsUrl(""), "wss://47.95.31.200/ws");
  assert.equal(normalizeWsUrl("47.95.31.200:443"), "wss://47.95.31.200/ws");
  const originalWs = global.WebSocket;
  const sockets = [];
  global.WebSocket = class {
    static OPEN = 1;
    constructor(url) { this.url = url; this.readyState = 0; sockets.push(this); }
    open() { this.readyState = 1; this.onopen(); }
    close() { this.readyState = 3; }
  };
  const ws = new LanWsClient({retryInitial:true});
  try {
    const opening = ws.connect();
    assert.equal(ws.connect("47.95.31.200:3000"), opening);
    assert.equal(sockets.length, 1);
    const changed = ws.connect("192.168.1.20:3000");
    await assert.rejects(opening, /已切换/);
    assert.equal(sockets[0].readyState, 3);
    sockets[1].open();
    await changed;
    assert.equal(ws.url, "ws://192.168.1.20:3000/ws");
    await ws.connect(ws.url);
    assert.equal(sockets.length, 2);
    ws.disconnect();
    const offline = ws.connect(normalizeWsUrl(""));
    sockets[2].onclose({code:1006});
    await assert.rejects(offline);
    assert.ok(ws.reconnectTimer);
  } finally {
    ws.disconnect();
    global.WebSocket = originalWs;
    delete window.AndroidLanBridge;
  }
  assert.equal(client.setCloudServerUrl("http://47.95.31.200:3000"), "https://47.95.31.200");
  assert.equal(client.isTrustedCloudTarget("ws://47.95.31.200:3000/ws"), false);
  assert.equal(client.isTrustedCloudTarget("wss://47.95.31.200/ws"), true);
  client.setCloudServerUrl(origin);
  const signIn = (username, token) => {
    client.token = token;
    client.profile = { username, updatedAt: 1, cash: 10 };
    client._persistAuth();
  };
  const ok = payload => ({ ok: true, json: async () => payload });
  signIn("Alex", "a");
  client.setAccessCode("test-code");
  assert.equal(client.getTokenForTarget("wss://cards.example/ws"), "a");
  assert.equal(client.getTokenForTarget("ws://127.0.0.1:3000/ws"), "");

  const batches = [];
  const events = Array.from({length: 101}, (_, i) => ({eventId: String(i)}));
  client._savePendingQueue(events);
  global.fetch = async (url, options) => {
    assert.equal(url, origin + "/api/profile/sync-offline");
    const batch = JSON.parse(options.body).events;
    batches.push(batch.length);
    return ok({ ackedIds: batch.map(e => e.eventId) });
  };
  const first = client.flushOfflineQueue();
  assert.equal(first, client.flushOfflineQueue());
  await Promise.all([first, client.reportOfflineHandResult({gameType: "holdem"})]);
  assert.deepEqual(batches, [50, 50, 2]);
  assert.deepEqual(client.getPendingQueue(), []);

  client._savePendingQueue(events.slice(0, 1));
  global.fetch = async () => ok({ackedIds: []});
  await client.flushOfflineQueue();
  assert.equal(client.syncStatus, "failed");
  assert.equal(client.getPendingQueue().length, 1);
  let release;
  global.fetch = () => new Promise(resolve => { release = resolve; });
  const late = client.flushOfflineQueue();
  signIn("Sam", "s");
  release(ok({ackedIds: ["0"], profile: {username: "Alex", updatedAt: 9}}));
  await late;
  assert.equal(client.getProfile().username, "Sam");
  assert.deepEqual(client.getPendingQueue(), []);
  client.applyServerProfilePush({username: "Alex", updatedAt: 9, cash: 7});
  assert.equal(client.getCash(), 10);
  const read = client.refreshProfile();
  client.applyServerProfilePush({username: "Sam", updatedAt: 5, cash: 25});
  release(ok({profile: {username: "Sam", updatedAt: 2, cash: 11}}));
  await read;
  assert.equal(client.getCash(), 25);

  const stale = client.refreshProfile();
  client.setCloudServerUrl("https://new.example");
  release(ok({profile: {username: "Sam", updatedAt: 9, cash: 80}}));
  await assert.rejects(stale, /已切换/);
  assert.equal(client.isLoggedIn(), false);
  assert.equal(client.getAccessCode(), "");
  signIn("Alex", "a2");
  assert.deepEqual(client.getPendingQueue(), []);
  client.setCloudServerUrl(origin);
  signIn("Alex", "a3");
  assert.equal(client.getAccessCode(), "test-code");
  assert.deepEqual(client.getPendingQueue(), events.slice(0, 1));
  global.fetch = async () => ok({ackedIds: ["0"]});
  await client.flushOfflineQueue();
  assert.deepEqual(client.getPendingQueue(), []);
  console.log("Profile client tests passed (queue, retry, account and server switching, late updates).");
}
main().catch(err => {
  console.error(err.message, err.stack?.split("\n").filter(line => line.includes("profileClient.test.js")));
  process.exitCode = 1;
});
