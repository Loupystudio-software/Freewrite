import { toggleFocusMode } from "../../features/focus/toggleFocus";
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Project, ValidationIssue } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { useConversationStore } from "../../stores/conversationStore";
import { APP_VERSION } from "../../features/version/version";
import { useUpdateStore } from "../../features/version/updates";
import { useMyRole } from "../../features/collaboration/roles";
import { useSearchStore } from "../../stores/searchStore";
import { Maximize2, Minimize2, Search } from "lucide-react";
import { useSettingsStore } from "../../stores/settingsStore";
import { playUiSound } from "../../features/audio/uiSounds";
import { useShallow } from "zustand/react/shallow";

interface IssueTarget {
  /** Short label naming the affected element. */
  label: string;
  /** Navigates to the element, when it lives somewhere the editor can open. */
  go?: () => void;
}

function describeIssueTarget(issue: ValidationIssue, project: Project | null): IssueTarget {
  const conversations = project?.conversations ?? [];
  const { openConversation, focusNode } = useConversationStore.getState();

  if (issue.entityType === "node" && issue.entityId) {
    const conv = conversations.find((c) => c.entries.some((n) => n.id === issue.entityId));
    const node = conv?.entries.find((n) => n.id === issue.entityId);
    if (conv && node) {
      const nodeName = node.kind === "start" ? "START" : node.kind;
      const id = node.externalId != null ? ` #${node.externalId}` : "";
      return {
        label: `${conv.title} › ${nodeName}${id}`,
        go: () => focusNode(conv.id, node.id),
      };
    }
  }

  if (issue.entityType === "connection" && issue.entityId) {
    const conv = conversations.find((c) => c.links.some((k) => k.id === issue.entityId));
    if (conv) {
      return { label: `${conv.title} › link`, go: () => openConversation(conv.id) };
    }
  }

  if (issue.entityType === "conversation" && issue.entityId) {
    const conv = conversations.find((c) => c.id === issue.entityId);
    if (conv) return { label: conv.title, go: () => openConversation(conv.id) };
  }

  if (issue.entityType === "actor" && issue.entityId) {
    const actor = project?.actors.find((a) => a.id === issue.entityId);
    return { label: `Actor ${actor?.name || issue.entityId}` };
  }

  return { label: issue.entityType === "project" ? "Project" : "General" };
}

export function BottomBar() {
  const { validationResult, lastSaved, saveStatus } = useProjectStore(
    useShallow((s) => ({ validationResult: s.validationResult, lastSaved: s.lastSaved, saveStatus: s.saveStatus }))
  );
  const [listOpen, setListOpen] = useState(false);
  const hasProject = useProjectStore((s) => !!s.project);
  // The whole project is only needed to name the issues, while the list is open.
  const project = useProjectStore((s) => (listOpen ? s.project : null));
  const listRef = useRef<HTMLDivElement>(null);

  const validationLabel = () => {
    if (!validationResult) return null;
    const { valid, errors, warnings } = validationResult;
    if (valid && warnings.length === 0) return { text: "✓ Valid", color: "text-fw-success" };
    if (!valid) return { text: `✗ ${errors.length} error${errors.length !== 1 ? "s" : ""}`, color: "text-fw-error" };
    return { text: `⚠ ${warnings.length} warning${warnings.length !== 1 ? "s" : ""}`, color: "text-fw-warning" };
  };

  const vl = validationLabel();

  const issueCount = validationResult ? validationResult.errors.length + validationResult.warnings.length : 0;
  // Each target looks its entity up in the whole project, so the list is only
  // worked out while it is open, not on every edit.
  const issues = useMemo(() => {
    if (!validationResult || !listOpen) return [];
    return [
      ...validationResult.errors.map((issue) => ({ issue, severity: "error" as const })),
      ...validationResult.warnings.map((issue) => ({ issue, severity: "warning" as const })),
    ].map((entry) => ({ ...entry, target: describeIssueTarget(entry.issue, project) }));
  }, [validationResult, project, listOpen]);

  // Nothing left to show: close the list.
  useEffect(() => {
    if (issueCount === 0) setListOpen(false);
  }, [issueCount]);

  useEffect(() => {
    if (!listOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!listRef.current?.contains(e.target as Node)) setListOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setListOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [listOpen]);

  return (
    <div className="fw-chrome h-7 bg-fw-panel border-t border-fw-border flex items-center px-3 gap-4 shrink-0">
      <div className="relative flex items-center gap-2" ref={listRef}>
        {vl ? (
          issueCount > 0 ? (
            <button
              onClick={() => setListOpen((v) => !v)}
              aria-expanded={listOpen}
              title="Show warnings"
              className={`text-xs ${vl.color} hover:underline`}
            >
              {vl.text}
            </button>
          ) : (
            <span className={`text-xs ${vl.color}`}>{vl.text}</span>
          )
        ) : (
          <span className="text-xs text-fw-muted/50">—</span>
        )}

        {listOpen && (
          <div className="absolute left-0 bottom-full mb-2 z-50 w-[420px] max-w-[90vw] bg-fw-panel border border-fw-border rounded shadow-lg flex flex-col max-h-[50vh]">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-fw-border">
              <span className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider">
                Problems ({issues.length})
              </span>
              <button
                onClick={() => setListOpen(false)}
                className="text-xs text-fw-muted hover:text-fw-text"
                title="Close"
              >
                ✕
              </button>
            </div>
            <ul className="overflow-y-auto py-1">
              {issues.map(({ issue, severity, target }, i) => {
                const content = (
                  <>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className={severity === "error" ? "text-fw-error" : "text-fw-warning"}>
                        {severity === "error" ? "✗" : "⚠"}
                      </span>
                      <span className="font-medium text-fw-text truncate">{target.label}</span>
                    </div>
                    <div className="text-[11px] text-fw-muted pl-4 break-words">{issue.message}</div>
                  </>
                );
                return (
                  <li key={`${severity}-${issue.code}-${issue.entityId ?? ""}-${i}`}>
                    {target.go ? (
                      <button
                        onClick={() => {
                          target.go!();
                          setListOpen(false);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-fw-bg transition-colors"
                        title="Go to element"
                      >
                        {content}
                      </button>
                    ) : (
                      <div className="px-3 py-1.5">{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <FocusToggle />

      <div className="flex-1" />

      {hasProject && (
        <button
          onClick={() => useSearchStore.getState().openWindow()}
          title="Search the whole project (Ctrl+F)"
          aria-label="Search the project"
          className="text-fw-muted hover:text-fw-text transition-colors"
        >
          <Search size={12} />
        </button>
      )}
      {lastSaved && <LastSaved at={lastSaved} />}
      {saveStatus === "failed" && (
        <span className="text-xs text-fw-error">Save failed</span>
      )}

      <VersionLabel />
    </div>
  );
}

/**
 * Focus (issue #123): hides the side panels so the conversation, document,
 * location or board in the middle fills the window. Icon only; the name
 * slides out on hover.
 */
function FocusToggle() {
  const focusMode = useSettingsStore((s) => s.focusMode);
  const Icon = focusMode ? Minimize2 : Maximize2;
  const hint = focusMode ? "Leave focus: show the side panels" : "Focus: hide the side panels";
  return (
    <button
      onClick={toggleFocusMode}
      aria-pressed={focusMode}
      aria-label="Focus"
      title={`${hint} (Ctrl+Shift+F)`}
      className={`fw-focus-toggle flex items-center text-xs transition-colors ${
        focusMode ? "text-fw-accent hover:text-fw-accent-hover" : "text-fw-muted hover:text-fw-text"
      }`}
    >
      <Icon key={String(focusMode)} size={12} className="fw-pop-in" />
      <span className="fw-focus-label">Focus</span>
    </button>
  );
}

const MINUTE = 60_000;

/**
 * Text color for the "Last saved" label: yellow after 30 minutes, orange
 * after 1 hour, red after 2 hours. Only for whoever owns the save (alone or
 * hosting); guests can't save the room, so the warning isn't theirs.
 */
export function lastSavedColor(elapsedMs: number, ownsSave: boolean): string {
  if (!ownsSave || elapsedMs < 30 * MINUTE) return "text-fw-muted/70";
  if (elapsedMs < 60 * MINUTE) return "text-yellow-400";
  if (elapsedMs < 120 * MINUTE) return "text-orange-400";
  return "text-fw-error";
}

function LastSaved({ at }: { at: Date }) {
  // Offline, the role is "host" too: you own your project.
  const ownsSave = useMyRole() === "host";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [at]);

  const elapsed = now - at.getTime();
  const minutes = Math.floor(elapsed / MINUTE);
  const title =
    ownsSave && minutes >= 30
      ? `Not saved for ${minutes >= 120 ? `${Math.floor(minutes / 60)} hours` : `${minutes} minutes`}`
      : undefined;
  return (
    <span className={`text-xs transition-colors ${lastSavedColor(elapsed, ownsSave)}`} title={title}>
      Last saved {at.toLocaleTimeString()}
    </span>
  );
}

/**
 * The app version. When an update is out it becomes a link to the release, or,
 * where the desktop app can update itself, a button that downloads it and then
 * restarts into it.
 */
function VersionLabel() {
  const update = useUpdateStore((s) => (s.status === "available" ? s.update : null));
  const canInstall = useUpdateStore((s) => Boolean(s.support?.canInstall));
  const install = useUpdateStore((s) => s.install);
  const download = useUpdateStore((s) => s.download);
  const restart = useUpdateStore((s) => s.restart);
  const linkClass = "fw-pop-in text-xs text-fw-accent hover:underline";
  if (install.status === "ready" && install.version)
    return (
      <button onClick={() => void restart()} className={linkClass} title="Quit, install the update and start Freewrite again">
        Restart to update to {install.version}
      </button>
    );
  if (!update) return <span className="text-xs text-fw-muted/50">Freewrite {APP_VERSION}</span>;
  if (canInstall && install.status === "downloading")
    return (
      <span className="text-xs text-fw-muted" aria-live="polite">
        Downloading Freewrite {update.version}… {Math.round(install.percent)}%
      </span>
    );
  if (canInstall && install.status !== "failed")
    return (
      <button
        onClick={() => void download()}
        className={linkClass}
        title={`Download Freewrite ${update.version}; it installs when you quit or restart`}
      >
        Freewrite {APP_VERSION} · install {update.version}
      </button>
    );
  return (
    <a
      href={update.url}
      target="_blank"
      rel="noreferrer"
      className={linkClass}
      title={`Open the Freewrite ${update.version} release page on GitHub`}
    >
      Freewrite {APP_VERSION} · {update.version} available
    </a>
  );
}

