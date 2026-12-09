import { replay } from "./chess";
import { parseFen, generateLegalMoves, moveToUcci } from "@pikafish-js/rules";
import { quickSearch } from "./quick-search";
export interface Analysis {
  best: string;
  pv: string[];
  depth: number;
  cp?: number;
  mate?: number;
  engine: string;
}
type Job = {
  root: string;
  moves: string[];
  time: number;
  only?: string[];
  fen: string;
  valid: () => boolean;
};
let proc: Worker | undefined;
let ready = false,
  retryAfter = 0;
let receive: ((line: string) => void) | undefined;
let failed: (() => void) | undefined;
let chain = Promise.resolve();
const cache = new Map<string, Analysis>();

function reset(worker: Worker) {
  if (proc !== worker) return;
  worker.terminate();
  proc = undefined;
  ready = false;
  receive = undefined;
  failed = undefined;
  retryAfter = performance.now() + 15000;
}
// Cold downloads happen in the background. Play never waits for the UCI handshake.
export function warmEngine() {
  if (
    proc ||
    performance.now() < retryAfter ||
    !window.crossOriginIsolated ||
    typeof SharedArrayBuffer === "undefined"
  )
    return;
  let worker: Worker;
  try {
    worker = new Worker(new URL("./engine/worker.js", document.baseURI));
  } catch {
    retryAfter = performance.now() + 15000;
    return;
  }
  proc = worker;
  const fault = () => {
    if (proc !== worker) return;
    clearTimeout(timer);
    const onError = failed;
    reset(worker);
    onError?.();
  };
  const timer = setTimeout(fault, 12000);
  worker.onerror = fault;
  worker.onmessage = (e) => {
    if (proc !== worker) return;
    const s = String(e.data);
    if (s === "uciok") {
      for (const cmd of [
        "setoption name UCI_Variant value xiangqi",
        "setoption name Threads value 1",
        "setoption name Hash value 16",
        "setoption name Use NNUE value false",
        "isready",
      ])
        worker.postMessage(cmd);
    } else if (s === "readyok") {
      clearTimeout(timer);
      ready = true;
    } else if (s.startsWith("engineerror")) fault();
    else receive?.(s);
  };
}
// Fairy-Stockfish UCI numbers its tenth rank 10; the study files use ICCS 0–9.
function toEngine(m: string) {
  const a = /^([a-i])(\d)([a-i])(\d)$/.exec(m);
  if (!a) throw Error("无效着法");
  return a[1] + (Number(a[2]) + 1) + a[3] + (Number(a[4]) + 1);
}
function fromEngine(m: string) {
  const a = /^([a-i])(10|[1-9])([a-i])(10|[1-9])$/.exec(m);
  return a ? a[1] + (Number(a[2]) - 1) + a[3] + (Number(a[4]) - 1) : m;
}

function local(job: Job): Promise<Analysis> {
  return new Promise((resolve, reject) => {
    let worker: Worker | undefined,
      ended = false;
    const finish = (value?: Analysis) => {
      if (ended) return;
      ended = true;
      clearInterval(watch);
      worker?.terminate();
      if (!job.valid()) {
        reject(Error("局面已切换"));
        return;
      }
      resolve(value?.best ? value : quickSearch(job.fen, job.only));
    };
    const deadline = performance.now() + job.time + 320;
    const watch = setInterval(() => {
      if (!job.valid() || performance.now() >= deadline) finish();
    }, 40);
    try {
      worker = new Worker(new URL("./fallback.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (e) => finish(e.data);
      worker.onerror = () => finish();
      worker.postMessage({ fen: job.fen, time: job.time, only: job.only });
    } catch {
      finish();
    }
  });
}
async function run(job: Job): Promise<Analysis> {
  warmEngine();
  const worker = proc;
  if (!worker || !ready) return local(job);
  return new Promise((resolve, reject) => {
    let latest: Analysis | undefined;
    let ended = false;
    const finish = (a?: Analysis, retire = false) => {
      if (ended) return;
      ended = true;
      clearInterval(watch);
      receive = failed = undefined;
      if (retire) reset(worker);
      if (!job.valid()) {
        reject(Error("局面已切换"));
        return;
      }
      resolve(a?.best ? a : quickSearch(job.fen, job.only));
    };
    const deadline = performance.now() + job.time + 320;
    const watch = setInterval(() => {
      if (job.valid() && performance.now() < deadline) return;
      finish(latest);
      // Keep the warmed engine, but quarantine late UCI output until bestmove.
      ready = false;
      const drain = setTimeout(() => reset(worker), 400);
      failed = () => clearTimeout(drain);
      receive = (line) => {
        if (!line.startsWith("bestmove ")) return;
        clearTimeout(drain);
        receive = failed = undefined;
        ready = true;
      };
      try {
        worker.postMessage("stop");
      } catch {
        clearTimeout(drain);
        reset(worker);
      }
    }, 40);
    failed = () => finish(latest);
    receive = (s) => {
      if (s.startsWith("info ") && s.includes(" pv ")) {
        const pv = s.split(" pv ")[1].trim().split(/\s+/).map(fromEngine);
        const value = s.match(/\bscore (cp|mate) (-?\d+)/);
        latest = {
          best: pv[0],
          pv,
          depth: Number(s.match(/\bdepth (\d+)/)?.[1] || 0),
          engine: "Fairy-Stockfish",
          ...(value ? { [value[1]]: Number(value[2]) } : {}),
        };
      } else if (s.startsWith("bestmove ")) {
        const best = fromEngine(s.split(" ")[1]);
        finish({
          ...latest,
          best,
          pv: latest?.best === best ? latest.pv : [best],
          depth: latest?.depth ?? 0,
          engine: "Fairy-Stockfish",
        });
      }
    };
    try {
      worker.postMessage(
        "position fen " +
          job.root +
          (job.moves.length
            ? " moves " + job.moves.map(toEngine).join(" ")
            : ""),
      );
      worker.postMessage(
        "go movetime " +
          job.time +
          (job.only?.length
            ? " searchmoves " + job.only.map(toEngine).join(" ")
            : ""),
      );
    } catch {
      finish(latest, true);
    }
  });
}
export function analyse(
  root: string,
  moves: string[],
  time = 550,
  only?: string[],
  valid = () => true,
  currentFen?: string,
): Promise<Analysis> {
  const path = [...moves];
  const key = JSON.stringify([root, path, time, only]);
  const result = chain.then(async () => {
    if (!valid()) throw Error("局面已切换");
    const hit = cache.get(key);
    if (hit) return hit;
    const job = {
      root,
      moves: path,
      time,
      only,
      fen: currentFen ?? replay(root, path).fen,
      valid,
    };
    let a = await run(job);
    const legal = generateLegalMoves(parseFen(job.fen));
    if (
      !legal.some((m) => moveToUcci(m) === a.best) ||
      (only?.length && !only.includes(a.best))
    )
      a = quickSearch(job.fen, only);
    if (valid() && a.engine === "Fairy-Stockfish" && a.best) {
      if (cache.size >= 160) cache.delete(cache.keys().next().value!);
      cache.set(key, a);
    }
    return a;
  });
  chain = result.then(
    () => {},
    () => {},
  );
  return result;
}
