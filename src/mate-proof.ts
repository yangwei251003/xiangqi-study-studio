import { applyMove, generateLegalMoves, insufficientMaterial, isKingInCheck, moveToUcci, parseFen, parseUcci, positionKey, type Position } from "@pikafish-js/rules";

export interface MateProof { line:string[]; alternative?:string[]; defenses:number; turns:number }
export function proveShortMate(root:string, history:string[], budgetMs:number):MateProof | undefined {
  let initial=parseFen(root);
  const previous=new Set<string>();
  for(const text of history) {
    previous.add(positionKey(initial));
    const move=parseUcci(text);
    if(!move)return;
    initial=applyMove(initial,move);
  }
  if(initial.board.flat().filter(Boolean).length>12) return;
  const attacker=initial.turn, deadline=performance.now()+budgetMs, expired=Symbol();
  let visits=0;
  const visit=()=>{ if ((++visits & 31)===0 && performance.now()>deadline)throw expired; };

  // A defender needs just one escape. A winning attacker must cover every reply.
  function solve(p:Position, remaining:number, collect=false):MateProof|undefined {
    visit();
    const attacking=p.turn===attacker;
    if(!remaining && (attacking || !isKingInCheck(p,p.turn)))return;
    const legal=generateLegalMoves(p);
    if(!legal.length) {
      if(!attacking && isKingInCheck(p,p.turn)) return {line:[],defenses:0,turns:0};
      return; // The training objective is checkmate. Stalemate has its own label.
    }
    if(!remaining || p.halfmove>=120 || insufficientMaterial(p) || (previous.size && previous.has(positionKey(p))))return;
    const replies:string[][]=[];
    for(const move of legal) {
      const next=applyMove(p,move);
      const proved=solve(next,remaining-1,attacking && collect);
      if(!proved) {if(!attacking)return;continue;}
      const text=moveToUcci(move), line=[text,...proved.line];
      if(attacking)return {line,alternative:proved.alternative && [text,...proved.alternative],defenses:proved.defenses,turns:Math.ceil(line.length/2)};
      replies.push(line);
    }
    if(attacking || !replies.length)return;
    replies.sort((a,b)=>b.length-a.length);
    return {line:replies[0],alternative:collect?replies[1]:undefined,defenses:replies.length,turns:0};
  }
  try {
    for(const plies of [1,3,5]) {
      const proof=solve(initial,plies,true);
      if(proof)return proof;
    }
  } catch(error) { if(error!==expired)throw error; }
}
