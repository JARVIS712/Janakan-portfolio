#!/usr/bin/env python3
"""Turns a long ambient track into the background hum on the home page: a seamless loop of about a minute.

    python3 scripts/hum-loop.py <track> [start-seconds]

Needs ffmpeg and numpy. From the start point (60 s in by default) it looks for a loop 50 to 64 seconds
long whose end lines up, in phase, with its start, crossfades the seam, and writes:

    src/assets/hum/hum.m4a   the loop, then its first second again, as 48 kbps AAC
    src/assets/hum/hum.json  where the loop runs inside that file

The browser plays the file from 0.5 s and loops from `loop` + 0.5 s back to 0.5 s, so neither end of the
file is ever heard. That keeps the seam clean whatever silence the decoder adds at the start or end.
"""
import json
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 44100
FADE = 3.0
OUT = Path(__file__).resolve().parent.parent / 'src' / 'assets' / 'hum'

if len(sys.argv) < 2:
    sys.exit(__doc__)
track = sys.argv[1]
start = float(sys.argv[2]) if len(sys.argv) > 2 else 60.0

raw = subprocess.run(
    ['ffmpeg', '-v', 'error', '-ss', str(start), '-t', '72', '-i', track, '-map_metadata', '-1',
     '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'],
    capture_output=True, check=True,
).stdout
x = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)

# Correlate the first FADE seconds with every candidate end, both channels together.
X = int(FADE * SR)
head = x[:X]
lo, hi = int(50 * SR), int(64 * SR)
if len(x) < hi + X:
    sys.exit('The track is too short after the start point: it needs about 70 seconds.')
region = x[lo:hi + X]
n = 1 << int(np.ceil(np.log2(len(region) + X)))
score = np.zeros(hi - lo + 1)
energy = np.zeros(hi - lo + 1)
for c in range(2):
    full = np.fft.irfft(np.fft.rfft(region[:, c], n) * np.fft.rfft(head[::-1, c], n), n)
    score += full[X - 1:X - 1 + hi - lo + 1]
    sums = np.concatenate([[0], np.cumsum(region[:, c] ** 2)])
    energy += sums[X:X + hi - lo + 1] - sums[:hi - lo + 1]
rho = score / (np.sqrt((head ** 2).sum()) * np.sqrt(energy) + 1e-12)
best = int(np.argmax(rho))
L = lo + best
r = float(rho[best])

# Crossfade the start of the loop with what follows its end. The fade keeps the level even for two
# signals that match this well (a^2 + b^2 + 2*r*a*b = 1).
t = np.arange(X) / X
a = np.sin(np.pi * t / 2) ** 2
b = -r * a + np.sqrt(np.maximum(r * r * a * a - a * a + 1, 0))
loop = x[:L].copy()
loop[:X] = a[:, None] * x[:X] + b[:, None] * x[L:L + X]

out = np.concatenate([loop, loop[:SR]]) * 10 ** (-3 / 20)  # 3 dB of headroom for the encoder
peak = np.abs(out).max()
if peak > 0.98:
    out *= 0.98 / peak
pcm = (np.clip(out, -1, 1) * 32767).round().astype('<i2')

OUT.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    wav_path = Path(tmp) / 'loop.wav'
    with wave.open(str(wav_path), 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-i', str(wav_path), '-map_metadata', '-1', '-c:a', 'aac',
         '-b:a', '48k', '-ar', '22050', '-movflags', '+faststart', '-fflags', '+bitexact',
         '-flags:a', '+bitexact', str(OUT / 'hum.m4a')],
        check=True,
    )
(OUT / 'hum.json').write_text(json.dumps({'loop': round(L / SR, 6), 'from': 0.5}, indent=2) + '\n')
print(f'loop of {L / SR:.3f} s (match {r:.2f}) from {start:g} s, written to {OUT}')
