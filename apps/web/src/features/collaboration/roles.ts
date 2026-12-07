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
