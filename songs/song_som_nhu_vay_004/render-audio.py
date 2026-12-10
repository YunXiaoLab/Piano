"""Optional asset builder: Python + NumPy + ffmpeg. No runtime dependency.

Run after build.cjs, then run build.cjs again to refresh MP3 hashes.
Audio comes entirely from score.js and the app's existing piano sample bank.
"""
import json
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
RATE = 24000
BPM = 80
score = json.loads((HERE / "score.js").read_text(encoding="utf-8").split(".score = ", 1)[1].strip().removesuffix(";"))
length = int(np.ceil((score["durationBeats"] * 60 / BPM + 0.5) * RATE))
channels = {hand: np.zeros(length, dtype=np.float32) for hand in ("right", "left")}
cache = {}


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *map(str, args)], check=True)


with tempfile.TemporaryDirectory(prefix="piano-som-nhu-vay-") as temporary:
    temporary = Path(temporary)
    bank_file = temporary / "bank.wav"
    ffmpeg("-i", ROOT / "assets/piano/bank.mp3", "-ac", 1, "-ar", RATE, bank_file)
    with wave.open(str(bank_file), "rb") as stream:
        bank = np.frombuffer(stream.readframes(stream.getnframes()), dtype="<i2").astype(np.float32) / 32768

    def sample(midi):
        if midi not in cache:
            base = midi if 60 <= midi <= 89 else 60 + midi % 12
            start = round((base - 60) * 2.4 * RATE)
            original = bank[start:start + round(1.9 * RATE)]
            positions = np.arange(0, len(original) - 1, 2 ** ((midi - base) / 12))
            cache[midi] = np.interp(positions, np.arange(len(original)), original).astype(np.float32)
        return cache[midi]

    for event in score["events"]:
        start = round(event["startBeat"] * 60 / BPM * RATE)
        held = round(event["durationBeats"] * 60 / BPM * RATE)
        for midi in event["midi"]:
            original = sample(midi)
            count = min(len(original), held + round(0.18 * RATE), length - start)
            voice = original[:count].copy()
            attack = min(round(0.003 * RATE), count)
            voice[:attack] *= np.linspace(0, 1, attack)
            if count > held:
                voice[held:] *= np.linspace(1, 0, count - held) ** 2
            voice *= 0.78 if event["hand"] == "left" else 1
            channels[event["hand"]][start:start + count] += voice

    channels["both"] = channels["right"] + channels["left"]
    peak = max(float(np.max(np.abs(channel))) for channel in channels.values())
    gain = 0.9 / max(peak, 0.001)
    (HERE / "audio").mkdir(exist_ok=True)
    for hand, channel in channels.items():
        wav_file = temporary / f"{hand}.wav"
        with wave.open(str(wav_file), "wb") as stream:
            stream.setnchannels(1)
            stream.setsampwidth(2)
            stream.setframerate(RATE)
            stream.writeframes(np.round(np.clip(channel * gain, -1, 1) * 32767).astype("<i2").tobytes())
        ffmpeg("-i", wav_file, "-codec:a", "libmp3lame", "-b:a", "96k", "-id3v2_version", 3, HERE / "audio" / f"{hand}.mp3")
        print(f"Rendered {hand}: {score['durationBeats'] * 60 / BPM:.3f} seconds + release", flush=True)
