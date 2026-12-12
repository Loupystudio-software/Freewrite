# Typing voice banks

Sample banks for the animalese-style typing voice (Settings > Local > Sound >
Typing > Voice), loaded only when one is picked.

| File | What it is |
| --- | --- |
| `nova.ogg`, `nova.json` | Higher voice: 30 Japanese kana units (sprite + offsets) |
| `onyx.ogg`, `onyx.json` | Lower voice, same units |
| `classic.ogg`, `classic.json` | "Classic": one recorded letter (A to Z) every 0.15 s |

## Origin and license

### Classic

`classic.ogg` is `animalese.wav` from the original
[Acedio/animalese.js](https://github.com/Acedio/animalese.js) by Josh Simmons,
licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
(see that repository's LICENSE.md). Change: re-encoded from 8-bit WAV to Ogg Opus.
Credit: "animalese.wav" by Josh Simmons (Acedio), CC BY 4.0.

### Nova and Onyx

Cut from the `ja-nova` and `ja-onyx` voice banks of
[moeru-ai/animalese-js](https://github.com/moeru-ai/animalese-js)
(commit 3ccf98d), MIT License, Copyright (c) 2026-PRESENT Neko Ayaka. See
`LICENSE-animalese-js.txt`.

These voices are **AI-generated**: the upstream project made them with OpenAI's
`gpt-4o-mini-tts` text-to-speech (voices "nova" and "onyx"), then trimmed and
pitch-flattened them. They are not recordings of a person and contain no audio
from any game. The upstream repository states no separate license for its audio
beyond its MIT license.

Rebuild Nova and Onyx with `scripts/build-voice-banks.py` (needs ffmpeg with libopus).
Classic: `ffmpeg -i animalese.wav -ar 48000 -c:a libopus -b:a 40k classic.ogg`.
