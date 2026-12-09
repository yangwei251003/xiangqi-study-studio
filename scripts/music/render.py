"""Render the original instrumental scores with NumPy, SciPy, SoundFile and FFmpeg.

Run from any directory: python scripts/music/render.py
All oscillators, resonators, percussion and room responses are generated here.
"""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import subprocess
import tempfile

import numpy as np
from scipy import signal
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
SCORES = json.loads(Path(__file__).with_name("scores.json").read_text("utf-8"))
RATE = 32000
TAU = 2 * np.pi
PLUCKS = {
    # pick point, inharmonicity, decay time, upper partial damping, attack
    "qin": (0.29, 0.000043, 1.15, 0.18, 0.004),
    "zheng": (0.16, 0.000033, 1.43, 0.16, 0.004),
    "pipa": (0.22, 0.000074, 0.72, 0.25, 0.003),
    "yangqin": (0.12, 0.00023, 1.02, 0.20, 0.004),
    "harmonic": (0.50, 0.000024, 1.55, 0.18, 0.009),
    "mallet": (0.33, 0.0018, 0.82, 0.44, 0.006),
}


def pitch(score, degree):
    octave, step = divmod(degree, len(score["scale"]))
    return score["root"] + 12 * octave + score["scale"][step]


def tone(voice, midi, gate, rng):
    freq = 440 * 2 ** ((midi - 69 + rng.uniform(-0.025, 0.025)) / 12)
    if voice in PLUCKS:
        pick, stiffness, decay, damping, attack = PLUCKS[voice]
        length = min(4.7, gate + 2.5 * decay)
        t = np.arange(int(RATE * length), dtype=np.float32) / RATE
        # A lightly bent string settles into pitch and its upper modes die first.
        phase = TAU * freq * (t - 0.00065 * (1 - np.exp(-18 * t)))
        y = np.zeros_like(t)
        for n in range(1, min(17, int(12800 / freq))):
            gain = (np.sin(np.pi * n * pick) / (n**1.13)) * np.exp(
                -t * (1 + damping * n) / decay
            )
            y += gain * np.sin(phase * n * np.sqrt(1 + stiffness * n * n))
        if voice in ("yangqin", "zheng"):
            y += 0.22 * np.sin(phase * 1.003) * np.exp(-t / decay)
            y += 0.11 * np.sin(phase * 2.006) * np.exp(-2 * t / decay)
        y *= (1 - np.exp(-t / attack)) * np.exp(
            -np.maximum(t - gate, 0) / (0.34 if voice == "pipa" else 0.60)
        )
    else:
        breath = voice in ("xiao", "dizi")
        attack = 0.068 if breath else 0.11
        release = 0.16 if breath else 0.24
        t = np.arange(max(2, int(RATE * (gate + release * 4))), dtype=np.float32) / RATE
        speed = rng.uniform(4.7, 5.7)
        bend = 0.0012 * np.exp(-t * 11) + 0.0010 * np.sin(TAU * speed * t) * (
            1 - np.exp(-t * 4)
        )
        phase = TAU * freq * (t + bend / (TAU * speed))
        if breath:
            y = (
                np.sin(phase)
                + 0.23 * np.sin(2 * phase)
                + (0.10 if voice == "xiao" else 0.24) * np.sin(3 * phase)
            )
            air = signal.sosfilt(
                signal.butter(2, [900, 4200], fs=RATE, btype="bandpass", output="sos"),
                rng.normal(0, 1, len(t)).astype(np.float32),
            )
            y += air * (0.028 + 0.075 * np.exp(-t * 8))
        else:
            y = np.zeros_like(t)
            for n in range(1, min(15, int(12100 / freq))):
                partial = 1 / n ** (1.43 if voice == "cello" else 1.25)
                y += partial * (
                    0.7 * np.sin(n * phase) + 0.3 * np.sin(n * phase * 1.0018 + 0.5)
                )
        y *= (1 - np.exp(-t / attack)) * np.exp(-np.maximum(t - gate, 0) / release)
        y *= 0.94 + 0.055 * np.sin(TAU * 1.15 * t) + 0.035 * np.sin(TAU * speed * t)
    y[-min(192, len(y)) :] *= np.linspace(1, 0, min(192, len(y)))
    return np.asarray(y, dtype=np.float32)


def drum(kind, rng):
    t = (
        np.arange(int(RATE * (0.85 if kind == "low" else 0.36)), dtype=np.float32)
        / RATE
    )
    if kind == "low":
        y = np.sin(TAU * (59 * t + 2.8 * (1 - np.exp(-16 * t)))) * np.exp(-6.8 * t)
        y += 0.25 * np.sin(TAU * 104 * t) * np.exp(-10 * t)
    elif kind == "rim":
        y = (np.sin(TAU * 425 * t) + 0.44 * np.sin(TAU * 677 * t)) * np.exp(-34 * t)
    else:
        noise = rng.normal(size=len(t))
        y = signal.sosfilt(
            signal.butter(2, [850, 6700], fs=RATE, btype="bandpass", output="sos"),
            noise,
        )
        y *= 0.55 * np.exp(-20 * t)
    return (y * (1 - np.exp(-440 * t))).astype(np.float32)


def add(mix, sec, wave, level, pan):
    start = max(0, round(sec * RATE))
    take = min(len(wave), len(mix) - start)
    if take <= 0:
        return
    angle = (pan + 1) * np.pi / 4
    mix[start : start + take, 0] += wave[:take] * (level * np.cos(angle))
    mix[start : start + take, 1] += wave[:take] * (level * np.sin(angle))


def arrange(score, rng):
    tense = score["mood"] == "tense"
    a = [0, 1, 2, 3, 0, 1, 8, 3]
    b = [4, 5, 6, 7, 8, 5, 9, 7]
    sections = [("intro", [0, 3]), ("verse", a), ("answer", b)]
    if tense:
        sections.append(("break", [1, 9, 2, 3, 4, 5, 8, 7]))
    sections.extend(
        [("rise", [8, 9, 4, 2, 6, 8, 5, 7]), ("return", a), ("ending", [9, 3])]
    )
    count = sum(len(seq) for _, seq in sections)
    bar = score["meter"] * 60 / score["bpm"]
    mix = np.zeros((int((count * bar + 3.5) * RATE), 2), dtype=np.float32)
    barno = 0

    def play(voice, note, start, gate, level, pan):
        jitter = rng.normal(0, 0.005 if tense else 0.011)
        add(
            mix,
            0.04 + start + jitter,
            tone(voice, note, gate, rng),
            level * rng.uniform(0.92, 1.06),
            pan,
        )

    for section, sequence in sections:
        for j, phrase in enumerate(sequence):
            at = barno * bar
            last = barno == count - 1
            bass = (
                pitch(score, score["bass"][j % 8]) - 12
                if not last
                else score["root"] - 12
            )
            strength = {
                "intro": 0.63,
                "verse": 0.83,
                "answer": 0.91,
                "break": 0.73,
                "rise": 1.0,
                "return": 0.91,
                "ending": 0.65,
            }[section]
            pluck = score["pluck"]
            play(
                "cello" if tense else "qin",
                bass - 12 if bass > 46 else bass,
                at,
                bar * (0.70 if tense else 0.60),
                0.24 * strength,
                -0.16,
            )
            if last:
                for step, shift in enumerate((0, 7, 12)):
                    play(
                        pluck,
                        bass + shift,
                        at + step * 0.09,
                        bar * 0.80,
                        0.22,
                        -0.30 + step * 0.22,
                    )
                play(score["lead"], score["root"], at + 0.18, bar * 0.80, 0.46, 0.06)
                barno += 1
                continue
            for i, frac in enumerate(score["arp"]):
                if section in ("intro", "break", "ending") and i % 2:
                    continue
                offsets = (0, 7, 12, 7, 15, 7) if tense else (0, 7, 12, 19, 7, 12)
                note = (
                    bass
                    + offsets[(i + (j % 2 if section == "rise" else 0)) % len(offsets)]
                )
                play(
                    pluck,
                    note,
                    at + frac * bar,
                    bar * (0.32 if not tense else 0.14),
                    (0.21 if i % 2 == 0 else 0.14) * strength,
                    -0.37 + 0.12 * (i % 3),
                )
            # Phrase weights express rubato proportions within one composed bar.
            tokens = [token.split(":") for token in score["phrases"][phrase].split()]
            total = sum(float(t[1]) if len(t) == 2 else 1 for t in tokens)
            elapsed = 0
            for n, token in enumerate(tokens):
                length = (float(token[1]) if len(token) == 2 else 1) * bar / total
                if token[0] != "r" and (section != "intro" or j > 0 or n == 0):
                    degree = int(token[0])
                    lead = score["lead"]
                    if section == "answer" and j % 4 in (0, 1):
                        lead = score["counter"]
                    note = pitch(score, degree)
                    play(
                        lead,
                        note,
                        at + elapsed,
                        length * (0.91 if not tense else 0.85),
                        (0.48 if n == 0 else 0.42) * strength,
                        0.10,
                    )
                    if section == "rise" and n == 0 and j % 2 == 0:
                        play(
                            score["counter"],
                            note - 12,
                            at + elapsed + 0.03,
                            length * 0.86,
                            0.18,
                            0.40,
                        )
                    if (
                        tense
                        and score["lead"] in ("pipa", "yangqin")
                        and section == "rise"
                        and length > bar * 0.32
                    ):
                        for off in np.arange(0.12, length * 0.83, 0.13):
                            play(lead, note, at + elapsed + off, 0.13, 0.12, 0.16)
                elapsed += length
            if section in ("answer", "rise", "return") and j % 2 == 1:
                for frac, degree in ((0.58, 2), (0.79, 1 if j % 4 == 1 else -1)):
                    voice = score["counter"]
                    play(
                        voice,
                        pitch(score, degree) + (0 if tense else 12),
                        at + frac * bar,
                        bar * 0.16,
                        0.13 * strength,
                        0.43,
                    )
            if tense:
                patterns = {
                    4: [0, 0.375, 0.75],
                    5: [0, 0.4, 0.80],
                    3: [0, 2 / 3],
                    3.5: [0, 3 / 7, 5 / 7],
                }
                for k, frac in enumerate(patterns[score["meter"]]):
                    if section in ("break", "intro", "ending") and k:
                        continue
                    add(
                        mix,
                        at + frac * bar,
                        drum("low" if k == 0 or j % 2 else "rim", rng),
                        (0.33 if k == 0 else 0.18) * strength,
                        -0.04,
                    )
                if section in ("rise", "return") and j % 2:
                    for frac in (0.52, 0.77, 0.88):
                        add(
                            mix,
                            at + frac * bar,
                            drum("brush", rng),
                            0.12 * strength,
                            0.38,
                        )
            barno += 1
    # Different early reflections on each side resolve into a short diffuse tail.
    dry = mix.mean(axis=1)
    for side in range(2):
        t = np.arange(int(RATE * 1.7)) / RATE
        impulse = signal.sosfilt(
            signal.butter(1, 4200, fs=RATE, output="sos"), rng.normal(size=len(t))
        )
        impulse *= np.exp(-t / (0.16 if tense else 0.23))
        impulse[: int(RATE * 0.029)] = 0
        impulse *= 0.18 / np.sqrt(np.sum(impulse * impulse))
        for delay, gain in (
            (0.037 + 0.009 * side, 0.14),
            (0.073 - 0.012 * side, 0.09),
            (0.112 + 0.007 * side, 0.06),
        ):
            impulse[int(RATE * delay)] += gain
        mix[:, side] += signal.oaconvolve(dry, impulse.astype(np.float32))[: len(dry)]
    mix[-RATE:] *= np.linspace(1, 0, RATE)[:, None]
    mix *= 0.84 / max(0.01, np.max(np.abs(mix)))
    return mix


def render(item):
    index, score = item
    rng = np.random.default_rng(18477 + index)
    output = ROOT / "public" / "music"
    output.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        wav = Path(folder) / "mix.wav"
        mix = arrange(score, rng)
        duration = round(len(mix) / RATE)
        sf.write(wav, mix, RATE, subtype="PCM_24")
        target = -21.5 if score["mood"] == "calm" else -20.5
        subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-i",
                str(wav),
                "-af",
                f"loudnorm=I={target}:TP=-2.5:LRA=10",
                "-ar",
                "44100",
                "-c:a",
                "libmp3lame",
                "-q:a",
                "4",
                "-metadata",
                "title=" + score["title"],
                "-metadata",
                "artist=弈研棋室",
                str(output / (score["id"] + ".mp3")),
            ],
            check=True,
        )
    print(score["id"], duration, flush=True)
    return {
        **{key: score[key] for key in ("id", "title", "mood", "ensemble")},
        "seconds": duration,
    }


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=2) as workers:
        catalog = list(workers.map(render, enumerate(SCORES)))
    (ROOT / "src" / "music-tracks.json").write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
