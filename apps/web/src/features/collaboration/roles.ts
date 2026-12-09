import { createContext, useEffect, useState } from "react";
import { collaborationManager, type Collaborator, type RoomInfo } from "./collaborationManager";

// Collaborator roles (issue #18). The server enforces the same rules in
// apps/server/src/roomPolicy.ts; keep the two in sync. Offline, you are the
// owner of your own project and every action is allowed.

export type Role = "reader" | "writer" | "manager" | "host";
export const ROLES: Role[] = ["reader", "writer", "manager", "host"];
export const RANK: Record<Role, number> = { reader: 0, writer: 1, manager: 2, host: 3 };

export const ROLE_LABELS: Record<Role, string> = {
  reader: "Read-only",
  writer: "Writer",
  manager: "Manager",
  host: "Host",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  reader: "Can view everything, but not change anything.",
  writer: "Can edit and create files. Can't delete files or edit locked ones.",
  manager: "Writer, plus deleting and locking files, and saving, opening, importing or exporting the project.",
  host: "Full control: roles, the default role, the room password and session settings.",
};

/** Cursor colors for the "By role" display mode (Settings > Collaboration). */
export const ROLE_COLORS: Record<Role, string> = {
  reader: "#38bdf8",
  writer: "#34d399",
  manager: "#f59e0b",
  host: "#f472b6",
};

/** A collaborator's role as the server gives it, or null when unknown (offline). */
export function roleOfCollaborator(room: RoomInfo | null, c: Pick<Collaborator, "userId">): Role | null {
  if (!room || !c.userId) return null;
  if (c.userId === room.hostUserId) return "host";
  return room.roles[c.userId] ?? room.defaultRole;
}

export type Permission =
  | "edit" // change unlocked content, create files
  | "delete" // delete files
  | "lock" // lock and unlock files, edit locked files
  | "session" // session settings, roles, password
  | "files" // save, open, import, export, new project (client only, issue #78)
  ;

const NEEDS: Record<Permission, Role> = {
  edit: "writer",
  delete: "manager",
  lock: "manager",
  session: "host",
  files: "manager",
};

export function roleCan(role: Role, permission: Permission): boolean {
  return RANK[role] >= RANK[NEEDS[permission]];
}

/** Whether this role may change the given file, taking its lock into account. */
export function roleCanEditFile(role: Role, locked: boolean): boolean {
  return roleCan(role, locked ? "lock" : "edit");
}

/** True inside a file view the local user can't change (role or lock). */
export const ReadOnlyContext = createContext(false);

/** The local user's role; re-renders when it changes. */
export function useMyRole(): Role {
  const [role, setRole] = useState<Role>(() => collaborationManager.getRole());
  useEffect(() => collaborationManager.onRoomChange(() => setRole(collaborationManager.getRole())), []);
  return role;
}

/** Room info from the server, or null when not connected. */
export function useRoomInfo(): RoomInfo | null {
  const [room, setRoom] = useState<RoomInfo | null>(() => collaborationManager.room);
  useEffect(() => collaborationManager.onRoomChange(() => setRoom(collaborationManager.room)), []);
  return room;
}

/** Ids of locked files (conversations, documents, locations). */
export function useLockedFiles(): ReadonlySet<string> {
  const [locks, setLocks] = useState<ReadonlySet<string>>(() => collaborationManager.getLockedFiles());
  useEffect(
    () => collaborationManager.onLocksChange(() => setLocks(collaborationManager.getLockedFiles())),
    []
  );
  return locks;
}

export function useCan(permission: Permission): boolean {
  return roleCan(useMyRole(), permission);
}

/** Whether the local user may change this file right now (role and lock). */
export function useCanEditFile(fileId: string | null | undefined): boolean {
  const role = useMyRole();
  const locks = useLockedFiles();
  return roleCanEditFile(role, !!fileId && locks.has(fileId));
}

/** Whether this window is in a shared session (anything but disconnected). */
export function useInSession(): boolean {
  const [on, setOn] = useState(() => collaborationManager.status !== "disconnected");
  useEffect(() => collaborationManager.onStatusChange((s) => setOn(s !== "disconnected")), []);
  return on;
}

// Canvas locks before any session: one person, so a plain in-memory set.
const offlineLocks = new Set<string>();
const offlineListeners = new Set<() => void>();

/**
 * The lock button of the dialogue canvas and moodboards (#113). In a session
 * it is the shared file lock: it freezes the canvas for everyone, and only
 * managers and the host can toggle it. Writers can't edit a locked file at
 * all; managers and the host keep editing in the inspector, but the canvas
 * stops moving, resizing and drawing until they unlock it. Offline it is a
 * plain switch for this window.
 */
export function useCanvasLock(fileId: string): { locked: boolean; canToggle: boolean; toggle: () => void } {
  const inSession = useInSession();
  const sharedLocks = useLockedFiles();
  const role = useMyRole();
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    offlineListeners.add(l);
    return () => {
      offlineListeners.delete(l);
    };
  }, []);
  const locked = inSession ? sharedLocks.has(fileId) : offlineLocks.has(fileId);
  const canToggle = inSession ? roleCan(role, "lock") : true;
  const toggle = () => {
    if (!canToggle) return;
    if (inSession) {
      collaborationManager.setFileLocked(fileId, !locked);
      return;
    }
    if (locked) offlineLocks.delete(fileId);
    else offlineLocks.add(fileId);
    offlineListeners.forEach((l) => l());
  };
  return { locked, canToggle, toggle };
}
