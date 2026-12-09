"""Coordinate helpers for authoring and independently checking composed Xiangqi studies.

Install pyffish==0.0.91. Public files use ICCS Chinese coordinates a0..i9.
Fairy-Stockfish's multi-variant Python interface uses ranks 1..10 instead.
"""

from functools import lru_cache
import re
import pyffish as ff

VARIANT = "xiangqi"
FILES = "abcdefghi"


def square(x, y):
    return FILES[x] + str(y)


def xy(sq):
    return FILES.index(sq[0]), int(sq[1:])


def fen_from(pos, turn="w"):
    rows = []
    for y in reversed(range(10)):
        raw = "".join(pos.get(square(x, y), ".") for x in range(9))
        rows.append(re.sub(r"\.+", lambda m: str(len(m.group())), raw))
    return "/".join(rows) + f" {turn} - - 0 1"


def from_spec(spec):
    return {item[1:]: item[0] for item in spec.split()}


def board(fen):
    pos = {}
    for y, row in zip(reversed(range(10)), fen.split()[0].split("/")):
        x = 0
        for char in row:
            if not char.isdigit():
                pos[square(x, y)] = char
            x += int(char) if char.isdigit() else 1
    return pos


def uci(move):
    return move[0] + str(int(move[1]) + 1) + move[2] + str(int(move[3]) + 1)


def iccs(move):
    return re.sub(r"\d+", lambda m: str(int(m.group()) - 1), move)


@lru_cache(maxsize=16384)
def legal(fen):
    return tuple(iccs(move) for move in ff.legal_moves(VARIANT, fen, []))


@lru_cache(maxsize=16384)
def checked(fen):
    return ff.gives_check(VARIANT, fen, [])


@lru_cache(maxsize=32768)
def after(fen, move):
    result = ff.get_fen(VARIANT, fen, [uci(move)])
    return " ".join(result.split()[:2]) + " - - 0 1"


def opposite(fen):
    return fen.replace(" w ", " b ") if " w " in fen else fen.replace(" b ", " w ")


def replay(fen, moves):
    for move in moves:
        if move not in legal(fen):
            raise ValueError(f"Illegal {move} in {fen}")
        fen = after(fen, move)
    return fen
