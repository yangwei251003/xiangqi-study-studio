"""Identify geometric sequences worth reviewing in an archive of competition games.

Input records contain ICCS moves, event, players, result and their original score URL.
Every selected fragment is replayed again in build.py before publication.
"""

import argparse
import json
import os
import sys
from pathlib import Path
from collections import defaultdict

sys.path.insert(
    0,
    os.environ.get(
        "XIANGQI_LIBRARY_SCRIPTS", str(Path(__file__).resolve().parents[1] / "library")
    ),
)
from board import (
    INITIAL,
    board_at,
    checkers,
    attacked,
    strikes,
    path,
    name,
    desc,
    VALUE,
    legal,
)

CATEGORIES = (
    "抽将",
    "闪将",
    "牵制",
    "拦截",
    "兑子争先",
    "弃子抢攻",
    "顿挫",
    "等着",
    "捉双",
    "串击",
    "引离",
    "诱入",
)


def trace(moves):
    """Rapidly expand a recorded line. build.py independently replays all selected roots with pyffish."""
    fen = INITIAL
    board = board_at(fen)
    fs = [fen]
    bs = [board]
    clock = 0
    for i, m in enumerate(moves):
        a, z = m[:2], m[2:]
        c = board[a]
        if c.isupper() != (i % 2 == 0) or (
            z in board and c.isupper() == board[z].isupper()
        ):
            raise ValueError("bad game move")
        clock = 0 if z in board else clock + 1
        board = board.copy()
        board[z] = board.pop(a)
        rows = []
        for y in range(9, -1, -1):
            line = ""
            empty = 0
            for x in "abcdefghi":
                code = board.get(x + str(y))
                if not code:
                    empty += 1
                    continue
                if empty:
                    line += str(empty)
                    empty = 0
                line += code
            rows.append(line + (str(empty) if empty else ""))
        fen = (
            "/".join(rows)
            + " "
            + ("b" if i % 2 == 0 else "w")
            + f" - - {clock} {(i + 1) // 2 + 1}"
        )
        fs.append(fen)
        bs.append(board)
    return fs, bs


major = lambda p: p.lower() in "rnc"


def value(p):
    return VALUE[p.lower()] if p else 0


def extract(game):
    mv = game["moves"]
    fens, boards = trace(mv)
    for i in range(12, len(mv) - 4):
        f = fens[i]
        b, n, r, q, b4, b5 = boards[i : i + 6]
        a, z = mv[i][:2], mv[i][2:]
        d, e = mv[i + 1][:2], mv[i + 1][2:]
        u, v = mv[i + 2][:2], mv[i + 2][2:]
        p = b[a]
        red = p.isupper()
        if e not in r or u not in r:
            continue
        allied = lambda t: t.isupper() == red
        oppking = next((s for s, t in b.items() if t == ("k" if red else "K")), None)
        ownking = next((s for s, t in b.items() if t == ("K" if red else "k")), None)
        if not oppking or not ownking:
            continue
        chk = checkers(n, red)
        enemy = attacked(n, z)
        oldenemy = attacked(b, a)
        nextchk = checkers(q, red)
        victim = r.get(v)
        cap = bool(victim)
        captured = value(victim)
        trades = cap and mv[i + 3][2:] == v
        gain = captured - (value(r[u]) if trades else 0)
        selected = []
        std = 12 + sum(major(t) for t in b.values()) * 0.35

        def add(cat, score, explanation, condition):
            selected.append(
                dict(
                    category=cat,
                    quality=round(score, 2),
                    explanation=explanation,
                    condition=condition,
                )
            )

        if (
            chk
            and cap
            and gain >= 3
            and v in n
            and major(n[v])
            and d != v
            and (
                (u == z and v in enemy - oldenemy)
                or (u in n and not strikes(b, u, v) and strikes(n, u, v))
            )
        ):
            add(
                "抽将",
                std + gain * 3,
                "先以将军占住一拍，同时把"
                + desc(n, v)
                + "纳入攻击。实战解将后，"
                + desc(r, u)
                + "随即吃取该子。",
                "先查对方能否用解将同时保护或移走第二个目标。",
            )
        if chk - {z}:
            checker = sorted(chk - {z})[0]
            if (
                checker in b
                and not strikes(b, checker, oppking)
                and (
                    n[checker].lower() == "n"
                    or (a in path(checker, oppking) and z not in path(checker, oppking))
                )
            ):
                add(
                    "闪将",
                    std + len(chk) * 2,
                    "移开"
                    + desc(b, a)
                    + "后，留在原位的"
                    + desc(n, checker)
                    + "对"
                    + desc(n, oppking)
                    + "形成将军。实战先应这条新开的攻击线。",
                    "检查离位前后炮架数目、车线或马腿的变化，并确认移动方自己的将位安全。",
                )
        if p.lower() in "rc" and (z[0] == oppking[0] or z[1] == oppking[1]):
            blockers = [t for t in path(z, oppking) if t in n]
            if len(blockers) == (1 if p.lower() == "r" else 2):
                for t in blockers:
                    if allied(n[t]) or not major(n[t]):
                        continue
                    removed = n.copy()
                    removed.pop(t)
                    if not strikes(removed, z, oppking):
                        continue
                    prior = b.copy()
                    prior.pop(t, None)
                    if strikes(prior, a, oppking):
                        continue
                    add(
                        "牵制",
                        std + value(n[t]),
                        desc(n, z)
                        + "与"
                        + desc(n, oppking)
                        + "已经同线。若"
                        + desc(n, t)
                        + "完全离开这条线，守将会直接暴露。",
                        "沿线移动、吃掉牵制子或垫入新的屏障仍须单独计算。",
                    )
                    break
        # The interposing piece must actually stop an existing enemy attack.
        for x, t in b.items():
            if allied(t) or t.lower() != "r":
                continue
            for target in [ownking] + [
                s for s, j in b.items() if allied(j) and major(j)
            ]:
                if (
                    target == a
                    or not strikes(b, x, target)
                    or z not in path(x, target)
                    or x not in n
                ):
                    continue
                if not strikes(n, x, target) and (
                    target == ownking
                    or nextchk
                    or cap
                    and gain >= 2
                    or e == z
                    and gain > 0
                ):
                    add(
                        "拦截",
                        std + (3 if target == ownking else 6) + bool(nextchk) * 3,
                        "对方"
                        + desc(b, x)
                        + "原本直指"
                        + desc(b, target)
                        + "。把"
                        + name(p)
                        + "垫到"
                        + z
                        + "，原有线路随即被截断。",
                        "继续算对方直接吃垫子的代价，以及截线后己方获得的应手。",
                    )
                    break
        if (
            z in b
            and major(b[z])
            and e == z
            and value(p) == value(b[z])
            and not allied(n[d])
            and (nextchk or any(major(q[k]) for k in attacked(q, v) - attacked(r, u)))
        ):
            follow = (
                "照将"
                if nextchk
                else "转而威胁"
                + desc(
                    q,
                    sorted(k for k in attacked(q, v) - attacked(r, u) if major(q[k]))[
                        0
                    ],
                )
            )
            add(
                "兑子争先",
                std + bool(nextchk) * 5,
                "先在"
                + z
                + "兑换同等价值的子力。对方用"
                + name(n[d])
                + "回吃，轮到己方"
                + follow
                + "，比较交换前后的先手归属。",
                "必须把回吃后的下一着算进去，单看交换的子值无法判断先后。",
            )
        if (
            e == z
            and value(p) >= 4
            and value(p) - value(b.get(z)) >= 3
            and nextchk
            and (checkers(b5, red) or gain >= 3)
        ):
            add(
                "弃子抢攻",
                std + (4 if checkers(b5, red) else 0) + value(p),
                "把"
                + name(p)
                + "送到"
                + z
                + "，对方"
                + name(n[d])
                + "实战接受。随即由"
                + desc(q, sorted(nextchk)[0])
                + "叫将，把物质投入转成对将位的连续压力。",
                "比较对方拒吃时的变化，并核对攻势能否补偿投入；谱中续着仅展示实战选择。",
            )
        if chk and u == z and v != a and (a + v in legal(f)) and e != a and d in n:
            add(
                "顿挫",
                std + bool(nextchk) * 1.5 + bool(cap) * 2,
                "原位本可直接走到"
                + v
                + "，实战先经"
                + z
                + "叫将，迫使对方用"
                + name(n[d])
                + "应对，再落到"
                + v
                + "。这多出的一拍改变了"
                + d
                + "、"
                + e
                + "两处的布置。",
                "把直接到达与先插入将军的盘面并排比较，检查改变的守点。",
            )
        if (
            not chk
            and not b.get(z)
            and not cap
            and not (enemy - oldenemy)
            and p.lower() in "krab"
            and not checkers(b, not red)
            and d in n
            and n[d].lower() in "krab"
            and e not in n
            and nextchk
            and (sum(major(t) for t in b.values()) <= 7)
        ):
            add(
                "等着",
                std,
                "以可往返的缓着将"
                + name(p)
                + "从"
                + a
                + "调到"
                + z
                + "，观察对方怎样改变站位。对方实战由"
                + d
                + "走到"
                + e
                + "后，再由"
                + desc(q, sorted(nextchk)[0])
                + "发起将军。",
                "比较守方若能停着的局面。这里只验证实战应对带来的时机；守方可以比较其他策略。",
            )
        high = sorted(k for k in enemy if major(n[k]))
        if (
            not chk
            and len(high) >= 2
            and set(high) - oldenemy
            and u == z
            and v in high
            and gain >= 3
        ):
            add(
                "捉双",
                std + gain * 2.5,
                desc(n, z)
                + "同时照到"
                + desc(n, v)
                + "和"
                + desc(n, next(k for k in high if k != v))
                + "。实战应一着后，前者被吃。",
                "防方若能反将、兑掉攻击子或同时保护两子，捉双未必得子。",
            )
        if (
            p.lower() == "r"
            and u == z
            and cap
            and major(victim)
            and v in n
            and v != d
            and d in path(z, v)
            and strikes(n, z, d)
            and (n[d].lower() == "k" or value(n[d]) >= value(victim))
            and gain >= 2
        ):
            add(
                "串击",
                std + gain * 2,
                desc(n, z)
                + "依次对着"
                + desc(n, d)
                + "和后方的"
                + desc(n, v)
                + "。前子从"
                + d
                + "离线应招，车随后沿原线吃到"
                + v
                + "。",
                "检查前子离开后有没有新子补线，以及后子能否得到补偿。",
            )
        if (
            cap
            and major(victim)
            and v in n
            and d != v
            and strikes(n, d, v)
            and not strikes(r, e, v)
            and (chk or z == e or d in enemy - oldenemy)
            and e != v
            and gain >= 2
        ):
            add(
                "引离",
                std + gain * 2 + bool(chk) * 2,
                desc(n, d)
                + "原本守着"
                + desc(n, v)
                + "。实战"
                + ("应将" if chk else "应对当前攻击")
                + "走到"
                + e
                + "，从新位置已无法照应"
                + v
                + "；己方顺势取子。",
                "若守方换另一枚子应招，先检验原守卫是否仍在。",
            )
        if (
            z == e
            or (
                chk
                and n[d].lower() == "k"
                and nextchk
                and checkers(b5, red)
                and len(legal(fens[i + 1])) == 1
            )
        ) and (n[d].lower() == "k" or major(n[d])):
            capturedBait = value(n.get(e))
            fork = attacked(q, v) if v in q else set()
            condition = (
                (v == e and cap and value(victim) > capturedBait + 1)
                or (
                    e in fork
                    and nextchk
                    and r[e].lower() != "k"
                    and mv[i + 4][2:] == e
                    and b4.get(e)
                )
                or (
                    n[d].lower() == "k"
                    and nextchk
                    and checkers(b5, red)
                    and len(legal(fens[i + 1])) == 1
                )
            )
            if condition:
                why = (
                    "随后在" + e + "被吃，比较诱入前后的子值损益。"
                    if v == e
                    else (
                        "在新格被将军兼攻，实战随后被取。"
                        if r[e].lower() != "k"
                        else "被迫进入后续连续将军覆盖的宫位。"
                    )
                )
                if not (
                    v == e
                    and mv[i + 3][2:] == e
                    and value(victim) <= capturedBait + value(r[u])
                ):
                    add(
                        "诱入",
                        std + bool(nextchk) * 3 + value(victim) * 0.5,
                        desc(n, d) + "受首着影响进入" + e + "，" + why,
                        "从被引到的新格推算后续手段，尤其注意守方能否拒绝诱饵。",
                    )
        for item in selected:
            yield dict(
                **item,
                game=game["id"],
                ply=i,
                fen=f,
                first=mv[i],
                reply=mv[i + 1],
                follow=mv[i + 2],
            )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = defaultdict(list)
    seen = set()
    errors = []
    for file in sorted(args.archive.glob("*.json")):
        if not file.stem.isdigit():
            continue
        game = json.loads(file.read_text(encoding="utf-8"))
        key = tuple(game["moves"])
        if key in seen:
            continue
        seen.add(key)
        try:
            for c in extract(game):
                result[c["category"]].append(c)
        except (ValueError, KeyError, IndexError) as e:
            errors.append((file.name, str(e)))
    args.output.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    print(
        "Unique games:",
        len(seen),
        "skipped:",
        len(errors),
        list(result.keys()),
        {k: len(v) for k, v in result.items()},
    )


if __name__ == "__main__":
    main()
