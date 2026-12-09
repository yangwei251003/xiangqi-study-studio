"""Locate board structures and plans in the same attributed tournament archive."""

import argparse
import json
from pathlib import Path
from collections import defaultdict
from mine import trace, checkers, attacked, value, major, strikes, path, desc, name
from itertools import combinations


def plans(game):
    moves = game["moves"]
    fs, bs = trace(moves)
    for i in range(8, len(moves) - 6):
        b, n, r, q = bs[i : i + 4]
        a, z = moves[i][:2], moves[i][2:]
        d, e = moves[i + 1][:2], moves[i + 1][2:]
        u, v = moves[i + 2][:2], moves[i + 2][2:]
        p = b[a]
        red = p.isupper()
        friends = lambda t: t.isupper() == red
        mine = lambda t: t.upper() if red else t
        hostile = lambda t: t if red else t.upper()
        kings = [t for t, c in b.items() if c.lower() == "k"]
        king = next((t for t in kings if friends(b[t])), None)
        opp = next((t for t in kings if not friends(b[t])), None)
        if not king or not opp:
            continue
        ck = checkers(n, red)
        second = checkers(q, red)
        enemy = attacked(n, z)
        new_targets = {t for t in enemy - attacked(b, a) if major(n[t])}
        heavy = sum(major(t) for t in b.values())
        delta = sum((1 if friends(t) else -1) * value(t) for t in b.values())
        seen = set()

        def emit(cat, msg, condition, score=0):
            if cat in seen:
                return []
            seen.add(cat)
            return [
                dict(
                    category=cat,
                    explanation=msg,
                    condition=condition,
                    quality=score + 0.07 * min(heavy, 12),
                    game=game["id"],
                    ply=i,
                    fen=fs[i],
                    first=moves[i],
                    reply=moves[i + 1],
                    follow=moves[i + 2],
                )
            ]

        enemyc = [t for t, c in b.items() if c == hostile("c")]
        for c1, c2 in combinations(enemyc, 2):
            if c1[1] != c2[1] or not strikes(b, c1, c2):
                continue
            mount = next(t for t in path(c1, c2) if t in b)
            if (
                z == mount
                and v in (c1, c2)
                and (n[c1] != r.get(c1) or n[c2] != r.get(c2) or not strikes(r, c1, c2))
            ):
                yield from emit(
                    "破担子炮",
                    f"对方双炮在{c1}、{c2}，中间的{mount}是唯一炮架。观察实战首着与回手怎样改变双炮互保，再决定何时取炮。",
                    "拆架前先算吃架后会不会换成新的炮架；逼走一炮同样能拆掉互保。",
                    18,
                )
            elif (
                (c1 in new_targets or c2 in new_targets or ck)
                and d in (c1, c2)
                and not ({c1, c2} <= set(r) and strikes(r, c1, c2))
            ):
                yield from emit(
                    "破担子炮",
                    f"对方双炮在{c1}、{c2}以{mount}为架相互照应。首着施压后，实战一炮从{d}离线，回看原来担子的保护是否还成立。",
                    "核对炮架、施加额外威胁、复算离位后的保护。这三次检查是本局的分析顺序。",
                    12 + bool(z in b),
                )
        for c in enemyc:
            if c[0] != king[0] or any(s in b for s in path(c, king)):
                continue
            k1 = next((t for t, x in n.items() if x == mine("k")), None)
            if not k1:
                continue
            handled = (
                c not in n
                or (k1[0] != c[0])
                or len([s for s in path(c, k1) if s in n]) >= 2
            )
            if handled or ck and (new_targets or second):
                yield from emit(
                    "空头炮防守反击",
                    f"敌炮在{c}，至本方将位{king}之间没有棋子。先看实战怎样"
                    + ("解除同线威胁" if handled else "反将争取时间")
                    + "，再核对是撤将、兑炮还是继续反击。",
                    "只垫一子可能反成炮架；每次补防都要重新数中线间隔。",
                    10 + handled * 3 + bool(second) * 3,
                )
        center = "e1" if red else "e8"
        othercenter = "e8" if red else "e1"
        if a == center and p.lower() == "n" and (ck or new_targets or second):
            yield from emit(
                "窝心马化解",
                f"马原在九宫中心{center}。从{a}跳到{z}后，中心格重新可用，同时可结合谱中的将军或攻击目标找撤马的时机。",
                "撤马前核对中路是否因此形成新的炮架或暴露将帅。",
                10 + len(new_targets),
            )
        if b.get(othercenter) == hostile("n") and ck:
            yield from emit(
                "窝心马攻法",
                f"对方九宫中心{othercenter}由己方马占住。实战直接叫将时，守将无法利用这一格落脚，观察守方实际采用的解围点。",
                "检查中心马是否可应将或反将；宫心被占只是封路条件。",
                10 + bool(second) * 4,
            )
        river = "4" if red else "5"
        if p.lower() == "c" and z[1] == river and (new_targets or ck):
            proof = (
                "照到" + desc(n, sorted(new_targets)[0]) if new_targets else "形成将军"
            )
            yield from emit(
                "沿河十八打",
                f"实战炮到河沿{z}后{proof}。沿河寻找有炮架的目标，再比较横移、攻子和阻马的实际收益。",
                "“十八打”在这里指巡河炮的灵活攻点；每一次都要重数炮架，不能预设连续固定打击。",
                10 + (a[1] == river) * 5,
            )
        for fire in ck:
            if n[fire].lower() != "c":
                continue
            mounts = [s for s in path(fire, opp) if s in n]
            if len(mounts) != 1 or not friends(n[mounts[0]]):
                continue
            mount = mounts[0]
            kind = n[mount].lower()
            if kind in ("r", "n"):
                cat = "马炮配合" if kind == "n" else "车炮联动"
                yield from emit(
                    cat,
                    f"{desc(n, fire)}借{desc(n, mount)}为架照将。沿实战应手区分炮架的控制点与炮本身的攻线，再决定是否换位。",
                    "若守方能先吃炮架或垫第二子，须重算组合是否有效。",
                    12 + bool(second) * 4,
                )
        if (
            p.lower() == "p"
            and ((red and int(z[1]) >= 5) or (not red and int(z[1]) <= 4))
            and (ck or new_targets)
        ):
            yield from emit(
                "过河兵卒价值",
                f"兵卒由{a}到{z}后"
                + (
                    "直接限制将位并叫将。"
                    if ck
                    else "攻击" + desc(n, sorted(new_targets)[0]) + "。"
                )
                + "在这一局面，把它能控制的格点与一次简单兑子的收益并列比较。",
                "若后续没有车马炮照应，短期威胁可能使兵卒深入无援。",
                10 + bool(ck) * 3,
            )
        if ck:
            attackers = []
            for j in (0, 2, 4, 6):
                if i + j + 1 >= len(bs):
                    break
                nb = bs[i + j + 1]
                checks = checkers(nb, red)
                for pos in checks:
                    k = nb[pos].lower()
                    if k not in attackers:
                        attackers.append(k)
            if len(attackers) >= 3:
                yield from emit(
                    "多子联攻",
                    f"从首着起沿实战七个半回合，先后有三种子力参与将军："
                    + "、".join(name(mine(k)) for k in attackers)
                    + "。逐步辨认负责出将、封路和接续攻势的子。",
                    "连续将军的主线只说明一种应法；每个防守分支都要检查。",
                    18,
                )
        exchange = (
            z in b and major(b[z]) and e == z and major(p) and value(p) == value(b[z])
        )
        win = ("红胜" if red else "黑胜") in game["result"]
        if exchange and delta >= 3 and win:
            yield from emit(
                "优势换子扩优",
                f"本方在主要子力兑换前已有物质余量。实战于{z}兑去双方的"
                + name(p)
                + "或同值子，比较留下的兵卒与对方反击资源。",
                "当余子无法突破完整防线时，盲目兑车仍可能把优势兑掉。",
                12 + min(delta, 7),
            )
        if (
            abs(delta) <= 1
            and 5 <= heavy <= 10
            and p.lower() == "p"
            and (z in b or new_targets)
        ):
            yield from emit(
                "均势局面求变",
                f"双方物质大致相当，实战由{a}挺兵至{z}打破原有接触。比较兵线变化后车马的进入点和对手兑换选择。",
                "子值近似不等同于均势；还应比较双方将位安全和下一拍的强制手段。",
                9 + len(new_targets),
            )
        if "和" in game["result"] and delta <= -2 and (exchange or ck) and heavy <= 8:
            yield from emit(
                "劣势局面谋和",
                f"本方物质落后，实战以"
                + ("主动交换" if exchange else "将军求先")
                + "压缩对手可用的进攻节奏，原局以和棋收束。",
                "本例有实战和局记录，但不声称所有应对都能守和；请另外检验对方能否避兑或避将。",
                10 + bool(exchange) * 3,
            )
        if exchange and 4 <= heavy <= 7:
            yield from emit(
                "中残过渡与控盘",
                f"在{z}发生大子交换，至少两枚主要攻子退出。重估余下的车马炮、过河兵与九宫防线，再决定保哪些控制点。",
                "先盘点后续是否仍有攻破防线的工具，或是否应保留主动子力。",
                10 + bool(second) * 2,
            )


def main():
    p = argparse.ArgumentParser()
    p.add_argument("archive", type=Path)
    p.add_argument("output", type=Path)
    args = p.parse_args()
    out = defaultdict(list)
    seen = set()
    for file in sorted(args.archive.glob("*.json")):
        if not file.stem.isdigit():
            continue
        game = json.loads(file.read_text(encoding="utf-8"))
        moves = tuple(game["moves"])
        if moves in seen:
            continue
        seen.add(moves)
        try:
            for item in plans(game):
                out[item["category"]].append(item)
        except (ValueError, KeyError, IndexError):
            continue
    args.output.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print({k: len(v) for k, v in out.items()})


if __name__ == "__main__":
    main()
