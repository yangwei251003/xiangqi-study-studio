import { replay } from "./chess";
export interface Analysis {
  best: string;
  pv: string[];
  depth: number;
  cp?: number;
  mate?: number;
  engine: string;
}
type Job = { root: string; moves: string[]; time: number; only?: string[] };
let proc: Worker | undefined,
  ready: Promise<void> | undefined,
  onLine: ((s: string) => void) | undefined;
let chain = Promise.resolve(),
  fallback = false;
function boot() {
  if (ready) return ready;
  ready = new Promise<void>((resolve, reject) => {
    if (
      !window.crossOriginIsolated ||
      typeof SharedArrayBuffer === "undefined"
    ) {
      reject(Error("当前环境不支持共享内存"));
      return;
    }
    const timeout = setTimeout(() => reject(Error("引擎初始化超时")), 12500);
    proc = new Worker(new URL("./engine/worker.js", document.baseURI));
    proc.onerror = () => {
      clearTimeout(timeout);
      reject(Error("引擎资源未载入"));
    };
    proc.onmessage = (e) => {
      const line = String(e.data);
      if (line === "uciok") {
        for (const cmd of [
          "setoption name UCI_Variant value xiangqi",
          "setoption name Threads value 1",
          "setoption name Hash value 16",
          "setoption name Use NNUE value false",
          "isready",
        ])
          proc!.postMessage(cmd);
      }
      if (line === "readyok") {
        clearTimeout(timeout);
        resolve();
      }
      if (line.startsWith("engineerror")) {
        clearTimeout(timeout);
        reject(Error(line));
      }
      onLine?.(line);
    };
  });
  return ready;
}
async function local(job: Job) {
  const fen = replay(job.root, job.moves).fen;
  return new Promise<Analysis>((resolve, reject) => {
    const w = new Worker(new URL("./fallback.worker.ts", import.meta.url), {
      type: "module",
    });
    const t = setTimeout(() => {
      w.terminate();
      reject(Error("分析超时"));
    }, 9000);
    w.onmessage = (e) => {
      clearTimeout(t);
      w.terminate();
      resolve(e.data);
    };
    w.onerror = () => {
      clearTimeout(t);
      w.terminate();
      reject(Error("无法启动本地分析"));
    };
    w.postMessage({ fen, time: job.time, only: job.only });
  });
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
async function run(job: Job): Promise<Analysis> {
  if (!fallback) {
    try {
      await boot();
    } catch {
      fallback = true;
      proc?.terminate();
    }
  }
  if (fallback) return local(job);
  try {
    return await new Promise<Analysis>((resolve, reject) => {
      let pv: string[] = [],
        depth = 0,
        cp: number | undefined,
        mate: number | undefined;
      const timer = setTimeout(() => {
        onLine = undefined;
        reject(Error("分析超时"));
      }, job.time + 6500);
      onLine = (s) => {
        if (s.startsWith("info ") && s.includes(" pv ")) {
          pv = s.split(" pv ")[1].trim().split(/\s+/).map(fromEngine);
          depth = Number(s.match(/\bdepth (\d+)/)?.[1] || 0);
          const v = s.match(/\bscore (cp|mate) (-?\d+)/);
          if (v) {
            cp = v[1] === "cp" ? Number(v[2]) : undefined;
            mate = v[1] === "mate" ? Number(v[2]) : undefined;
          }
        }
        if (s.startsWith("bestmove ")) {
          onLine = undefined;
          clearTimeout(timer);
          resolve({
            best: fromEngine(s.split(" ")[1]),
            pv,
            depth,
            cp,
            mate,
            engine: "Fairy-Stockfish",
          });
        }
      };
      proc!.postMessage(
        "position fen " +
          job.root +
          (job.moves.length
            ? " moves " + job.moves.map(toEngine).join(" ")
            : ""),
      );
      proc!.postMessage(
        "go movetime " +
          job.time +
          (job.only?.length
            ? " searchmoves " + job.only.map(toEngine).join(" ")
            : ""),
      );
    });
  } catch {
    proc?.terminate();
    fallback = true;
    return local(job);
  }
}
export function analyse(
  root: string,
  moves: string[],
  time = 550,
  only?: string[],
  valid = () => true,
): Promise<Analysis> {
  const result = chain.then(() => {
    if (!valid()) throw Error("局面已切换");
    return run({ root, moves: [...moves], time, only });
  });
  chain = result.then(
    () => {},
    () => {},
  );
  return result;
}
