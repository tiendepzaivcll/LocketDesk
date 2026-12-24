import type { MomentItem } from "@keepframe/core";
import { useEffect, useState } from "react";
import { sanitizeTrustedMediaUrl } from "./media-utils.ts";
import {
  buildKfMediaUrl,
  cacheRemoteMedia,
  clearMediaCache as clearNativeMediaCache,
  isTauriRuntime,
  lookupCachedMediaKeys,
} from "./runtime.ts";

/** Cap in-memory URL caches so multi-day tray sessions never leak unbounded heap entries. */
const MAX_MEMORY_CACHE_ENTRIES = 1200;

/** Fast synchronous lookup of already-resolved local `kfmedia://` URLs (0ms reopen/remount). */
const resolvedUrlMap = new Map<string, string>();
/** Set of URLs decoded in browser memory during this session to suppress shimmer on remount. */
const decodedUrls = new Set<string>();
/** Single-flight in-progress cache downloads. */
const inflightMap = new Map<string, Promise<string | null>>();

function setBoundedResolvedUrl(remoteUrl: string, localUrl: string): void {
  if (!resolvedUrlMap.has(remoteUrl) && resolvedUrlMap.size >= MAX_MEMORY_CACHE_ENTRIES) {
    const oldest = resolvedUrlMap.keys().next().value;
    if (oldest !== undefined) resolvedUrlMap.delete(oldest);
  }
  resolvedUrlMap.set(remoteUrl, localUrl);
}

function addBoundedDecodedUrl(remoteUrl: string): void {
  if (!decodedUrls.has(remoteUrl) && decodedUrls.size >= MAX_MEMORY_CACHE_ENTRIES) {
    const oldest = decodedUrls.values().next().value;
    if (oldest !== undefined) decodedUrls.delete(oldest);
  }
  decodedUrls.add(remoteUrl);
}

const MAX_CONCURRENT_CACHE_JOBS = 4;
let activeJobs = 0;
const pendingQueue: Array<() => void> = [];

function runWithConcurrency<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeJobs += 1;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeJobs -= 1;
          const next = pendingQueue.shift();
          if (next) next();
        });
    };
    if (activeJobs < MAX_CONCURRENT_CACHE_JOBS) {
      start();
    } else {
      pendingQueue.push(start);
    }
  });
}

function scheduleIdle(cb: () => void): void {
  if (typeof window !== "undefined" && "requestIdleCallback" in window) {
    window.requestIdleCallback(() => cb(), { timeout: 1200 });
  } else {
    setTimeout(cb, 60);
  }
}

export function resolveCachedMediaSrcSync(remoteUrl: string | null | undefined): string | null {
  const safe = sanitizeTrustedMediaUrl(remoteUrl);
  if (!safe) return null;
  return resolvedUrlMap.get(safe) ?? safe;
}

export function isMediaAlreadyWarm(remoteUrl: string | null | undefined): boolean {
  const safe = sanitizeTrustedMediaUrl(remoteUrl);
  if (!safe) return false;
  return resolvedUrlMap.has(safe) || decodedUrls.has(safe);
}

export function markMediaDecoded(remoteUrl: string | null | undefined): void {
  const safe = sanitizeTrustedMediaUrl(remoteUrl);
  if (safe) {
    addBoundedDecodedUrl(safe);
  }
}

export function ensureMediaCached(remoteUrl: string | null | undefined): Promise<string | null> {
  const safe = sanitizeTrustedMediaUrl(remoteUrl);
  if (!safe) return Promise.resolve(null);

  const existing = resolvedUrlMap.get(safe);
  if (existing) return Promise.resolve(existing);

  const pending = inflightMap.get(safe);
  if (pending) return pending;

  const job = runWithConcurrency(async () => {
    if (isTauriRuntime()) {
      const key = await cacheRemoteMedia(safe);
      if (key) {
        const localUrl = buildKfMediaUrl(key);
        setBoundedResolvedUrl(safe, localUrl);
        return localUrl;
      }
      return safe;
    }

    // Browser dev preview: warm browser image decoder + HTTP cache silently
    if (typeof Image !== "undefined" && !decodedUrls.has(safe)) {
      await new Promise<void>((done) => {
        const img = new Image();
        img.referrerPolicy = "no-referrer";
        img.onload = () => {
          addBoundedDecodedUrl(safe);
          done();
        };
        img.onerror = () => done();
        img.src = safe;
      });
    }
    return safe;
  }).finally(() => {
    inflightMap.delete(safe);
  });

  inflightMap.set(safe, job);
  return job;
}

/**
 * Batch-hydrates local disk cache mappings for the provided URLs in a single Rust IPC call,
 * then warms any uncached thumbnails during browser idle periods.
 */
export async function warmMediaCacheForUrls(
  urls: readonly (string | null | undefined)[],
  backgroundWarmLimit = 18,
): Promise<void> {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    const safe = sanitizeTrustedMediaUrl(raw);
    if (safe && !seen.has(safe)) {
      seen.add(safe);
      unique.push(safe);
    }
  }
  if (unique.length === 0) return;

  const uncached: string[] = [];
  if (isTauriRuntime()) {
    const unknown = unique.filter((u) => !resolvedUrlMap.has(u)).slice(0, 120);
    if (unknown.length > 0) {
      const keys = await lookupCachedMediaKeys(unknown);
      for (let i = 0; i < unknown.length; i += 1) {
        const url = unknown[i];
        const key = keys[i];
        if (url && key) {
          setBoundedResolvedUrl(url, buildKfMediaUrl(key));
        } else if (url) {
          uncached.push(url);
        }
      }
    }
  } else {
    for (const u of unique) {
      if (!decodedUrls.has(u)) uncached.push(u);
    }
  }

  const toWarm = uncached.slice(0, backgroundWarmLimit);
  if (toWarm.length === 0) return;

  scheduleIdle(() => {
    for (const u of toWarm) {
      void ensureMediaCached(u);
    }
  });
}

/**
 * Resolves a remote image or short MP4/WebM video URL to a local `kfmedia://` disk-cached URL
 * (supporting HTTP 206 byte-range streaming) while immediately returning the safe URL during warm-up.
 */
export function useCachedMediaUrl(remoteUrl: string | null | undefined): string | null {
  const safe = sanitizeTrustedMediaUrl(remoteUrl);
  const [resolved, setResolved] = useState<string | null>(() => resolveCachedMediaSrcSync(safe));

  useEffect(() => {
    if (!safe) {
      setResolved(null);
      return;
    }
    const sync = resolveCachedMediaSrcSync(safe);
    setResolved(sync);
    if (!isTauriRuntime() || resolvedUrlMap.has(safe)) return;

    let active = true;
    void ensureMediaCached(safe).then((cached) => {
      if (active && cached) {
        setResolved(cached);
      }
    });
    return () => {
      active = false;
    };
  }, [safe]);

  return resolved;
}

/**
 * Predictive adjacent-frame prefetcher: when viewing moment `activeIndex`, quietly
 * warms high-res images & short videos for `i+1`, `i+2`, and `i-1` so arrow-key browsing feels 0ms instant.
 */
export function prefetchAdjacentMoments(moments: readonly MomentItem[], activeIndex: number): void {
  if (moments.length <= 1) return;
  const indices = [activeIndex + 1, activeIndex + 2, activeIndex - 1];
  const targets: string[] = [];
  for (const idx of indices) {
    const item = moments[idx];
    if (!item) continue;
    const full = sanitizeTrustedMediaUrl(item.imageUrl ?? item.thumbnailUrl);
    if (full) targets.push(full);
    if (isTauriRuntime()) {
      const vid = sanitizeTrustedMediaUrl(item.videoUrl);
      if (vid) targets.push(vid);
    }
  }
  if (targets.length === 0) return;

  scheduleIdle(() => {
    for (const url of targets) {
      void ensureMediaCached(url);
    }
  });
}

export async function clearSmartMediaCache(): Promise<void> {
  resolvedUrlMap.clear();
  decodedUrls.clear();
  await clearNativeMediaCache();
}
