# Welcome page art

Drop PNG files here; the welcome page (shown when no project is open) picks
them up without code changes. Missing files fall back to placeholders.

| File | Used for |
| --- | --- |
| `logo.png` | Logo mark near the center: neutral white, used by the default theme and any theme without its own |
| `logo-<theme>.png` | Logo for one theme only (optional) |
| `studio-logo.png` | Loupystudio software logo, shown after "by" under the Freewrite name (the studio name in text when missing) |
| `mascot.png` | Mascot, every theme (styled per theme in index.css) |
| `mascot-<theme>.png` | Mascot for one theme only (optional) |

Theme ids: `default`, `daylight`, `frutiger`, `gradients`, `minimalist`,
`focused`, `pc98`. Keep a transparent background; the mascot is shown about
176 px tall, so 352 px or more looks sharp on high-DPI screens.
