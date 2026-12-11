import React, { useEffect, useState } from "react";

/**
 * Shows the first of `sources` that loads, or `fallback` when none does.
 * Lets art (mascot, logo) be dropped into public/welcome/ without code changes.
 */
export function ArtSlot({
  sources,
  alt,
  className,
  fallback,
  onClick,
  onLoad,
  title,
}: {
  sources: string[];
  alt: string;
  className?: string;
  fallback: React.ReactNode;
  onClick?: () => void;
  onLoad?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
  title?: string;
}) {
  const key = sources.join("|");
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [key]);
  if (index >= sources.length) return <>{fallback}</>;
  return (
    <img
      key={sources[index]}
      src={sources[index]}
      alt={alt}
      title={title}
      draggable={false}
      className={className}
      onClick={onClick}
      onLoad={onLoad}
      onError={() => setIndex((i) => i + 1)}
    />
  );
}
