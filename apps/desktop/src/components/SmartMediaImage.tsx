import { memo, useEffect, useState } from "react";
import {
  ensureMediaCached,
  isMediaAlreadyWarm,
  markMediaDecoded,
  resolveCachedMediaSrcSync,
} from "../lib/media-cache.ts";
import { sanitizeTrustedMediaUrl } from "../lib/media-utils.ts";

export interface SmartMediaImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  wrapperClassName?: string;
  loading?: "lazy" | "eager";
  priority?: boolean;
  showShimmer?: boolean;
  onImageError?: () => void;
}

/**
 * Local-first image component wired into Keepframe Smart Media Cache 2.0.
 * - Immediately serves cached disk images (`kfmedia://`) without shimmer flicker.
 * - Smoothly reveals uncached remote images with an Obsidian shimmer placeholder.
 * - Triggers single-flight background disk caching for future 0ms reopens.
 */
export const SmartMediaImage = memo(function SmartMediaImage({
  src,
  alt,
  className = "",
  wrapperClassName = "",
  loading = "lazy",
  priority = false,
  showShimmer = true,
  onImageError,
}: SmartMediaImageProps) {
  const safeRemote = sanitizeTrustedMediaUrl(src);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() =>
    resolveCachedMediaSrcSync(safeRemote),
  );
  const [loaded, setLoaded] = useState<boolean>(() => isMediaAlreadyWarm(safeRemote));
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setErrored(false);
    const immediate = resolveCachedMediaSrcSync(safeRemote);
    setResolvedSrc(immediate);
    setLoaded(isMediaAlreadyWarm(safeRemote));

    if (!safeRemote) return;
    let active = true;
    void ensureMediaCached(safeRemote).then((cachedUrl) => {
      if (active && cachedUrl && cachedUrl !== immediate) {
        setResolvedSrc(cachedUrl);
      }
    });
    return () => {
      active = false;
    };
  }, [safeRemote]);

  if (!safeRemote || !resolvedSrc || errored) {
    return null;
  }

  return (
    <span className={`relative block h-full w-full overflow-hidden ${wrapperClassName}`}>
      {showShimmer && !loaded ? (
        <span aria-hidden="true" className="kf-shimmer absolute inset-0 block" />
      ) : null}
      <img
        src={resolvedSrc}
        alt={alt}
        loading={priority ? "eager" : loading}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => {
          markMediaDecoded(safeRemote);
          setLoaded(true);
        }}
        onError={() => {
          // If local kfmedia:// file was evicted mid-render, fall back cleanly to remote HTTPS URL once.
          if (resolvedSrc !== safeRemote) {
            setResolvedSrc(safeRemote);
          } else {
            setErrored(true);
            onImageError?.();
          }
        }}
        className={`${className} transition-opacity duration-200 ease-out ${
          loaded ? "opacity-100" : "opacity-0"
        }`}
      />
    </span>
  );
});
