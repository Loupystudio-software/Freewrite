# Freewrite

Free and open-source narrative design application for game developers & writers.
Freewrite aim at providing a platform for our teams to collaborate on dialogue and game design, which will impact the workflow this tool builds on:
Inspired (& integrated) with: Pixel Crusher's Dialogue System for Unity, Articy:Draft, Drafft2, Crowdin, and more.

<img width="5398" height="1089" alt="image" src="https://github.com/user-attachments/assets/55873914-46fd-4dfb-ae57-cad7101aed71" />

## Features 

- Freewrite currently supports the creation & edition of branching dialogues, useful for role playing games, visual novels, adventure games, etc...
- It supports real-time seamless collaboration between users, so two people can design a whole dialogue at the same time.
- It can export to formats natively supported by Pixel Crusher's Dialogue System for Unity, and we are planning to add direct support for Naninovel later on (amongst other things).
- Level planning is supported, similarly to Articy:Draft (basic shapes, NPC/dialogue reference).
- GDD writing tools, with the ability to write linear dialogues & convert them to nodes, generate tables & checklists, document-wide reference system to integrate actors & nodes, etc...
- Playtest mode, to test out the flow & feel of an entire conversation.
- Many more cool features planned, such as timelines, cutscene planning tools, computer-assisted translation, and much more!

## How to use?

To try the tool, simply click [here](https://loupystudio-software.github.io/Freewrite/)!

- Alternatively, if you wanna use it locally (or host a collab server), simply download the [latest version](https://github.com/Loupystudio-software/Freewrite/archive/refs/heads/main.zip), and start the app through start.bat or start.sh.
- To collaborate, open port 1234 on the server's router (user who will host the files) and join through the address provided in the shell.
- As of now, collaboration is not fully supported in the online version, so make sure to download the tool. You may need NPM to run the tool locally.
- If the page fails to load, try reloading it (F5) once.
- A room will keep the changes it has, and overwrite any project you have open when joining it, so save beforehand!
- If you have any other issue, join our Discord to discuss it, or open an issue on the github repo.

## Development

```bash
pnpm install
pnpm dev
```

## Build

```bash
pnpm build
```

## Project

- `apps/web` — Browser application (React + Vite)
- `apps/server` — Collaboration server (Node.js + Hocuspocus, Milestone 4)
- `packages/core` — Core data model, validation, serialization
- `packages/ui` — Shared UI primitives

## Want to help?

You are free to post issues you may find, or ideas you may have in the issue tracker.
You are free to tackle any open issue and provide a PR. If it suits the direction of the tool, we'll be more than happy to integrate the changes in the next build!
