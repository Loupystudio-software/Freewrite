import React from "react";
import "@xyflow/react/dist/style.css";

/**
 * Zoom and view buttons at the bottom left of a view that isn't a React Flow
 * canvas (location map, relationship graph), drawn with React Flow's control
 * classes so they look and sit exactly like the dialogue canvas's (#165).
 */
export interface ViewControl {
  id: string;
  title: string;
  icon: React.ReactNode;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
}

export const PlusIcon = (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" aria-hidden="true">
    <path d="M32 18.133H18.133V32h-4.266V18.133H0v-4.266h13.867V0h4.266v13.867H32z" />
  </svg>
);
export const MinusIcon = (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 5" aria-hidden="true">
    <path d="M0 0h32v4.2H0z" />
  </svg>
);
export const FitViewIcon = (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 30" aria-hidden="true">
    <path d="M3.692 4.63c0-.53.4-.938.939-.938h5.215V0H4.708C2.13 0 0 2.054 0 4.63v5.216h3.692V4.631zM27.354 0h-5.2v3.692h5.17c.53 0 .984.4.984.939v5.215H32V4.631A4.624 4.624 0 0027.354 0zm.954 24.83c0 .532-.4.94-.939.94h-5.215v3.768h5.215c2.577 0 4.631-2.13 4.631-4.707v-5.139h-3.692v5.139zm-23.677.94c-.531 0-.939-.4-.939-.94v-5.138H0v5.139c0 2.577 2.13 4.707 4.708 4.707h5.138V25.77H4.631z" />
  </svg>
);

/** Zoom in, zoom out, fit: the usual first three, in React Flow's order. */
export function zoomControls(zoomIn: () => void, zoomOut: () => void, fit: () => void, fitTitle = "Fit view"): ViewControl[] {
  return [
    { id: "zoom-in", title: "Zoom in", icon: PlusIcon, onClick: zoomIn },
    { id: "zoom-out", title: "Zoom out", icon: MinusIcon, onClick: zoomOut },
    { id: "fit", title: fitTitle, icon: FitViewIcon, onClick: fit },
  ];
}

export function ViewControls({ controls, children }: { controls: ViewControl[]; children?: React.ReactNode }) {
  return (
    <div
      className="react-flow fw-view-controls"
      style={{ position: "absolute", left: 0, bottom: 0, width: 0, height: 0, overflow: "visible", background: "transparent", zIndex: 5 }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div
        className="react-flow__panel react-flow__controls vertical bottom left fw-canvas-controls !bg-fw-panel !border-fw-border !fill-fw-text !shadow-md"
        data-testid="view-controls"
      >
        {controls.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`react-flow__controls-button fw-view-${c.id}`}
            title={c.title}
            aria-label={c.title}
            aria-pressed={c.pressed}
            disabled={c.disabled}
            onClick={c.onClick}
          >
            {c.icon}
          </button>
        ))}
        {children}
      </div>
    </div>
  );
}
