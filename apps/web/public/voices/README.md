# Typing voice banks

Sample banks for the animalese-style typing voice (Settings > Local > Sound >
Typing > Voice), loaded only when one is picked.

| File | What it is |
| --- | --- |
| `nova.ogg`, `nova.json` | Higher voice: 30 Japanese kana units (sprite + offsets) |
| `onyx.ogg`, `onyx.json` | Lower voice, same units |

## Origin and license

Cut from the `ja-nova` and `ja-onyx` voice banks of
[moeru-ai/animalese-js](https://github.com/moeru-ai/animalese-js)
(commit 3ccf98d), MIT License, Copyright (c) 2026-PRESENT Neko Ayaka. See
`LICENSE-animalese-js.txt`.

These voices are **AI-generated**: the upstream project made them with OpenAI's
`gpt-4o-mini-tts` text-to-speech (voices "nova" and "onyx"), then trimmed and
pitch-flattened them. They are not recordings of a person and contain no audio
from any game. The upstream repository states no separate license for its audio
beyond its MIT license.

Rebuild with `scripts/build-voice-banks.py` (needs ffmpeg with libopus).
