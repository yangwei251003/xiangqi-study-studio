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
    from positional import describe_position
    return describe_position([fen,after],[m],[wxf(fen,m)],0)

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
