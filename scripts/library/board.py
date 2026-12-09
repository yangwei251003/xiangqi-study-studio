"""Position evidence using Fairy-Stockfish legal moves and Xiangqi board geometry."""
from functools import lru_cache
import re
import pyffish as ff

INITIAL=ff.start_fen('xiangqi')
TYPES={'r':'车','n':'马','b':'象','a':'士','k':'将','c':'炮','p':'卒'}
RED={'r':'车','n':'马','b':'相','a':'仕','k':'帅','c':'炮','p':'兵'}
VALUE={'p':1,'b':2,'a':2,'n':4,'c':4,'r':9,'k':100}
FILES='abcdefghi'
NUM='零一二三四五六七八九'
def to_ff(m):
    return m[0]+str(int(m[1])+1)+m[2]+str(int(m[3])+1)
def from_ff(m):
    a,b,c,d=re.fullmatch(r'([a-i])(10|[1-9])([a-i])(10|[1-9])',m).groups()
    return a+str(int(b)-1)+c+str(int(d)-1)
@lru_cache(maxsize=25000)
def next_fen(fen,move):
    return ff.get_fen('xiangqi',fen,[to_ff(move)])
@lru_cache(maxsize=25000)
def legal(fen):
    return [from_ff(m) for m in ff.legal_moves('xiangqi',fen,[])]
def name(p):
    return (RED if p.isupper() else TYPES)[p.lower()]
def desc(board,sq):
    return name(board[sq])+'（'+sq+'）'
def board_at(fen):
    out={}
    for rank,row in enumerate(fen.split()[0].split('/')):
        file=0
        for p in row:
            if p.isdigit(): file+=int(p)
            else:
                out[FILES[file]+str(9-rank)]=p
                file+=1
    return out
def xy(s):
    return FILES.index(s[0]),int(s[1])
def square(x,y):
    return FILES[x]+str(y) if 0<=x<9 and 0<=y<=9 else ''
def path(a,b):
    x,y=xy(a); u,v=xy(b)
    if x!=u and y!=v: return []
    dx=(u>x)-(u<x); dy=(v>y)-(v<y)
    return [square(x+dx*i,y+dy*i) for i in range(1,max(abs(x-u),abs(y-v)))]
def strikes(board,a,b):
    if a==b or a not in board or b not in board: return False
    p=board[a]; x,y=xy(a); u,v=xy(b); dx=u-x; dy=v-y
    side=1 if p.isupper() else -1; t=p.lower()
    if t in 'rc':
        if dx and dy: return False
        screens=sum(s in board for s in path(a,b))
        return screens==(t=='c')
    if t=='n':
        if sorted((abs(dx),abs(dy)))!=[1,2]: return False
        return square(x+(dx//2 if abs(dx)==2 else 0),y+(dy//2 if abs(dy)==2 else 0)) not in board
    if t=='b':
        return abs(dx)==abs(dy)==2 and (v<=4 if side==1 else v>=5) and square(x+dx//2,y+dy//2) not in board
    if t=='p': return (dx==0 and dy==side) or (abs(dx)==1 and dy==0 and (y>=5 if side==1 else y<=4))
    if t=='a': return abs(dx)==abs(dy)==1 and 3<=u<=5 and (v<=2 if side==1 else v>=7)
    if t=='k': return (abs(dx)+abs(dy)==1 and 3<=u<=5 and (v<=2 if side==1 else v>=7)) or (board[b].lower()=='k' and dx==0 and not any(s in board for s in path(a,b)))
    return False
def attacked(board,a,enemy=True):
    return {b for b,p in board.items() if (p.isupper()!=board[a].isupper())==enemy and strikes(board,a,b)}
def checkers(board,red):
    king=next((s for s,p in board.items() if p==('k' if red else 'K')),None)
    return {s for s,p in board.items() if p.isupper()==red and king and strikes(board,s,king)}
@lru_cache(maxsize=25000)
def wxf(fen,m):
    w=ff.get_san('xiangqi',fen,to_ff(m),False,ff.NOTATION_XIANGQI_WXF)
    side=fen.split()[1]=='w'; nums=NUM if side else '0123456789'
    names=dict(zip('RHEAKCP','车马'+('相仕帅炮兵' if side else '象士将炮卒')))
    pattern=re.fullmatch(r'([RHEAKCP])([1-9+\-])([+=\-])([1-9])',w)
    if not pattern: return m
    piece,file,action,to=pattern.groups()
    first=names[piece]+nums[int(file)] if file.isdigit() else ('前' if file=='+' else '后')+names[piece]
    return first+{'=':'平','+':'进','-':'退'}[action]+nums[int(to)]
def replay(moves,fen=INITIAL):
    positions=[fen]
    for i,m in enumerate(moves):
        if m not in legal(fen): raise ValueError(f'illegal {i+1}: {m} {fen}')
        fen=next_fen(fen,m); positions.append(fen)
    return positions
def sort_targets(board,squares):
    return sorted(squares,key=lambda t:(-VALUE[board[t].lower()],t))
def note(fen,m,after,previous=None):
    board,now=board_at(fen),board_at(after)
    a,b=m[:2],m[2:]; p=board[a]; t=p.lower(); red=p.isupper()
    body=''; target=board.get(b); who='红' if red else '黑'
    checks=checkers(now,red); enemies=attacked(now,b); friends=attacked(now,b,False)
    old_enemies=attacked(board,a); old_friends=attacked(board,a,False)
    new_targets=sort_targets(now,{s for s in enemies-old_enemies if now[s].lower() in 'rnc'})
    new_friends=sort_targets(now,{s for s in friends-old_friends if now[s].lower() in 'rnc'})
    if target: body+=('在'+b+'兑回' if previous and previous[2:]==b else '在'+b+'吃掉')+name(target)+'。'
    if checks:
        if b not in checks:
            c=sorted(checks)[0]; body+='腾开线路，由'+desc(now,c)+'将军，必须先解将。'
        elif len(checks)>1: body+='同时形成两路将军，解将要兼顾两条攻击线。'
        elif t=='c':
            king=next(s for s,q in now.items() if q==('k' if red else 'K'))
            h=next(s for s in path(b,king) if s in now); body+='借'+desc(now,h)+'作炮架叫将，守方须处理这条炮线。'
        else: body+='从'+b+'叫将，下一着先核对对方的合法解将点。'
    elif new_targets:
        body+=('同时瞄住'+'和'.join(desc(now,s) for s in new_targets[:2])+'，先算对方能否一着兼顾。' if len(new_targets)>1 else '现在直接瞄住'+desc(now,new_targets[0])+'，先查它的退路和保护。')
    elif new_friends:
        body+='从'+b+'新照应'+desc(now,new_friends[0])+'；交换之前可以沿这条线检查回吃。'
    elif t=='p':
        side='已过河，除向前一步外还能横走。' if ((red and int(b[1])>=5) or (not red and int(b[1])<=4)) else '还在本方河岸，注意身后子力能否利用腾出的格点。'
        body+=name(p)+'到了'+b+'，'+side
    elif t in 'abk':
        if t=='b':
            body+=name(p)+'从'+a+'走到'+b+'，象眼在'+square((xy(a)[0]+xy(b)[0])//2,(xy(a)[1]+xy(b)[1])//2)+'；防守换向后留意原侧的薄处。'
        elif t=='a': body+=name(p)+'换守'+b+'，比较九宫两侧哪一路还可通车。'
        else: body+=name(p)+'改站'+b+'；下一次照将需要重新计算宫内退路。'
    elif t=='n':
        x,y=xy(a);u,v=xy(b);leg=square(x+((u-x)//2 if abs(x-u)==2 else 0),y+((v-y)//2 if abs(y-v)==2 else 0))
        body+='马经'+leg+'这一马腿跳到'+b+'；下一步观察这里的进退空间。'
    else:
        allies=sort_targets(now,friends); en=sort_targets(now,enemies)
        if allies: body+='从'+b+'照应'+desc(now,allies[0])+'，后续交换要算这个联络点。'
        elif en: body+='落在'+b+'后瞄住'+desc(now,en[0])+'，应把对方的守子也算进去。'
        else: body+=name(p)+'从'+a+'转到'+b+'，后续可比较这一'+('横线' if m[1]==m[3] else '纵线')+'上的出路。'
    return wxf(fen,m)+'。'+body


def indexed_positions(moves,fen=INITIAL):
    """Lightweight offline index. Chosen scores go through legal replay on publication."""
    b=board_at(fen);side=fen.split()[1]; clock,turn=map(int,fen.split()[4:6]);ps=[fen]
    for m in moves:
        a,d=m[:2],m[2:]
        piece=b.pop(a)
        clock=0 if d in b or piece.lower()=='p' else clock+1
        b[d]=piece
        if side=='b': turn+=1
        side='b' if side=='w' else 'w'
        board='/'.join(re.sub(r'1+',lambda z:str(len(z[0])), ''.join(b.get(square(x,y),'1') for x in range(9))) for y in reversed(range(10)))
        ps.append(f'{board} {side} - - {clock} {turn}')
    return ps
