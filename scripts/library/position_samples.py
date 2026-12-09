"""Index empirical alternatives by piece placement and side, merging reflected scores."""
from collections import defaultdict
from compile_openings import key, identity, wxf, indexed_positions

def index_positions(sequences):
    nodes = defaultdict(list)
    for source in sequences:
        for i in range(1, min(len(source['moves']) - 9, 19)):
            nodes[key(source['p'][i])].append((source, i))
    return nodes

def candidates(nodes, moves, ply):
    root = key(indexed_positions(moves[:ply])[-1])
    options = defaultdict(list)
    for source, idx in nodes[root]:
        options[source['moves'][idx]].append((source, idx))
    return options

def lesson_branches(chapter, nodes, keep_node=False):
    main = chapter['lines'][0]
    moves = main['moves']
    k = chapter['startPly']
    current = [l for l in chapter['lines'] if l.get('source') and '教材' not in l['name']]
    seen = {l['moves'][k] for l in current}
    if len(seen) < 4 and not keep_node:
        choices = sorted(range(2, min(15, len(moves)-7)), key=lambda n:(abs(n-k), -n))
        replacement = next((n for n in choices if len(candidates(nodes, moves, n)) >= 4), k)
        if replacement != k:
            k = replacement
            chapter['startPly'] = k
            current = [main]
            seen = {moves[k]}
    options = candidates(nodes, moves, k)
    for m, rows in sorted(options.items(), key=lambda x:(-len({s['g']['id'] for s,i in x[1]}),x[0])):
        if len(current) >= 5: break
        if m in seen: continue
        seen.add(m)
        seq, i = min(rows, key=lambda r:(r[0]['mirror'], r[0]['g']['id']))
        g=seq['g']
        ms=moves[:k]+seq['moves'][i:i+10]
        current.append({'name':'实战对照 · '+wxf(seq['p'][i],m), 'moves':ms,
                        'intro':'从相同局面接入'+identity(g)+'，追踪五个回合。'+('所引记录左右翻转。' if seq['mirror'] else ''),
                        'source':{'label':identity(g),'url':g['url']}})
    games = {s['g']['id'] for rows in options.values() for s,i in rows}
    for line in current:
        m=line['moves'][k]
        count=len({s['g']['id'] for s,i in options.get(m,[])})
        line['sample']={'matchedGames':len(games),'choseMove':count,'ply':k,'method':'同局面及左右镜像去重，定向选取的ECCO样本'}
        if len(games):
            line['intro']+=' 离线样本中有'+str(len(games))+'盘到达该局面，其中'+str(count)+'盘在此走'+wxf(indexed_positions(moves[:k])[-1],m)+'。'
    chapter['lines']=current

