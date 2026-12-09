"""Offline teaching analysis. The classical evaluator is separate from the legality checker."""
import os, subprocess, re, json, tempfile
from pathlib import Path
from board import from_ff,to_ff
BINARY=Path(os.environ.get('XIANGQI_LIBRARY_ENGINE',Path(tempfile.gettempdir())/'xiangqi-library-env'/'fairy-stockfish-largeboard_x86-64-modern.exe'))
class Engine:
    def __init__(self):
        self.proc=subprocess.Popen([str(BINARY)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,encoding='utf8')
        self.send('uci'); self.until('uciok')
        for cmd in ('setoption name UCI_Variant value xiangqi','setoption name Threads value 1','setoption name Hash value 16','setoption name Use NNUE value false','isready'):
            self.send(cmd)
        self.until('readyok')
    def send(self,c):
        self.proc.stdin.write(c+'\n'); self.proc.stdin.flush()
    def until(self,prefix):
        lines=[]
        while True:
            line=self.proc.stdout.readline()
            if not line: raise RuntimeError('engine ended')
            lines.append(line.strip())
            if line.startswith(prefix): return lines
    def analyse(self,fen,multi=2,depth=9,only=None):
        self.send('setoption name MultiPV value '+str(multi))
        self.send('ucinewgame'); self.send('position fen '+fen)
        self.send('go depth '+str(depth)+(' searchmoves '+' '.join(to_ff(m) for m in only) if only else ''))
        out=self.until('bestmove'); pv={}
        for line in out:
            m=re.search(r'^info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+).*? pv (.+)',line)
            if m and int(m[1])==depth:
                pv[int(m[2])]={'depth':depth,'unit':m[3],'value':int(m[4]),'moves':[from_ff(s) for s in m[5].split()]}
        return [pv[i] for i in sorted(pv)]
    def close(self):
        self.send('quit'); self.proc.wait(timeout=5)

