"""Generate and check short, original forced-mate compositions retrogradely.

The generator unplays legal positions from material-specific mating diagrams, then
tests the proposed continuation against EVERY legal defence. See verify.py to
check the resulting proof directly, independent of composition/search heuristics.
"""

from functools import lru_cache
from pathlib import Path
from random import Random
import hashlib
import json
import tempfile
from board import (
    after,
    board,
    checked,
    fen_from,
    ff,
    from_spec,
    legal,
    opposite,
    square,
    xy,
)
from motifs import NETS, SET_PLAYS

try:
    from fast import legal, checked, after, force as native_force
except OSError:
    native_force = None

HERE = Path(__file__).parent
NAMES = dict(zip("KABNRCPkabnrcp", "帅仕相马车炮兵将士象马车炮卒"))
MOTIF_SOURCE = "https://zh.wikibooks.org/wiki/中國象棋/基本殺法列表"
SQUARES = [square(x, y) for y in range(10) for x in range(9)]
CENTRAL_GUARDS = {"d9", "f9", "e8", "d7", "f7"}
ELEPHANTS = {"a7", "c9", "e7", "g9", "i7", "c5", "g5"}


def valid_site(p, sq):
    x, y = xy(sq)
    if p.isupper():
        y = 9 - y
    canonical = square(x, y)
    return {
        "a": canonical in CENTRAL_GUARDS,
        "b": canonical in ELEPHANTS,
        "k": 3 <= x <= 5 and y >= 7,
        "p": y <= 6 and (y < 5 or x % 2 == 0),
    }.get(p.lower(), True)


def plausible(p, source, target):
    a, b = xy(source)
    x, y = xy(target)
    dx, dy = abs(a - x), abs(b - y)
    if p in "CcRr":
        return dx == 0 or dy == 0
    if p in "KkPp":
        return dx + dy == 1
    if p in "Bb":
        return dx == dy == 2
    if p in "Aa":
        return dx == dy == 1
    return sorted([dx, dy]) == [1, 2]


def reverse_choices(fen, rng, condition=None, captured="", allow_capture=False):
    pos = board(fen)
    red = " b " in fen
    options = []
    for dst, piece in pos.items():
        if red != piece.isupper():
            continue
        for src in SQUARES:
            if (
                src in pos
                or not plausible(piece, src, dst)
                or not valid_site(piece, src)
            ):
                continue
            move = src + dst
            if condition:
                if len(condition) == 4 and condition[0].islower() and move != condition:
                    continue
                if len(condition) == 2 and condition[0].islower() and dst != condition:
                    continue
                if condition.isupper() and piece not in condition:
                    continue
            choices = [captured]
            if allow_capture:
                choices.extend(rng.sample(list("pnrc" if red else "PNRC"), 2))
            for cap in choices:
                if cap and (
                    not valid_site(cap, dst)
                    or list(pos.values()).count(cap) >= (5 if cap.lower() == "p" else 2)
                ):
                    continue
                options.append((move, piece, cap))
    rng.shuffle(options)
    for move, piece, cap in options:
        src, dst = move[:2], move[2:]
        prior = pos.copy()
        del prior[dst]
        prior[src] = piece
        if cap:
            prior[dst] = cap
        f = fen_from(prior, "w" if red else "b")
        if checked(opposite(f)) or move not in legal(f):
            continue
        yield f, move


def unplay(fen, plies, rng, condition=None, captured=""):
    trail = []
    current = fen
    seen = {fen.split()[0]}
    for index in range(plies):
        first = index == 0 and condition is not None
        options = reverse_choices(
            current,
            rng,
            condition if first else None,
            captured if first else "",
            allow_capture=not first and rng.random() < 0.48,
        )
        pick = next(((f, m) for f, m in options if f.split()[0] not in seen), None)
        if not pick:
            return None
        current, m = pick
        seen.add(current.split()[0])
        trail.append(m)
    if ff.validate_fen(current, "xiangqi") != 1:
        return None
    return current, list(reversed(trail))


@lru_cache(maxsize=32768)
def solution(fen, plies):
    if native_force is not None and not native_force(fen, plies):
        return None
    moves = legal(fen)
    if not moves:
        return () if " b " in fen and checked(fen) else None
    if plies <= 0:
        return None
    if " b " in fen:
        # Any one escape refutes a proposed force. Avoid imposing a checks-only restriction.
        replies = []
        for move in moves:
            block = solution(after(fen, move), plies - 1)
            if block is None:
                return None
            replies.append((move, block))
        return tuple(replies)
    successors = [(m, after(fen, m)) for m in moves]
    if plies == 1:
        for m, f in successors:
            if checked(f) and not legal(f):
                return ((m, ()),)
        return None
    successors.sort(key=lambda pair: not checked(pair[1]))
    for move, f in successors:
        reply = solution(f, plies - 1)
        if reply is not None:
            return ((move, reply),)
    return None


def cover(fen, moves):
    if not moves:
        return () if " b " in fen and checked(fen) and not legal(fen) else None
    move = moves[0]
    if move not in legal(fen):
        return None
    next_node = cover(after(fen, move), moves[1:])
    if next_node is None:
        return None
    edges = [(move, next_node)]
    if " b " in fen:
        for m in legal(fen):
            if m == move:
                continue
            tree = solution(after(fen, m), len(moves) - 1)
            if tree is None:
                return None
            edges.append((m, tree))
    return tuple(edges)


def leaves(tree, prefix=()):
    if not tree:
        yield list(prefix)
        return
    for m, branch in tree:
        yield from leaves(branch, (*prefix, m))


def first_moves(fen, root_move, tree, limit):
    others = []
    for m in legal(fen):
        if m == root_move:
            continue
        branch = solution(after(fen, m), limit - 1)
        if branch is not None:
            others.append((m, branch))
    return tuple([tree[0], *others])


def cn_square_note(fen, m):
    pos = board(fen)
    p = pos[m[:2]]
    dst = pos.get(m[2:])
    new = after(fen, m)
    who = "红" if p.isupper() else "黑"
    start, end = m[:2], m[2:]
    verb = "吃去" + NAMES[dst] + "并落在" if dst else "转到"
    note = f"{who}{NAMES[p]}从 {start} {verb} {end}。"
    if not legal(new):
        return note + "将被攻击，已无合法应将。"
    if checked(new):
        n = len(legal(new))
        return note + f"将军；对方有 {n} 种合法应对。"
    if checked(fen):
        return note + "解除这次将军，重新核对攻方还能控制哪些出口。"
    return note + "下一着前先核对将门和可以拦截的线路。"


N_BORDERS = ["先取关键点", "防守变着", "计算次序"]


def make_study(name, ix, fen, main, tree, idea, warning):
    # Every equally fast winning first move is accepted. Alternative continuations
    # may transpose into another motif, which is made explicit in their annotations.
    primary = main[0]
    limit = len(main)
    full = first_moves(fen, primary, tree, limit)
    paths = list(leaves(full))
    lines = []
    shown = set()
    for path in paths:
        signature = tuple(path[:2]) if path[0] == primary else (path[0],)
        if signature in shown:
            continue
        shown.add(signature)
        f = fen
        notes = []
        for k, m in enumerate(path):
            s = cn_square_note(f, m)
            if k == 0:
                s = (
                    idea + " "
                    if path[0] == primary
                    else "另一条经同等限步核验的成杀路线。 "
                ) + s
            if k == len(path) - 1 and path == main:
                s += " " + idea
            notes.append(s)
            f = after(f, m)
        title = (
            "题解主线"
            if path == main
            else (("变防 " if path[0] == primary else "等效解 ") + str(len(lines)))
        )
        lines.append({"name": title, "moves": path, "notes": notes})
    # A tempting legal move and a defender reply that escapes this exercise's
    # time limit. This makes no assertion about the unlimited game result.
    wrong = []
    valid_first = {m for m, _ in full}
    for alt in legal(fen):
        if alt in valid_first:
            continue
        nxt = after(fen, alt)
        for answer in legal(nxt):
            if solution(after(nxt, answer), limit - 2) is None:
                wrong.append((alt[:2] == main[0][:2], checked(nxt), alt, answer))
                break
    wrong.sort(reverse=True)
    pitfall = (
        {
            "moves": list(wrong[0][2:]),
            "note": "按此应对，红方无法在本题剩余着数内将死。",
        }
        if wrong
        else None
    )
    return {
        "id": "mate-"
        + str(
            1 + next(i for i, x in enumerate(NETS + SET_PLAYS) if x[0] == name)
        ).zfill(2)
        + "-"
        + str(ix + 1),
        "kind": "mate",
        "title": name + " · " + N_BORDERS[ix],
        "fen": fen,
        "summary": f"红先，限 {(limit + 1) // 2} 着将死。" + idea + " " + warning,
        "tags": [name, "原创构局", "强制杀", f"{(limit + 1) // 2}着杀"],
        "source": {"label": "本项目原创构局 · pyffish 全防守复核"},
        "lines": lines,
        "goal": {
            "attacker": "red",
            "maxMoves": (limit + 1) // 2,
            "condition": "checkmate",
        },
        "acceptedMoves": [m for m, _ in full],
        "mateIn": (limit + 1) // 2,
        "proofLines": ["".join(path) for path in paths],
        "pitfall": pitfall,
    }


def candidates(name, rng, index, spec, restriction, captured, prefix):
    if index == 0 and name in {"闷宫", "双车胁士"}:
        spec += " ra1" if name == "闷宫" else " rd1"
    if name == "闷宫" and index:
        spec, prefix = [
            ("Kf0 Ca9 Nc9 Pf8 Rc8 ke9 ad9 af7", ["c8e8", "f7e8", "c9b7"]),
            ("Kf0 Ca9 Rb9 Pf8 Ra8 ke9 ad9 af7", ["a8e8", "f7e8", "b9b5"]),
        ][index - 1]
    if name == "海底捞月":
        # The cannon may use the opposing general itself as the screen to remove a rook.
        # Force the composed position to contain this trigger on the example branch.
        if index == 2:
            yield (
                fen_from(from_spec("Ke0 kd7 Re2 Cd9 rd0 pc4")),
                ["d9d0", "c4c3", "e2d2", "c3d3", "d2d3"],
            )
            return
        kb = ["Ke0 Re9 Cd9 kd8 rd6", "Ke1 Re9 Cd9 kd8 rd5"][index]
        base = fen_from(from_spec(kb))
        target = from_spec(kb)
        rm = next(s for s, p in target.items() if p == "r")
        initial = ["d9" + rm]
        leaf = after(base, initial[0])
        sub = solution(leaf, 4)
        if sub is None:
            return
        steps = initial + next(leaves(sub))
        if not index:
            yield base, steps
        for i in range(1800):
            back = unplay(base, 2, rng)
            if back:
                yield back[0], back[1] + steps
        return
    if prefix is not None:
        base = fen_from(from_spec(spec))
        if index == 0:
            yield base, prefix
        for i in range(3000):
            back = unplay(base, 2, rng)
            if back:
                yield back[0], back[1] + prefix
        return
    end = fen_from(from_spec(spec), "b")
    assert checked(end) and not legal(end), (name, end)
    for attempt in range(3500):
        # At later attempts permit a different two-move method if no three-move
        # strategy has survived all the opponent's replies.
        depth = 5 if index > 0 and attempt < 550 else 3
        result = unplay(end, depth, rng, restriction, captured)
        if result:
            yield result


def build_one(specification):
    name = specification[0]
    if len(specification) == 6:
        _, spec, restriction, captured, idea, warning = specification
        prefix = None
    else:
        _, spec, prefix, idea, warning = specification
        restriction = None
        captured = ""
    rng = Random(int.from_bytes(hashlib.sha256(name.encode()).digest()[:8], "big"))
    saved = []
    first = set()
    roots = set()
    for ix in range(3):
        for attempt, (fen, line) in enumerate(
            candidates(name, rng, ix, spec, restriction, captured, prefix)
        ):
            if fen in roots or len(line) < 3:
                continue
            # Disallow superficial displacements: use a different line of attack
            # and a different continuation from each previously selected exercise.
            if line[0] in first and line[-3:] in [
                x["lines"][0]["moves"][-3:] for x in saved
            ]:
                continue
            f = after(fen, line[0])
            defensive = legal(f)
            if not defensive or len(defensive) > 5:
                continue
            if len(line) > 3 and solution(fen, 1) is not None:
                continue
            tree = cover(fen, line)
            if tree is None:
                continue
            # Eliminate positions that are simply won immediately. A composed line
            # can allow a shorter secondary solution but is always fully certified.
            if solution(fen, 1) is not None:
                continue
            if len(line) > 3 and solution(fen, len(line) - 2) is not None:
                continue
            if not (prefix is not None and ix == 0):
                # Keep independent testing meaningful by screening out positions
                # where nearly any waiting move preserves the displayed mate.
                count = 0
                for candidate in legal(fen):
                    if solution(after(fen, candidate), len(line) - 1) is not None:
                        count += 1
                    if count > 4:
                        break
                if count > 4:
                    continue
            if name == "海底捞月":
                idea = [
                    "黑将挡在底炮和黑车之间。炮借将取车以后，红帅封中，红车再沿肋道收束。",
                    "红车先吃肋车，诱使第二辆黑车回吃到同一路。底炮再借黑将作架取车，红方保留另一车封肋。",
                    "黑车已在红帅身旁叫将。底炮隔着黑将回击这辆车，一着兼顾解将与取车。随后用车封肋，逐一算清黑卒垫车的应对。",
                ][ix]
            item = make_study(name, ix, fen, line, tree, idea, warning)
            saved.append(item)
            first.add(line[0])
            roots.add(fen)
            break
        else:
            raise RuntimeError(f"Could not compose {name}, exercise {ix + 1}")
    return saved


if __name__ == "__main__":
    import argparse
    from concurrent.futures import ProcessPoolExecutor, as_completed

    parser = argparse.ArgumentParser()
    parser.add_argument("--group", help="Compose one named motif")
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    specs = [x for x in NETS + SET_PLAYS if not args.group or x[0] == args.group]
    cache = Path(tempfile.gettempdir()) / "xq-certified-compositions"
    cache.mkdir(exist_ok=True)
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        jobs = {pool.submit(build_one, s): s[0] for s in specs}
        for job in as_completed(jobs):
            try:
                entries = job.result()
                (cache / (jobs[job] + ".json")).write_text(
                    json.dumps(entries, ensure_ascii=False), encoding="utf-8"
                )
                print(
                    "OK",
                    jobs[job],
                    [(x["goal"]["maxMoves"], len(x["lines"])) for x in entries],
                    flush=True,
                )
            except Exception as exc:
                raise RuntimeError(f"Failed to compose {jobs[job]}") from exc
