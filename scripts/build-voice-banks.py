"""Builds the typing voice banks in apps/web/public/voices from moeru-ai/animalese-js.

Usage: clone https://github.com/moeru-ai/animalese-js (MIT), then
  python3 scripts/build-voice-banks.py <animalese-js>/apps/playground/public/banks <out dir>
Keeps only the Japanese kana units the typing voice uses, packs them into one
Ogg Opus sprite per voice (needs ffmpeg with libopus) and writes a small JSON index.
"""
import json, os, wave, struct, subprocess, sys
UNITS = "a i u e o ba chi da fu ga ha ja ke ra ma na pa ku ri sa ta bu wa ze ya zu pi n ho".split()
src = sys.argv[1]
dst = sys.argv[2] if len(sys.argv) > 2 else '.'
for voice in ['nova', 'onyx']:
    m = json.load(open(f'{src}/ja-{voice}/manifest.json'))
    w = wave.open(f'{src}/ja-{voice}/sprite.wav'); sr = w.getframerate()
    data = struct.unpack('<%dh' % w.getnframes(), w.readframes(w.getnframes()))
    out = []; units = {}; gap = int(sr * 0.05)
    for u in UNITS:
        e = m['units']['ja/' + u]
        seg = data[e['offset']:e['offset'] + e['length']]
        units[u] = [round(len(out) / sr, 5), round(len(seg) / sr, 5)]
        out += seg; out += [0] * gap
    ow = wave.open(os.path.join(dst, f'{voice}.wav'), 'wb'); ow.setnchannels(1); ow.setsampwidth(2); ow.setframerate(sr)
    ow.writeframes(struct.pack('<%dh' % len(out), *out)); ow.close()
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', os.path.join(dst, f'{voice}.wav'), '-c:a', 'libopus', '-b:a', '40k', os.path.join(dst, f'{voice}.ogg')], check=True)
    json.dump({'format': 'freewrite-voice@1', 'id': voice, 'referenceHz': m['referenceHz'], 'source': m['source'],
               'origin': 'moeru-ai/animalese-js banks ja-' + voice + ' (MIT)', 'units': units}, open(os.path.join(dst, f'{voice}.json'), 'w'), indent=1)
    os.remove(os.path.join(dst, f'{voice}.wav'))
    print(voice, len(out) / sr, m['referenceHz'])
