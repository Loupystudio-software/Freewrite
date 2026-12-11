import { useState } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import {
  collaborationManager,
  type RoomInfo,
} from "../../features/collaboration/collaborationManager";
import {
  ROLES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type Role,
} from "../../features/collaboration/roles";
import { toast } from "../../stores/feedbackStore";

/** Host-only room settings: the role new people get, and the room password. */
export function RoomAccess({ room }: { room: RoomInfo }) {
  const [password, setPassword] = useState("");

  return (
    <div className="bg-fw-bg p-3 rounded border border-fw-border/80 space-y-3">
      <span className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider flex items-center gap-1.5">
        <ShieldCheck size={12} className="text-fw-accent" />
        Room Access (host)
      </span>

      <div>
        <label className="text-fw-muted block mb-1" htmlFor="fw-default-role">
          Role for people who join
        </label>
        <select
          id="fw-default-role"
          value={room.defaultRole}
          onChange={(e) => collaborationManager.setDefaultRole(e.target.value as Role)}
          className="w-full bg-fw-panel border border-fw-border rounded px-2 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
        >
          {ROLES.filter((r) => r !== "host").map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
        <p className="text-[10px] text-fw-muted/80 mt-1">{ROLE_DESCRIPTIONS[room.defaultRole]}</p>
      </div>

      <div>
        <label className="text-fw-muted block mb-1" htmlFor="fw-room-password">
          Room password{" "}
          <span className={room.hasPassword ? "text-emerald-400" : "text-fw-muted/70"}>
            ({room.hasPassword ? "set" : "none"})
          </span>
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id="fw-room-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={room.hasPassword ? "New password" : "Set a password"}
            className="flex-1 bg-fw-panel border border-fw-border rounded px-2.5 py-1 text-fw-text focus:outline-none focus:border-fw-accent"
          />
          <button
            disabled={!password}
            onClick={() => {
              collaborationManager.setRoomPassword(password);
              setPassword("");
              toast("Room password set. People who join now need it.", "success");
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-fw-accent hover:bg-fw-accent-hover text-white disabled:opacity-40"
          >
            <KeyRound size={11} /> Set
          </button>
          {room.hasPassword && (
            <button
              onClick={() => {
                collaborationManager.setRoomPassword(null);
                toast("Room password removed.", "info");
              }}
              className="px-2.5 py-1 rounded bg-fw-panel border border-fw-border hover:border-fw-text text-fw-text"
            >
              Remove
            </button>
          )}
        </div>
        <p className="text-[10px] text-fw-muted/80 mt-1">
          People already in the room stay connected.
        </p>
      </div>

      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={room.listed}
          onChange={(e) => collaborationManager.setRoomListed(e.target.checked)}
          className="mt-0.5 accent-[rgb(var(--fw-accent))]"
        />
        <span>
          <span className="text-fw-text">Show in the server's room list</span>
          <span className="block text-[10px] text-fw-muted/80">
            Off: people need the room name to join (a private room).
          </span>
        </span>
      </label>
    </div>
  );
}
