"""Verify the shipped data using Fairy-Stockfish's legal generator, not the authoring accelerator.
Run with python -m pip install pyffish==0.0.91 and python scripts/endings/verify.py.
"""

from collections import Counter
from pathlib import Path
import argparse
import hashlib
import json
from board import after, board, checked, ff, legal, opposite, replay

BASE = Path(__file__).resolve().parents[2]
DATA = BASE / "public/data/endgames.json"


def verify_study(study):
    fen = study["fen"]
    assert ff.validate_fen(fen, "xiangqi") == 1 and not checked(opposite(fen)), study[
        "id"
    ]
    trie = {}
    counts = Counter()
    for line in study["lines"]:
        cur = trie
        assert len(line["moves"]) == len(line["notes"]), study["id"]
        for move in line["moves"]:
            cur = cur.setdefault(move, {})
    if study["kind"] == "mate":
        assert set(trie) == set(study["acceptedMoves"])
        display = trie
        trie = {}
        for seq in study["proofLines"]:
            assert len(seq) % 4 == 0
            cur = trie
            for i in range(0, len(seq), 4):
                cur = cur.setdefault(seq[i : i + 4], {})
        assert set(trie) == set(display)
        for line in study["lines"]:
            assert "".join(line["moves"]) in study["proofLines"]

    def visit(fen, node, depth):
        moves = set(legal(fen))
        counts["positions"] += 1
        assert set(node) <= moves, (study["id"], fen, set(node) - moves)
        if study["kind"] == "mate":
            if not node:
                assert not moves and checked(fen) and " b " in fen, (study["id"], fen)
                assert (depth + 1) // 2 <= study["goal"]["maxMoves"]
                counts["mateLeaves"] += 1
            elif " b " in fen:
                assert moves == set(node), (study["id"], fen, moves - set(node))
                counts["defenderNodes"] += 1
                counts["defenderReplies"] += len(moves)
        for m, n in node.items():
            visit(after(fen, m), n, depth + 1)

    visit(fen, trie, 0)
    return counts


def normalized_root(fen):
    orig = fen.split()[0].split("/")
    mirror = "/".join(s[::-1] for s in orig)
    return min("/".join(orig), mirror)


def audit(studies):
    mates = [s for s in studies if s["kind"] == "mate"]
    assert len(set(s["id"] for s in studies)) == len(studies)
    assert len({normalized_root(s["fen"]) for s in mates}) == len(mates)
    freq = Counter(s["tags"][0] for s in mates)
    assert len(freq) == 21 and min(freq.values()) >= 3, freq
    totals = Counter()
    rows = []
    for study in studies:
        stats = verify_study(study)
        totals.update(stats)
        rows.append(dict(id=study["id"], **stats))
        if study["kind"] == "ending":
            tb = study["tablebase"]
            pair = next(s for s in studies if s["id"] == tb["pairedStudy"])
            assert " w " in study["fen"] and " w " in pair["fen"]
            lhs, rhs = board(study["fen"]), board(pair["fen"])
            assert sum(lhs.get(k) != rhs.get(k) for k in lhs.keys() | rhs.keys()) == 2
            assert Counter(lhs.values()) == Counter(rhs.values())
            assert tb["result"] != pair["tablebase"]["result"]
            assert (
                tb["metric"] == "dtm"
                and ("W-M-" if tb["result"] == "胜" else "D-M-") in tb["note"]
            )
            assert tb["best"] == study["lines"][0]["moves"][0]
        if study["kind"] == "strategy":
            target = next(s for s in studies if s["id"] == study["reachesStudy"])
            assert replay(study["fen"], study["lines"][0]["moves"][:2]) == target["fen"]
    return {
        "validator": "pyffish 0.0.91, xiangqi variant",
        "fileSha256": hashlib.sha256(
            DATA.read_text(encoding="utf-8").encode("utf-8")
        ).hexdigest(),
        "totals": dict(totals),
        "mateFamilies": dict(freq),
        "mateCount": len(mates),
        "boundaryCount": sum(s["kind"] == "ending" for s in studies),
        "transitionCount": sum(s["kind"] == "strategy" for s in studies),
        "studies": rows,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--save-report", action="store_true")
    args = parser.parse_args()
    result = audit(json.loads(DATA.read_text(encoding="utf-8")))
    print(
        json.dumps(
            {k: v for k, v in result.items() if k != "studies"},
            ensure_ascii=False,
            indent=2,
        )
    )
    if args.save_report:
        (Path(__file__).parent / "verification.json").write_text(
            json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
