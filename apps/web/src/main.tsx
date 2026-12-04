import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import { initMotionPreference } from "./features/motion/motion";
import { initClickSounds, initTypingSounds } from "./features/audio/uiSounds";

initMotionPreference();
initClickSounds();
initTypingSounds();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
