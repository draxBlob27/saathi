# Optional Hindi recording

The scripted call works without a microphone, a speech model or this extra. For a recording demo, use fictional details only. The browser sends up to 25 seconds of audio to the Saathi server. Recognition runs on that server's CPU. The recognizer keeps the model in memory and does not save recordings or send them to a speech provider.

**Review the draft before using it.** Speech recognition can mishear words, names, timing and negation. The draft is separate from the decision to share information. Use the consent controls for that decision.

## Set up once

Run these commands from the repository root on Linux with uv, curl and sha256sum. The model download is about 464 MiB. It is public and needs no API key or account. The files live under the ignored `.models/` directory.

```sh
uv sync --frozen --extra speech
(
set -eu
model=.models/whisper-small
base=https://huggingface.co/Systran/faster-whisper-small/resolve/536b0662742c02347bc0e980a01041f333bce120
mkdir -p "$model"
cd "$model"
for file in model.bin config.json tokenizer.json vocabulary.txt
do
  curl -fLsS --retry 2 "$base/$file" -o "$file"
done
sha256sum -c - <<'HASHES'
3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671  model.bin
b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828  config.json
fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab  tokenizer.json
34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913  vocabulary.txt
HASHES
)
```

Look for four `OK` results before starting the server. Keep the speech extra enabled on subsequent runs. For example, launch the API with `uv run --frozen --extra speech uvicorn server.main:app` or use the virtual environment's `.venv/bin/uvicorn`. A plain `uv sync` can remove optional dependencies. A browser microphone requires localhost or HTTPS and microphone permission.

## Check recognition offline

The following check uses FFmpeg to convert Savita's synthetic report to the same 16 kHz mono signed 16-bit little-endian PCM that the API accepts. It also tries 25 seconds of silence. The expected results are a Hindi transcript mentioning pain and an empty string respectively. Wording and spelling can vary.

```sh
HF_HUB_OFFLINE=1 .venv/bin/python - <<'PY'
import subprocess
from server.transcribe import is_available, transcribe

assert is_available()
pcm = subprocess.check_output([
    "ffmpeg", "-loglevel", "error", "-i", "public/audio/report.mp3",
    "-ar", "16000", "-ac", "1", "-f", "s16le", "-",
])
text = transcribe(pcm)
print(text)
assert "दर्द" in text
assert transcribe(bytes(25 * 16000 * 2)) == ""
PY
```

## Provenance

[SYSTRAN's faster-whisper-small](https://huggingface.co/Systran/faster-whisper-small/tree/536b0662742c02347bc0e980a01041f333bce120) is the MIT-licensed CTranslate2 conversion of [OpenAI Whisper small](https://huggingface.co/openai/whisper-small). The download pins that revision. We checked the model against its published Git LFS SHA-256 and the three supporting files against their Git blob IDs. The block above verifies all four files using SHA-256.

The optional Python extra uses [faster-whisper](https://github.com/SYSTRAN/faster-whisper) and its bundled [Silero VAD](https://github.com/snakers4/silero-vad) speech detector, both MIT-licensed. The first speech request loads Whisper. Later requests reuse the same model in that server process.
