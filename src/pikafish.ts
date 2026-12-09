import { Game } from "./chess";
import type { Analysis } from "./engine";

type Info = {type:string; line?:string; error?:string; loaded?:number; total?:number};
type Engine = {worker:Worker; send:(s:string)=>void; line?:(s:string)=>void; fail?:(err:Error)=>void};
const directory = new URL("./engine/pikafish-v1/",document.baseURI);
let instance: Engine | undefined, starting: Promise<Engine> | undefined;
let queue = Promise.resolve(), progress = "";
const listeners = new Set<(s:string)=>void>();
const label = (s:string) => { progress=s; for(const listener of listeners) listener(s); };
export const strongReady = () => Boolean(instance);
export function hasStrongSupport() { return window.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined"; }

export function warmStrong() {
  if(hasStrongSupport()) void start().catch(()=>{});
}

function start(): Promise<Engine> {
  if (instance) return Promise.resolve(instance);
  if (starting) return starting;
  if (!hasStrongSupport()) return Promise.reject(Error("当前页面尚未启用共享内存。可刷新后再点深度研判。"));
  label("首次准备皮卡鱼模型，期间可以继续下棋");
  starting = new Promise<Engine>((resolve,reject)=>{
    const worker = new Worker(new URL("worker.js?loader=2",directory));
    const engine:Engine = {worker,send:command=>worker.postMessage({type:"command",command})};
    let timer:ReturnType<typeof setTimeout>;
    function waitForProgress() {
      clearTimeout(timer);
      timer=setTimeout(()=>fault(Error("模型长时间未收到数据，请检查网络后重试")),120000);
    }
    waitForProgress();
    function fault(error:Error) {
      clearTimeout(timer); worker.terminate(); instance=undefined; starting=undefined;
      engine.fail?.(error); reject(error);
    }
    worker.onerror=()=>fault(Error("当前设备未能启动皮卡鱼"));
    worker.onmessage=({data}:{data:Info})=>{
      if(data.type==="net-progress") {
        waitForProgress();
        label("准备皮卡鱼模型 "+Math.floor(100*(data.loaded||0)/(data.total||1))+"%");
      }
      if(data.type==="ready") engine.send("uci");
      if(data.type==="error") fault(Error(data.error||"模型加载失败"));
      if(data.type!=="line") return;
      const s=data.line||"";
      if(s==="uciok") {
        engine.send("setoption name Threads value 1");
        engine.send("setoption name Hash value 32");
        engine.send("isready");
      }
      if(s==="readyok") {clearTimeout(timer);instance=engine;resolve(engine);}
      engine.line?.(s);
    };
    worker.postMessage({type:"init",jsUrl:new URL("pikafish.js",directory).href,wasmUrl:new URL("pikafish.wasm",directory).href,netUrl:new URL("weights/",directory).href});
  }).catch(err=>{starting=undefined;throw err});
  return starting;
}

export function verifiedLine(fen:string, moves:string[], limit=12) {
  const game=new Game(fen), line:string[]=[];
  for(const m of moves.slice(0,limit)){
    if(!/^[a-i][0-9][a-i][0-9]$/.test(m) || game.status().over) break;
    try {game.moveUcci(m);line.push(m);} catch {break;}
  }
  return line;
}

function search(e:Engine, root:string, history:string[], fen:string, ms:number, count:number, valid:()=>boolean) {
  return new Promise<Analysis[]>((resolve,reject)=>{
    const iterations = new Map<number,Map<number,Analysis>>();
    let stopped=0;
    const deadline=performance.now()+ms+1200;
    function finish(error?:Error,result?:Analysis[]) {
      clearInterval(watch);e.line=e.fail=undefined;
      if(error) reject(error);else resolve(result||[]);
    }
    const watch=setInterval(()=>{
      if(!stopped && (!valid() || performance.now()>deadline)) {stopped=performance.now();e.send("stop");}
      if(stopped && performance.now()-stopped>1300) {
        e.worker.terminate();instance=undefined;starting=undefined;finish(Error("皮卡鱼未返回本次结果"));
      }
    },50);
    e.fail=finish;
    e.line=s=>{
      if(s.startsWith("info depth ") && s.includes(" pv ")) {
        const depth=Number(s.match(/\bdepth (\d+)/)?.[1]), rank=Number(s.match(/\bmultipv (\d+)/)?.[1]||1);
        const score=s.match(/\bscore (cp|mate) (-?\d+)/);
        if(!depth||!score||s.includes("bound "))return;
        const pv=s.split(" pv ")[1].trim().split(/\s+/);
        const at=iterations.get(depth)??new Map<number,Analysis>();
        at.set(rank,{engine:"Pikafish NNUE",best:pv[0],pv,depth,[score[1]]:Number(score[2])});
        iterations.set(depth,at);
      }
      if(!s.startsWith("bestmove "))return;
      if(!valid()){finish(Error("局面已切换"));return;}
      const best=s.split(/\s+/)[1];
      const rows=[...iterations.entries()].sort(([a],[b])=>b-a).map(([,rows])=>rows);
      const selected=rows.find(row=>row.get(1)?.best===best && row.size>=count)??rows.find(row=>row.get(1)?.best===best);
      const result=[...(selected?.values()??[])].map(row=>({...row,pv:verifiedLine(fen,row.pv)})).filter(row=>row.pv[0]===row.best);
      if(!result.length)finish(Error("当前局面没有可核验的皮卡鱼主变"));
      else finish(undefined,result);
    };
    e.send("setoption name MultiPV value "+count);
    e.send("position fen "+root+(history.length?" moves "+history.join(" "):""));
    e.send("go movetime "+ms);
  });
}

// A single UCI stream must finish (or acknowledge stop) before the next job starts.
export async function strongSearch(root:string, history:string[], fen:string, ms:number, count:number, valid:()=>boolean, status?:(s:string)=>void):Promise<Analysis[]> {
  if(!valid())throw Error("局面已切换");
  if(status){listeners.add(status);if(progress && !instance) status(progress);}
  let engine:Engine;
  try {engine=await start();} finally {if(status)listeners.delete(status);}
  const job=queue.then(()=>{
    if(!valid() || instance!==engine)throw Error("局面已切换");
    status?.("皮卡鱼正在搜索当前局面");
    return search(engine,root,history,fen,ms,count,valid);
  });
  queue=job.then(()=>{},()=>{});
  return job;
}
