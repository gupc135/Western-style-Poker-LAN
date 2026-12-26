// Restore data into fresh engines. Never serialize timers, methods or UI objects.
export function restoreEngine(engine, snapshot) {
  if (engine.state.gameType !== snapshot.gameType) throw new Error("玩法不匹配");
  if ("seatCount" in engine) engine.seatCount = snapshot.players.length;
  if ("ddzBidMode" in engine) engine.ddzBidMode = snapshot.nextBidMode || snapshot.ddzBidMode;
  if ("tuolajiMode" in engine) engine.tuolajiMode = snapshot.tuolajiMode;
  if (Array.isArray(snapshot.actedThisRound)) snapshot.actedThisRound = new Set(snapshot.actedThisRound);
  engine.state = snapshot;
  engine.getView();
}
