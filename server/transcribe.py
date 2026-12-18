"""Optional local Hindi transcription of a single, short demo recording."""
from functools import cache
from importlib.util import find_spec
from pathlib import Path


_MODEL = Path(__file__).resolve().parents[1] / ".models" / "whisper-small"
# Detect missing and interrupted downloads without hashing 484 MB on each request.
# The download instructions in voice/ASR.md verify the complete SHA-256 checksums.
_FILES = {
    "model.bin": 483546902,
    "config.json": 2370,
    "tokenizer.json": 2203239,
    "vocabulary.txt": 459861,
}


def is_available() -> bool:
    """Check the optional installation without loading weights or fetching files."""
    if find_spec("faster_whisper") is None or find_spec("numpy") is None:
        return False
    try:
        return all((_MODEL / name).stat().st_size == size for name, size in _FILES.items())
    except OSError:
        return False


@cache
def _recognizer():
    from faster_whisper import WhisperModel

    return WhisperModel(
        str(_MODEL), device="cpu", compute_type="int8", cpu_threads=2,
        local_files_only=True,
    )


def transcribe(pcm: bytes) -> str:
    """Decode up to 25 seconds of mono 16 kHz signed 16-bit little-endian PCM."""
    if len(pcm) % 2 or len(pcm) > 25 * 16_000 * 2:
        raise ValueError("Invalid PCM length")
    if not pcm:
        return ""
    if not is_available():
        raise RuntimeError("Local Hindi transcription is unavailable")

    try:
        import numpy as np
        from faster_whisper.vad import get_speech_timestamps

        # Skip silence and brief noise before loading Whisper. Keep the original
        # audio intact for recognition so quiet words at the edges are preserved.
        audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
        if not get_speech_timestamps(audio, min_speech_duration_ms=200):
            return ""

        segments, _ = _recognizer().transcribe(
            audio, language="hi", beam_size=2, temperature=0,
            condition_on_previous_text=False,
        )
        return " ".join(segment.text.strip() for segment in segments).strip()
    except Exception as exc:
        raise RuntimeError("Local Hindi transcription failed") from exc
