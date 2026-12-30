import { useEffect, useRef, useState } from "react";
import { FolderOpen, ImagePlus, ImageOff, Plus, Trash2 } from "lucide-react";
import { actorPictures, isWebAddress, pictureKey, renameActorPicture, type Actor, type ActorPicture, type Project } from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { toast } from "../../stores/feedbackStore";
import { imageFileToData } from "../../features/drawing/mediaFiles";
import { chooseAssetFolder, restoreAssetFolder, unlockAssetFolder, useAssetFolder } from "../../features/assets/assetFolder";
import { pictureSource, usePictureUrl, type PictureSource } from "../../features/assets/usePictureUrl";

/** Longest side of a portrait stored in the project. */
const MAX_PORTRAIT_SIDE = 768;
/** GIFs and SVGs are stored as they are, so they need a limit. */
const MAX_STORED_LENGTH = 4 * 1024 * 1024;

const SOURCE_TEXT: Record<PictureSource, string> = {
  project: "Stored in the project",
  web: "Loaded from the web",
  folder: "Found in the assets folder",
  missing: "No picture found: pick one, or choose a folder below",
};

/** The file's name, numbered when another picture has it: two actors can each have a "neutral.png". */
function freeName(fileName: string, project: Project): string {
  const taken = new Set([
    ...Object.keys(project.pictureFiles ?? {}),
    ...project.actors.flatMap((a) => actorPictures(a).map(pictureKey)),
  ]);
  const dot = fileName.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [fileName.slice(0, dot), fileName.slice(dot)] : [fileName, ""];
  let name = fileName;
  for (let n = 2; taken.has(pictureKey({ name })); n++) name = `${stem} (${n})${ext}`;
  return name;
}

/** An actor's portrait and other pictures, numbered as [pic=N] counts them. */
export function ActorPicturesEditor({ actor, project }: { actor: Actor; project: Project }) {
  const pictures = actorPictures(actor);
  const { status, name, count } = useAssetFolder();
  const fileInput = useRef<HTMLInputElement>(null);
  const pickingFor = useRef<ActorPicture | null>(null);

  useEffect(() => {
    void restoreAssetFolder(project);
  }, [project]);

  const rows: ActorPicture[] = pictures.length ? pictures : [{ number: 1, name: "" }];
  // [pic=N] follows Unity's own list for these: names can't be added past it.
  const fromUnity = pictures.some((p) => p.guid);

  const pick = (picture: ActorPicture) => {
    pickingFor.current = picture;
    fileInput.current?.click();
  };

  const onFile = async (file: File | undefined) => {
    const picture = pickingFor.current;
    if (!file || !picture?.number) return;
    try {
      const { url } = await imageFileToData(file, MAX_PORTRAIT_SIDE);
      if (url.length > MAX_STORED_LENGTH) {
        toast("That picture is too big to store in the project (3 MB at most).", "error");
        return;
      }
      // A web address would keep winning over its file name, so the file replaces it.
      const keepName = picture.name && !isWebAddress(picture.name);
      const { updateActor, setPictureFile, project: current } = useProjectStore.getState();
      // Someone else may have changed the actor while the file was read.
      const latest = current?.actors.find((a) => a.id === actor.id);
      if (!current || !latest) return;
      const next = keepName || (!picture.name && picture.guid) ? picture : { ...picture, name: freeName(file.name, current) };
      if (next !== picture) updateActor(actor.id, renameActorPicture(latest, picture.number, next.name));
      setPictureFile(pictureKey(next), { name: file.name, url });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const rename = (picture: ActorPicture, value: string) => {
    if (!picture.number || value === picture.name) return;
    const { updateActor, setPictureFile, project: current } = useProjectStore.getState();
    const stored = picture.name ? current?.pictureFiles?.[pictureKey(picture)] : undefined;
    updateActor(actor.id, renameActorPicture(actor, picture.number, value));
    // A picture stored under the old name follows the new one.
    const key = pictureKey({ name: value });
    if (stored && key && !isWebAddress(value) && !current?.pictureFiles?.[key]) setPictureFile(key, stored);
    else useProjectStore.getState().pruneActorPictures();
  };

  const button =
    "flex items-center gap-1 text-[11px] px-2 py-0.5 bg-fw-panel border border-fw-border rounded hover:bg-fw-bg text-fw-accent transition-colors disabled:opacity-50";

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-semibold text-fw-muted uppercase tracking-wider">Portrait & Pictures</span>
        {!fromUnity && pictures.length > 0 && (
          <button className={button} onClick={() => pick({ number: pictures.length + 1, name: "" })} title={`Add [pic=${pictures.length + 1}]`}>
            <Plus size={11} />
            Add picture
          </button>
        )}
      </div>
      <div className="space-y-1.5">
        {rows.map((picture) => (
          <PictureRow
            key={picture.number}
            picture={picture}
            project={project}
            onPick={() => pick(picture)}
            onRename={(value) => rename(picture, value)}
          />
        ))}
      </div>
      <div className="mt-1.5 flex items-center gap-2 text-[10px] text-fw-muted">
        <span className="flex-1 leading-snug">
          1 is the portrait; use the others with [pic=2] or SetPortrait().{" "}
          {status === "loading"
            ? `Looking through "${name}"…`
            : status === "ready"
              ? `Assets folder: "${name}", ${count} ${count === 1 ? "file" : "files"}.`
              : status === "locked"
                ? `Your browser needs your permission to read "${name}" again.`
                : "Unity paths show once you choose the folder that holds the files."}
        </span>
        <button
          className={`${button} shrink-0`}
          disabled={status === "loading"}
          onClick={() => void (status === "locked" ? unlockAssetFolder(project) : chooseAssetFolder(project))}
          title="Files are matched by name, in subfolders too. They stay on this computer."
        >
          <FolderOpen size={11} />
          {status === "locked" ? "Allow" : status === "ready" ? "Change folder…" : "Choose folder…"}
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label="Picture file"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function PictureRow({
  picture,
  project,
  onPick,
  onRename,
}: {
  picture: ActorPicture;
  project: Project;
  onPick: () => void;
  onRename: (value: string) => void;
}) {
  const index = useAssetFolder((s) => s.index);
  const url = usePictureUrl(picture, project.pictureFiles);
  const [failed, setFailed] = useState<string | null>(null);
  const [draft, setDraft] = useState(picture.name);
  useEffect(() => setDraft(picture.name), [picture.name]);

  const empty = !picture.name && !picture.guid;
  const broken = !!url && url === failed;
  const source = pictureSource(picture, project.pictureFiles, index);
  const hint = empty ? "No picture yet" : broken ? "This picture couldn't be loaded" : SOURCE_TEXT[source];
  // Past the portrait, only names Freewrite holds can change; the rest is Unity's list.
  const readOnly = !picture.name && picture.number !== 1;

  return (
    <div className="flex items-center gap-2">
      <span className="w-4 text-right text-[11px] font-mono text-fw-muted">{picture.number}</span>
      <button
        onClick={onPick}
        title={`${hint}. Click to pick a picture file.`}
        aria-label={`Pick picture ${picture.number}`}
        className="w-10 h-10 shrink-0 rounded border border-fw-border bg-fw-panel hover:border-fw-accent overflow-hidden flex items-center justify-center text-fw-muted transition-colors"
      >
        {url && !broken ? (
          <img
            src={url}
            alt=""
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setFailed(url)}
            className="w-full h-full object-cover object-top"
          />
        ) : empty ? (
          <ImagePlus size={14} />
        ) : (
          <ImageOff size={14} />
        )}
      </button>
      <input
        type="text"
        aria-label={`Path or address of picture ${picture.number}`}
        placeholder={picture.guid ? "Picture set in Unity" : "e.g. Assets/Portraits/Hero.png or https://…"}
        value={draft}
        readOnly={readOnly}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => onRename(draft.trim())}
        onKeyDown={(e) => {
          if (e.key === "Enter") onRename(draft.trim());
        }}
        className="flex-1 min-w-0 bg-fw-panel border border-fw-border rounded px-2.5 py-1.5 text-xs text-fw-text focus:outline-none focus:border-fw-accent font-mono"
      />
      {picture.name && (
        <button onClick={() => onRename("")} className="p-1 text-fw-muted hover:text-red-400 transition-colors" title="Remove this picture">
          <Trash2 size={13} />
        </button>
      )}
    </div>
  );
}
