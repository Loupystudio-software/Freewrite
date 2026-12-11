import { useEffect, useRef, useState } from "react";
import { Lock, LogIn, RefreshCw, Users } from "lucide-react";
import {
  fetchRoomList,
  type ListedRoom,
  type RoomListResult,
} from "../../features/collaboration/roomList";
import { playUiSound } from "../../features/audio/uiSounds";

interface Props {
  serverUrl: string;
  /** The room name typed or picked so far. */
  selected: string;
  /** Fills the room name field (and clears the password). */
  onPick: (room: ListedRoom) => void;
  onJoin: (room: ListedRoom, password: string | null) => void;
  busy: boolean;
}

const REASONS: Record<Exclude<RoomListResult, { ok: true }>["reason"], string> = {
  "invalid-url": "Enter a server address to see its rooms.",
  unreachable: "Can't reach this server right now. Check the address, or type a room name.",
  unsupported: "This server doesn't list its rooms (it runs an older Freewrite). Type the room name.",
};

/** The rooms open on a collaboration server, to join with one click (issue #142). */
export function RoomList({ serverUrl, selected, onPick, onJoin, busy }: Props) {
  const [result, setResult] = useState<RoomListResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [password, setPassword] = useState("");
  const [askFor, setAskFor] = useState<string | null>(null);
  const request = useRef(0);

  const load = async () => {
    const id = ++request.current;
    setLoading(true);
    const res = await fetchRoomList(serverUrl);
    if (id !== request.current) return;
    setResult(res);
    setLoading(false);
  };

  // Wait for the address to settle before asking the server.
  useEffect(() => {
    const t = setTimeout(load, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverUrl]);

  const join = (room: ListedRoom) => {
    if (room.hasPassword && askFor !== room.name) {
      onPick(room);
      setAskFor(room.name);
      setPassword("");
      return;
    }
    onJoin(room, room.hasPassword ? password : null);
  };

  const rooms = result?.ok ? result.rooms : [];

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="text-fw-muted">Rooms on this server</label>
        <button
          type="button"
          onClick={() => {
            playUiSound("click");
            void load();
          }}
          title="Refresh the room list"
          className="p-1 rounded text-fw-muted hover:text-fw-text hover:bg-fw-panel"
        >
          <RefreshCw size={11} className={loading ? "animate-spin" : ""} />
        </button>
      </div>
      <div className="fw-room-list border border-fw-border rounded bg-fw-panel max-h-44 overflow-y-auto">
        {!result ? (
          <div className="px-2.5 py-2 text-[11px] text-fw-muted/70">Looking for rooms…</div>
        ) : !result.ok ? (
          <div className="px-2.5 py-2 text-[11px] text-fw-muted/80 leading-snug">{REASONS[result.reason]}</div>
        ) : rooms.length === 0 ? (
          <div className="px-2.5 py-2 text-[11px] text-fw-muted/80 leading-snug">
            No rooms open yet. Type a name below to start one, and you'll be its host.
          </div>
        ) : (
          <ul className="divide-y divide-fw-border/60">
            {rooms.map((room) => {
              const active = room.name === selected;
              const asking = askFor === room.name;
              return (
                <li
                  key={room.name}
                  data-room={room.name}
                  className={`fw-fade-in ${active ? "bg-fw-accent/10" : "hover:bg-fw-bg/60"}`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      onPick(room);
                      if (room.hasPassword) setAskFor(room.name);
                      else setAskFor(null);
                    }}
                    onDoubleClick={() => !room.hasPassword && onJoin(room, null)}
                    onKeyDown={(e) => e.key === "Enter" && join(room)}
                    className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer"
                  >
                    {room.hasPassword ? (
                      <Lock size={11} className="text-amber-400 shrink-0" aria-label="Needs a password" />
                    ) : (
                      <span className="w-[11px] shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="truncate text-fw-text font-medium">{room.name}</div>
                      <div className="text-[10px] text-fw-muted truncate">
                        {room.host ? `Hosted by ${room.host}` : "No host yet"}
                      </div>
                    </div>
                    <span
                      className="flex items-center gap-1 text-[10px] text-fw-muted shrink-0"
                      title={`${room.people} ${room.people === 1 ? "person" : "people"} in the room`}
                    >
                      <Users size={10} /> {room.people}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        join(room);
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-fw-accent hover:bg-fw-accent-hover text-white text-[10px] disabled:opacity-40"
                    >
                      <LogIn size={10} /> Join
                    </button>
                  </div>
                  {asking && (
                    <form
                      className="fw-fade-in flex items-center gap-1.5 px-2.5 pb-2 pl-[29px]"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (password) onJoin(room, password);
                      }}
                    >
                      <input
                        type="password"
                        autoFocus
                        autoComplete="off"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={`Password for ${room.name}`}
                        className="flex-1 bg-fw-bg border border-fw-border rounded px-2 py-0.5 text-fw-text focus:outline-none focus:border-fw-accent"
                      />
                      <button
                        type="submit"
                        disabled={!password || busy}
                        className="px-2 py-0.5 rounded bg-fw-accent hover:bg-fw-accent-hover text-white text-[10px] disabled:opacity-40"
                      >
                        Join
                      </button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
