// The project's assets folder: a folder on this computer (a Unity project's
// Assets, or just a folder of pictures) whose files stand in for the paths in
// the project. Nothing is copied: files are read when they are shown. The
// folder is remembered per project where the browser can reopen it (Chromium,
// desktop app); elsewhere it lasts until the page closes.
import { create } from "zustand";
import {
  actorPictures,
  findAssetFile,
  indexAssetFiles,
  isAssetOfKind,
  readMetaGuid,
  type AssetFile,
  type AssetIndex,
  type AssetKind,
  type Project,
} from "@freewrite/core";
import { toast } from "../../stores/feedbackStore";

const DB_NAME = "freewrite-asset-folders";
const STORE = "folders";
/** Unity folders that never hold source assets. */
const SKIPPED_FOLDERS = new Set(["library", "temp", "logs", "obj", "node_modules"]);
/** A folder this big is surely the wrong one (a whole drive). */
const MAX_FILES = 200_000;

interface FolderFile extends AssetFile {
  open: () => Promise<File>;
}

type DirectoryHandle = FileSystemDirectoryHandle & {
  values: () => AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>;
  queryPermission?: (o: { mode: "read" }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: "read" }) => Promise<PermissionState>;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function remember(key: string, handle: DirectoryHandle | null): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      if (handle) tx.objectStore(STORE).put(handle, key);
      else tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Private mode or no IndexedDB: the folder lasts for this session.
  }
}

async function recall(key: string): Promise<DirectoryHandle | null> {
  try {
    const db = await openDb();
    const handle = await new Promise<DirectoryHandle | null>((resolve, reject) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as DirectoryHandle | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
}

/** A DS4U .asset file gets a new project id each time it is opened: go by its name. */
function folderKey(project: Project): string {
  return project.metadata.exportSettings?.source === "DS4U_Asset" ? `asset:${project.project.name}` : project.project.id;
}

const isMedia = (path: string) => isAssetOfKind(path, "image") || isAssetOfKind(path, "audio");
const isSkipped = (folder: string) => folder.startsWith(".") || SKIPPED_FOLDERS.has(folder.toLowerCase());

async function walk(dir: DirectoryHandle, prefix: string, out: Map<string, () => Promise<File>>): Promise<void> {
  for await (const child of dir.values()) {
    if (out.size > MAX_FILES) throw new Error("That folder has too many files. Pick the one that holds the pictures.");
    if (child.kind === "directory") {
      if (!isSkipped(child.name)) await walk(child as DirectoryHandle, `${prefix}${child.name}/`, out);
    } else if (isMedia(child.name) || child.name.endsWith(".meta")) {
      out.set(prefix + child.name, () => (child as FileSystemFileHandle).getFile());
    }
  }
}

/** Reads the GUIDs of the folder's files, only when the project refers to some. */
async function buildIndex(files: Map<string, () => Promise<File>>, wantGuids: boolean): Promise<{ index: AssetIndex<FolderFile>; count: number }> {
  const media: FolderFile[] = [...files].filter(([path]) => isMedia(path)).map(([path, open]) => ({ path, open }));
  if (wantGuids) {
    const withMeta = media.filter((f) => files.has(`${f.path}.meta`));
    for (let i = 0; i < withMeta.length; i += 64) {
      await Promise.all(
        withMeta.slice(i, i + 64).map(async (f) => {
          try {
            f.guid = readMetaGuid(await (await files.get(`${f.path}.meta`)!()).slice(0, 1024).text());
          } catch {
            // Unreadable .meta: the file can still be found by name.
          }
        })
      );
    }
  }
  return { index: indexAssetFiles(media), count: media.length };
}

interface AssetFolderState {
  /** Project the folder belongs to (folderKey). */
  key: string | null;
  status: "none" | "loading" | "locked" | "ready";
  name: string;
  /** Pictures and sounds found. */
  count: number;
  index: AssetIndex<FolderFile> | null;
  handle: DirectoryHandle | null;
}

const EMPTY: Omit<AssetFolderState, "key"> = { status: "none", name: "", count: 0, index: null, handle: null };

export const useAssetFolder = create<AssetFolderState>(() => ({ key: null, ...EMPTY }));

/** Object URLs made for the current folder's files. */
let urls = new Map<string, Promise<string>>();

function clearUrls() {
  for (const url of urls.values()) void url.then(URL.revokeObjectURL, () => {});
  urls = new Map();
}

async function load(project: Project, name: string, handle: DirectoryHandle | null, list: () => Promise<Map<string, () => Promise<File>>>) {
  const key = folderKey(project);
  const before = useAssetFolder.getState();
  useAssetFolder.setState({ key, ...EMPTY, status: "loading", name, handle });
  try {
    const wantGuids = project.actors.some((a) => actorPictures(a).some((p) => p.guid));
    const built = await buildIndex(await list(), wantGuids);
    // Another project was opened (or another folder picked) meanwhile.
    const now = useAssetFolder.getState();
    if (now.key !== key || now.handle !== handle) return;
    clearUrls();
    useAssetFolder.setState({ status: "ready", index: built.index, count: built.count });
  } catch (e) {
    if (useAssetFolder.getState().key === key) useAssetFolder.setState(before.key === key ? before : { key, ...EMPTY });
    throw e;
  }
}

function loadHandle(project: Project, handle: DirectoryHandle) {
  return load(project, handle.name, handle, async () => {
    const files = new Map<string, () => Promise<File>>();
    await walk(handle, "", files);
    return files;
  });
}

/** Brings back the project's folder, if the browser still allows it without asking. */
export async function restoreAssetFolder(project: Project): Promise<void> {
  const key = folderKey(project);
  if (useAssetFolder.getState().key === key) return;
  clearUrls();
  useAssetFolder.setState({ key, ...EMPTY });
  const handle = await recall(key);
  if (!handle || useAssetFolder.getState().key !== key || useAssetFolder.getState().status !== "none") return;
  const allowed = !handle.queryPermission || (await handle.queryPermission({ mode: "read" })) === "granted";
  if (useAssetFolder.getState().key !== key) return;
  if (!allowed) {
    useAssetFolder.setState({ status: "locked", name: handle.name, handle });
    return;
  }
  // Moved or deleted since: same as having none.
  await loadHandle(project, handle).catch(() => {});
}

/** Asks the browser for the remembered folder again. Must run from a click. */
export async function unlockAssetFolder(project: Project): Promise<void> {
  const { handle } = useAssetFolder.getState();
  if (!handle?.requestPermission) return;
  try {
    if ((await handle.requestPermission({ mode: "read" })) === "granted") await loadHandle(project, handle);
  } catch (e) {
    toast(`Couldn't read the folder "${handle.name}": ${(e as Error).message}`, "error");
  }
}

function pickWithInput(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.setAttribute("webkitdirectory", "");
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/** Lets the user pick the project's folder. Must run from a click. */
export async function chooseAssetFolder(project: Project): Promise<void> {
  const picker = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<DirectoryHandle> }).showDirectoryPicker;
  try {
    if (picker) {
      const handle = await picker.call(window, { id: "freewrite-assets", mode: "read" });
      await loadHandle(project, handle);
      await remember(folderKey(project), handle);
    } else {
      const picked = await pickWithInput();
      if (!picked.length) return;
      await load(project, picked[0].webkitRelativePath.split("/")[0] || "Folder", null, async () => {
        const files = new Map<string, () => Promise<File>>();
        for (const file of picked) {
          const [, ...path] = file.webkitRelativePath.split("/");
          if (!path.slice(0, -1).some(isSkipped)) files.set(path.join("/"), async () => file);
        }
        return files;
      });
    }
    const { count, name } = useAssetFolder.getState();
    if (!count) toast(`No pictures found in "${name}".`, "info");
  } catch (e) {
    if ((e as Error).name !== "AbortError") toast(`Couldn't read that folder: ${(e as Error).message}`, "error");
  }
}

/** Address of a folder file for an <img> or <audio>, or null when the folder doesn't have it. */
export async function assetFileUrl(
  index: AssetIndex<FolderFile>,
  ref: { name?: string; guid?: string },
  kind: AssetKind
): Promise<string | null> {
  const file = findAssetFile(index, ref, kind);
  if (!file) return null;
  let url = urls.get(file.path);
  if (!url) {
    url = file.open().then((f) => URL.createObjectURL(f));
    urls.set(file.path, url);
  }
  return url.catch(() => null);
}
