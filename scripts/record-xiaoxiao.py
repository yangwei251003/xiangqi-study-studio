"""Record the published chess corpus using Microsoft Xiaoxiao. Requires edge-tts 7, numpy and ffmpeg."""

import asyncio
import hashlib
import json
import re
import subprocess
import sys
import xml.sax.saxutils as xml
from pathlib import Path

import edge_tts
import numpy as np

VOICE = "zh-CN-XiaoxiaoNeural"
RATE = "+9%"
SAMPLE_RATE = 24000
CORPUS = Path(sys.argv[1])
OUTPUT = Path(sys.argv[2])
OUTPUT.mkdir(parents=True, exist_ok=True)


def batches(corpus):
    rows, size = [], 0
    for key, text in corpus.items():
        text = text.replace("…", "，").strip("，,.。!?")
        if not text:
            continue
        length = len(xml.escape(text + "。").encode())
        if size + length > 3100 and rows:
            yield rows
            rows, size = [], 0
        rows.append((key, text))
        size += length
    if rows:
        yield rows


async def record(rows, temp, results):
    signature = hashlib.sha256(
        json.dumps([VOICE, RATE, rows], ensure_ascii=False).encode()
    ).hexdigest()[:14]
    base = OUTPUT / signature
    meta = base.with_suffix(".json")
    out = base.with_suffix(".mp3")
    if meta.exists() and out.exists():
        results.update(json.loads(meta.read_text(encoding="utf8")))
        return
    raw = temp / (signature + ".mp3")
    timing = temp / (signature + ".jsonl")
    text = "".join(t + "。" for _, t in rows)
    for retry in range(4):
        try:
            if not (
                raw.exists()
                and raw.stat().st_size > 1000
                and timing.exists()
                and timing.stat().st_size
            ):
                await edge_tts.Communicate(
                    text,
                    VOICE,
                    rate=RATE,
                    boundary="SentenceBoundary",
                    connect_timeout=20,
                    receive_timeout=90,
                ).save(str(raw), str(timing))
            marks = [
                json.loads(m) for m in timing.read_text(encoding="utf8").splitlines()
            ]

            def comparable(value):
                return re.sub(r"[\W_]+", "", xml.unescape(value)).casefold()

            if len(rows) != len(marks) or any(
                comparable(m["text"]) != comparable(t) for (_, t), m in zip(rows, marks)
            ):
                if len(rows) == 1:
                    # Microsoft may split long sentences. They still belong to this single clip.
                    if not marks:
                        raise ValueError("empty speech boundaries")
                    end = marks[-1]["offset"] + marks[-1]["duration"]
                    marks = [
                        {
                            "offset": marks[0]["offset"],
                            "duration": end - marks[0]["offset"],
                        }
                    ]
                else:
                    mid = len(rows) // 2
                    await record(rows[:mid], temp, results)
                    await record(rows[mid:], temp, results)
                    return
            pcm = np.frombuffer(
                await asyncio.to_thread(
                    subprocess.check_output,
                    [
                        "ffmpeg",
                        "-loglevel",
                        "error",
                        "-i",
                        str(raw),
                        "-f",
                        "s16le",
                        "-ac",
                        "1",
                        "-ar",
                        str(SAMPLE_RATE),
                        "pipe:1",
                    ],
                ),
                dtype="<i2",
            )
            packed = []
            entries = {}
            count = 0
            for (key, _), m in zip(rows, marks):
                a = round(m["offset"] * SAMPLE_RATE / 1e7)
                b = round((m["offset"] + m["duration"]) * SAMPLE_RATE / 1e7)
                clip = pcm[max(0, a - 180) : min(len(pcm), b)]
                voiced = np.flatnonzero(np.abs(clip.astype(np.int32)) > 60)
                if len(voiced) == 0:
                    raise ValueError("empty audible clip: " + key)
                clip = clip[max(0, voiced[0] - 650) : min(len(clip), voiced[-1] + 1150)]
                entries[key] = [
                    signature,
                    round(count / SAMPLE_RATE, 4),
                    round(len(clip) / SAMPLE_RATE, 4),
                ]
                packed.extend((clip, np.zeros(600, dtype="<i2")))
                count += len(clip) + 600
            await asyncio.to_thread(
                subprocess.run,
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-y",
                    "-f",
                    "s16le",
                    "-ar",
                    str(SAMPLE_RATE),
                    "-ac",
                    "1",
                    "-i",
                    "pipe:0",
                    "-c:a",
                    "libmp3lame",
                    "-b:a",
                    "48k",
                    str(out),
                ],
                input=np.concatenate(packed).tobytes(),
                check=True,
            )
            meta.write_text(
                json.dumps(entries, ensure_ascii=False, separators=(",", ":")),
                encoding="utf8",
            )
            results.update(entries)
            return
        except Exception as error:
            if retry == 3:
                raise
            raw.unlink(missing_ok=True)
            timing.unlink(missing_ok=True)
            print("retry", signature, retry + 1, type(error).__name__, flush=True)
            await asyncio.sleep(2**retry)


async def main():
    items = list(batches(json.loads(CORPUS.read_text(encoding="utf8"))))
    results = {}
    slots = asyncio.Semaphore(4)
    done = 0
    temp = OUTPUT / ".raw"
    temp.mkdir(exist_ok=True)

    async def work(rows):
        nonlocal done
        async with slots:
            await record(rows, Path(temp), results)
        done += 1
        if done % 10 == 0 or done == len(items):
            print("batches", done, "/", len(items), "clips", len(results), flush=True)

    await asyncio.gather(*(work(rows) for rows in items))
    if set(results) != set(json.loads(CORPUS.read_text(encoding="utf8"))):
        raise ValueError("incomplete voice corpus")
    (OUTPUT / "index.json").write_text(
        json.dumps(results, ensure_ascii=False, separators=(",", ":")), encoding="utf8"
    )
    print("verified", len(results), "indexed phrases", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
