// Compare each engine's first choice with every proven shortest mate under the exercise limit.
import { findShortMate } from "../src/mate-search.ts";
import { player } from "./strength-match.mjs";

const mirrorFiles = move => move.replace(/[a-i]/g, file =>
  String.fromCharCode(105 - (file.charCodeAt(0) - 97)));
function mirrorFen(fen) {
  const [board,...fields] = fen.split(" ");
  return [board.split("/").map(rank=>[...rank].reverse().join("")).join("/"),...fields].join(" ");
}
export async function mates(ms=320) {
  const corpus=(await (await fetch("/data/endgames.json")).json()).filter(p=>p.kind==="mate");
  const strong=await player(true), previous=await player(false), results=[];
  try {
    for(const problem of corpus) {
      const fen=mirrorFen(problem.fen);
      await Promise.all([strong.reset(),previous.reset()]);
      const neural=await strong.move(fen,[],ms), classic=await previous.move(fen,[],ms);
      const accepted=problem.acceptedMoves.map(mirrorFiles);
      const proof=await findShortMate(fen,[],fen,1100,()=>true);
      results.push({proof,coachCorrect:accepted.includes(proof?.line[0]??neural),id:problem.id,fen,accepted,neural,classic,neuralCorrect:accepted.includes(neural),classicCorrect:accepted.includes(classic)});
    }
    return results;
  } finally { strong.close();previous.close(); }
}
