"""Validate published tactical lessons against source games and an independent legal generator."""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path
from mine import CATEGORIES, INITIAL, board_at, checkers
from board import replay


def main():
    p = argparse.ArgumentParser()
    p.add_argument("archive", type=Path)
    p.add_argument("--data", type=Path, default=Path("public/data"))
    args = p.parse_args()
    counts = Counter()
    positions = defaultdict(set)
    ids = set()
    totals = Counter()
    examples = []
    for filename, kind in [("tactics", "tactic"), ("strategies", "strategy")]:
        items = json.loads(
            (args.data / (filename + ".json")).read_text(encoding="utf-8")
        )
        for item in items:
            assert item["id"] not in ids
            ids.add(item["id"])
            cat = item["tags"][0]
            ev = item["evidence"]
            ply = ev["sourcePly"] - 1
            source = json.loads(
                (args.archive / (str(ev["gameId"]) + ".json")).read_text(
                    encoding="utf-8"
                )
            )
            assert item["source"]["url"] == source["url"] and item["players"] == [
                source["red"],
                source["black"],
            ]
            prefix = source["moves"][:ply]
            fen = replay(prefix, INITIAL)[-1]
            assert fen == item["fen"], item["id"]
            key = (fen.split()[0], fen.split()[1])
            assert key not in positions[kind], item["id"]
            positions[kind].add(key)
            line = item["lines"][0]
            moves = line["moves"]
            assert source["moves"][ply : ply + len(moves)] == moves
            assert len(line["notes"]) == len(moves) >= 5 and len(
                set(line["notes"])
            ) == len(moves)
            assert all(n.strip() for n in line["notes"])
            replay(moves, fen)
            for k in ("root", "played"):
                assert ev[k]["depth"] >= 4
                replay(ev[k]["moves"], fen)
            assert ev["played"]["moves"][0] == moves[0]
            if kind == "tactic":
                counts[cat] += 1
                if cat == "闪将":
                    before = board_at(fen)
                    after = board_at(replay(moves[:1], fen)[-1])
                    ours = before[moves[0][:2]].isupper()
                    assert checkers(after, ours) - {moves[0][2:]}
            totals["entries"] += 1
            totals["actualPlies"] += len(moves)
            totals["prefixPlies"] += ply
            examples.append((item["id"], item["source"]["url"], ply + 1))
    assert len(ids) == 73 and len(positions["strategy"]) == 13
    assert counts == {c: 5 for c in CATEGORIES}, counts
    print(
        json.dumps(
            {
                "categories": dict(counts),
                "strategies": len(positions["strategy"]),
                "totals": dict(totals),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
