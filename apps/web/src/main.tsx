import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import { initMotionPreference } from "./features/motion/motion";
import { initUiTheme } from "./features/theme/themes";
import { initPresence } from "./features/presence/presence";
import { initActivity } from "./features/presence/activity";
import { initClickSounds, initMotionSounds, initSoundPacks, initTypingSounds } from "./features/audio/uiSounds";

initUiTheme();
initPresence();
initActivity();
initMotionPreference();
initClickSounds();
initTypingSounds();
initMotionSounds();
initSoundPacks();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
