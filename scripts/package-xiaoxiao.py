"""Create small, seekable audio banks from verified Xiaoxiao takes for mobile playback."""

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

source, destination = map(Path, sys.argv[1:3])
destination.mkdir(parents=True, exist_ok=True)
rate = 24000
index = Path(sys.argv[3]) if len(sys.argv) > 3 else source / "index.json"
complete = json.loads(index.read_text(encoding="utf8"))
banks = {}
for key, (name, start, length) in complete.items():
    banks.setdefault(name, []).append((key, start, length))


def decode(path):
    return np.frombuffer(
        subprocess.check_output(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-i",
                str(path),
                "-ar",
                str(rate),
                "-ac",
                "1",
                "-f",
                "s16le",
                "pipe:1",
            ]
        ),
        dtype="<i2",
    )


def original_phrases(name, items):
    raw = source / ".raw" / (name + ".mp3")
    times = raw.with_suffix(".jsonl")
    if raw.exists() and times.exists():
        marks = [json.loads(m) for m in times.read_text(encoding="utf8").splitlines()]
        if len(marks) == len(items):
            pcm = decode(raw)
            parts = []
            for (_, _, length), m in zip(items, marks):
                a = round(m["offset"] * rate / 1e7)
                b = round((m["offset"] + m["duration"]) * rate / 1e7)
                take = pcm[max(0, a - 180) : b]
                level = np.flatnonzero(np.abs(take.astype(np.int32)) > 60)
                if not len(level):
                    break
                take = take[max(0, level[0] - 650) : level[-1] + 1151]
                if abs(len(take) - length * rate) > 4:
                    break
                parts.append(take)
            if len(parts) == len(items):
                return parts
    pcm = decode(source / (name + ".mp3"))
    return [
        pcm[round(start * rate) : round((start + length) * rate)]
        for _, start, length in items
    ]


manifest = {}


def emit(group):
    samples = []
    indexes = []
    end = 0
    for key, take in group:
        if len(take) < rate * 0.08 or not np.any(take):
            raise ValueError("silent or short clip " + key)
        indexes.append((key, end / rate, len(take) / rate))
        end += len(take) + 600
        samples.extend([take, np.zeros(600, dtype="<i2")])
    raw = np.concatenate(samples).tobytes()
    file = hashlib.sha256(raw).hexdigest()[:14]
    path = destination / (file + ".mp3")
    if not path.exists() or not path.stat().st_size:
        pending = path.with_suffix(".part.mp3")
        subprocess.run(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "s16le",
                "-ar",
                str(rate),
                "-ac",
                "1",
                "-i",
                "pipe:0",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "48k",
                str(pending),
            ],
            input=raw,
            check=True,
        )
        pending.replace(path)
    for key, start, length in indexes:
        manifest[key] = [file, round(start, 4), round(length, 4)]


for name, rows in banks.items():
    rows.sort(key=lambda r: r[1])
    group = []
    seconds = 0
    for (key, _, length), take in zip(rows, original_phrases(name, rows)):
        if seconds + length > 28 and group:
            emit(group)
            group = []
            seconds = 0
        group.append((key, take))
        seconds += length + 0.025
    if group:
        emit(group)
if set(manifest) != set(complete):
    raise ValueError("Missing voice entries")
(destination / "index.json").write_text(
    json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf8"
)
print(
    f"{len(manifest)} clips in {len({v[0] for v in manifest.values()})} mobile audio banks",
    flush=True,
)
