import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {START_FEN,parseFen,parseUcci,isLegalMove,applyMove,toFen} from "@pikafish-js/rules";
const folder=new URL("../public/data/",import.meta.url);
const positions=new Map(), sources=[];
let entries=0;
for(const set of ["masters","openings"]){
  const studies=JSON.parse(readFileSync(new URL(set+".json",folder),"utf8"));
  for(const study of studies){
    const source=sources.length;sources.push([study.id,study.title,study.source?.url||""]);
    const seen=new Set();
    for(const [idx,line] of study.lines.entries()){
      if(line.analysis?.boundedComparison && line.analysis.main)continue;
      let pos=parseFen(study.fen||START_FEN);
      for(const [ply,move] of line.moves.entries()){
        const key=toFen(pos).split(" ").slice(0,2).join(" "), m=parseUcci(move);
        if(!m || !isLegalMove(pos,m))throw Error(study.id+" "+move);
        if(!seen.has(key+" "+move)){
          const branches=positions.get(key)??new Map();
          const row=branches.get(move)??[move,0,0,source,idx,ply];
          row[set==="masters"?1:2]++;
          branches.set(move,row);positions.set(key,branches);
          seen.add(key+" "+move);entries++;
        }
        pos=applyMove(pos,m);
      }
    }
  }
}
const index=Object.fromEntries([...positions].map(([key,map])=>[key,[...map.values()].sort((a,b)=>b[1]-a[1]||b[2]-a[2])]));
const output=new URL("../references/",folder);
mkdirSync(output,{recursive:true});
writeFileSync(new URL("study-index-v1.json",output),JSON.stringify({sources,positions:index}));
console.log({sources:sources.length,positions:positions.size,entries});
