"""ctypes binding to the optional local native search helper."""

import ctypes as c
from functools import lru_cache
from pathlib import Path
import os
import tempfile

lib = c.CDLL(
    str(
        Path(tempfile.gettempdir())
        / ("xq-study-compose.dll" if os.name == "nt" else "xq-study-compose.so")
    )
)
lib.legal_text.argtypes = [c.c_char_p, c.c_void_p]
lib.check_text.argtypes = [c.c_char_p]
lib.step_text.argtypes = [c.c_char_p, c.c_char_p, c.c_void_p]
lib.force_text.argtypes = [c.c_char_p, c.c_int]


@lru_cache(maxsize=32768)
def legal(fen):
    buf = c.create_string_buffer(1025)
    lib.legal_text(fen.encode(), buf)
    moves = buf.value.decode()
    return tuple(moves[i : i + 4] for i in range(0, len(moves), 4))


@lru_cache(maxsize=32768)
def checked(fen):
    return bool(lib.check_text(fen.encode()))


@lru_cache(maxsize=65536)
def after(fen, move):
    buf = c.create_string_buffer(160)
    lib.step_text(fen.encode(), move.encode(), buf)
    return buf.value.decode()


@lru_cache(maxsize=32768)
def force(fen, depth):
    return bool(lib.force_text(fen.encode(), depth))
