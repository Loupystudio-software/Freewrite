import { create } from "zustand";
import { playUiSound, type UiSoundName } from "../features/audio/uiSounds";

export type ToastKind = "info" | "success" | "warning" | "error" | "join" | "leave";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  /** True while the exit animation plays, just before the toast is removed. */
  leaving: boolean;
}

/** Which button closed a confirmation: the main one, the optional second one, or Cancel. */
export type ConfirmChoice = "confirm" | "alternate" | "cancel";

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  /** A second action shown between Cancel and the main button, e.g. "Quit without saving". */
  alternateLabel?: string;
  danger: boolean;
  /** Paints the second action red rather than the main one. */
  alternateDanger: boolean;
  resolve: (choice: ConfirmChoice) => void;
}

interface FeedbackState {
  toasts: Toast[];
  confirm: ConfirmRequest | null;
  dismissToast: (id: number) => void;
}

const TOAST_SOUND: Record<ToastKind, UiSoundName> = {
  info: "notify",
  success: "success",
  warning: "notify",
  error: "error",
  join: "join",
  leave: "leave",
};

const MAX_TOASTS = 4;
const EXIT_MS = 180;
let nextId = 1;

export const useFeedbackStore = create<FeedbackState>((set, get) => ({
  toasts: [],
  confirm: null,
  dismissToast: (id) => {
    if (!get().toasts.some((t) => t.id === id && !t.leaving)) return;
    set((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, EXIT_MS);
  },
}));

/**
 * Shows a short notification in the corner of the window.
 * Pass sound: false when the caller already played a sound for the same event.
 */
export function toast(
  message: string,
  kind: ToastKind = "info",
  options: { duration?: number; sound?: boolean } = {}
): void {
  const id = nextId++;
  useFeedbackStore.setState((s) => ({
    toasts: [...s.toasts, { id, kind, message, leaving: false }].slice(-MAX_TOASTS),
  }));
  if (options.sound !== false) playUiSound(TOAST_SOUND[kind]);
  const duration = options.duration ?? (kind === "error" || kind === "warning" ? 6000 : 3200);
  setTimeout(() => useFeedbackStore.getState().dismissToast(id), duration);
}

/** An in-app replacement for window.confirm. Resolves true when the user confirms. */
export async function confirmAction(options: {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}): Promise<boolean> {
  return (await chooseAction(options)) === "confirm";
}

/**
 * Like confirmAction, with an optional second action (alternateLabel).
 * Resolves with the button the user picked; Escape and clicking outside cancel.
 */
export function chooseAction(options: {
  title: string;
  message: string;
  confirmLabel?: string;
  alternateLabel?: string;
  danger?: boolean;
  alternateDanger?: boolean;
}): Promise<ConfirmChoice> {
  // Only one confirmation can be open; a new one cancels the previous.
  useFeedbackStore.getState().confirm?.resolve("cancel");
  return new Promise((resolve) => {
    useFeedbackStore.setState({
      confirm: {
        title: options.title,
        message: options.message,
        confirmLabel: options.confirmLabel ?? "Confirm",
        alternateLabel: options.alternateLabel,
        danger: options.danger ?? false,
        alternateDanger: options.alternateDanger ?? false,
        resolve: (choice) => {
          useFeedbackStore.setState({ confirm: null });
          resolve(choice);
        },
      },
    });
  });
}
