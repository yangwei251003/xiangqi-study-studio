"""Independent legal replay, source alignment and curriculum coverage checks."""
import argparse
from collections import Counter
from hashlib import sha256
from pathlib import Path
import json
import re

import cchess

from board import INITIAL, ff, indexed_positions, to_ff
from compile_openings import MIRROR, key
from fetch_games import CACHE, game
from rare_scores import DARING, IRON

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'public/data'

def digest(moves):
    return sha256(' '.join(moves).encode('ascii')).hexdigest()

def legal_replay(line):
    moves=line['moves']
    assert len(line['notes'])==len(moves) and all(note.strip() for note in line['notes'])
    assert not any(w in note for note in line['notes'] for w in ('马腿跳到', '走到象眼', '过河后可以横走'))
    board=cchess.ChessBoard(INITIAL)
    for i,m in enumerate(moves):
        assert board.is_valid_iccs_move(m) and not board.is_checked_move(*cchess.common.iccs2pos(m)), (line['name'],i,m)
        assert board.move_iccs(m), (line['name'],i,m)
        board.next_turn()
    fairy=ff.get_fen('xiangqi',INITIAL,[to_ff(m) for m in moves])
    assert key(board.to_fen())==key(fairy), (board.to_fen(),fairy)

def same_source(source, prefix, continuation):
    target=key(indexed_positions(prefix)[-1])
    for reverse in (False, True):
        moves=[m.translate(MIRROR) if reverse else m for m in source]
        for i,fen in enumerate(indexed_positions(moves[:30])):
            if key(fen)==target and moves[i:i+len(continuation)]==continuation:
                return True
    return False

def fact(gid,online):
    path=CACHE/(str(gid)+'.json')
    return json.loads(path.read_text('utf8')) if path.exists() else (game(gid) if online else None)

def run(online):
    masters=json.loads((DATA/'masters.json').read_text('utf8'))
    openings=json.loads((DATA/'openings.json').read_text('utf8'))
    assert len(masters)==52 and len(openings)==17 and openings[0]['startPly']==8
    assert Counter(x['tags'][0] for x in masters)=={'全国赛':26,'象甲':26}
    assert len({x['id'] for x in masters+openings})==69
    fingerprints=[]
    checks=Counter()
    for study in masters+openings:
        head=study['lines'][0]['moves']
        for line in study['lines']:
            legal_replay(line)
            checks['allLines']+=1
            checks['legalPliesIncludingSharedPrefixes']+=len(line['moves'])
        if study['kind']=='master':
            fp=digest(head)
            assert fp not in fingerprints
            fingerprints.append(fp)
            assert len({key['ply'] for key in study['checkpoints']})==3
            gid=int(study['id'].split('-')[-1])
            assert re.search('第.{1,6}轮',study['event']) and study['source']['url'].endswith('='+str(gid))
            score=fact(gid,online)
            if score:
                assert score['moves']==head and score['event']==study['event'] and score['result']==study['result']
                assert [score['red'],score['black']]==study['players'] and int(score['date'][:4])==study['year']
                checks['masterScoresComparedToArchive']+=1
            checks['masterPlies']+=len(head)
            checks['masterCheckpoints']+=3
        else:
            k=study['startPly']
            assert len(head)==20
            actual=[l for l in study['lines'][1:] if l.get('source')]
            assert 3<=len(actual)<=5,(study['id'],len(actual))
            first={head[k]}
            for l in actual:
                assert l['moves'][:k]==head[:k] and l['moves'][k] not in first
                first.add(l['moves'][k])
                assert 8<=len(l['moves'])-k<=12
            checks['sourceBackedOpeningAlternatives']+=len(actual)
            err=[l for l in study['lines'] if l.get('analysis')]
            assert len(err)==1 and err[0]['analysis']['main'] and err[0]['name'].startswith('易错次序')
            checks['twoDepthCounterexamples']+=1
            for l in [study['lines'][0],*actual]:
                url=l['source']['url']
                if gid:=re.search(r'gameid=(\d+)',url):
                    score=fact(int(gid[1]),online)
                    if score:
                        n=0 if l is study['lines'][0] else k
                        assert same_source(score['moves'],l['moves'][:n],l['moves'][n:]), (study['id'],l['name'],url)
                        checks['archiveOpeningLinesCompared']+=1
                elif 'wxf-xiangqi.org' in url:
                    assert l['moves'][8:10]==['h6g6','h7h8'] and '深度11' in l['intro']
                    checks['textbookNodeWithEngineSuffix']+=1
                else:
                    matched=next(s for s in DARING+IRON if s[1]==url)
                    assert same_source(re.findall('.{4}',matched[2]),[],l['moves'])
                    checks['communityFragmentsComparedToTranscription']+=1
    print(json.dumps(dict(checks),ensure_ascii=False,indent=2))
    return checks

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--fetch-missing',action='store_true',help='Fetch missing linked factual sourcecards to temporary cache')
    run(parser.parse_args().fetch_missing)

