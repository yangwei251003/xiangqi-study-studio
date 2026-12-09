"""Public-query probe for the four paired endgame studies. Cache is local, outside the repo."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from hashlib import sha256
import json
import os
import time
import requests
from threading import Lock
from board import after, board, checked, fen_from, ff, from_spec, legal, opposite

API = "http://www.chessdb.cn/chessdb.php"
DOCS = "https://www.chessdb.cn/cloudbook_api_en.html"
CACHE = Path(os.environ.get("TEMP", "/tmp")) / "xiangqi-study-egtb"
CACHE.mkdir(exist_ok=True)
_network_lock = Lock()
_last_query = 0.0
HERE = Path(__file__).parent
GROUPS = [
    (
        "rook-pawn",
        "车兵",
        "车兵对单车",
        "Re5 Pb7 kd8 rf3 Ke0",
        "P",
        "b7 b8 b9 c7 d7 a9 c9 d6 f7 h6 f8",
        "兵位的改变会改变黑车的侧击距离；先检查红车能否抢中，再决定兵是继续前进还是横移。",
    ),
    (
        "horse-cannon",
        "马炮",
        "马炮对马士象",
        "Ke0 Nf6 Ch6 ke9 ad9 ae8 be7 bg9",
        "N",
        "f6 h7 g6 g7 c7 h8 f7 c6 c8 d5 a5 i8",
        "同一炮位下，马能否带先手进入将侧，决定了黑方有没有时间整理士象。",
    ),
    (
        "cannon-pawn",
        "炮兵",
        "炮兵对士象",
        "Kf0 Ch5 Pd7 ke9 af9 ae8 bc9 be7",
        "P",
        "d7 d6 d8 f6 c6 c7 b8 h7 c9 g9 f7 h9",
        "比较兵的剩余推进空间和炮架位置。先看黑将能否换侧，再决定炮兵是否应立即收紧。",
    ),
    (
        "two-pawns",
        "双兵",
        "双兵破士",
        "Ke1 Pd7 Pg6 ke9 ae8 af9",
        "P:g6",
        "g6 h6 f6 c6 a6 g9 i9 h9 f8 g8 i8 d9",
        "两兵在九宫附近能否相互照应，取决于横移节奏与黑士的站位。先比较低兵能否封住将门。",
    ),
]
PIECE_NAMES = {
    "K": "帅",
    "A": "仕",
    "B": "相",
    "N": "马",
    "R": "车",
    "C": "炮",
    "P": "兵",
    "k": "将",
    "a": "士",
    "b": "象",
    "n": "马",
    "r": "车",
    "c": "炮",
    "p": "卒",
}


def query(fen, action):
    global _last_query
    key = sha256((fen + action).encode()).hexdigest()
    path = CACHE / (key + ".json")
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    for attempt in range(3):
        try:
            with _network_lock:
                time.sleep(max(0.0, 1.2 - (time.monotonic() - _last_query)))
                res = requests.get(
                    API,
                    params={
                        "action": action,
                        "board": fen,
                        "json": 1,
                        "endgame": 1,
                        "egtbmetric": "dtm",
                    },
                    timeout=10,
                )
                _last_query = time.monotonic()
            res.raise_for_status()
            data = res.json()
            if data.get("status") == "rate limit exceeded":
                time.sleep(20 * (attempt + 1))
                raise ValueError(data)
            if data.get("status") not in ["ok", "unknown", "nobestmove"]:
                raise ValueError(data)
            path.write_text(json.dumps(data), encoding="utf-8")
            return data
        except (requests.RequestException, ValueError):
            if attempt == 2:
                raise
            time.sleep(1 + attempt)


def valid(fen):
    return (
        ff.validate_fen(fen, "xiangqi") == 1
        and not checked(opposite(fen))
        and not checked(fen)
    )


def probe(fen):
    if not valid(fen):
        return None
    data = query(fen, "queryall")
    moves = data.get("moves", [])
    if not moves:
        return None
    entry = moves[0]
    if entry["uci"] not in legal(fen):
        raise ValueError(entry)
    if "W-M-" in entry.get("note", ""):
        return "胜", entry
    if entry.get("score") == 0 and "D-M-" in entry.get("note", ""):
        return "和", entry
    return None


def move_note(fen, m):
    p = board(fen)
    who = "红" if p[m[:2]].isupper() else "黑"
    cap = p.get(m[2:])
    ending = ("，吃去" + PIECE_NAMES[cap]) if cap else ""
    new = after(fen, m)
    if checked(new):
        ending += "，先手叫将"
    return (
        f"{who}{PIECE_NAMES[p[m[:2]]]}由 {m[:2]} 到 {m[2:]}{ending}。此着见表库示范线。"
    )


def table_line(fen, first, limit=12):
    moves = []
    positions = {fen}
    while first and len(moves) < limit:
        if first not in legal(fen):
            raise ValueError((fen, first))
        moves.append(first)
        fen = after(fen, first)
        if fen in positions or not legal(fen):
            break
        positions.add(fen)
        if len(moves) >= limit:
            break
        choices = query(fen, "queryall").get("moves", [])
        if not choices:
            break
        best = choices[0]["score"]
        first = next(
            (
                row["uci"]
                for row in choices
                if row.get("score") == best
                and row["uci"] in legal(fen)
                and after(fen, row["uci"]) not in positions
            ),
            choices[0]["uci"],
        )
    return moves


def make(group):
    key, label, title, spec, moving, squares, intro = group
    pieces = from_spec(spec)
    if ":" in moving:
        role, src = moving.split(":")
    else:
        role = moving
        src = next(s for s, p in pieces.items() if p == role)
    del pieces[src]
    probes = []
    # Keep all other pieces stationary. If both states have the same WDL, change the
    # defending arrangement and then compare pawn/horse placement within it again.
    bases = [pieces]
    black_rook = next((s for s, p in pieces.items() if p == "r"), None)
    if black_rook:
        for ns in ["e3", "d3", "e7", "h5", "c8", "a3", "d6", "h8", "d5"]:
            if ns not in pieces:
                q = pieces.copy()
                del q[black_rook]
                q[ns] = "r"
                bases.append(q)
    else:
        offsets = [
            ("a", "f9"),
            ("b", "g9"),
            ("b", "c9"),
            ("a", "d7"),
            ("k", "d8"),
            ("k", "f8"),
            ("a", "d9"),
            ("k", "e8"),
        ]
        for role2, new in offsets:
            old = next((s for s, x in pieces.items() if x == role2), None)
            if old and new not in pieces:
                q = pieces.copy()
                del q[old]
                q[new] = role2
                bases.append(q)
        # Different lawful guard complements of the same material class.
        for sq, x in pieces.items():
            if x in "ab":
                q = pieces.copy()
                del q[sq]
                bases.append(q)
    if key == "rook-pawn":
        for spec2 in [
            "Kd0 Rh6 ke9 re4",
            "Kd0 Ra3 ke9 re6",
            "Kd0 Ra3 ke9 re6 ae8 ad9",
            "Kd0 Rh4 ke9 re6 af9 ae8 bc9",
            "Kd0 Rh4 ke9 ra6 af9 ae8 bc9 bg9",
        ]:
            bases.append(from_spec(spec2))
    if key == "two-pawns":
        for spec2 in [
            "Kf0 Pd7 ke9 ad9 ae8 be7",
            "Kf0 Pd7 ke9 ad9 ae8 be7 bg9",
            "Kf0 Pd7 ke9 ae8 be7 bg9",
        ]:
            bases.append(from_spec(spec2))
    if key == "horse-cannon":
        for spec2 in [
            "Kd0 Ch6 ke9 ad9 ae8 be7 bg9 nh9",
            "Kd0 Ch6 ke9 ad9 ae8 be7 bg9 nc5",
            "Kd0 Ch6 ke9 ad9 ae8 be7 bg9 ch9",
            "Kd0 Ch6 ke9 ad9 ae8 be7 bg9 cg6",
            "Kd0 Ch6 ke9 ad9 ae8 be7 bg9 rd3",
            "Kd0 Ch6 ke9 ad9 ae8 nc4",
        ]:
            bases.append(from_spec(spec2))
    for base in bases:
        results = {}
        for target in squares.split():
            if target in base:
                continue
            fen = fen_from({**base, target: role})
            value = probe(fen)
            if value:
                results.setdefault(value[0], (fen, target, value[1]))
                if len(results) == 2:
                    break
        if len(results) != 2:
            continue
        for outcome in ["胜", "和"]:
            fen, target, top = results[outcome]
            moves = table_line(fen, top["uci"])
            seq = []
            f = fen
            for i, m in enumerate(moves[:16]):
                if m not in legal(f):
                    raise ValueError((f, m))
                seq.append(move_note(f, m))
                f = after(f, m)
            played = moves[:16]
            seq[0] = intro + seq[0]
            if outcome == "和":
                seq[0] += " 正确应对可守和；双方偏离后需要重新查询。"
            other = results["和" if outcome == "胜" else "胜"][1]
            source = {"label": "中国象棋云库 · DTM 残局库", "url": DOCS}
            study = {
                "id": key + ("-win" if outcome == "胜" else "-draw"),
                "kind": "ending",
                "title": title + " · " + ("例胜" if outcome == "胜" else "例和"),
                "summary": f"只把红{PIECE_NAMES[role]}从 {other} 改到 {target}，其他子位和先后手完全相同。本局红先，表库结论为{outcome}。"
                + intro,
                "fen": fen,
                "tags": [label, "胜和边界", "例" + outcome],
                "source": source,
                "lines": [{"name": "表库示范", "moves": played, "notes": seq}],
                "tablebase": {
                    "metric": "dtm",
                    "result": outcome,
                    "note": top.get("note"),
                    "score": top.get("score"),
                    "best": top["uci"],
                    "pairedStudy": key + ("-draw" if outcome == "胜" else "-win"),
                },
            }
            probes.append(study)
        return probes
    raise RuntimeError("No verified pair for " + key)


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=2) as pool:
        rows = [study for pair in pool.map(make, GROUPS) for study in pair]
    out = HERE / "boundaries.json"
    out.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    print([(x["id"], len(x["lines"][0]["moves"])) for x in rows], flush=True)
