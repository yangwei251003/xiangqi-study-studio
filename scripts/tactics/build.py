"""Compile reproducible training sets from scored tournament positions.

Requires pyffish==0.0.91, the library helpers, and Fairy-Stockfish 14 LB.
Inputs are private preprocessing paths; only selected source-attributed moves
and independently composed teaching annotations are shipped.
"""

import argparse
import json
from pathlib import Path
from mine import (
    CATEGORIES,
    board_at,
    checkers,
    strikes,
    attacked,
    desc,
    value,
    major,
    name,
    legal,
)
from board import next_fen, replay, wxf
from analysis_engine import Engine
from editorial import STRATEGY


def score(row):
    return (
        row["value"]
        if row["unit"] == "cp"
        else (10000 - abs(row["value"])) * (1 if row["value"] > 0 else -1)
    )


def best(engine, fen, only=None, depth=9):
    lines = engine.analyse(fen, 1, depth, only)
    if lines:
        return lines[0]
    # Short mates can terminate a UCI search before the requested depth.
    for depth in [6, 4]:
        lines = engine.analyse(fen, 1, depth, only)
        if lines:
            return lines[0]
    return None


def after(fen, moves):
    positions = [fen]
    for m in moves:
        positions.append(next_fen(positions[-1], m))
    return positions


def advance_note(f, m, af, prev=None):
    b, n = board_at(f), board_at(af)
    a, z = m[:2], m[2:]
    p = b[a]
    red = p.isupper()
    current = checkers(n, red)
    targets = sorted(
        (s for s in attacked(n, z) - attacked(b, a) if major(n[s])),
        key=lambda s: (-value(n[s]), s),
    )
    guard = sorted(
        (s for s in attacked(n, z, False) - attacked(b, a, False) if major(n[s])),
        key=lambda s: (-value(n[s]), s),
    )
    text = ""
    if z in b:
        text = "在" + z + "取掉" + name(b[z]) + "。"
    if current:
        reps = legal(af)
        ways = len(reps)
        text += (
            "由"
            + "、".join(desc(n, k) for k in sorted(current))
            + "照将。"
            + (
                "此处只有" + wxf(af, reps[0]) + "能解将。"
                if ways == 1
                else (
                    "该处有" + str(ways) + "种合法解将，分别比较能否保住关键守点。"
                    if ways > 1
                    else "守方已无合法解将。"
                )
            )
        )
    elif targets:
        text += (
            "新攻击"
            + "、".join(desc(n, k) for k in targets[:2])
            + "；把对方反将与兑子的强制线放在普通退避之前计算。"
        )
    elif guard:
        text += "在新格能够照应" + desc(n, guard[0]) + "，后续交换时计入这一层保护。"
    elif checkers(b, not red):
        text += "化解上一步将军，局面重新交给对手；复盘时保留原先被抽攻或被牵制的目标。"
    elif not text:
        anchors = sorted(k for k in attacked(n, z) if major(n[k]))
        if anchors:
            text += (
                "落在"
                + z
                + "后继续限制"
                + desc(n, anchors[0])
                + "，观察下一拍能否把接触改为实际得子。"
            )
        else:
            text += (
                "由"
                + a
                + "改站"
                + z
                + "。比较这个续着前后双方能够进入的线路，重点复核本题标出的战术目标。"
            )
    return wxf(f, m) + "。" + text


def waiting_evidence(c, game):
    i = c["ply"]
    fen = c["fen"]
    m, opp, third = game["moves"][i : i + 3]
    f, n, r, q = after(fen, [m, opp, third])
    b, B, C, Q = map(board_at, [f, n, r, q])
    u, v = third[:2], third[2:]
    d, e = opp[:2], opp[2:]
    if m[2:] == u:
        return None
    if not (u in b and b.get(u) == C.get(u)):
        return None
    # Require something concrete to have changed: a new check, new access, or
    # removal of a defender that could previously take the checking piece.
    unchanged = n.split()
    unchanged[1] = f.split()[1]
    if checkers(B, not b[m[:2]].isupper()):
        return None
    pretend = " ".join(unchanged)
    immediate = third in legal(pretend)
    before = board_at(next_fen(pretend, third)) if immediate else None
    side = b[m[:2]].isupper()
    newcheck = not immediate or not checkers(before, side)
    safe = bool(
        immediate and d in before and strikes(before, d, v) and not strikes(Q, e, v)
    )
    if not (newcheck or safe):
        return None
    if b[d].lower() == "k" and newcheck:
        reason = (
            "守将实战从"
            + d
            + "换到"
            + e
            + "，于是"
            + wxf(r, third)
            + "在新将位带将；对原将位直接采用同样着法没有这一效果。"
        )
    elif safe:
        reason = (
            "对方原在"
            + d
            + "的守子能够反吃"
            + v
            + "上的进攻子；走到"
            + e
            + "后，这一回吃路线消失。"
        )
    else:
        reason = (
            "先等对手从"
            + d
            + "走到"
            + e
            + "，"
            + wxf(r, third)
            + "才取得眼下的将军效果。"
        )
    # A hypothetical pass is only a geometry comparison. It does not
    # establish that every legal defensive move deteriorates the position.
    return reason


def proof(engine, c, game):
    fen = c["fen"]
    first = c["first"]
    cat = c["category"]
    ext = ""
    if cat == "等着":
        sample = after(fen, game["moves"][c["ply"] : c["ply"] + 7])
        diagrams = [tuple(f.split()[:2]) for f in sample]
        if len(diagrams) != len(set(diagrams)):
            return None
        ext = waiting_evidence(c, game)
        if not ext:
            return None
    base = best(engine, fen)
    forced = best(engine, fen, [first])
    if not base or not forced:
        return None
    A, B = score(base), score(forced)
    if A >= 9000 and B < 9000:
        return None
    if B <= -9000 or (cat in CATEGORIES and B < -240):
        return None
    if A - B > 135:
        return None
    if cat == "弃子抢攻" and B < -45:
        return None
    if cat == "等着" and A - B > 58:
        return None
    if cat == "均势局面求变" and abs(A) > 115:
        return None
    if cat == "优势换子扩优" and B < 95:
        return None
    if cat == "劣势局面谋和" and (A > 95 or B < -240):
        return None
    return dict(base=base, forced=forced, extra=ext)


def compile_item(c, g, e, kind, number):
    i = c["ply"]
    fen = c["fen"]
    cat = c["category"]
    length = (
        7
        if cat
        in ("多子联攻", "弃子抢攻", "诱入", "等着", "劣势局面谋和", "中残过渡与控盘")
        else 5
    )
    mv = g["moves"][i : i + length]
    positions = replay(mv, fen)
    explanation = (
        STRATEGY.get((int(g["id"]), i), c["explanation"])
        if kind == "strategy"
        else c["explanation"]
    )
    note = explanation + (e["extra"] or "") + " " + c["condition"]
    notes = [
        advance_note(positions[j], m, positions[j + 1], mv[j - 1] if j else None)
        for j, m in enumerate(mv)
    ]
    notes[0] = wxf(fen, mv[0]) + "。" + explanation
    if e["extra"]:
        notes[2] = wxf(positions[2], mv[2]) + "。" + e["extra"]
    notes[-1] += " " + c["condition"]
    play = "红" if i % 2 == 0 else "黑"
    label = f"{g['red']} 对 {g['black']} · 第{i // 2 + 1}回合{play}"

    def d(row):
        return dict(
            depth=row["depth"],
            unit=row["unit"],
            value=row["value"],
            moves=row["moves"][:5],
        )

    return dict(
        id=f"{kind}-{g['id']}-{i + 1}-{number}",
        kind=kind,
        title=cat + " · " + g["red"] + "对" + g["black"],
        summary=note,
        tags=[cat, "实战专题" if kind == "strategy" else "战术公式", play + "方行棋"],
        source=dict(label=g["event"] + " · " + label, url=g["url"]),
        fen=fen,
        players=[g["red"], g["black"]],
        event=g["event"],
        result=g["result"],
        lines=[
            dict(
                name="实战续着",
                intro=label + "。" + c["condition"],
                moves=mv,
                notes=notes,
            )
        ],
        evidence=dict(
            gameId=g["id"],
            sourcePly=i + 1,
            rootSide=play,
            condition=c["condition"],
            reason=explanation,
            analysis="Fairy-Stockfish 14 LB，经典评估。分值从根局面行棋方视角读取，有限深度作交叉检查。",
            root=d(e["base"]),
            played=d(e["forced"]),
        ),
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("candidates", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--kind", choices=["tactic", "strategy"], default="tactic")
    args = parser.parse_args()
    table = json.loads(args.candidates.read_text(encoding="utf-8"))
    order = sorted(
        (list(CATEGORIES) if args.kind == "tactic" else list(table)),
        key=lambda k: len(table.get(k, [])),
    )
    studies = []
    selected_positions = set()
    used_games = set()
    engine = Engine()
    try:
        for cat in order:
            target = 5 if args.kind == "tactic" else 1
            gathered = 0
            seenGame = set()
            seenEvidence = set()
            candidates = sorted(
                table.get(cat, []), key=lambda j: (-j["quality"], j["game"], j["ply"])
            )

            def consume(rows):
                nonlocal gathered
                for c in rows:
                    if gathered >= target:
                        return
                    if c["game"] in seenGame or c["explanation"] in seenEvidence:
                        continue
                    key = tuple(c["fen"].split()[:2])
                    if key in selected_positions:
                        continue
                    g = json.loads(
                        (args.archive / (str(c["game"]) + ".json")).read_text(
                            encoding="utf-8"
                        )
                    )
                    result = proof(engine, c, g)
                    if not result:
                        continue
                    # The published ID, round and FEN must reproduce from the start score.
                    assert replay(g["moves"][: c["ply"]])[-1] == c["fen"]
                    studies.append(compile_item(c, g, result, args.kind, gathered + 1))
                    seenGame.add(c["game"])
                    seenEvidence.add(c["explanation"])
                    used_games.add(c["game"])
                    selected_positions.add(key)
                    gathered += 1

            consume([c for c in candidates if c["game"] not in used_games])
            if gathered < target:
                consume(candidates)
            print(cat, gathered, "/", target, flush=True)
    finally:
        engine.close()
    if args.kind == "tactic":
        studies.sort(key=lambda s: CATEGORIES.index(s["tags"][0]))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(
        json.dumps(studies, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
