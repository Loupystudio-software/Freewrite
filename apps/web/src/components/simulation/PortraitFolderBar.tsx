import { useEffect, useMemo } from "react";
import { FolderOpen } from "lucide-react";
import { actorPictures, type Conversation, type Project } from "@freewrite/core";
import { chooseAssetFolder, restoreAssetFolder, unlockAssetFolder, useAssetFolder } from "../../features/assets/assetFolder";
import { shownActorName } from "../../features/naming/actorNames";
import { pictureSource } from "../../features/assets/usePictureUrl";

/** Which portraits of the conversation have no picture yet, and the folder to look for them in. */
export function PortraitFolderBar({ project, conversation }: { project: Project; conversation: Conversation }) {
  const { status, name, index } = useAssetFolder();
  useEffect(() => {
    void restoreAssetFolder(project);
  }, [project]);

  const { missing, needsFolder } = useMemo(() => {
    const ids = new Set([conversation.actorId, ...conversation.entries.map((e) => e.actorId)]);
    const missing: string[] = [];
    let needsFolder = false;
    for (const actor of project.actors.filter((a) => ids.has(a.id)))
      for (const picture of actorPictures(actor)) {
        const source = pictureSource(picture, project.pictureFiles, index);
        if (source === "missing") missing.push(`${shownActorName(actor)}: ${picture.name || `picture ${picture.number} (set in Unity)`}`);
        if (source === "missing" || source === "folder") needsFolder = true;
      }
    return { missing, needsFolder };
  }, [project.actors, project.pictureFiles, conversation, index]);

  // Web addresses and pictures stored in the project need no folder.
  if (!needsFolder) return null;
  const locked = status === "locked";
  return (
    <div className="bg-fw-bg/60 border-b border-fw-border px-4 py-1.5 flex items-center gap-2 text-[11px] text-fw-muted shrink-0">
      <FolderOpen size={13} className="shrink-0" />
      <span className="truncate" title={missing.join("\n")}>
        {status === "loading"
          ? `Looking through "${name}"…`
          : locked
            ? `Your browser needs your permission to read "${name}" again.`
            : missing.length
              ? `${missing.length} ${missing.length === 1 ? "portrait has" : "portraits have"} no picture${name ? ` in "${name}"` : ""}: ${missing.join(", ")}`
              : `Portraits from the folder "${name}"`}
      </span>
      <button
        disabled={status === "loading"}
        onClick={(e) => {
          // After a mouse click, Space should play the next line, not open the picker again.
          if (e.detail > 0) e.currentTarget.blur();
          void (locked ? unlockAssetFolder(project) : chooseAssetFolder(project));
        }}
        className="ml-auto shrink-0 px-2 py-0.5 rounded border border-fw-border text-fw-text hover:border-fw-accent disabled:opacity-50 transition-colors"
        title="Files are matched by name, in subfolders too. They stay on this computer."
      >
        {locked ? "Allow" : status === "ready" ? "Change folder…" : "Choose folder…"}
      </button>
    </div>
  );
}
