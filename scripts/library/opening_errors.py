"""For each main line, compare a plausible alternative in the same position at two fixed search depths."""
import json, hashlib
from concurrent.futures import ThreadPoolExecutor
from compile_masters import *
from board import *
def eval_number(row):
    return row['value'] if row['unit']=='cp' else (1 if row['value']>0 else -1)*(20000-abs(row['value']))
def alternative(item):
    g=item['lines'][0];root=item['startPly'];moves=g['moves'];ps=replay(moves)
    engine=get_engine(); out=None
    # Test a move by the same piece or a natural developing/capturing move near the decision point.
    for k in list(dict.fromkeys([root,min(12,max(6,root+3)),min(18,max(10,root+6))])):
        m=moves[k];fen=ps[k]; b=board_at(fen)
        candidates=[a for a in legal(fen) if a!=m and (a[:2]==m[:2] or a[2:] in b)]
        candidates.sort(key=lambda a:(0 if a[2:] in b else 1,0 if a[:2]==m[:2] else 1,abs(xy(a[2:])[0]-4),a))
        mx=[m]+candidates[:6]
        if len(mx)<2: continue
        sh=engine.analyse(fen,len(mx),8,mx); by_actual={r['moves'][0]:r for r in sh}
        if m not in by_actual:continue
        baseline=eval_number(by_actual[m])
        choices=[r for r in sh if r['moves'][0]!=m and 95<=baseline-eval_number(r)<=950]
        choices.sort(key=lambda r:abs(baseline-eval_number(r)-250))
        for r in choices[:2]:
            bad=r['moves'][0]; deep=engine.analyse(fen,2,11,[m,bad])
            index={t['moves'][0]:t for t in deep}
            if {m,bad}-index.keys() or eval_number(index[m])-eval_number(index[bad])<80 or len(index[bad]['moves'])<3: continue
            out=(k,index[m],index[bad]); break
        if out:break
    if not out:
        # No threshold met. Keep a comparison that doesn't claim error.
        k=root; rows=engine.analyse(ps[k],3,11); row=next(r for r in rows if r['moves'][0]!=moves[k]);out=(k,None,row)
    k,base,row=out;vm=row['moves'][:10]; fen=ps[k]; ms=moves[:k]+vm; pos=replay(vm,fen);n=note_list(pos,vm)
    label=wxf(fen,vm[0]); reply=wxf(pos[1],vm[1])
    seen=base is not None
    intro=(f'此处实战走{wxf(fen,moves[k])}，试改走{label}。第8及11层搜索均更倾向主线；看对手怎样以{reply}回应。' if seen else f'原谱之外可算{label}。对手可从{reply}应对；搜索证据不足以把第一着判错。')
    if seen and base['unit']=='cp' and row['unit']=='cp':
        intro+=f'同一局面按行棋方视角，第11层主谱 {base["value"]:+d}，改走 {row["value"]:+d}（引擎评估单位）。'
    n[0]=intro+' '+n[0]
    if len(vm)>=2:n[-1]+=' 回看关键步，区别对方已经兑现的威胁与接下来仍需计算的选择。'
    return {'name':('易错次序 · ' if seen else '防守对照 · ')+label,'moves':ms,'notes':g['notes'][:k]+n,'intro':intro,'analysis':{'engine':'Fairy-Stockfish 14 LB classical','depth':11,'boundedComparison':True,'main':base,'alternative':row}}
if __name__=='__main__':
    path=DATA/'openings.json';items=json.loads(path.read_text('utf8'))
    with ThreadPoolExecutor(3) as pool:lines=list(pool.map(alternative,items))
    for i,line in zip(items,lines): i['lines']=[l for l in i['lines'] if not l['name'].startswith(('易错次序','防守对照'))]+[line]
    package('openings.json',items)
    print('double-depth counterexamples',sum(l['name'].startswith('易错次序') for l in lines),'of',len(items))

