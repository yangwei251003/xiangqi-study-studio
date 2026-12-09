// Import in a Chromium tab on the Vite development origin. Both engines run locally.
import { Game, START_FEN, moveToUcci } from "../src/chess.ts";

export async function player(neural) {
  const folder = new URL(neural ? "/engine/pikafish-v1/" : "/engine/", location.origin);
  const worker = new Worker(new URL("worker.js", folder));
  const send = command => worker.postMessage(neural ? {type:"command",command} : command);
  let handoff, failure;
  function until(prefix, action) {
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error("engine overdue: "+prefix)),120000);
      failure = msg => {clearTimeout(timeout);reject(Error(msg));};
      handoff = line => {
        if(line.startsWith(prefix)) {clearTimeout(timeout);handoff=failure=undefined;resolve(line);}
      };
      action?.();
    });
  }
  worker.onerror=e=>failure?.(e.message);
  worker.onmessage=({data})=>{
    if(neural && data.type==="ready")send("uci");
    if(neural && data.type==="error")failure?.(data.error);
    const line=neural ? data.line : data;
    if(typeof line==="string")handoff?.(line);
  };
  await until("uciok",()=>{
    if(neural)worker.postMessage({type:"init",jsUrl:new URL("pikafish.js",folder).href,wasmUrl:new URL("pikafish.wasm",folder).href,netUrl:new URL("weights/",folder).href});
  });
  if(!neural){send("setoption name UCI_Variant value xiangqi");send("setoption name Use NNUE value false");}
  send("setoption name Threads value 1");send("setoption name Hash value 32");
  const convert = m => m.replace(/([a-i])(\d)/g,(_,f,r)=>f+(Number(r)+1));
  return {
    reset:()=>until("readyok",()=>{send("ucinewgame");send("isready");}),
    async move(fen,history,time) {
      send("position fen "+fen+(history.length?" moves "+(neural?history:history.map(convert)).join(" "):""));
      const line=await until("bestmove ",()=>send("go movetime "+time));
      const m=line.split(" ")[1];
      return neural?m:m.replace(/([a-i])(10|[1-9])/g,(_,f,r)=>f+(Number(r)-1));
    },
    close:()=>worker.terminate()
  };
}
export async function match(opens=12,ms=70,cap=200) {
  const sides=await Promise.all([player(true),player(false)]);
  const book=await (await fetch("/data/openings.json")).json(), results=[];
  try {
    for(const [i,opening] of book.slice(0,opens).entries()){
      for(const neuralRed of [true,false]){
        await Promise.all(sides.map(s=>s.reset()));
        const g=new Game(), history=[...opening.lines[0].moves.slice(0,10)];
        for(const m of history)g.moveUcci(m);
        let plies=0;
        while(!g.status().over && plies<cap){
          const red=g.turn==="w", bot=sides[(red===neuralRed)?0:1];
          const m=await bot.move(START_FEN,history,ms);
          if(!g.legalMoves().some(l=>moveToUcci(l)===m))throw Error("illegal "+m+" "+g.fen);
          g.moveUcci(m);history.push(m);plies++;
        }
        const {over,result,reason}=g.status();
        const row={i,opening:opening.id,neuralRed,plies,result:over?result:"unfinished",reason:reason||"ply-limit",history:history.join(" ")};
        results.push(row);await window.matchResult?.(row);
      }
    }
  } finally {sides.forEach(s=>s.close());}
  return results;
}
