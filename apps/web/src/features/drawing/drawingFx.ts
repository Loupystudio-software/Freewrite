import { create } from "zustand";

/**
 * Transient drawing feedback, read by whatever renders strokes: the stroke
 * under the pointer (Delete erases it, issue #15) and strokes the eraser has
 * passed over, which fade until the eraser lifts.
 */
interface DrawingFxState {
  hovered: string | null;
  fading: ReadonlySet<string>;
  setHovered: (id: string | null) => void;
  setFading: (ids: ReadonlySet<string>) => void;
}

export const useDrawingFx = create<DrawingFxState>((set, get) => ({
  hovered: null,
  fading: new Set(),
  setHovered: (id) => {
    if (get().hovered !== id) set({ hovered: id });
  },
  setFading: (ids) => set({ fading: ids }),
}));
