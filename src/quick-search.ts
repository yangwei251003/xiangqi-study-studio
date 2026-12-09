import {
  applyMove,
  generateLegalMoves,
  isAttacked,
  moveToUcci,
  parseFen,
} from "@pikafish-js/rules";
import type { Position } from "@pikafish-js/rules";
export const values = {
  k: 20000,
  r: 950,
  c: 475,
  n: 435,
  b: 205,
  a: 205,
  p: 100,
};
export function score(p: Position) {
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

// A bounded one-ply result also works when the device cannot start a worker.
export function quickSearch(fen: string, only?: string[]) {
  const p = parseFen(fen);
  let best = "",
    cp = -Infinity;
  for (const m of generateLegalMoves(p)) {
    const u = moveToUcci(m);
    if (only?.length && !only.includes(u)) continue;
    const after = applyMove(p, m);
    let evaluation = -score(after);
    const moved = after.board[m.to.rank][m.to.file]!;
    if (isAttacked(after.board, m.to, after.turn)) {
      const defended = isAttacked(after.board, m.to, moved.color);
      evaluation -= defended
        ? Math.max(0, values[moved.type] - values.p)
        : values[moved.type];
    }
    if (evaluation > cp) {
      cp = evaluation;
      best = u;
    }
  }
  return {
    best,
    pv: best ? [best] : [],
    cp: best ? cp : 0,
    depth: 1,
    engine: "快速估着",
  };
}
