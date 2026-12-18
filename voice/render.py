"""Render the fictional Hindi dialogue offline. See README.md for model setup."""
import argparse
import json
from pathlib import Path
import subprocess

import numpy as np
import onnxruntime as ort

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "public" / "audio"
PATIENT = ("hf_beta", 0.78)
VOICES = {"Savita": PATIENT, "Patient": PATIENT, "Saathi": ("hm_omega", 1.02)}
RATE = 24000


def render(models, names):
    lines = json.loads((HERE / "lines.json").read_text(encoding="utf-8"))
    generic = json.loads((HERE / "generic.json").read_text(encoding="utf-8"))
    lines.update({f"{key}Generic": value for key, value in generic.items()})
    vocab = json.loads((models / "tokenizer.json").read_text())["model"]["vocab"]

    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    net = ort.InferenceSession(str(models / "model.onnx"), options, providers=["CPUExecutionProvider"])
    OUT.mkdir(parents=True, exist_ok=True)

    for name in names or lines:
        line = lines[name]
        voice, speed = VOICES[line["speaker"]]
        styles = np.fromfile(models / f"{voice}.bin", dtype="<f4").reshape(-1, 256)
        # Honor deliberate pauses in the transcript, including after Savita's refusal.
        pieces = []
        for part in line["phonemes"].split("|"):
            ids = [vocab[char] for char in part]
            # Kokoro selects a style vector by phoneme count, excluding boundary tokens.
            wave = net.run(None, {
                "input_ids": np.array([[0, *ids, 0]], dtype=np.int64),
                "style": styles[len(ids)][None],
                "speed": np.array([line.get("speed", speed)], dtype=np.float32),
            })[0].flatten()

            # Keep a short lead and tail for turn-taking, leaving interior pauses intact.
            active = np.flatnonzero(np.abs(wave) > 0.003)
            wave = wave[max(0, active[0] - RATE // 8):active[-1] + RATE // 5]
            # A strongly stressed vowel can exceed full scale before encoding.
            peak = np.max(np.abs(wave))
            if peak > 0.98:
                wave *= 0.90 / peak
            pieces.append(wave)
        wave = np.concatenate(pieces)
        subprocess.run([
            "ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE),
            "-ac", "1", "-i", "pipe:0", "-codec:a", "libmp3lame", "-b:a", "96k",
            str(OUT / f"{name}.mp3"),
        ], input=wave.tobytes(), check=True)
        print(f"{name}: {len(wave) / RATE:.2f} s", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("models", type=Path)
    parser.add_argument("names", nargs="*", help="Optional subset of line IDs")
    args = parser.parse_args()
    render(args.models, args.names)
