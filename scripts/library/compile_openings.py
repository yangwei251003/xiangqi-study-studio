"""Compare published game facts at matching positions, including transpositions and left-right symmetry."""
from collections import defaultdict,Counter
from functools import lru_cache
from urllib.parse import urljoin
import requests,hashlib
from compile_masters import *
from opening_catalog import TOPICS
MIRROR=str.maketrans('abcdefghi','ihgfedcba')
def key(fen): return tuple(fen.split()[:2])
def identity(g):
    return f"{g['date']} · {g['red']}对{g['black']}"
def wrap(g,moves,mirrored=False):
    positions=indexed_positions(moves);return {'g':g,'moves':moves,'p':positions,'mirror':mirrored}
def line_data(seq,prefix,k,length,name,intro):
    g=seq['g']; moves=prefix+seq['moves'][k:k+length]; positions=replay(moves)
    return {'name':name,'moves':moves,'notes':note_list(positions,moves),'intro':intro+' 谱例：'+identity(g)+('（左右镜像读谱）' if seq['mirror'] else '')+'。','source':{'label':identity(g),'url':g['url']}}
def rare_example(index):
    ident='11907' if index==15 else '5771'
    url='https://www.xiangqiqipu.com/Category/View-'+ident+'.html'
    cache=CACHE/('teaching-'+ident+'.json')
    if cache.exists(): raw=json.loads(cache.read_text('utf8'))
    else:
        resp=requests.get(url,timeout=20); resp.raise_for_status()
        blob=re.search(rb'\[DhtmlXQ_movelist\]([0-9]+)\[/DhtmlXQ_movelist\]',resp.content)[1].decode()
        raw=[]
        for i in range(0,len(blob),4):
            a,b,c,d=map(int,blob[i:i+4]);raw.append(FILES[a]+str(9-b)+FILES[c]+str(9-d))
        cache.write_text(json.dumps(raw),'utf8')
    return {'id':ident,'date':'专题讲解','red':'红方','black':'黑方','url':url,'moves':raw}
def first_indices(standard,topic):
    store=defaultdict(list)
    for s in standard:
        if s['g']['ecco'][:3] not in topic[1].split(): continue
        for i in range(2,min(15,len(s['moves'])-9)):
            store[key(s['p'][i])].append((s,i))
    return store
def score(seq,topic_i,k,group):
    if topic_i==0: return (100000 if seq['g']['id']==1692 and not seq['mirror'] and k==8 else -1,)
    diversity=len({r['moves'][i] for r,i in group})
    return (min(4,diversity),-abs(k-7),min(len(group),10),-int(seq['mirror']),-seq['g']['id'])
def chapters(records):
    normalized=[]
    for g in records:
        for mir in [False,True]:
            try: normalized.append(wrap(g,[m.translate(MIRROR) if mir else m for m in g['moves'][:26]],mir))
            except ValueError: continue
    results=[]
    for ix,topic in enumerate(TOPICS):
        title,codes,summary,task=topic
        if ix>=15:
            g=rare_example(ix); seq=wrap(g,g['moves'][:24]);k=3 if ix==15 else 1
            primary=line_data(seq,[],0,20,'专题主变','公开专题记录的主线，逐着重新编注。')
            group=[]
            intro='冷门教学谱，首着与应对例可追溯。常见分支频率尚待更多赛事样本。'
        else:
            packs=first_indices(normalized,topic)
            if ix==0:
                seq=next(s for s in normalized if s['g']['id']==1692 and not s['mirror']);k=8
                group=[(s,i) for s in normalized for i in range(5,13) if key(s['p'][i])==key(seq['p'][k])]
            else:
                options=[(score(s,ix,k,gr),s,k,gr) for gr in packs.values() for s,k in gr if len(s['moves'])>=20]
                _,seq,k,group=max(options,key=lambda x:x[0])
            g=seq['g'];primary=line_data(seq,[],0,20,'必修主变',task)
            intro='10回合完整主线。标记节点的对照来自赛事样本，频率随样本范围变化。'
        lines=[primary];seen={seq['moves'][k]}; positions=seq['p']
        if ix<15:
            branch=defaultdict(list)
            for s,i in group:
                if len(s['moves'])-i>=8:branch[s['moves'][i]].append((s,i))
            for m in sorted(branch,key=lambda m:(-len(branch[m]),m)):
                if m in seen or len(lines)>=5: continue
                s,i=max(branch[m],key=lambda pair:len(pair[0]['moves'])-pair[1])
                seen.add(m);which=wxf(positions[k],m)
                lines.append(line_data(s,seq['moves'][:k],i,10,'第'+str(k//2+1)+'回合 · '+which,'由相同局面接入所引实战，沿这一着再走五回合。'))
        else:
            # Report defensive resources as explicitly labelled analysis, never as established frequency.
            e=get_engine();out=e.analyse(positions[k],multi=4,depth=11)
            for cand in out:
                vm=cand['moves'][:10]
                if vm[0] in seen: continue
                seen.add(vm[0]);ms=seq['moves'][:k]+vm
                lines.append({'name':'实验对照 · '+wxf(positions[k],vm[0]),'moves':ms,'notes':note_list(replay(ms),ms),'intro':'从专题原谱分叉，后续为深度11的计算样例，实战频率待补证。'})
        before=board_at(positions[0]);after=board_at(positions[20])
        # Count turns taken to mobilise each named piece, tracked by initial square.
        red,black=development(seq['moves'][:20])
        primary['notes'][-1]+=' 前十回合，红方出动'+str(red)+'枚不同车马炮，黑方出动'+str(black)+'枚。'+task
        primary['notes'][k]+=' 同一盘面可以换看其他分支。'+task
        results.append({'kind':'opening','id':f'opening-{ix+1:02d}','title':title,'summary':summary+' '+intro,'startPly':k,'tags':['中炮体系' if ix<8 else ('稳健体系' if ix<13 else '偏门与设陷'),('谱例研究' if ix<15 else '冷门专题')],'source':{'label':identity(g) if ix<15 else '象棋棋谱网 · 公开专题主线','url':g['url']},'lines':lines})
    return results
def development(moves):
    board=board_at(INITIAL);ids={sq:(p,sq) for sq,p in board.items()}; moved=set()
    for m in moves:
        p=ids.pop(m[:2]);ids[m[2:]]=p
        if p[0].lower() in 'rnc': moved.add(p)
    return sum(p.isupper() for p,_ in moved),sum(p.islower() for p,_ in moved)
if __name__=='__main__':
    seeds=Path(__file__).with_name('opening-seeds.json')
    out=json.loads(seeds.read_text('utf8')) if seeds.exists() else chapters(sources())
    package('openings.json',out)
    print('opening seeds',len(out))
