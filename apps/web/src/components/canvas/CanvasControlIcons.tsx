import React from "react";
import { ControlButton } from "@xyflow/react";
import { playUiSound } from "../../features/audio/uiSounds";

/** Map icon for the minimap toggle, struck through while the minimap is hidden. Filled like React Flow's own control icons. */
export function MinimapIcon({ hidden }: { hidden: boolean }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M4 6h24v20H4V6zm3 3v14h18V9H7z" />
      <path d="M15 16h8v5h-8z" />
      {hidden && <path d="M5.4 3.6l23 23-1.8 1.8-23-23z" />}
    </svg>
  );
}

/** Lock icons, drawn like React Flow's own interactive control so both canvases match. */
export function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 25 32" aria-hidden="true">
      <path
        d={
          locked
            ? "M21.333 10.667H19.81V7.619C19.81 3.429 16.38 0 12.19 0 8 0 4.571 3.429 4.571 7.619v3.048H3.048A3.056 3.056 0 000 13.714v15.238A3.056 3.056 0 003.048 32h18.285a3.056 3.056 0 003.048-3.048V13.714a3.056 3.056 0 00-3.048-3.047zM12.19 24.533a3.056 3.056 0 01-3.047-3.047 3.056 3.056 0 013.047-3.048 3.056 3.056 0 013.048 3.048 3.056 3.056 0 01-3.048 3.047zm4.724-13.866H7.467V7.619c0-2.59 2.133-4.724 4.723-4.724 2.591 0 4.724 2.133 4.724 4.724v3.048z"
            : "M21.333 10.667H19.81V7.619C19.81 3.429 16.38 0 12.19 0c-4.114 1.828-1.37 2.133.305 2.438 1.676.305 4.42 2.59 4.42 5.181v3.048H3.047A3.056 3.056 0 000 13.714v15.238A3.056 3.056 0 003.048 32h18.285a3.056 3.056 0 003.048-3.048V13.714a3.056 3.056 0 00-3.048-3.047zM12.19 24.533a3.056 3.056 0 01-3.047-3.047 3.056 3.056 0 013.047-3.048 3.056 3.056 0 013.048 3.048 3.056 3.056 0 01-3.048 3.047z"
        }
      />
    </svg>
  );
}

/**
 * Lock control of the dialogue canvas and moodboards: the shared file lock in
 * a session (managers and the host toggle it, others see its state).
 */
export function CanvasLockButton({
  lock,
  what,
}: {
  lock: { locked: boolean; canToggle: boolean; toggle: () => void };
  what: string;
}) {
  const title = lock.canToggle
    ? lock.locked
      ? `Unlock the ${what} for everyone`
      : `Lock the ${what} for everyone: no moving, resizing or drawing`
    : lock.locked
    ? `Locked by a manager or the host`
    : `Only managers and the host can lock the ${what}`;
  return (
    <ControlButton
      onClick={() => {
        if (!lock.canToggle) return;
        lock.toggle();
        playUiSound(lock.locked ? "foldOpen" : "foldClose");
      }}
      disabled={!lock.canToggle}
      className={`react-flow__controls-interactive${lock.locked ? " fw-canvas-locked" : ""}`}
      title={title}
      aria-label={lock.locked ? `Unlock the ${what}` : `Lock the ${what}`}
      aria-pressed={lock.locked}
    >
      <LockIcon locked={lock.locked} />
    </ControlButton>
  );
}
