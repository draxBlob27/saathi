# Hindi demo audio

The MP3s in [public/audio](../public/audio) are synthetic dialogue for a fictional call. They play locally without a speech service or microphone. [lines.json](lines.json) records the Hindi transcript and pronunciation of each turn. The key of each entry is its audio filename without the extension.

- Savita uses the Hindi voice `hf_beta`, slowed for a measured delivery.
- Saathi uses the Hindi voice `hm_omega`.

## Credits

The voices come from [Kokoro-82M by hexgrad](https://huggingface.co/hexgrad/Kokoro-82M), using the [ONNX Community conversion](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/tree/1939ad2a8e416c0acfeecc08a694d14ef25f2231) under [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). Only generated audio accompanies the demo. Model weights and voice vectors stay outside this repository.

[eSpeak NG](https://github.com/espeak-ng/espeak-ng) and [Phonemizer](https://github.com/bootphon/phonemizer) (GPL-3.0) produced the phoneme strings locally. [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT) and [NumPy](https://numpy.org/) (BSD) render the speech. [FFmpeg](https://ffmpeg.org/legal.html) with libmp3lame encodes the output at 24 kHz mono, 96 kbps. These build tools are installed separately.

## Optional regeneration

From the repository root, with Python 3.12, curl and FFmpeg installed, download the public model once into a temporary directory. No signup or key is needed.

```sh
assets=$(mktemp -d)
python3 -m venv "$assets/venv"
"$assets/venv/bin/python" -m pip install numpy==2.5.5 onnxruntime==1.32.0
base=https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231
for file in onnx/model.onnx voices/hf_beta.bin voices/hm_omega.bin tokenizer.json
do
  curl -fLsS "$base/$file" -o "$assets/${file##*/}"
done
```

Render offline with the command below. This replaces the MP3s. Append one or more line IDs such as `intro report` to limit the render.

```sh
"$assets/venv/bin/python" voice/render.py "$assets"
```

When revising dialogue, update both the Hindi text and its phonemes. The renderer reads the phonemes directly. For the original script, we changed the Hindi full stop `।` to `.` and used Phonemizer's eSpeak backend with language `hi`, punctuation preserved and stress enabled. We adjusted the pronunciation of महसूस, नहीं and इंतज़ार by hand. A vertical bar in the phonemes indicates a short pause. An optional speed setting overrides the speaker’s usual pace for that turn.
