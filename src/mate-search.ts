import type {MateProof} from "./mate-proof";
export async function findShortMate(root:string,history:string[],fen:string,ms:number,valid:()=>boolean):Promise<MateProof|undefined> {
  if(!valid() || (fen.split(" ")[0].match(/[a-z]/gi)||[]).length>12)return;
  return new Promise(resolve=>{
    let worker:Worker;
    try { worker=new Worker(new URL("./mate-proof.worker.ts",import.meta.url),{type:"module"}); }
    catch {resolve(undefined);return;}
    const finish=(proof?:MateProof)=>{clearInterval(watch);worker.terminate();resolve(proof);};
    const deadline=performance.now()+ms+1200;
    const watch=setInterval(()=>{if(!valid()||performance.now()>deadline)finish();},75);
    worker.onerror=()=>finish();
    worker.onmessage=e=>finish(valid()?e.data||undefined:undefined);
    worker.postMessage({root,history,ms});
  });
}
