"""Select distinct national and league games, annotate the score and generate three calculation stops."""
from pathlib import Path
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json,re,threading
from fetch_games import CACHE
from board import *
from analysis_engine import Engine
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/'public/data'
TMP=CACHE/'generated'
TMP.mkdir(exist_ok=True)
LOCAL=threading.local()
def package(filename,items):
    path=DATA/filename
    path.write_text(json.dumps(items,ensure_ascii=False,indent=1)+'\n','utf8')
def sources():
    return [json.loads(p.read_text('utf8')) for p in sorted(CACHE.glob('[0-9]*.json'))]
def category(g):
    e=g['event']
    if '甲级联赛' in e: return '象甲'
    if '全国' in e and any(t in e for t in ('个人','团体')): return '全国赛'
    return '其他'
def select(records):
    lock=Path(__file__).with_name('selection.json')
    if lock.exists():
        by_id={g['id']:g for g in records}
        return [by_id[i] for i in json.loads(lock.read_text('utf8'))]
    chosen=[]
    for cat,seed in [('全国赛',1692),('象甲',3472)]:
        options=[g for g in records if category(g)==cat and '轮' in g['event'] and len(g['moves'])>=52]
        group=[next(g for g in options if g['id']==seed)]
        while len(group)<26:
            freq=Counter(g['ecco'][:3] for g in group)
            ps=Counter(p for g in group for p in (g['red'],g['black']))
            years=Counter(g['date'][:4] for g in group); wins=Counter(g['result'] for g in group)
            candidates=[g for g in options if g not in group and not any(g['moves']==k['moves'] for k in group+chosen)]
            group.append(min(candidates,key=lambda g:(freq[g['ecco'][:3]],ps[g['red']]+ps[g['black']],years[g['date'][:4]],wins[g['result']],abs(75-len(g['moves'])),g['id'])))
        chosen.extend(group)
    return chosen
def note_list(positions,moves):
    from positional import annotate
    return annotate(moves,positions[0])
def opening_label(g):
    return g['ecco'].split('. ',1)[-1].replace('其他','别变').strip()
def full(g):
    cache=TMP/('master-'+str(g['id'])+'.json')
    if cache.exists(): return json.loads(cache.read_text('utf8'))
    moves=g['moves']; positions=replay(moves)
    notes=note_list(positions,moves)
    # Sharp middle-game decisions come before their answers in the player.
    keys=[]
    for start,end in [(9,21),(22,40),(41,min(68,len(moves)-5))]:
        if start>=len(moves)-4: start=max(keys[-1]+1,len(moves)-8);end=len(moves)-3
        options=list(range(start,min(end,len(moves)-2)))
        if not options: continue
        def interest(k):
            b=board_at(positions[k]); m=moves[k]; now=board_at(positions[k+1])
            return ((m[2:] in b)*1.3+len(checkers(now,b[m[:2]].isupper()))*2+
                    sum(VALUE[now[s].lower()]>=4 for s in attacked(now,m[2:]))*.7)
        keys.append(max(options,key=interest))
    if g['id'] in (1692,3472): keys[0]=15
    lines=[{'name':'实战全谱','moves':moves,'notes':notes,'intro':g['event']+'，'+g['date']+'。先从实战双方的计划开始读。'}]
    engine=get_engine()
    for i,k in enumerate(keys):
        fen=positions[k]; analysis=engine.analyse(fen,multi=3)
        vm=next((r['moves'] for r in analysis if r['moves'] and r['moves'][0]!=moves[k]),[])
        if not vm: continue
        vm=vm[:6]; line=moves[:k]+vm
        pvar=replay(vm,fen); descs=note_list(pvar,vm)
        label=f'第{k//2+1}回合'+('红' if k%2==0 else '黑')
        other=wxf(fen,vm[0]); real=wxf(fen,moves[k]); reply=wxf(positions[k+1],moves[k+1])
        notes[k]+=' 对照'+other+'：实战对手接'+reply+'；变化页可并排追踪另一路的应手。'
        lines.append({'name':label+' · 另算'+other,'moves':line,'notes':notes[:k]+descs,'intro':label+'先猜实战着。走'+real+'进入主谱，另一条从'+other+'起算；后者为经典评估引擎深度9的分析线。'})
    notes[-1]+=' 赛事记录至此，结果为'+g['result']+'。'
    summary=opening_label(g)+'。'+('与另一盘C48实战对读，第8回合黑方有两种实际选择。' if g['id'] in (1692,3472) else '在变化标签中停下试算，比较实战应手与分析候选。')
    item={'id':'master-'+str(g['id']),'kind':'master','title':g['red']+' 对 '+g['black'],'summary':summary,'tags':[category(g),g['ecco'][:3],g['result']],'source':{'label':g['date']+' · '+g['event']+' 赛事棋谱记录','url':g['url']},'players':[g['red'],g['black']],'result':g['result'],'year':int(g['date'][:4]),'event':g['event'],'lines':lines}
    cache.write_text(json.dumps(item,ensure_ascii=False),'utf8')
    return item
def get_engine():
    if not hasattr(LOCAL,'engine'): LOCAL.engine=Engine()
    return LOCAL.engine
if __name__=='__main__':
    chosen=select(sources())
    with ThreadPoolExecutor(3) as pool: items=list(pool.map(full,chosen))
    package('masters.json',items)
    print('master scores',len(items),sum(len(i['lines'][0]['moves']) for i in items))

