import { readFile } from "node:fs/promises";
import {
  parseFen,
  parseUcci,
  isLegalMove,
  applyMove,
  toFen,
} from "@pikafish-js/rules";
const totals = {};
const expected = {
  openings: 17,
  masters: 52,
  tactics: 60,
  endgames: 75,
  strategies: 13,
};
const tacticThemes = new Map(),
  mateThemes = new Map();
const errors = [],
  ids = new Set();
let plies = 0;
for (const file of [
  "openings",
  "masters",
  "tactics",
  "endgames",
  "strategies",
]) {
  const studies = JSON.parse(
    await readFile(
      new URL("../public/data/" + file + ".json", import.meta.url),
      "utf8",
    ),
  );
  totals[file] = studies.length;
  if (expected[file] !== studies.length)
    errors.push(file + ": incorrect number of studies");
  for (const s of studies) {
    if (ids.has(s.id)) errors.push(s.id + ": duplicate");
    ids.add(s.id);
    if (!s.title || !s.lines?.length || !Array.isArray(s.tags))
      errors.push(s.id + ": metadata");
    if (s.kind === "tactic" || s.kind === "mate") {
      const themes = s.kind === "tactic" ? tacticThemes : mateThemes;
      themes.set(s.tags[0], (themes.get(s.tags[0]) || 0) + 1);
    }
    if (
      s.kind === "opening" &&
      (s.lines[0].moves.length !== 20 ||
        s.lines.filter((l) => !l.analysis).length < 4)
    )
      errors.push(s.id + ": incomplete opening");
    if (
      s.kind === "mate" &&
      (!s.proofLines?.length || !s.acceptedMoves?.includes(s.lines[0].moves[0]))
    )
      errors.push(s.id + ": missing mate proof");
    for (const [idx, l] of s.lines.entries()) {
      let p = parseFen(
        s.fen ||
          "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1",
      );
      if (file === "masters" && idx === 0 && l.notes?.length !== l.moves.length)
        errors.push(s.id + ": missing move notes");
      for (const [i, u] of l.moves.entries()) {
        const m = parseUcci(u);
        if (!m || !isLegalMove(p, m)) {
          errors.push([s.id, idx, i + 1, u, toFen(p)]);
          break;
        }
        p = applyMove(p, m);
        plies++;
      }
    }
  }
}
if (tacticThemes.size !== 12 || [...tacticThemes.values()].some((n) => n < 5))
  errors.push("missing tactics quota");
if (mateThemes.size !== 21 || [...mateThemes.values()].some((n) => n < 3))
  errors.push("missing mate quota");
console.log(JSON.stringify({ totals, plies, errors }, null, 2));
if (errors.length) process.exitCode = 1;
