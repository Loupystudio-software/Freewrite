// One way in for every "open a file" path: the sidebar button, the welcome
// page's buttons, recent/pinned files and drag-and-drop.
import { deserialize, importEntryProjectFromDS4UAsset } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { toast } from "../../stores/feedbackStore";
import { playUiSound } from "../audio/uiSounds";
import { confirmReplaceProject } from "../project/replaceProject";
import { openProjectFile } from "../storage/fileSystemAccess";
import { flushQuickNotes } from "./quickNotes";
import { recordProject, recordRecent, readRecent, type RecentFile } from "./recentFiles";

export function isOpenableFileName(name: string): boolean {
  return /\.(json|asset)$/i.test(name);
}

export function isAbort(e: unknown): boolean {
  const err = e as Error | undefined;
  return err?.name === "AbortError" || err?.message === "AbortError";
}

/**
 * Loads file contents as the current project, after asking about unsaved
 * changes to the open one. Resolves false when that one stays. Throws on a bad file.
 */
export async function loadFileContents(raw: string, name: string, handle: FileSystemFileHandle | null): Promise<boolean> {
  const store = useProjectStore.getState();
  if (name.toLowerCase().endsWith(".asset")) {
    // A DS4U database opens as a new, unsaved Freewrite project; it goes
    // back to Unity with Export/Import > Download .asset.
    const { project, warnings } = importEntryProjectFromDS4UAsset(raw);
    if (!(await confirmReplaceProject(name))) return false;
    store.openUnsaved(project);
    if (warnings.length) toast(`Opened with ${warnings.length} warning(s): ${warnings[0]}`, "warning");
    void recordRecent({
      key: `asset:${name}`,
      name: name.replace(/\.asset$/i, ""),
      fileName: name,
      kind: "asset",
      handle,
      snapshot: handle ? null : raw,
      counts: {
        conversations: project.conversations.length,
        documents: project.documents?.length ?? 0,
        locations: project.locations?.length ?? 0,
      },
    });
    return true;
  }
  // Checked before asking, so a bad file never costs a session or a save.
  if (useProjectStore.getState().project) deserialize(raw);
  if (!(await confirmReplaceProject(name))) return false;
  store.loadProject(raw);
  if (handle) {
    // Recorded by initRecentFiles when the handle lands.
    store.setFileHandle(handle);
  } else {
    const project = useProjectStore.getState().project;
    if (project) void recordProject(project, name, null, raw);
  }
  return true;
}

function reportFailure(e: unknown): void {
  if (isAbort(e)) return;
  playUiSound("error");
  toast(`Failed to open project: ${(e as Error).message}`, "error");
}

/** The open-file picker, then load. */
export async function pickAndOpenFile(): Promise<void> {
  try {
    void flushQuickNotes(); // Done long before a file is picked.
    const { raw, handle, name } = await openProjectFile();
    await loadFileContents(raw, name, handle);
  } catch (e) {
    reportFailure(e);
  }
}

/** Reopens a recent or pinned file (call from a click: it may ask for access). */
export async function openRecentFile(entry: RecentFile): Promise<boolean> {
  try {
    await flushQuickNotes(); // It may be this very file.
    const { raw, handle, fromSnapshot } = await readRecent(entry);
    if (!(await loadFileContents(raw, entry.fileName, handle))) return false;
    playUiSound("open");
    if (fromSnapshot) toast(`Opened the copy of "${entry.fileName}" kept by this browser. Save it to write a file.`, "info");
    return true;
  } catch (e) {
    reportFailure(e);
    return false;
  }
}

type HandleItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };

/**
 * Reads what a drop carries. Must run inside the drop event itself: the
 * browser empties the DataTransfer once the handler returns.
 */
export function takeDroppedFile(data: DataTransfer | null): { file: File | null; handle: Promise<FileSystemHandle | null> | null } {
  const item = (data?.items?.[0] ?? null) as HandleItem | null;
  const file = item?.kind === "file" ? item.getAsFile() : data?.files?.[0] ?? null;
  let handle: Promise<FileSystemHandle | null> | null = null;
  try {
    handle = item?.getAsFileSystemHandle ? item.getAsFileSystemHandle() : null;
  } catch {
    handle = null;
  }
  return { file, handle };
}

/** Opens a dropped file. Uses its handle when the browser gives one, so saves go back to it. */
export async function openDroppedFile(dropped: ReturnType<typeof takeDroppedFile>): Promise<boolean> {
  const { file } = dropped;
  if (!file || !isOpenableFileName(file.name)) {
    playUiSound("error");
    toast("Drop a Freewrite project (.json) or a Dialogue System database (.asset).", "warning");
    return false;
  }
  let handle: FileSystemFileHandle | null = null;
  try {
    const h = await dropped.handle;
    if (h && h.kind === "file") handle = h as FileSystemFileHandle;
  } catch {
    handle = null; // Opens fine without one; it just won't save in place.
  }
  try {
    await flushQuickNotes();
    // Read through the handle: a File taken before a save can't be read after it.
    const current = handle ? await handle.getFile() : file;
    if (!(await loadFileContents(await current.text(), file.name, handle))) return false;
    playUiSound("open");
    return true;
  } catch (e) {
    reportFailure(e);
    return false;
  }
}
