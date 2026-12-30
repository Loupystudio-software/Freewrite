# Freewrite Privacy Policy

_Last updated: 8 December 2026_

Freewrite is a free and open-source branching narrative editor and project planning tool made by Loupystudio. This policy explains what information Freewrite handles, where it goes, and what control you have over it. It covers the desktop app (Windows, macOS, Linux), the web version at https://loupystudio-software.github.io/Freewrite/, the source builds, and the collaboration server that ships with Freewrite.

**In short:** Freewrite has no accounts, no analytics, no advertising and no tracking. Loupystudio software does not run any server that receives your projects or personal data. Your work stays on your computer, unless you choose to collaborate, and then it goes only to the collaboration server you pick.

## 1. What stays on your computer

Freewrite stores these on your own device only:

- **Your projects**, saved as files where you choose (`.freewrite.json`, DS4U `.asset`, CSV, ChatMapper XML and other exports).
- **Settings and preferences**, in the app's local storage: theme, sounds, cursor style, collaboration name and color, server addresses, Discord options and similar.
- **Local caches**, in the app's IndexedDB storage: recent files and pins, custom sound packs, wallpaper pictures, which assets folder you chose for a project, and a working copy of the open project.
- **A random user id and host key**, generated on first use. They let a collaboration server recognise you as the host of a room you created. They are not linked to your name, email or any account.
- **Desktop app only:** window position and title bar preference, and, if you use the "desktop picture" backdrop, a read of your current desktop wallpaper, which is never sent anywhere.

Loupystudio software cannot see any of this. You can delete it at any time by clearing the app's data (or your browser's site data for the web version) and deleting your project files.

## 2. Real-time collaboration

Collaboration is optional and starts only when you join or host a room.

- **What is shared:** the project open in the room, your display name, your color, your cursor style and trail, your pointer position, which file you have open, what you have selected or are editing, temporary drawings, your role in the room, and your Freewrite version.
- **Who receives it:** the collaboration server you connect to, and the other people in the same room. If you host from the desktop app, that server runs on your own computer. If you join someone else's room, it runs on theirs or wherever they host it. Loupystudio software runs no collaboration server and receives none of this.
- **Room passwords and roles** are kept in the server's memory while it runs and are not written to disk by Freewrite.
- **Hosting from the desktop app:**
  - To show the address others can reach you at, the app asks `api.ipify.org` for your public IP address, and only while you host. ipify sees your IP address when it answers. See ipify's own policy at https://www.ipify.org.
  - If you turn on automatic port forwarding (UPnP, off by default), the app talks to your router on your local network to open and later close the host port.
  - If you turn on automatic certificates (off by default), the app downloads Caddy from GitHub once, and while you host, Caddy asks [Let's Encrypt](https://letsencrypt.org/privacy/) for a certificate for your public IP address. Let's Encrypt sees that address, connects to it to check it, and lists the certificate in public logs, where your IP address stays visible permanently.
- Whoever runs the server you join, and the people in the room, can see what you share there. Only join rooms run by people you trust.

## 3. Discord Rich Presence (desktop app)

If the Discord app is running on your computer, Freewrite can show what you are doing on your Discord profile. It is on by default and can be turned off in **Settings › Local › Discord**.

- **What Freewrite sends to Discord**, through the Discord app on your computer:
  - the name of the open project (can be hidden in Settings);
  - the kind of file you are on, such as "Writing a screenplay";
  - whether you are writing or reading;
  - when you opened the project;
  - optionally, the name of your current theme.
- **When you are in a collaboration room**, it also sends:
  - the number of people in the room;
  - a random room identifier;
  - a join code containing the room name and the server address others can join at, which is normally the host's public IP address and port.

  Discord shows a Join button only if the host made the room public on Discord and it has no password. Otherwise the join code goes only to people you invite or let in.
- **What Freewrite receives from Discord:**
  - your Discord user id and username, to show "Connected to Discord as …" in Settings;
  - the join code when you click Join or accept an invite;
  - the id, username and display name of a person who asks to join you, so Freewrite can ask whether to invite them.

  Freewrite uses these only on your computer, at that moment. It does not store them or send them anywhere else.
- Freewrite does not read your messages, friends list, servers or any other Discord data, and does not use Discord's OAuth.
- What Discord does with your activity is covered by Discord's Privacy Policy: https://discord.com/privacy.
- **Starting from Join:** so that clicking Join on Discord can start Freewrite, the installed desktop app registers itself with Discord on your computer. On Windows this is a registry entry under your user. On Linux it is a `.desktop` file in `~/.local/share/applications`. On macOS it is a file in `~/Library/Application Support/discord/games`.

## 4. Update checks and downloads

- When Freewrite starts, it checks for new versions by asking the GitHub API (`api.github.com`) for the list of releases of the Freewrite repository. You can pick the channel or turn checks off in **Settings › Local › Updates**.
- If you choose to install an update, the installer is downloaded from GitHub. GitHub sees your IP address as part of these requests. See GitHub's Privacy Statement: https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement.
- The web version is hosted on GitHub Pages, so GitHub also serves the pages you load.
- If you download Freewrite from itch.io, itch.io's own policy applies to that download.

## 5. Embedded media

When a note or document contains a link to an image, video, audio file, YouTube video, Giphy or Tenor GIF, Freewrite shows a preview by loading it from that site. That site then sees your IP address and may set its own cookies. YouTube videos use the privacy-enhanced `youtube-nocookie.com` player. Write a link as `<url>` to show it without a preview.

## 6. What Freewrite does not do

- No accounts, sign-ups or email collection.
- No analytics, telemetry, crash reporting or advertising.
- No selling or sharing of personal data.
- No reading of files you did not open, except the desktop wallpaper backdrop described above.

## 7. Children

Freewrite is a general-purpose writing tool and does not knowingly collect personal data from anyone, children included.

## 8. Your rights

Loupystudio software does not hold personal data about you, so there is nothing for us to access, correct or delete. Your data lives on your device and on the collaboration servers you choose. To remove it, delete it there, or ask the person who runs the server. Data handled by Discord, GitHub, itch.io, ipify or embedded media sites is governed by their own policies, and you can exercise your rights with them directly.

## 9. Changes

If this policy changes, the new version will be published at this address with a new "Last updated" date. The history of every change is visible in the repository.

## 10. Contact

For questions about this policy, contact Loupystudio software through Freewrite's official website: https://loupystudio-software.itch.io/freewrite
