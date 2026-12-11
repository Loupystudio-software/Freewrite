import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FileJson,
  Database,
  FilePlus,
  FolderOpen,
  Users,
  Pin,
  PinOff,
  X,
  Clock,
  MessageSquare,
  FileText,
  MapPin,
  Download,
  Pencil,
  NotebookPen,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { useSettingsStore } from "../../stores/settingsStore";
import { collaborationManager } from "../../features/collaboration/collaborationManager";
import { guardProjectFiles } from "../../features/collaboration/fileAccess";
import { playUiSound } from "../../features/audio/uiSounds";
import { isMotionReduced } from "../../features/motion/motion";
import { useRecentFiles, setPinned, forgetRecent, type RecentFile } from "../../features/welcome/recentFiles";
import { openRecentFile, pickAndOpenFile, takeDroppedFile, openDroppedFile } from "../../features/welcome/openFile";
import { usePastCollaborators, formatDuration } from "../../features/welcome/collaboratorTime";
import { launchSplashLine } from "../../features/welcome/splash";
import { AmbientBackground } from "./AmbientBackground";
import { ArtSlot } from "./ArtSlot";
import { WelcomeIntro, takeIntro, INTRO_DELAY_S } from "./WelcomeIntro";
import { MascotBurstLayer, type MascotBurstHandle } from "./MascotBurstLayer";
import { QuickNotes } from "./QuickNotes";
import { useQuickNotes } from "../../features/welcome/quickNotes";
import { toggleFocusMode } from "../../features/focus/toggleFocus";

interface Props {
  onNewProject: () => void;
  onOpenCollaboration: () => void;
}

/** What the window shows while no project is open. */
export function WelcomeScreen({ onNewProject, onOpenCollaboration }: Props) {
  const files = useRecentFiles((s) => s.files);
  const pinned = files.filter((f) => f.pinned).sort((a, b) => (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0));

  const theme = useSettingsStore((s) => s.uiTheme);
  // Focus (issue #159): the side panels fold away, as in a project.
  const focusMode = useSettingsStore((s) => s.focusMode);
  // The opening intro plays once per launch; the page's entrances wait for it.
  const [intro, setIntro] = useState(takeIntro);
  const [introDelay] = useState(() => (intro ? `${INTRO_DELAY_S}s` : "0s"));

  return (
    <div
      className={`flex-1 flex overflow-hidden${introDelay !== "0s" ? " fw-intro-played" : ""}${intro ? " fw-intro-running" : ""}`}
      style={{ "--fw-intro": introDelay } as React.CSSProperties}
    >
      {intro && <WelcomeIntro theme={theme} onDone={() => setIntro(false)} />}
      <WelcomePanel width="16rem" hidden={focusMode} label="Recent files">
        <RecentPanel files={files} />
      </WelcomePanel>
      <WelcomeCenter onNewProject={onNewProject} onOpenCollaboration={onOpenCollaboration} />
      <WelcomePanel width="18rem" hidden={focusMode} label="Pinned and past collaborators" alignEnd>
      <aside className="fw-welcome-panel-right fw-chrome w-72 bg-fw-panel border-l border-fw-border flex flex-col shrink-0 select-none">
        <PanelHeader icon={<Pin size={12} />} title="Pinned" count={pinned.length} />
        <div className="flex-1 overflow-y-auto p-2 space-y-2">
          {pinned.length === 0 ? (
            <EmptyHint>Pin a recent file to keep it here, one click away.</EmptyHint>
          ) : (
            pinned.map((f, i) => <PinnedCard key={f.key} file={f} index={i} />)
          )}
        </div>
        <CollaboratorsPanel />
      </aside>
      </WelcomePanel>
    </div>
  );
}

/** A side panel that folds to nothing in focus mode (same as the project's FocusPanel). */
function WelcomePanel({
  width,
  hidden,
  label,
  alignEnd,
  children,
}: {
  width: string;
  hidden: boolean;
  label: string;
  alignEnd?: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.inert = hidden;
  }, [hidden]);
  return (
    <div
      ref={ref}
      className="fw-focus-panel"
      style={{ width, justifyContent: alignEnd ? "flex-end" : undefined }}
      data-hidden={hidden ? "" : undefined}
      aria-hidden={hidden || undefined}
      aria-label={label}
    >
      {children}
    </div>
  );
}

function PanelHeader({ icon, title, count }: { icon: React.ReactNode; title: string; count?: number }) {
  return (
    <div className="flex items-center gap-1.5 px-3 py-2 border-b border-fw-border text-fw-muted">
      {icon}
      <span className="text-xs font-semibold uppercase tracking-wider">{title}</span>
      {count ? <span className="ml-auto text-[10px] tabular-nums opacity-70">{count}</span> : null}
    </div>
  );
}

function EmptyHint({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-fw-muted text-center mt-6 leading-relaxed px-3">{children}</div>;
}

/** An entrance delay that also waits for the opening intro. */
function introDelayed(ms: number): string {
  return `calc(var(--fw-intro, 0s) + ${ms}ms)`;
}

function relativeTime(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  if (d < 30) return `${d} days ago`;
  return new Date(ms).toLocaleDateString();
}

function KindIcon({ kind, size = 13 }: { kind: RecentFile["kind"]; size?: number }) {
  return kind === "asset" ? (
    <Database size={size} className="shrink-0 text-emerald-400 opacity-80" />
  ) : (
    <FileJson size={size} className="shrink-0 text-fw-accent opacity-80" />
  );
}

async function openEntry(file: RecentFile, target: HTMLElement) {
  if (!guardProjectFiles("open", target)) return;
  await openRecentFile(file);
}

function RecentPanel({ files }: { files: RecentFile[] }) {
  return (
    <aside className="fw-welcome-panel-left fw-chrome w-64 bg-fw-panel border-r border-fw-border flex flex-col shrink-0 select-none">
      <PanelHeader icon={<Clock size={12} />} title="Recent files" count={files.length} />
      <ul className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
        {files.length === 0 && <EmptyHint>Projects you open or save show up here.</EmptyHint>}
        {files.map((f, i) => (
          <li
            key={f.key}
            role="button"
            tabIndex={0}
            onClick={(e) => void openEntry(f, e.currentTarget)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void openEntry(f, e.currentTarget);
            }}
            style={{ animationDelay: introDelayed(250 + Math.min(i, 12) * 30) }}
            className="fw-welcome-row group flex items-start gap-2 px-2 py-1.5 rounded-sm cursor-pointer text-fw-text hover:bg-fw-bg transition-colors"
            title={`Open ${f.fileName}`}
          >
            <span className="mt-0.5">
              <KindIcon kind={f.kind} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 text-xs truncate">
                <span className="truncate">{f.name}</span>
                {f.pinned && <Pin size={10} className="shrink-0 text-fw-accent" />}
              </span>
              <span className="block text-[10px] text-fw-muted truncate">
                {f.fileName} · {relativeTime(f.touchedAt)}
              </span>
            </span>
            <span className="flex items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
              <button
                className="p-0.5 text-fw-muted hover:text-fw-accent"
                title={f.pinned ? "Unpin" : "Pin to the right panel"}
                onClick={(e) => {
                  e.stopPropagation();
                  playUiSound(f.pinned ? "foldClose" : "select");
                  void setPinned(f.key, !f.pinned);
                }}
              >
                {f.pinned ? <PinOff size={12} /> : <Pin size={12} />}
              </button>
              <button
                className="p-0.5 text-fw-muted hover:text-fw-error"
                title="Remove from the list (the file stays on disk)"
                onClick={(e) => {
                  e.stopPropagation();
                  playUiSound("delete");
                  void forgetRecent(f.key);
                }}
              >
                <X size={12} />
              </button>
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function PinnedCard({ file, index }: { file: RecentFile; index: number }) {
  const c = file.counts;
  const quick = useQuickNotes((s) => s.key === file.key);
  const setQuickKey = useQuickNotes((s) => s.setKey);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => void openEntry(file, e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === "Enter") void openEntry(file, e.currentTarget);
      }}
      style={{ animationDelay: introDelayed(250 + index * 50) }}
      className="fw-welcome-card group relative bg-fw-bg border border-fw-border rounded p-2.5 cursor-pointer hover:border-fw-accent transition-colors"
      title={`Open ${file.fileName}`}
    >
      <div className="flex items-center gap-1.5">
        <KindIcon kind={file.kind} size={14} />
        <span className="text-sm font-medium text-fw-text truncate flex-1">{file.name}</span>
        {file.kind === "json" && (
          <button
            className={`p-0.5 transition-opacity ${
              quick
                ? "text-fw-accent hover:text-fw-text"
                : "text-fw-muted hover:text-fw-accent opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
            }`}
            title={quick ? "Used for quick notes. Click to stop." : "Use for quick notes on the welcome screen"}
            aria-pressed={quick}
            onClick={(e) => {
              e.stopPropagation();
              playUiSound(quick ? "foldClose" : "select");
              setQuickKey(quick ? null : file.key);
            }}
          >
            <NotebookPen size={12} />
          </button>
        )}
        <button
          className="p-0.5 text-fw-muted hover:text-fw-accent opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
          title="Unpin"
          onClick={(e) => {
            e.stopPropagation();
            playUiSound("foldClose");
            void setPinned(file.key, false);
          }}
        >
          <PinOff size={12} />
        </button>
      </div>
      {file.author && <div className="text-[11px] text-fw-muted truncate mt-0.5">by {file.author}</div>}
      {c && (
        <div className="flex items-center gap-3 mt-2 text-[11px] text-fw-muted tabular-nums">
          <span className="flex items-center gap-1" title="Conversations">
            <MessageSquare size={11} /> {c.conversations}
          </span>
          <span className="flex items-center gap-1" title="Documents and moodboards">
            <FileText size={11} /> {c.documents}
          </span>
          <span className="flex items-center gap-1" title="Locations">
            <MapPin size={11} /> {c.locations}
          </span>
          <span className="ml-auto truncate">{relativeTime(file.touchedAt)}</span>
        </div>
      )}
    </div>
  );
}

const MAX_COLLABORATORS = 5;

function CollaboratorsPanel() {
  const all = usePastCollaborators();
  const top = all.slice(0, MAX_COLLABORATORS);
  const most = top[0]?.seconds ?? 1;
  return (
    <div className="border-t border-fw-border">
      <PanelHeader icon={<Users size={12} />} title="Past collaborators" />
      <ol className="p-2 space-y-1.5">
        {top.length === 0 && <EmptyHint>People you write with in a session will be ranked here.</EmptyHint>}
        {top.map((p, i) => (
          <li key={p.key} className="fw-welcome-row flex items-center gap-2" style={{ animationDelay: introDelayed(400 + i * 60) }}>
            <span className={`w-4 text-[11px] text-center tabular-nums ${i === 0 ? "text-fw-warning font-bold" : "text-fw-muted"}`}>
              {i + 1}
            </span>
            <span
              className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0 shadow-sm"
              style={{ backgroundColor: p.color }}
            >
              {p.name.slice(0, 2).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-fw-text truncate">{p.name}</span>
              <span className="block h-1 mt-0.5 rounded-full bg-fw-border overflow-hidden">
                <span
                  className="fw-welcome-bar block h-full rounded-full"
                  style={{ width: `${Math.max(6, (p.seconds / most) * 100)}%`, backgroundColor: p.color }}
                />
              </span>
            </span>
            <span className="text-[10px] text-fw-muted tabular-nums whitespace-nowrap" title="Time spent in a session together">
              {formatDuration(p.seconds)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function WelcomeCenter({ onNewProject, onOpenCollaboration }: Props) {
  const theme = useSettingsStore((s) => s.uiTheme);
  const focusMode = useSettingsStore((s) => s.focusMode);
  // Once Focus flips here, moved pieces skip their entrance animations.
  const firstFocus = useRef(focusMode);
  const toggled = useRef(false);
  if (focusMode !== firstFocus.current) toggled.current = true;
  // Quick notes: a pinned project picked for it (unpinning it hides the notepad).
  const quickKey = useQuickNotes((s) => s.key);
  const quickEntry = useRecentFiles((s) => s.files.find((f) => f.key === quickKey && f.pinned && f.kind === "json"));
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  // The content column centers in the space the mascot leaves free.
  const [mascotWidth, setMascotWidth] = useState(0);
  const burstRef = useRef<MascotBurstHandle>(null);
  const poke = useCallback((x: number, y: number) => burstRef.current?.play(x, y), []);

  const isFileDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  return (
    <main
      className="fw-welcome fw-backdrop-tinted flex-1 relative overflow-hidden"
      data-focus={focusMode ? "" : undefined}
      data-toggled={toggled.current ? "" : undefined}
      onDragEnter={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        if (depth.current++ === 0) {
          setDragging(true);
          playUiSound("drag");
        }
      }}
      onDragOver={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!isFileDrag(e)) return;
        if (--depth.current <= 0) {
          depth.current = 0;
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        const dropped = takeDroppedFile(e.dataTransfer);
        if (!guardProjectFiles("open", e.currentTarget)) return;
        void openDroppedFile(dropped);
      }}
    >
      <AmbientBackground />

      <MascotBurstLayer ref={burstRef} theme={theme} />
      <Mascot theme={theme} onWidth={setMascotWidth} onPoke={poke} />

      <div
        className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-8 pb-24"
        style={{ paddingRight: mascotWidth ? mascotWidth + 32 : undefined }}
      >
        {!focusMode && (
          <>
            <WelcomeLogo theme={theme} />
            <WelcomeActions onNewProject={onNewProject} onOpenCollaboration={onOpenCollaboration} />
          </>
        )}
        <div className="fw-welcome-rise fw-welcome-hint text-[11px] text-fw-muted" style={{ animationDelay: introDelayed(350) }}>or drop a .json project or a .asset database anywhere here</div>
        {quickEntry && <QuickNotes key={quickEntry.key} entry={quickEntry} style={{ animationDelay: introDelayed(450) }} />}
      </div>

      {/* Focus: logo top left, the buttons on its right. */}
      {focusMode && (
        <div className="absolute top-5 left-6 right-28 flex items-center gap-6 flex-wrap">
          <WelcomeLogo theme={theme} small />
          <WelcomeActions onNewProject={onNewProject} onOpenCollaboration={onOpenCollaboration} />
        </div>
      )}
      <WelcomeFocusToggle focusMode={focusMode} />

      <UserName />

      {dragging && (
        <div className="fw-drop-overlay absolute inset-4 rounded-lg border-2 border-dashed border-fw-accent bg-fw-surface/90 backdrop-blur-sm flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Download size={28} className="text-fw-accent" />
          <div className="text-sm font-medium text-fw-text">Drop to open</div>
          <div className="text-[11px] text-fw-muted">Freewrite project (.json) or Dialogue System database (.asset)</div>
        </div>
      )}
    </main>
  );
}

function WelcomeLogo({ theme, small }: { theme: string; small?: boolean }) {
  return (
    <div className={`fw-welcome-logo flex items-center ${small ? "gap-3" : "gap-4"}`}>
      <ArtSlot
        sources={[`./welcome/logo-${theme}.png`, "./welcome/logo.png"]}
        alt=""
        className={`fw-logo-mark object-contain ${small ? "h-14 w-14" : "h-24 w-24"}`}
        fallback={<img src="./freewrite.png" alt="" className={small ? "w-9 h-9" : "w-12 h-12"} draggable={false} />}
      />
      <span className={`fw-logo-word font-bold tracking-tight text-fw-text ${small ? "text-2xl" : "text-4xl"}`}>Freewrite</span>
    </div>
  );
}

function WelcomeActions({ onNewProject, onOpenCollaboration }: Props) {
  return (
    <div className="fw-welcome-rise fw-welcome-actions flex items-center gap-2" style={{ animationDelay: introDelayed(250) }}>
              <button
                onClick={(e) => {
                  if (guardProjectFiles("new", e.currentTarget)) onNewProject();
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-fw-accent text-white rounded text-xs font-medium hover:bg-fw-accent-hover transition-colors shadow"
              >
                <FilePlus size={14} />
                New project
              </button>
              <button
                onClick={(e) => {
                  if (guardProjectFiles("open", e.currentTarget)) void pickAndOpenFile();
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-fw-panel text-fw-text border border-fw-border rounded text-xs hover:border-fw-accent transition-colors shadow"
              >
                <FolderOpen size={14} />
                Open…
              </button>
              <button
                onClick={onOpenCollaboration}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-fw-panel text-fw-text border border-fw-border rounded text-xs hover:border-fw-accent transition-colors shadow"
              >
                <Users size={14} />
                Join a session
              </button>
            </div>
  );
}

/** The welcome page has no bottom bar, so Focus gets its own toggle (top right). */
function WelcomeFocusToggle({ focusMode }: { focusMode: boolean }) {
  const Icon = focusMode ? Minimize2 : Maximize2;
  const hint = focusMode ? "Leave focus: show recent files, pinned and collaborators" : "Focus: hide the side panels";
  return (
    <button
      type="button"
      onClick={toggleFocusMode}
      aria-pressed={focusMode}
      aria-label="Focus"
      title={`${hint} (Ctrl+Shift+F)`}
      className={`fw-focus-toggle fw-welcome-focus-toggle absolute top-4 right-4 flex items-center px-2 py-1 rounded text-xs bg-fw-panel/70 border border-fw-border backdrop-blur-sm shadow-sm transition-colors ${
        focusMode ? "text-fw-accent hover:text-fw-accent-hover" : "text-fw-muted hover:text-fw-text"
      }`}
    >
      <Icon key={String(focusMode)} size={13} className="fw-pop-in" />
      <span className="fw-focus-label">Focus</span>
    </button>
  );
}

/**
 * Freewrite-chan leaning in from the bottom right edge, cropped by it.
 * Art: public/welcome/mascot[-<theme>].png; nothing shows without one.
 * Hidden on narrow windows (CSS), which reports a width of 0.
 */
function Mascot({
  theme,
  onWidth,
  onPoke,
}: {
  theme: string;
  onWidth: (width: number) => void;
  onPoke: (x: number, y: number) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [loaded, setLoaded] = useState(false);
  // Her sprite also masks the focus-mode hover shine, so it follows her outline.
  const [src, setSrc] = useState("");
  useEffect(() => {
    const el = ref.current;
    if (!el || !loaded) {
      onWidth(0);
      return;
    }
    const observer = new ResizeObserver(() => onWidth(el.offsetWidth));
    observer.observe(el);
    return () => {
      observer.disconnect();
      onWidth(0);
    };
  }, [loaded, onWidth]);

  return (
    <button
      type="button"
      ref={ref}
      className={`fw-mascot-lean${loaded ? "" : " hidden"}`}
      title="Hi! I'm Freewrite-chan."
      onClick={(e) => {
        playUiSound("notify");
        if (isMotionReduced()) return;
        onPoke(e.clientX, e.clientY);
        ref.current?.querySelector(".fw-mascot-body")?.animate(
          [
            { transform: "translateY(0) rotate(0deg)" },
            { transform: "translateY(4px) rotate(0.5deg)", offset: 0.15 },
            { transform: "translateY(-22px) rotate(-2deg)", offset: 0.45 },
            { transform: "translateY(0) rotate(0.5deg)", offset: 0.8 },
            { transform: "translateY(0) rotate(0deg)" },
          ],
          { duration: 560, easing: "ease-out" }
        );
      }}
    >
      <span className="fw-mascot-body">
        <ArtSlot
          sources={[`./welcome/mascot-${theme}.png`, "./welcome/mascot.png"]}
          alt="Freewrite-chan, the Freewrite mascot"
          className="fw-mascot h-full w-auto"
          onLoad={(e) => {
            setSrc(e.currentTarget.currentSrc || e.currentTarget.src);
            setLoaded(true);
          }}
          fallback={null}
        />
        {src && (
          <span
            className="fw-mascot-shine"
            aria-hidden
            style={{ "--fw-mascot-src": `url("${src}")` } as React.CSSProperties}
          />
        )}
      </span>
    </button>
  );
}

/** Big name at the bottom left, under a splash line. Click to rename. */
function UserName() {
  const [firstTime, setFirstTime] = useState(() => {
    try {
      return !localStorage.getItem("fw_collab_name");
    } catch {
      return false;
    }
  });
  const splash = launchSplashLine(firstTime);
  const [name, setName] = useState(() => collaborationManager.getLocalUser().name);
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (draft !== null) inputRef.current?.select();
  }, [draft !== null]);

  const commit = () => {
    if (draft === null) return;
    const next = draft.trim();
    setDraft(null);
    if (!next || next === name) return;
    collaborationManager.setLocalUserName(next);
    setName(collaborationManager.getLocalUser().name);
    setFirstTime(false);
    playUiSound("success");
  };

  return (
    <div className="absolute left-6 bottom-5 max-w-[70%] select-none">
      <div className="fw-welcome-splash text-sm text-fw-muted mb-0.5">{splash}</div>
      {draft === null ? (
        <button
          type="button"
          onClick={() => {
            setDraft(name);
            playUiSound("click");
          }}
          className="fw-welcome-name group flex items-center gap-2 text-left text-4xl font-bold tracking-tight text-fw-text hover:text-fw-accent transition-colors"
          title="Your name in sessions, and the default author of new projects. Click to change."
        >
          <span className="truncate">{name}</span>
          <Pencil size={16} className="opacity-0 group-hover:opacity-60 transition-opacity shrink-0" />
        </button>
      ) : (
        <input
          ref={inputRef}
          value={draft}
          maxLength={40}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setDraft(null);
          }}
          className="fw-welcome-name block w-[28rem] max-w-full bg-transparent border-b-2 border-fw-accent text-4xl font-bold tracking-tight text-fw-text outline-none"
          aria-label="Your name"
        />
      )}
      {firstTime && draft === null && (
        <div className="text-[11px] text-fw-muted mt-1">Click your name to change it. Collaborators will see it.</div>
      )}
    </div>
  );
}
