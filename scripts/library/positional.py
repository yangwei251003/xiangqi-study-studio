"""Describe changes in contact, king exposure and the continuation actually on the displayed line."""
from functools import lru_cache
from board import *
@lru_cache(maxsize=20480)
def relations(position):
    b=board_at(position)
    contacts={(s,t) for s in b for t in b if s!=t and strikes(b,s,t)}
    return b,contacts
def label(b,sq):
    return ('红' if b[sq].isupper() else '黑')+name(b[sq])+'（'+sq+'）'
def point_word(sq,red):
    x,y=xy(sq); rank=y if red else 9-y
    if x in (3,5): f='肋道'
    elif x==4:f='中路'
    elif x in (0,8): f='边线'
    else:f='侧翼'
    if rank>=7: return '对方阵地的'+f
    if rank>=5: return '对方河岸的'+f
    if rank==4:return '己方河口的'+f
    return '己阵'+f
def activity(b,sq):
    p=b[sq];x,y=xy(sq);out=set()
    def add(x,y):
        s=square(x,y)
        if s and (s not in b or b[s].isupper()!=p.isupper()): out.add(s)
    if p.lower() in 'rc':
        for dx,dy in ((1,0),(-1,0),(0,1),(0,-1)):
            screen=False
            for i in range(1,10):
                s=square(x+i*dx,y+i*dy)
                if not s:break
                if s in b:
                    if p.lower()=='r' or screen:
                        add(*xy(s));break
                    screen=True
                elif not screen:out.add(s)
    elif p.lower()=='n':
        for dx,dy in ((1,2),(1,-2),(-1,2),(-1,-2),(2,1),(2,-1),(-2,1),(-2,-1)):
            leg=square(x+(dx//2 if abs(dx)==2 else 0),y+(dy//2 if abs(dy)==2 else 0))
            if leg not in b:add(x+dx,y+dy)
    return out
def describe_position(pos,moves,names,i):
    before,posafter=pos[i].split()[0],pos[i+1].split()[0]
    b,rels=relations(before);now,acts=relations(posafter)
    m=moves[i];a,d=m[:2],m[2:];p=b[a];red=p.isupper();t=p.lower()
    # Map the moving piece's former contacts to its new square. Remaining new edges are genuinely new.
    old={(d if u==a else u,d if v==a else v) for u,v in rels if u!=d and v!=d}
    gained=acts-old
    lost=old-acts
    friends=lambda s:now[s].isupper()==red
    enemy=lambda s: not friends(s)
    value=lambda s:VALUE[now[s].lower()]
    threats=[(u,v) for u,v in gained if friends(u) and enemy(v)]
    guards=[(u,v) for u,v in gained if friends(u) and friends(v) and u!=v]
    threats.sort(key=lambda e:(-value(e[1]),e[0]!=d,e))
    guards.sort(key=lambda e:(-value(e[1]) if now[e[1]].lower()!='k' else -2,e[0]!=d,e))
    checks=[(u,v) for u,v in acts if friends(u) and now[v].lower()=='k' and enemy(v)]
    oldchecks=[u for u,v in rels if b[u].isupper()!=red and b[v].lower()=='k' and b[v].isupper()==red]
    parts=[]
    target=b.get(d)
    nextmove=moves[i+1] if i+1<len(moves) else None
    if target:
        recapt=nextmove and nextmove[2:]==d
        previous_capture=i>0 and moves[i-1][2:]==d and d in board_at(pos[i-1])
        if recapt:
            parts.append(label(b,a)+'取'+label(b,d)+'，对方随即用'+names[i+1]+'回吃；这组交换移除了'+name(p)+'和'+name(target)+'。')
        elif previous_capture:
            parts.append(label(b,a)+'在'+d+'回吃'+name(target)+'，上一着的交换在这里兑现。')
        else:
            guards_before=[u for u,v in rels if v==d and b[u].isupper()==target.isupper()]
            parts.append(('取掉'+label(b,d)+'，' + ('原先照应这里的'+label(b,guards_before[0])+'未在随即一着回吃。' if nextmove and guards_before else ('这枚子在原位缺少直接保护。' if not guards_before else '该处原有直接保护。'))))
    if checks:
        us=sorted(u for u,v in checks)
        if len(us)>1:parts.append('将位同时受到'+'、'.join(label(now,u) for u in us)+'两路控制。')
        elif us[0]!=d:parts.append('移开'+name(p)+'后，'+label(now,us[0])+'的攻击线直达将位，先手来自这次闪将。')
        elif t=='c':
            king=checks[0][1];screen=next(s for s in path(d,king) if s in now)
            parts.append('以'+label(now,screen)+'为架，从'+d+'压到九宫；守方必须先解这条炮线。')
        else:parts.append('从'+d+'发起将军，'+('本线以'+names[i+1]+'解将。' if nextmove else '该线停在对手应将前。'))
    elif oldchecks:
        before_checker=oldchecks[0]
        if t=='k': msg='将位让到'+d+'，避开来自'+before_checker+'的照将。'
        elif d==before_checker:msg='直接消除'+before_checker+'上的将军子，九宫恢复行动余地。'
        else:msg='挡住或改变'+before_checker+'的将军线路，兵力落在'+point_word(d,red)+'。'
        parts.append(msg)
    major_threats=[(u,v) for u,v in threats if now[v].lower() in 'rnc']
    if major_threats:
        u,v=major_threats[0];others=[v2 for u2,v2 in major_threats if u==u2 and v2!=v]
        if others: parts.append(label(now,u)+'现在同时瞄准'+label(now,v)+'和'+label(now,others[0])+'。')
        elif u!=d:parts.append('换位打开'+label(now,u)+'对'+label(now,v)+'的线路，对手需重算此处交换。')
        else:
            defenders=sorted(s for s,z in acts if z==v and now[s].isupper()!=red)
            parts.append(label(now,u)+'直接施压'+label(now,v)+'，'+('后者有'+label(now,defenders[0])+'照应，不能只算一层。' if defenders else '对方须考虑无直接保护的这个落点。'))
    if len(parts)<2 and guards:
        u,v=guards[0]
        if now[v].lower()!='k':
            parts.append(label(now,u)+'与'+label(now,v)+'建立新的保护关系，后续在'+v+'交换须将这枚守子计入。')
    if not parts:
        former=[(u,v) for u,v in lost if u in now and v in now and friends(u) and enemy(v) and now[v].lower() in 'rnc']
        if former:
            u,v=sorted(former,key=lambda e:-value(e[1]))[0];parts.append('换位后放开对'+label(now,v)+'的直接压力，转向'+point_word(d,red)+'。')
        elif t in 'rnc':
            past=activity(b,a);future=activity(now,d);new=sorted(future-past,key=lambda s:(-((int(s[1]) if red else 9-int(s[1]))),s))
            if new:parts.append(name(p)+'转至'+point_word(d,red)+'，新出现的活动点包括'+'、'.join(new[:2])+'。')
            else:parts.append(name(p)+'驻在'+point_word(d,red)+'，转位后保留'+str(len(future))+'处几何活动点。')
        elif t=='p':
            parts.append(name(p)+'占'+d+'，'+('已置于对方阵地，可与前线重子配合。' if (int(d[1])>=5 if red else int(d[1])<=4) else '本翼兵线前移，'+a+'留给后续子力调动。'))
        else:
            king=next(s for s,q in now.items() if q==('K' if red else 'k'))
            defend=sorted(s for s,v in acts if v==king and friends(s))
            parts.append(label(now,d)+'调整九宫附近的站位，'+('将位'+king+'旁有'+label(now,defend[0])+'直接接应。' if defend else '将位在'+king+'，这一路需要兼顾将门。'))
    # Show an actual follow-through by this piece if it acts again in the next two turns.
    if len(parts)==1 and nextmove:
        follow=next((j for j in range(i+2,min(i+6,len(moves)),2) if moves[j][:2]==d and all(z[2:]!=d and z[:2]!=d for z in moves[i+1:j])),None)
        if follow is not None:parts.append('经'+names[i+1]+'后，这枚'+name(p)+'在第'+str(follow//2+1)+'回合接走'+names[follow]+'。')
        elif i+2<len(moves):parts.append('本线续'+names[i+1]+'、'+names[i+2]+'。')
    return names[i]+'。'+''.join(parts)
def annotate(moves,fen=INITIAL):
    pos=indexed_positions(moves,fen)
    w=ff.get_san_moves('xiangqi',fen,[to_ff(m) for m in moves],False,ff.NOTATION_XIANGQI_WXF)
    if len(w)!=len(moves):raise ValueError('Incomplete notation sequence')
    names=[]
    for i,s in enumerate(w):
        red=pos[i].split()[1]=='w'; nums=NUM if red else '0123456789'
        cn=dict(zip('RHEAKCP','车马'+('相仕帅炮兵' if red else '象士将炮卒')))
        pattern=re.fullmatch(r'([RHEAKCP])([1-9+\-])([+=\-])([1-9])',s)
        if not pattern:
            names.append(wxf(pos[i],moves[i]));continue
        p,f,d,n=pattern.groups();head=(cn[p]+nums[int(f)]) if f.isdigit() else ('前' if f=='+' else '后')+cn[p]
        names.append(head+{'=':'平','+':'进','-':'退'}[d]+nums[int(n)])
    return [describe_position(pos,moves,names,i) for i in range(len(moves))]

