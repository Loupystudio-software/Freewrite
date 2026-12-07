import React from "react";
import type { FieldEditor } from "../../features/presence/presence";

/** CSS variables the remote outline and name tag read (same look as canvas nodes). */
export function remoteVars(who?: FieldEditor): React.CSSProperties | undefined {
  return who
    ? ({ "--fw-remote-color": who.color, "--fw-remote-name": JSON.stringify(who.name) } as React.CSSProperties)
    : undefined;
}

interface RemoteFieldProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Field key shared over presence; unique within the open file. */
  field: string;
  /** Collaborators editing this field, from useRemoteFields(). */
  who?: FieldEditor;
  children: React.ReactNode;
}

/**
 * Wraps a form field so focusing anything inside tells collaborators which
 * field you're in, and outlines it in a collaborator's color (with their name)
 * while they type in it. Inputs can't carry ::after, hence the wrapper.
 */
export function RemoteField({ field, who, className, style, children, ...rest }: RemoteFieldProps) {
  return (
    <div
      {...rest}
      data-fw-field={field}
      className={["fw-remote-field", who && "fw-remote-editing", className].filter(Boolean).join(" ")}
      style={{ ...style, ...remoteVars(who) }}
    >
      {children}
    </div>
  );
}
