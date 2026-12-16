import {
  Game as RulesGame,
  START_FEN,
  parseUcci,
  toChineseNotation,
  moveToUcci,
  parseFen,
  isAttacked,
  pseudoMovesFrom,
  squareName,
  PIECE_NAMES,
} from "@pikafish-js/rules";
import type { Study } from "./types";
export { START_FEN, parseUcci, moveToUcci };
import type { Move } from "@pikafish-js/rules";
// Recorded tournament games can continue past a training draw claim.
// Each move is still checked for geometry and king safety.
export class Game extends RulesGame {
  private recording = false;
  override move(m: Move) {
    this.recording = true;
    try {
      return super.move(m);
    } finally {
      this.recording = false;
    }
  }
  override status() {
    const s = super.status();
    if (
      this.recording &&
      s.over &&
      s.legalMoves > 0 &&
      ["repetition", "perpetual-check", "sixty-move", "insufficient"].includes(
        s.reason || "",
      )
    )
      return { ...s, over: false, result: null, reason: null };
    return s;
  }
}
// Locate the checking piece even when a discovered check came from another file.
export function checkingLines(g: Game): string[] {
  const board = g.position.board, checks: string[] = [];
  for (const [rank,row] of board.entries()) {
    for (const [file,piece] of row.entries()) {
      if (!piece || piece.color === g.turn) continue;
      for (const move of pseudoMovesFrom(board, {file, rank})) {
        const target = board[move.to.rank][move.to.file];
        if (target?.type === "k" && target.color === g.turn) checks.push(moveToUcci(move));
      }
    }
  }
  return checks;
}
const nums = "一二三四五六七八九";
export function replay(
  fen: string | undefined,
  moves: string[],
  ply = moves.length,
) {
  const g = new Game(fen || START_FEN);
  for (const m of moves.slice(0, ply)) g.moveUcci(m);
  return g;
}
export function notation(fen: string, move: string) {
  const p = parseFen(fen),
    m = parseUcci(move);
  if (!m) return move;
  let s = toChineseNotation(p, m);
  return p.turn === "b"
    ? s.replace(/[一二三四五六七八九]/g, (c) => String(nums.indexOf(c) + 1))
    : s;
}
export function normal(s: string) {
  return s
    .normalize("NFKC")
    .replace(/[车車俥]/g, "车")
    .replace(/[马馬傌]/g, "马")
    .replace(/[炮砲]/g, "炮")
    .replace(/帥/g, "帅")
    .replace(/將/g, "将")
    .replace(/進/g, "进")
    .replace(/後/g, "后")
    .replace(/[一二三四五六七八九]/g, (c) => String(nums.indexOf(c) + 1));
}
export function parseMoves(input: string, fen?: string) {
  const tokens =
    input.match(
      /(?:[a-i][0-9][-:]?[a-i][0-9])|(?:[前後后中车車俥马馬傌炮砲兵卒帅帥将將仕士相象一二三四五][一二三四五六七八九1-9１２３４５６７８９车車俥马馬傌炮砲兵卒帅帥将將仕士相象][进進退平][一二三四五六七八九1-9１２３４５６７８９])/gi,
    ) ?? [];
  const g = new Game(fen || START_FEN),
    moves: string[] = [];
  for (const token of tokens) {
    const t = normal(token);
    let m = /^[a-i]/i.test(t)
      ? t.toLowerCase().replace(/[-:]/, "")
      : g
          .legalMoves()
          .map(moveToUcci)
          .find((m) => normal(notation(g.fen, m)) === t);
    if (!m) throw Error("第 " + (moves.length + 1) + " 着无法匹配：" + token);
    try {
      g.moveUcci(m);
    } catch {
      throw Error("第 " + (moves.length + 1) + " 着不合法：" + token);
    }
    moves.push(m);
  }
  if (!moves.length) throw Error("未识别到可回放的着法");
  return moves;
}
export function parseImport(text: string, title: string): Study {
  return parseImportPreview(text, title).study;
}

// One pass keeps parentheses inside comments separate from PGN variations.
export function parseImportPreview(text: string, title: string) {
  let cleaned = "", depth = 0, comments = 0, variations = 0;
  let fen: string | undefined;
  const parts = text.match(/\[[^\]]*\]|\{[^}]*\}|;[^\r\n]*|[(){}[\]]|[^()[\]{};]+/g) ?? [];
  for (const part of parts) {
    if (part.startsWith("[") && part.endsWith("]")) {
      if (!depth && !fen) fen = part.match(/^\[FEN\s+"([^"]+)"\]/i)?.[1];
    } else if (part.startsWith(";") || (part.startsWith("{") && part.endsWith("}"))) {
      comments++;
    } else if (part === "(") {
      depth++;
      variations++;
    } else if (part === ")") {
      if (!depth) throw Error("棋谱含多余的分支结束符。");
      depth--;
    } else if (/^[\[\]{}]$/.test(part)) {
      throw Error("棋谱标签或批注不完整。");
    } else if (!depth) {
      cleaned += part;
    }
    if (!depth) cleaned += " ";
  }
  if (depth) throw Error("棋谱中的分支未闭合。");
  if (fen) parseFen(fen);
  const moves = parseMoves(cleaned, fen);
  const residue = cleaned
    .normalize("NFKC")
    .replace(/[a-i]\d[-:]?[a-i]\d/gi, "")
    .replace(
      /[前後后中车車俥马馬傌炮砲兵卒帅帥将將仕士相象一二三四五][一二三四五六七八九1-9车車俥马馬傌炮砲兵卒帅帥将將仕士相象][进進退平][一二三四五六七八九1-9]/g,
      "",
    )
    .replace(/1\/2-1\/2|1-0|0-1|\$\d+|[\d\s.,，、。…+#!?*:\-]/g, "");
  if (residue.trim())
    throw Error("步谱含无法识别的文字：" + residue.trim().slice(0, 18));
  const study: Study = {
    id: "private-" + crypto.randomUUID(),
    kind: "master",
    title: title.trim() || "我的复盘",
    fen,
    summary: "个人导入棋谱，可逐着研读或运行引擎复盘。",
    tags: ["个人棋谱"],
    lines: [{ name: "实战主线", moves }],
  };
  return { study, variations, comments };
}
export function positionExplanation(
  fen: string,
  move: string,
  pv: string[] = [],
) {
  const g = new Game(fen);
  const before = g.position;
  const wasInCheck = g.status().inCheck;
  const r = g.moveUcci(move);
  const after = g.position;
  const n = notation(fen, move);
  const target = r.captured
    ? PIECE_NAMES[r.captured.type][r.captured.color === "w" ? "red" : "black"]
    : "";
  let desc = r.check
    ? "这着形成将军，先核对对方的解将手段。"
    : target
      ? "这着吃去对方的" + target + "，需要连同下一着能否回吃一起衡量。"
      : "比较这着之后对手的主动应法，再判断是否值得交换或继续争先。";
  if (wasInCheck && !r.check)
    desc =
      "先化解将军，取得重新安排攻防的机会。" +
      (target ? "同时吃去对方的" + target + "。" : "");
  const threats: string[] = [],
    saves: string[] = [];
  for (let rank = 0; rank < 10; rank++) {
    for (let file = 0; file < 9; file++) {
      const piece = after.board[rank][file],
        sq = { file, rank };
      if (
        !piece ||
        !["r", "c", "n"].includes(piece.type) ||
        (sq.file === r.move.to.file && sq.rank === r.move.to.rank)
      )
        continue;
      const label =
        PIECE_NAMES[piece.type][piece.color === "w" ? "red" : "black"] +
        "（" +
        squareName(sq) +
        "）";
      if (
        piece.color !== r.piece.color &&
        !isAttacked(before.board, sq, r.piece.color) &&
        isAttacked(after.board, sq, r.piece.color)
      )
        threats.push(label);
      if (
        piece.color === r.piece.color &&
        isAttacked(before.board, sq, after.turn) &&
        !isAttacked(after.board, sq, after.turn)
      )
        saves.push(label);
    }
  }
  if (threats.length)
    desc =
      (r.check || target || wasInCheck ? desc : "") +
      "落子后新形成对" +
      threats.join("、") +
      "的攻击，需看对方能否反先或兑子。";
  else if (saves.length)
    desc =
      (r.check || target || wasInCheck ? desc : "") +
      "原本受攻的" +
      saves.join("、") +
      "脱离当前攻击线。";
  else if (!r.check && !target && !wasInCheck) {
    const a = pseudoMovesFrom(before.board, r.move.from).length,
      b = pseudoMovesFrom(after.board, r.move.to).length;
    desc =
      b > a
        ? "这枚子的可达点从 " +
          a +
          " 处增至 " +
          b +
          " 处，已打开新的活动路线。下一拍仍须核对对手的强制手段。"
        : "此着调整" +
          PIECE_NAMES[r.piece.type][r.piece.color === "w" ? "red" : "black"] +
          "的位置。检查对方能否争先，再决定是否继续调子。";
  }
  const continuation = [];
  for (const m of pv.slice(pv[0] === move ? 1 : 0, 4)) {
    try {
      continuation.push(notation(g.fen, m));
      g.moveUcci(m);
    } catch {
      break;
    }
  }
  return (
    n +
    "。" +
    desc +
    (continuation.length ? " 可试演 " + continuation.join(" · ") + "。" : "")
  );
}
