import {
  applyMove,
  generateLegalMoves,
  parseFen,
  moveToUcci,
} from "@pikafish-js/rules";
import type { Position, Move } from "@pikafish-js/rules";
const values = { k: 20000, r: 950, c: 475, n: 435, b: 205, a: 205, p: 100 };
function score(p: Position) {
  let sum = 0;
  for (let r = 0; r < 10; r++)
    for (let f = 0; f < 9; f++) {
      const u = p.board[r][f];
      if (!u) continue;
      const advance = u.color === "w" ? r : 9 - r;
      const bonus =
        u.type === "p"
          ? advance * 5 + (advance >= 5 ? 48 : 0)
          : u.type === "n"
            ? 20 - Math.abs(4 - f) * 5
            : 0;
      sum += (values[u.type] + bonus) * (u.color === "w" ? 1 : -1);
    }
  return p.turn === "w" ? sum : -sum;
}
function ordered(p: Position) {
  const cap = (m: Move) => {
    const t = p.board[m.to.rank][m.to.file];
    return t ? values[t.type] : 0;
  };
  return generateLegalMoves(p).sort((a, b) => cap(b) - cap(a));
}
self.onmessage = (e) => {
  const p = parseFen(e.data.fen),
    end = performance.now() + e.data.time;
  let root = ordered(p).filter(
      (m) => !e.data.only || e.data.only.includes(moveToUcci(m)),
    ),
    nodes = 0;
  let best = root.length ? moveToUcci(root[0]) : "",
    cp = 0,
    depth = 0,
    line = [best];
  const timeout = Error("budget");
  function search(
    pos: Position,
    d: number,
    a: number,
    b: number,
  ): [number, string[]] {
    if (++nodes % 64 === 0 && performance.now() > end) throw timeout;
    if (!d) return [score(pos), []];
    const moves = ordered(pos);
    if (!moves.length) return [-30000 - d, []];
    let value = -Infinity,
      pv: string[] = [];
    for (const m of moves) {
      const [child, rest] = search(applyMove(pos, m), d - 1, -b, -a);
      if (-child > value) {
        value = -child;
        pv = [moveToUcci(m), ...rest];
      }
      a = Math.max(a, value);
      if (a >= b) break;
    }
    return [value, pv];
  }
  for (let d = 1; d <= 5 && root.length; d++) {
    let v = -Infinity,
      seq: string[] = [],
      win = root[0];
    try {
      for (const m of root) {
        const [n, rest] = search(applyMove(p, m), d - 1, -Infinity, -v);
        if (-n > v) {
          v = -n;
          win = m;
          seq = [moveToUcci(m), ...rest];
        }
      }
    } catch {
      break;
    }
    cp = v;
    line = seq;
    best = moveToUcci(win);
    depth = d;
    root = [win, ...root.filter((m) => m !== win)];
  }
  self.postMessage({ best, pv: line, cp, depth, engine: "本地轻量分析" });
};
