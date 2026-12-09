"""Assemble original mate compositions, paired probe positions and exchange studies."""

from pathlib import Path
from random import Random
import tempfile
import json
from board import after, board, checked, ff, legal
from motifs import NETS, SET_PLAYS
from compose import reverse_choices

HERE = Path(__file__).resolve().parent
CACHE = Path(tempfile.gettempdir()) / "xq-certified-compositions"


def make_transition(end, seed):
    rng = Random(seed)
    target = end["fen"]
    title = end["tags"][0]
    choices = []
    for before_recapture, reply in reverse_choices(target, rng, captured="R"):
        rp = board(before_recapture)
        if rp[reply[:2]] == "k" and len(choices) > 2:
            continue
        for start, move in reverse_choices(
            before_recapture, rng, condition=reply[2:], captured="r"
        ):
            p = board(start)
            if p[move[:2]] != "R" or ff.validate_fen(start, "xiangqi") != 1:
                continue
            if checked(start):
                continue
            options = legal(after(start, move))
            if reply not in options:
                continue
            candidate = (start, move, reply, len(options))
            choices.append(candidate)
            if len(choices) >= 16:
                break
        if len(choices) >= 16:
            break
    if not choices:
        raise RuntimeError("Could not build exchange " + end["id"])
    # Prefer a genuinely forced recapture when one is available.
    choices.sort(key=lambda x: (x[3] != 1, x[3]))
    start, move, reply, count = choices[0]
    end_moves = end["lines"][0]["moves"]
    intro = f"双方多一车。先计算交换后的兵位、马位和帅位，再判断转入的{title}残局。所列接法抵达「{end['title']}」。"
    pos_after = after(start, move)
    assert after(pos_after, reply) == target
    notes = [
        f"红车从 {move[:2]} 吃 {move[2:]} 的黑车，轮到黑方选择。该位置共有 {count} 种合法回应。",
        f"黑方从 {reply[:2]} 回吃，转入经 DTM 核验的边界局面。红先，结论为{end['tablebase']['result']}。",
    ] + end["lines"][0]["notes"]
    return {
        "id": "exchange-" + end["id"],
        "kind": "strategy",
        "fen": start,
        "title": "中残转换 · " + title + "兑车判断",
        "summary": intro + " 本题研究这条交换路线的后果；其他应法可另开分支试走。",
        "tags": ["中残过渡", title, "兑子判断"],
        "source": {
            "label": "原创交换前局面 · 交换后结果由中国象棋云库核验",
            "url": end["source"]["url"],
        },
        "lines": [
            {"name": "兑车后的续着", "moves": [move, reply] + end_moves, "notes": notes}
        ],
        "reachesStudy": end["id"],
    }


if __name__ == "__main__":
    mates = []
    for group in NETS + SET_PLAYS:
        mates += json.loads((CACHE / (group[0] + ".json")).read_text(encoding="utf-8"))
    boundaries = json.loads((HERE / "boundaries.json").read_text(encoding="utf-8"))
    picks = [s for i, s in enumerate(boundaries) if i in [0, 3, 4, 7]]
    transitions = [make_transition(s, 17 + i) for i, s in enumerate(picks)]
    all_items = mates + boundaries + transitions
    out = HERE.parents[1] / "public/data/endgames.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps(all_items, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print("Composed", len(all_items), "studies")
