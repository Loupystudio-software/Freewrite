import { useState } from "react";
import type { ActorPicture, PictureFiles } from "@freewrite/core";
import { usePictureUrl } from "../../features/assets/usePictureUrl";

/** The speaker's portrait beside a line, or their initial on their color when there is no usable picture. */
export function ActorPortrait({
  picture,
  files,
  name,
  initial,
  color,
}: {
  picture: ActorPicture | null | undefined;
  files: PictureFiles | undefined;
  name: string;
  initial: string;
  color: string;
}) {
  const url = usePictureUrl(picture, files);
  const [failed, setFailed] = useState<string | null>(null);

  return (
    <div className="w-16 shrink-0 flex justify-center">
      {url && url !== failed ? (
        <img
          src={url}
          alt={`Portrait of ${name}`}
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailed(url)}
          className="w-16 h-16 rounded-lg object-cover object-top border-2 bg-fw-bg shadow"
          style={{ borderColor: color }}
        />
      ) : (
        <div
          className="w-10 h-10 mt-3 rounded-full flex items-center justify-center text-base font-bold text-white shadow-sm"
          style={{ backgroundColor: color }}
        >
          {initial}
        </div>
      )}
    </div>
  );
}
