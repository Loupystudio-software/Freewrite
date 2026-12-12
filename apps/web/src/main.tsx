import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import { initMotionPreference } from "./features/motion/motion";
import { initGridParallax } from "./features/parallax/parallax";
import { initTypingVoice } from "./features/audio/typingVoice";
import { initUiTheme } from "./features/theme/themes";
import { initBackdrop } from "./features/backdrop/backdrop";
import { initWindowChrome } from "./features/window/windowChrome";
import { initPresence } from "./features/presence/presence";
import { initActivity } from "./features/presence/activity";
import { initUpdateCheck } from "./features/version/updates";
import { initRecentFiles } from "./features/welcome/recentFiles";
import { initCollaboratorTime } from "./features/welcome/collaboratorTime";
import { initDiscordPresence } from "./features/discord/discordPresence";
import { useSettingsStore } from "./stores/settingsStore";
import { initClickSounds, initMotionSounds, initSoundPacks, initTypingSounds } from "./features/audio/uiSounds";

initUiTheme();
initBackdrop();
initWindowChrome();
initPresence();
initActivity();
initMotionPreference();
initGridParallax();
initClickSounds();
initTypingSounds();
initTypingVoice();
initMotionSounds();
initSoundPacks();
initRecentFiles();
initCollaboratorTime();
initUpdateCheck(useSettingsStore.getState().updateChannel);
initDiscordPresence();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
