import { isLegalMove, isAttacked, pseudoMovesFrom, PIECE_NAMES } from "@pikafish-js/rules";
import {Game,notation} from "./chess";
import {verifiedLine} from "./pikafish";

type Reference=[string,number,number,number,number,number];
type Book={sources:[string,string,string][];positions:Record<string,Reference[]>};
let reading:Promise<Book>|undefined;
export async function studyReference(fen:string, prefer?:string) {
  reading??=fetch(new URL("./references/study-index-v1.json",document.baseURI))
    .then(r=>{if(!r.ok)throw Error("棋谱索引未载入");return r.json() as Promise<Book>})
    .catch(e=>{reading=undefined;throw e});
  const book=await reading;
  const rows=book.positions[fen.split(" ").slice(0,2).join(" ")];
  const row=rows?.find(r=>r[0]===prefer)??rows?.[0];
  if(!row)return;
  const [move,games,openings,source,line,ply]=row;
  const [id,title,url]=book.sources[source];
  return {move,games,openings,id,title,url,line,ply};
}
export type Evidence=NonNullable<Awaited<ReturnType<typeof studyReference>>>;
export type PlanStep={move:string;name:string;side:string;idea:string;weight:number};
export function explainLine(fen:string,moves:string[]):PlanStep[]{
  const game=new Game(fen);
  return verifiedLine(fen,moves,9).map(move=>{
    const before=game.position, from={file:move.charCodeAt(0)-97,rank:Number(move[1])}, to={file:move.charCodeAt(2)-97,rank:Number(move[3])};
    const piece=before.board[from.rank][from.file]!, us=piece.color, them=us==="w"?"b":"w";
    const name=notation(game.fen,move), side=us==="w"?"红":"黑";
    const old=pseudoMovesFrom(before.board,from), replyCount=game.status().legalMoves;
    const result=game.moveUcci(move),after=game.position, status=game.status();
    const targets=pseudoMovesFrom(after.board,to), pieceName=(p:typeof piece)=>PIECE_NAMES[p.type][p.color==="w"?"red":"black"];
    const newly=targets.filter(m=>{
      const target=after.board[m.to.rank][m.to.file];
      return target && target.color===them && ["r","c","n"].includes(target.type) && isLegalMove({...after,turn:us},m) &&
        !old.some(o=>o.to.file===m.to.file&&o.to.rank===m.to.rank);
    }).map(m=>pieceName(after.board[m.to.rank][m.to.file]!)+"（"+String.fromCharCode(97+m.to.file)+m.to.rank+"）");
    let idea="",weight=0;
    if(status.reason==="checkmate"){idea="封住全部解将路径，形成将死";weight=9;}
    else if(status.reason==="stalemate"){idea="封住守方全部合法着，形成困毙";weight=9;}
    else if(result.check){idea="将军"+(status.legalMoves===1?"，对手只有一种合法解将":"，迫使对手先解将");weight=6;}
    if(result.captured){idea+=(idea?"，同时":"")+"吃去对方的"+pieceName(result.captured);weight=Math.max(weight,5);}
    if(newly.length){idea+=(idea?"；":"")+(newly.length>1?"同时瞄住":"新攻")+newly.slice(0,2).join("和");weight=Math.max(weight,newly.length>1?7:4);}
    if(!idea && isAttacked(before.board,from,them) && !isAttacked(after.board,to,them)){idea=pieceName(piece)+"避开原位所受的攻击";weight=3;}
    if(!idea && (us==="w"?from.rank<5&&to.rank>=5:from.rank>4&&to.rank<=4)){idea=pieceName(piece)+"过河，进入对方半场";weight=3;}
    if(!idea && targets.length>old.length){idea=pieceName(piece)+"的活动点由 "+old.length+" 个增至 "+targets.length+" 个";weight=2;}
    if(!idea && ["a","b"].includes(piece.type)){idea="调整"+pieceName(piece)+"的位置，保留九宫防守";}
    if(!idea){idea="把"+pieceName(piece)+"调到 "+move.slice(2)+"，再看对方应手";}
    if(replyCount===1 && !idea.includes("只有"))idea="此处唯一合法应着，"+idea;
    return {move,name,side,idea,weight};
  });
}
export function planText(steps:PlanStep[]) {
  if(!steps.length)return "";
  const [first,reply,third]=steps;
  const ours=steps.slice(2).filter((_,i)=>i%2===0);
  const goal=ours.reduce<PlanStep|undefined>((a,s)=>!a||s.weight>a.weight?s:a,undefined);
  return first.name+"，"+first.idea+"。"+
    (reply?"若对手"+reply.name+"，"+reply.idea+"。":"")+
    (third?"我方可接"+third.name+"，"+third.idea+"。":"")+
    (goal&&goal!==third?"沿这条线继续，可用"+goal.name+"，"+goal.idea+"。":"");
}
