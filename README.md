# Freewrite

<p align="left">
  <a href="LICENSE"><img alt="License: GPL-3.0-or-later" src="https://img.shields.io/badge/license-GPL--3.0--or--later-blue?style=flat-square"></a>
  <a href="https://github.com/Loupystudio-software/Freewrite/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Loupystudio-software/Freewrite?style=flat-square&label=release"></a>
  <a href="https://loupystudio-software.itch.io/freewrite"><img alt="itch.io" src="https://img.shields.io/badge/itch.io-Freewrite-FA5C5C?style=flat-square&logo=itchdotio&logoColor=white"></a>
  <a href="https://loupystudio-software.github.io/Freewrite/"><img alt="Try it online" src="https://img.shields.io/badge/try%20it-online-2ea44f?style=flat-square"></a>
</p>
<p align="left">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white">
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white">
  <img alt="React Flow" src="https://img.shields.io/badge/React_Flow-FF0072?style=flat-square&logo=reactflow&logoColor=white">
  <img alt="Electron" src="https://img.shields.io/badge/Electron-47848F?style=flat-square&logo=electron&logoColor=white">
  <img alt="Yjs" src="https://img.shields.io/badge/Yjs-CRDT-F5B700?style=flat-square">
  <img alt="Hocuspocus" src="https://img.shields.io/badge/Hocuspocus-sync-6B4FBB?style=flat-square">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-20+-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Lua" src="https://img.shields.io/badge/Lua-fengari-2C2D72?style=flat-square&logo=lua&logoColor=white">
  <img alt="pnpm" src="https://img.shields.io/badge/pnpm-F69220?style=flat-square&logo=pnpm&logoColor=white">
</p>

Free and open-source narrative design application for game developers & writers.
Freewrite aim at providing a platform for our teams to collaborate on dialogue and game design, which will impact the workflow this tool builds on:
Inspired (& integrated) with: Pixel Crusher's Dialogue System for Unity, Articy:Draft, Drafft2, Crowdin, and more.

| Dialogue Editor | Real-Time Collaboration | Unity integration | Project Planning | Free, Open & Polished |
| :---: | :---: | :---: | :---: | :---: |
| <img src="https://github.com/user-attachments/assets/7f98c193-c2a2-4e12-abc1-6bf6219bdebe" alt="1-dialogue-editor" width="140" /> | <img src="https://github.com/user-attachments/assets/d9801504-0112-4717-8a8c-d38aeb8a8036" alt="2-real-time-collaboration" width="140" /> | <img src="https://github.com/user-attachments/assets/d9550a3d-65cc-4ee8-99a3-28b6a31d5cc3" alt="3-unity-ds4u" width="140" /> | <img src="https://github.com/user-attachments/assets/d9a3dc97-e09b-48c2-ae91-eb132a30a2af" alt="4-project-planning" width="140" /> | <img src="https://github.com/user-attachments/assets/d5eca9fa-518a-4747-9b45-0fe4b129c01c" alt="5-free-open-polished" width="140" /> |

## Features 

- Freewrite currently supports the creation & edition of branching dialogues, useful for role playing games, visual novels, adventure games, etc...
- It supports real-time seamless collaboration between users, so two people can design a whole dialogue at the same time.
- It can export to formats natively supported by Pixel Crusher's Dialogue System for Unity, and we are planning to add direct support for Naninovel later on (amongst other things).
- Level planning is supported, similarly to Articy:Draft (basic shapes, NPC/dialogue reference).
- GDD writing tools, with the ability to write linear dialogues & convert them to nodes, generate tables & checklists, document-wide reference system to integrate actors & nodes, etc...
- Project-wide search (Ctrl+F): dialogues, Lua, sequences, documents, maps, actors, variables..., with filters and a `*` wildcard.
- Ctrl+D duplicates what is selected (nodes, quests, actors, document sections, map shapes, moodboard items) or the open file.
- Playtest mode, to test out the flow & feel of an entire conversation.
- Many more cool features planned, such as timelines, cutscene planning tools, computer-assisted translation, and much more!

## How to use?

To try the tool, simply click [here](https://loupystudio-software.github.io/Freewrite/)!

- Alternatively, if you wanna use it locally (or host a collab server), simply download `freewrite.tar.gz` from the [latest release](https://github.com/Loupystudio-software/Freewrite/releases/latest) (or the [current source](https://github.com/Loupystudio-software/Freewrite/archive/refs/heads/main.zip)), unpack it and start the app through start.bat or start.sh. You need [Node.js](https://nodejs.org/) 20 or later; the first start installs the rest.
- To collaborate, open port 1234 on the server's router (user who will host the files) and join through the address provided in the shell.
- The desktop app can open the port for you (Settings > Server > Automatic port forwarding, UPnP), and can host over an encrypted `wss://` connection, with a certificate it gets for you: see [Secure hosting](docs/secure-hosting.md).
- As of now, collaboration is not fully supported in the online version, so make sure to download the tool. You may need NPM to run the tool locally.
- If the page fails to load, try reloading it (F5) once.
- A room will keep the changes it has, and overwrite any project you have open when joining it, so save beforehand!
- If you have any other issue, join our Discord to discuss it, or open an issue on the github repo.

- Desktop apps are on the [Releases](https://github.com/Loupystudio-software/Freewrite/releases) page: `freewrite.setup.exe` or `freewrite.portable.exe` for Windows, `freewrite.dmg` for macOS and `freewrite.AppImage` for Linux. A nightly build comes out every morning at 9:00 (Paris time).
- Freewrite builds are not code signed, so Windows SmartScreen and macOS Gatekeeper ask you to confirm the first start: see the notes on each release.

## Clean-Room

This software is a clean-room implementation of features you may recognize from other similar tools. We use no code from any other such software, and the only one we will ever mention is the DS4U, which we only base our implementation through file data structure analysis, not code. We are not affiliated with Pixel Crushers or their assets in any way, shape or form (although we do love their tools, which you should definitely check out <3). Elements we based ourselves on include research papers, documentations, open file formats (JSON data structure, etc) and such. Design & structure is original & built around our team's own workflow when making games, but we hope it'll fit others as well (if not, there are a lot of other really good alternatives out there for you to try).

## Versions

Freewrite versions read `Major.Minor.Week`, plus `nN` for nightly builds: `0.1.49n2` is the second nightly build of week 49 for version 0.1. A beta is released every week at midnight at the end of Sunday (Paris time) and named after the week that ends, such as `0.1.50`; a fix released later in the same week adds `f` and the fix number (`0.1.49f2` is the second fix of 0.1.49; releases before this scheme used letters, like `0.1.49b`). Settings > Local > Updates picks which releases the app looks for on startup: stable, beta or nightly. It tells you about a new version and links to its GitHub release. The Windows app installed with `freewrite.setup.exe` and the Linux `freewrite.AppImage` can also install it in one click (Install, then Restart now, or it installs when you quit); macOS and the portable exe link to the download instead, since unsigned macOS apps can't replace themselves. Nightlies run every morning at 09:00 Paris time. Major and minor are set in `version.json`; the week is the ISO week of the build. Version 0.2 starts with week 1 of 2027 (Monday 4 January), as `0.2.1`: weeks restart at 1 every year, so the minor goes up at each new year to keep newer versions higher. Everyone in a collaboration room should run the same version: the app warns when you join a server that runs another one.

## Development

```bash
pnpm install
pnpm dev
```

## Build

```bash
pnpm build
```

Desktop builds: `pnpm build && pnpm --filter @freewrite/desktop pack:win` (or `pack:linux`, `pack:mac`). Releases are built by `.github/workflows/build.yml` and published by `nightly.yml` (pre-releases) and `beta.yml` (weekly releases), which you can also run by hand from the Actions tab. Both also push the files to itch.io (`itch.yml`, separate channels for stable, beta and nightly) once the `BUTLER_API_KEY` secret and `ITCH_GAME` variable are set.

## Project

- `apps/web` — Browser application (React + Vite)
- `apps/server` — Collaboration server (Node.js + Hocuspocus, Milestone 4)
- `packages/core` — Core data model, validation, serialization
- `packages/ui` — Shared UI primitives

## Want to help?

You are free to post issues you may find, or ideas you may have in the issue tracker.
You are free to tackle any open issue and provide a PR. If it suits the direction of the tool, we'll be more than happy to integrate the changes in the next build! Make sure to only include code you are allowed to use in your push requests, thank you.

Before your first PR, read [CONTRIBUTING.md](CONTRIBUTING.md): each commit needs a DCO sign-off (`git commit -s`), and you sign the [Contributor License Agreement](CLA.md) once, by commenting on your PR.

## License

Freewrite is free software: you can redistribute it and/or modify it under the terms of the [GNU General Public License](LICENSE) as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version (SPDX: `GPL-3.0-or-later`).

Freewrite is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the [LICENSE](LICENSE) file for details.

Copyright (C) 2026 Loupystudio software and the Freewrite contributors.

See also the [Privacy Policy](docs/privacy-policy.md) and [Terms of Service](docs/terms-of-service.md).
