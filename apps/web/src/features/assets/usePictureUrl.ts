import { useEffect, useState } from "react";
import { findAssetFile, isWebAddress, pictureKey, type ActorPicture, type AssetIndex, type PictureFiles } from "@freewrite/core";
import { assetFileUrl, useAssetFolder } from "./assetFolder";

/** The picture stored in the project for this one, under its name or its Unity reference. */
function storedPicture(picture: ActorPicture, files: PictureFiles | undefined): string | null {
  if (!files) return null;
  return files[pictureKey(picture)]?.url ?? (picture.guid ? files[`guid:${picture.guid}`]?.url : undefined) ?? null;
}

/** Where a picture comes from: the project, the web, the assets folder, or nowhere. */
export type PictureSource = "project" | "web" | "folder" | "missing";

export function pictureSource(picture: ActorPicture, files: PictureFiles | undefined, index: AssetIndex | null): PictureSource {
  if (storedPicture(picture, files)) return "project";
  if (isWebAddress(picture.name)) return "web";
  return index && findAssetFile(index, picture, "image") ? "folder" : "missing";
}

/** Address to show a picture from, or null while it loads or when there is none. */
export function usePictureUrl(picture: ActorPicture | null | undefined, files: PictureFiles | undefined): string | null {
  const index = useAssetFolder((s) => s.index);
  const name = picture?.name ?? "";
  const guid = picture?.guid;
  const direct = picture ? storedPicture(picture, files) ?? (isWebAddress(name) ? name : null) : null;
  const [found, setFound] = useState<string | null>(null);

  useEffect(() => {
    setFound(null);
    if (direct || !index || !(name || guid)) return;
    let live = true;
    void assetFileUrl(index, { name, guid }, "image").then((url) => live && setFound(url));
    return () => {
      live = false;
    };
  }, [direct, index, name, guid]);

  return direct ?? found;
}
