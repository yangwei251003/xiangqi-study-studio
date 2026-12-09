"""Fetch only game facts from the selected public scorecards. HTML and third-party annotations are never exported."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from bs4 import BeautifulSoup
from requests import Session
from urllib3.util.retry import Retry
from requests.adapters import HTTPAdapter
import hashlib, json, os, re, tempfile, threading

CACHE = Path(tempfile.gettempdir()) / 'xiangqi-school-sources-v4'
CACHE.mkdir(exist_ok=True)
BASE = 'https://www.xqbase.com/xqbase/'
LOCAL = threading.local()
CODES = 'C48 C44 C47 C49 C91 C92 C72 C10 C11 C13 C51 C55 C56 C61 C65 C68 C90 C95 C97 B32 B33 B35 B12 B13 B14 E12 E20 E38 E01 E02 E06 E07 A27 A28 A36 A37 A39 A61 A63 A65 A50 A53 A54 A04 A00'.split()
def fetch(query):
    if not hasattr(LOCAL,'http'):
        LOCAL.http = Session()
        LOCAL.http.mount('https://',HTTPAdapter(max_retries=Retry(total=2,backoff_factor=.5,status_forcelist=(502,503,504))))
    resp=LOCAL.http.get(BASE+'?'+query,timeout=(7,15))
    resp.raise_for_status()
    return resp.content.decode('gb18030',errors='replace')
def code_rows(code):
    path=CACHE/(code+'.json')
    if path.exists(): return json.loads(path.read_text('utf8'))
    soup=BeautifulSoup(fetch('ecco='+code),'html.parser')
    samples=[]
    for tr in soup.find_all('tr'):
        if tr.find('table'): continue
        link=tr.find('a',href=re.compile(r'gameid=\d+'))
        if not link: continue
        gid=int(re.search(r'gameid=(\d+)',link['href'])[1])
        if not any(x['id']==gid for x in samples):
            samples.append({'id':gid,'row':tr.get_text(' ',strip=True)})
    path.write_text(json.dumps(samples,ensure_ascii=False),'utf8')
    return samples
def game(gid):
    path=CACHE/(str(gid)+'.json')
    if path.exists(): return json.loads(path.read_text('utf8'))
    html=fetch('gameid='+str(gid))
    soup=BeautifulSoup(html,'html.parser')
    head=soup.find('td',background='/images/headerbg.gif').get_text(strip=True)
    fonts=[f.get_text(strip=True) for f in soup.select('p[align=center] font[size="2"]')]
    event,date=fonts[:2]
    black=next(t for t in fonts if t.startswith('黑方')).split()[-1]
    red=next(t for t in fonts if t.startswith('红方')).split()[-1]
    m=re.search(r'jsboard\(\s*"([^"]*)",\s*"([A-I0-9\-\s]+)"',html)
    if not m or m[1]: raise ValueError('nonstandard start or no score')
    moves=m[2].lower().replace('-','').split()
    end=re.search(r'\((红胜|黑胜|和棋|和局|和)\)',soup.pre.get_text()).group(1)
    e=soup.find('a',href=re.compile('ecco=')).get_text(strip=True)
    obj={'id':gid,'event':event,'date':date,'red':red,'black':black,'result':end,'ecco':e,'moves':moves,'url':BASE+'?gameid='+str(gid)}
    path.write_text(json.dumps(obj,ensure_ascii=False),'utf8')
    return obj
def safe(call,arg):
    try: return call(arg)
    except Exception as e: print('source unavailable:',arg,str(e),flush=True); return None
if __name__=='__main__':
    import sys
    if '--locked' in sys.argv:
        gids=json.loads(Path(__file__).with_name('sample-ids.json').read_text('utf8'))
        with ThreadPoolExecutor(4) as pool:
            for result in pool.map(game,gids):
                pass
        print('Cached',len(gids),'selected factual scorecards.')
        sys.exit(0)
    with ThreadPoolExecutor(5) as pool: rows=list(pool.map(lambda v:safe(code_rows,v),CODES))
    gids={1692,3472}
    for code, group in zip(CODES,rows):
        if not group: continue
        for matches in [['甲级联赛'],['全国','个人'],['全国','团体']]:
            ids=[x['id'] for x in group if all(m in x['row'] for m in matches)]
            gids.update(ids[:3])
        gids.update(x['id'] for x in group[:3])
    with ThreadPoolExecutor(5) as pool: games=list(pool.map(lambda v:safe(game,v),sorted(gids)))
    print('records',sum(bool(g) for g in games),'of',len(gids),'in',CACHE)

