# Freewrite Setup

The skinned Windows installer (`freewrite.setup.exe`, issue #156): a logo
splash over the desktop, an intro over the blurred desktop with the app's
cursor skins, then a Winamp-style skin with Freewrite-chan, a soundtrack
player and an audio line. Each run picks one of the app themes at random
(Freewrite, Frutiger Aero, 2010s Gradients, PC-98) and one of the background
pictures (`ui/assets/bg-*.webp`), which the theme recolors. The intro's rotating
stripes (`ui/stripes.js`, WebGL) come in five styles, matched to the themes:
silk rays or glass blades for Freewrite, ribbons for Frutiger Aero, warp lines
for 2010s Gradients, pixel rays for PC-98. The splash plays the Freewrite
jingle and the theme music starts under it, as the stripes appear; button
sounds are CC0 samples in `ui/assets/sfx/` (credits in `ui/assets/CREDITS.md`).

It is a small [Tauri 2](https://tauri.app) app. `ui/` is the page, `src-tauri/`
the native side, which:

- embeds the plain NSIS installer that electron-builder makes
  (`freewrite.update.exe`, from `FREEWRITE_PAYLOAD` at build time) and runs it
  with `/S /currentuser /D=<folder>`, reporting progress from the installed
  size (`FREEWRITE_PAYLOAD_SIZE`);
- captures the screen for the intro blur, removes the shortcuts the user
  unticked, registers .fwdb/.fwdd/.fwtt (and "Open with" for .json/.asset),
  remembers "skip intro" and mute in `%APPDATA%\Freewrite Setup`;
- runs with no window at all for `/S` or `--silent`, and falls back to the
  plain NSIS wizard when WebView2 is missing.

One-click updates never use it: `latest.yml` points to `freewrite.update.exe`,
which the app runs silently.

## Work on it

```sh
pnpm --filter @freewrite/installer preview   # the page in a browser, mock backend
                                             # (#pc98-2 or #default-1-glass forces the look)
pnpm --filter @freewrite/installer dev       # the real window (needs Rust)
pnpm --filter @freewrite/installer build     # demo build without FREEWRITE_PAYLOAD
```

Without `FREEWRITE_PAYLOAD` the exe builds in demo mode: the whole flow runs and
the install is simulated. CI (`.github/workflows/build.yml`) builds the real
one on Windows. Asset credits are in `ui/assets/CREDITS.md`.
