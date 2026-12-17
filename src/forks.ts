import { Game, START_FEN, notation } from "./chess";
import { read, save } from "./storage";
import { btn, esc, safeUrl } from "./ui";
import type { Study } from "./types";
type Fork = { id:string; index:number; ply:number; fen:string; expected:string; played:string; alt:string; count:number; done:boolean };
const key = "first-forks-v1";
export function forks():Fork[] {
 const a=read<Fork[]>(key,[]);
 return Array.isArray(a)?a.filter(x=>x&&typeof x.id==="string"&&typeof x.fen==="string"&&Number.isInteger(x.index)&&Number.isInteger(x.ply)):[];
}
export const uid=(f:Fork)=>[f.id,f.index,f.ply,f.expected].join("|");
export function remember(study:Study,index:number,ply:number,fen:string,played:string,alt:string){
 const expected=study.lines[index]?.moves[ply];
 if(!expected||expected===played||study.id.startsWith("private-"))return false;
 const data={id:study.id,index,ply,fen,expected,played,alt,count:1,done:false};
 const old=forks(), k=uid(data);
 data.count+=(old.find(x=>uid(x)===k)?.count||0);
 try {save(key,[data,...old.filter(x=>uid(x)!==k)].slice(0,60));return true}
 catch{return false}
}
export function complete(k:string){
 try{save(key,forks().map(x=>uid(x)===k?{...x,done:true}:x));return true}catch{return false}
}
export function valid(f:Fork,s:Study){
 try {
  const line=s.lines[f.index];
  if(!line||line.moves[f.ply]!==f.expected)return false;
  const g=new Game(s.fen||START_FEN);
  for(const m of line.moves.slice(0,f.ply))g.moveUcci(m);
  if(g.fen!==f.fen)return false;
  g.moveUcci(f.played);
  return true;
 }catch{return false}
}
export function forkList(find:(id:string)=>Study|undefined){
 const cards=forks().flatMap(f=>{
  const s=find(f.id);
  if(!s||!valid(f,s))return [];
  const l=s.lines[f.index], source=l.source||s.source;
  return [`<article><small>${f.done?"已回忆":"待练"} · 第 ${f.ply+1} 手 · 记录 ${f.count} 次</small>
  <h3>${esc(s.title)}</h3>${btn("fork",f.done?"再练一次":"回到分歧前",{value:uid(f),icon:"target"})}
  <details><summary>对照两种走法与谱源</summary>
  <p>你走了 <b>${esc(notation(f.fen,f.played))}</b> · ${esc(f.alt||"未匹配收录的应法")}<br>
  指定线 <b>${esc(notation(f.fen,f.expected))}</b> · ${esc(l.name)}</p>
  <p>${esc(l.notes?.[f.ply]||l.intro||"请结合后续应着比较。")}</p>
  ${source?.url?`<a href="${esc(safeUrl(source.url))}" target="_blank" rel="noopener">${esc(source.label)} ↗</a>`:esc(source?.label||"课程自编线")}
  </details></article>`];
 });
 return `<section class="forks"><h2>首处分歧 · ${cards.length}</h2>
 <p>谱线不同未必是坏棋。回到原局，先独立走出指定一着。</p>
 ${cards.join("")||"在开局试走另一条应法，即可生成本机复习卡。"} </section>`
}
