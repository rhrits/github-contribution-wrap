"use client";

import { useEffect, useState } from "react";
import { ensureFonts, loadAvatar } from "@/engine";
import { avatarProxyUrl } from "@/lib/github/avatar";
import { CANVAS_FONTS } from "@/lib/fonts";

let fontsPromise: Promise<void> | null = null;
const avatars = new Map<string, Promise<CanvasImageSource | null>>();

function fontsReady() {
  fontsPromise ??= ensureFonts(CANVAS_FONTS);
  return fontsPromise;
}

function avatarFor(url: string) {
  if (!url) return Promise.resolve(null);
  const proxied = avatarProxyUrl(url, 256);
  let job = avatars.get(proxied);
  if (!job) {
    job = loadAvatar(proxied);
    avatars.set(proxied, job);
  }
  return job;
}

type Assets = { ready: boolean; avatar: CanvasImageSource | null };

/**
 * Fonts + the CORS-clean avatar bitmap, shared (and cached for the page lifetime) by the story
 * player, the studio stage, thumbnails and exports. `ready` flips once both settled; the avatar
 * resolves null when it can't be loaded and cards fall back to initials.
 */
export function useEngineAssets(avatarUrl: string): Assets {
  const [assets, setAssets] = useState<Assets & { url: string }>({ ready: false, avatar: null, url: "" });
  useEffect(() => {
    let alive = true;
    Promise.all([fontsReady(), avatarFor(avatarUrl)]).then(([, avatar]) => {
      if (alive) setAssets({ ready: true, avatar, url: avatarUrl });
    });
    return () => {
      alive = false;
    };
  }, [avatarUrl]);
  return assets.url === avatarUrl ? assets : { ready: false, avatar: null };
}
