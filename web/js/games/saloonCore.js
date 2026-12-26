// Double-six draw dominoes. Oriented tiles in line always read left to right.
const pips = tile => tile[0] + tile[1];
const sum = hand => hand.reduce((n, tile) => n + pips(tile), 0);
export function dealDomino(previous, random = Math.random) {
  const tiles = [];
  for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) tiles.push([a,b]);
  for (let i = tiles.length - 1; i > 0; --i) {
    const j = Math.floor(random() * (i + 1));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  const next = previous && Math.max(...previous.scores) < 50;
  const n = next ? previous.handNo + 1 : 1;
  return {
    handNo: n, turn: (n - 1) % 2, phase: "playing",
    hand: tiles.splice(0,7), bot: tiles.splice(0,7), pile: tiles, line: [],
    scores: next ? previous.scores.slice() : [0,0], passes: 0, lastSide: "right",
    note: n % 2 ? "你先手，任选一块开局" : "酒保先手",
  };
}
export function canLay(s, tile, side) {
  if (!tile || !["left","right"].includes(side)) return false;
  if (!s.line.length) return true;
  return tile.includes(side === "left" ? s.line[0][0] : s.line[s.line.length-1][1]);
}
export function moves(s) {
  if (s.phase !== "playing") return [];
  const hand = s.turn ? s.bot : s.hand;
  return hand.flatMap((tile, index) => ["left","right"]
    .filter(side => canLay(s,tile,side)).map(side => ({index,side})));
}
function settle(s) {
  s.phase = "ended";
  const a = sum(s.hand), b = sum(s.bot);
  const winner = a < b ? 0 : 1;
  const gain = Math.abs(a - b);
  s.scores[winner] += gain;
  const reason = a && b ? "封局" : "出完";
  s.note = reason + " · 余点 " + a + " ∶ " + b + " · " +
    (gain ? (winner ? "酒保" : "你") + " +" + gain : "平局") +
    (s.scores[winner] >= 50 ? " · 赢得整场！" : "");
}
export function playDomino(s, move) {
  if (s.phase !== "playing") return false;
  const hand = s.turn ? s.bot : s.hand;
  const who = s.turn ? "酒保" : "你";
  if (!move) {
    if (moves(s).length) return false;
    if (s.pile.length) {
      hand.push(s.pile.pop());
      s.note = who + "摸了一块";
      return true;
    }
    ++s.passes;
    s.note = who + "无牌可接，跳过";
  } else {
    const { index, side } = move;
    if (!Number.isInteger(index) || !canLay(s,hand[index],side)) return false;
    const [tile] = hand.splice(index,1);
    if (side === "left") {
      if (s.line.length && tile[1] !== s.line[0][0]) tile.reverse();
      s.line.unshift(tile);
    } else {
      if (s.line.length && tile[0] !== s.line[s.line.length-1][1]) tile.reverse();
      s.line.push(tile);
    }
    s.lastSide = side;
    s.note = who + "接在" + (side === "left" ? "左端 " : "右端 ") + tile.join(" · ");
    s.passes = 0;
  }
  if (!hand.length || s.passes === 2) settle(s);
  else s.turn = 1 - s.turn;
  return true;
}
export function botMove(s) {
  // Prefer heavy tiles and leave a number we can connect again. No peeking at the human hand.
  const score = ({index,side}) => {
    const tile = s.bot[index];
    const old = !s.line.length ? tile[0] : side === "left" ? s.line[0][0] : s.line[s.line.length-1][1];
    const end = pips(tile) - old;
    return pips(tile) + (tile[0] === tile[1] ? 3 : 0) + s.bot.filter(t => t.includes(end)).length * 2;
  };
  return moves(s).sort((a,b) => score(b) - score(a))[0];
}

// A timing challenge with five safe marks. Save remaining beat time, never wall-clock deadlines.
export function knifeRound(prev = null) {
  const next = prev?.hits === prev?.goal && prev?.lives > 0;
  const level = next ? prev.level + 1 : 1;
  return {
    phase: "ready", level, lives: 3, hits: 0, goal: Math.min(30, 8 + level * 2),
    streak: 0, score: next ? prev.score : 0, best: prev?.best || 0,
    period: Math.max(540, 1650 - 115 * (level - 1)), target: 0, remaining: 1,
  };
}
export function strike(s, index, timeLeft, random = Math.random) {
  if (s.phase !== "running") return;
  const hit = timeLeft > 0 && s.target === index;
  if (hit) {
    ++s.hits;
    ++s.streak;
    s.score += 10 + Math.min(10, s.streak) * 2 + Math.floor(5 * timeLeft);
    s.best = Math.max(s.score, s.best);
  } else {
    s.streak = 0;
    --s.lives;
  }
  s.remaining = 1;
  if (!s.lives || s.hits === s.goal) s.phase = "finished";
  else s.target = (s.target + 1 + Math.floor(random() * 4)) % 5;
  return hit;
}
