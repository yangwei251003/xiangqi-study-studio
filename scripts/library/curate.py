"""Attach position-specific training content and provenance to the exported lessons."""
from concurrent.futures import ThreadPoolExecutor
from collections import defaultdict
from pathlib import Path
import json,re
from compile_openings import *
from rare_scores import DARING,IRON
from position_samples import index_positions,lesson_branches
from positional import annotate
DOC='https://www.wxf-xiangqi.org/images/free_download_books/xiangqi_introduction_chessplayers_20150323.pdf#page=85'
FIRST={
0:'中炮对准黑方中卒，但红中兵也是唯一炮架。先保留中兵，在两翼争取出车速度。',
1:'黑左马一着出动、护住中卒，也给车９平８腾出通道。红炮此时若径取中卒，要计算黑马的回吃。',
2:'右马出动后，红一路车可以横移至二路。中炮在中央威胁中卒，马和车由侧翼跟上。',
3:'黑车抢占８路线。眼下同路的黑炮仍在车前，何时平炮让路决定双方的车会不会直接相遇。',
4:'红车跟占二路。车已和黑炮、黑车在同一条纵线上，下一阶段的选择围绕进车过河和黑炮让线。',
5:'推进７卒争河，给黑左马的后续进路留空间。推进后的卒也会成为红过河车可以接触的目标。',
6:'红车先压到黑炮前方。黑方若移开炮，后面的车就能直接邀兑；红车需要预留横向退路。',
7:'黑方第二匹马跃出，双马守中。此时红方要平衡七路兵马的出动与右车连续调动消耗的先手。',
8:'先挺七兵，给左马向河口的进路腾出空间，也使黑方３卒推进后很快发生接触。左车、左马仍在原位。',
9:'黑炮让开８路线，黑车与红过河车直接相照。红方既可考虑换车，也可横车避兑，实战选择后者。',
10:'红车横至三路，避开兑车并靠近黑７路马与前进的卒。黑马有根，直接吃马须重算交换。',
11:'黑边炮后撤一格，留下平７路追车的手段。红方现在可投入左马、中兵或左炮，三种方案对子力联络的要求不同。',
12:'申鹏把左炮转到仕角。不同于先跳左马，红方暂时保留左马的落点，将注意力给了肋道。',
13:'黑马由３路退入窝心，以自身照应另一马。代价是占住宫心，士和将的活动要重新安排。',
14:'红车退一步拿下过河卒。此刻车在g5，黑方可出炮利用肋道，也可飞象直接攻击这辆车。',
15:'尚威平右炮占肋，下一回合红方车九进二。另一次象甲实战苗永鹏改走象３进５，直接攻击g5上的红车，红车随即横移。',
}
def pref_label(q): return q['name'].split(' · ')[-1]
def reread(name):return json.loads((DATA/name).read_text('utf8'))
def provenance(g):return {'label':identity(g),'url':g['url']}
def variation(prefix,tail,title,intro,source):
    ms=prefix+tail
    return {'name':title,'moves':ms,'notes':annotate(ms),'intro':intro,'source':source}
def rare(ch,ix):
    raw=DARING if ix==15 else IRON;k=1 if ix==15 else 2
    ch['startPly']=k;ch['lines']=[]
    for j,(label,url,packed) in enumerate(raw):
        ms=re.findall('.{4}',packed)
        if ix==16 and not j:ms=[m.translate(MIRROR) for m in ms]
        f=indexed_positions(ms[:k])[-1];first=wxf(f,ms[k]);src={'label':label,'url':url}
        intro='据公开的社区实谱或专题记录选取短谱，编注与盘面重新生成。'+('此盘缺正式赛事与日期，不能用作职业胜率样本。' if ix==15 else '各分支对应不同实谱或公开布局例。')
        if not j:ch['source']=src
        ch['lines'].append(variation([],ms,'实谱主变' if not j else '同局面对照 · '+first,intro,src))
    ch['summary']=TOPICS[ix][2]+' 以社区实谱考察弃子后的补偿。现有样本无法推断职业比赛中的使用频率。'
def annotate_openings():
    items=reread('openings.json');std=[]
    selected=set(json.loads(Path(__file__).with_name('sample-ids.json').read_text('utf8')))
    raw=[g for g in sources() if g['id'] in selected]
    if len(raw)!=len(selected):raise ValueError('Fetch the locked sample before regenerating counts.')
    for g in raw:
        for mir in (False,True):
            std.append(wrap(g,[m.translate(MIRROR) if mir else m for m in g['moves'][:27]],mir))
    nodes=index_positions(std)
    for ix,c in enumerate(items):
        c['lines']=[l for l in c['lines'] if not l['name'].startswith(('易错次序','防守对照'))]
        if ix>=15:
            rare(c,ix)
        else:
            if ix==1:
                g=next(t for t in sources() if t['id']==4873);seq=wrap(g,g['moves'][:26])
                c['lines']=[line_data(seq,[],0,20,'必修主变',TOPICS[ix][3])]
                c['startPly']=8;c['source']=provenance(g)
            lesson_branches(c,nodes,keep_node=ix==0)
            for l in c['lines']: l['notes']=annotate(l['moves'])
        primary=c['lines'][0];k=c['startPly']
        r,b=development(primary['moves'])
        primary['notes'][-1]+=' 十回合内，红方先后动用'+str(r)+'枚车马炮，黑方动用'+str(b)+'枚。'+TOPICS[ix][3]
        if ix==0:
            for l in c['lines']:
                for i,m in enumerate(l['moves']):
                    if i in FIRST and m==primary['moves'][i] and l['moves'][:i]==primary['moves'][:i]:
                        l['notes'][i]=wxf(indexed_positions(l['moves'][:i])[-1],m)+'。'+FIRST[i]
            fen=indexed_positions(primary['moves'][:8])[-1]
            fx=['h6g6','h7h8'];p2=indexed_positions(fx,fen)[-1]
            calc=get_engine().analyse(p2,multi=1,depth=11)[0]['moves'][:8]
            l=variation(primary['moves'][:8],fx+calc,'教材对照 · 车二平三','教材把提前平车列为节奏题。演示红车先平三、黑炮退一，后续按深度11从此局面另算。',{'label':'世象联所载教材 · 第85、89页','url':DOC})
            l['notes'][8]='车二平三。红方主动撤开二路线的车，黑炮可以从８路直接后撤再转７路，省掉先绕到边线的一手。'
            c['lines']=[primary,next(l for l in c['lines'] if l['moves'][8]=='b0a2'),l]+[l for l in c['lines'][1:] if l['moves'][8] not in ('b0a2','h6g6')][:3]
    for i in items:
        for l in i['lines']:
            url=l['source']['url']
            l['source']['role']='赛事着法记录' if 'gameid=' in url else ('教材节点，后续独立计算' if 'wxf-xiangqi' in url else '公开对局或布局举例')
    package('openings.json',items)
def improve_masters():
    items=reread('masters.json');ids={i['id']:i for i in items}
    archive={g['id']:g for g in sources()}
    for item in items:
        score=archive[int(item['id'].split('-')[1])]
        item['date']=score['date']
        item['round']=re.search(r'第.{1,6}轮',score['event'])[0]
        item['source'].update({'role':'赛事着法记录','verification':'全谱逐着对照原记录，以规则库重放','scoreSha256':sha256(' '.join(score['moves']).encode('ascii')).hexdigest()})
        head=item['lines'][0];ms=head['moves'];intro=opening_label(score)
        item['lines']=[l for l in item['lines'] if not l['name'].startswith('实谱互证')]
        p=indexed_positions(ms)
        checkpoints=[]
        for l in item['lines']:
            l['notes']=annotate(l['moves'])
            if l is head:continue
            k=next(i for i,(a,b) in enumerate(zip(ms,l['moves'])) if a!=b)
            branch=l['moves'][k:]; v=wxf(p[k],branch[0]);real=wxf(p[k],ms[k]);reply=wxf(p[k+1],ms[k+1])
            head['notes'][k]+=' 实战'+real+'后对手以'+reply+'响应；若先'+v+'，分析线预期'+wxf(indexed_positions(branch[:1],p[k])[-1],branch[1])+'。'
            checkpoints.append({'ply':k,'title':'比较第'+str(k//2+1)+'回合的两种计划','prompt':f'比较{real}与{v}。先算对手最直接的反击，再翻开两条路线。','source':'实战与深度9引擎候选对照'})
        head['notes'][-1]+=' 赛事记录在此收束，登记结果为'+item['result']+'。'
        item['checkpoints']=checkpoints
        k=checkpoints[1]['ply'];r,b=development(ms[:min(20,len(ms))])
        item['summary']=intro+'。前十回合红黑分别动用'+str(r)+'、'+str(b)+'枚车马炮。第'+str(k//2+1)+'回合可比较实战'+wxf(p[k],ms[k])+'与分析候选。'
    for gid,other in [('master-1692','master-3472'),('master-3472','master-1692')]:
        it,peer=ids[gid],ids[other];a,b=it['lines'][0],peer['lines'][0];k=15
        assert key(indexed_positions(a['moves'][:k])[-1])==key(indexed_positions(b['moves'][:k])[-1])
        name=wxf(indexed_positions(a['moves'][:k])[-1],b['moves'][k]);line=variation(a['moves'][:k],b['moves'][k:k+10],'实谱互证 · '+name,'走子次序不同，两盘却到了同一盘面。此处转入'+peer['title']+'的实际续着。',peer['source'])
        it['lines'].append(line);it['summary']+=' 同读'+peer['title']+'第八回合的不同应对。'
        if gid=='master-1692':
            for i,n in FIRST.items():a['notes'][i]=wxf(indexed_positions(a['moves'][:i])[-1],a['moves'][i])+'。'+n
    package('masters.json',items)
if __name__=='__main__':
    import sys
    if 'openings' in sys.argv:annotate_openings()
    if 'masters' in sys.argv:improve_masters()

