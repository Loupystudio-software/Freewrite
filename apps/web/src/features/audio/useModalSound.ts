import { useEffect } from "react";
import { playUiSound } from "./uiSounds";

/** Plays the open sound when a modal mounts and the close sound when it unmounts. */
export function useModalSound(): void {
  useEffect(() => {
    playUiSound("open");
    return () => playUiSound("close");
  }, []);
}
