import type { FormatId } from "@/engine/types";

export type ShareTargetId =
  | "native"
  | "x"
  | "threads"
  | "whatsapp"
  | "linkedin"
  | "telegram"
  | "instagram"
  | "whatsapp-status"
  | "copy-link"
  | "download";

export type IntentTarget = "x" | "threads" | "whatsapp" | "linkedin" | "telegram";
export type ShareKind = "image" | "video";

export const SHARE_TARGETS: { id: ShareTargetId; label: string; kinds: ShareKind[]; recommendedFormats: FormatId[] }[] = [
  { id: "native", label: "Share…", kinds: ["image", "video"], recommendedFormats: ["story", "portrait", "square"] },
  { id: "instagram", label: "Instagram", kinds: ["image", "video"], recommendedFormats: ["story", "portrait", "square"] },
  { id: "whatsapp-status", label: "WhatsApp Status", kinds: ["image", "video"], recommendedFormats: ["story"] },
  { id: "whatsapp", label: "WhatsApp chat", kinds: ["image", "video"], recommendedFormats: ["square", "portrait", "og"] },
  { id: "x", label: "X", kinds: ["image", "video"], recommendedFormats: ["landscape", "square", "story"] },
  { id: "threads", label: "Threads", kinds: ["image", "video"], recommendedFormats: ["portrait", "square", "story"] },
  { id: "linkedin", label: "LinkedIn", kinds: ["image", "video"], recommendedFormats: ["portrait", "landscape", "square"] },
  { id: "telegram", label: "Telegram", kinds: ["image", "video"], recommendedFormats: ["square", "portrait", "story"] },
  { id: "copy-link", label: "Copy link", kinds: ["image", "video"], recommendedFormats: ["og"] },
  { id: "download", label: "Download", kinds: ["image", "video"], recommendedFormats: ["story", "portrait", "square", "landscape", "og"] },
];

/** True when the browser can hand this exact file to the OS share sheet. */
export function canShareFile(file: File): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/**
 * Embedded browsers of social apps (Instagram, Facebook, Threads, X, LinkedIn, TikTok, Snapchat, Line,
 * Android WebView) usually block downloads and have no file sharing; suggest "Open in browser".
 */
export function isInAppBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /FBAN|FBAV|FB_IAB|Instagram|Barcelona|Threads|Twitter|TwitterAndroid|LinkedInApp|BytedanceWebview|musical_ly|TikTok|Snapchat|\bLine\/|MicroMessenger|; wv\)/i.test(ua);
}

/**
 * Opens the OS share sheet with the file. Must run inside a fresh user gesture: export first, then
 * share from a second tap. "unsupported" also covers an expired gesture, so fall back to download.
 */
export async function shareFile(file: File, text: string, url: string): Promise<"shared" | "cancelled" | "unsupported"> {
  if (!canShareFile(file)) return "unsupported";
  // Some share targets (notably on iOS) take the URL instead of the file when both are given,
  // so the link travels inside the text.
  const message = [text.trim(), url.trim()].filter(Boolean).join(" ");
  const data: ShareData = message ? { files: [file], text: message } : { files: [file] };
  try {
    await navigator.share(navigator.canShare(data) ? data : { files: [file] });
    return "shared";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    return "unsupported";
  }
}

export function intentUrl(target: IntentTarget, text: string, url: string): string {
  const e = encodeURIComponent;
  switch (target) {
    case "x":
      return `https://x.com/intent/post?text=${e(text)}&url=${e(url)}`;
    case "threads":
      return `https://www.threads.com/intent/post?text=${e(text)}&url=${e(url)}`;
    case "whatsapp":
      return `https://wa.me/?text=${e([text, url].filter(Boolean).join(" "))}`;
    case "linkedin":
      // LinkedIn ignores any text parameter; the post preview comes from the page's OG tags.
      return `https://www.linkedin.com/sharing/share-offsite/?url=${e(url)}`;
    case "telegram":
      return `https://t.me/share/url?url=${e(url)}&text=${e(text)}`;
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // iOS Safari reads the blob after click() returns; revoking immediately can cancel the download.
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

function slug(value: string): string {
  return (
    value
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "x"
  );
}

/** e.g. `wrap-octocat-2026-forecast-story.mp4` */
export function fileName(login: string, year: number | "all", cardId: string, formatId: string, ext: string): string {
  const extension = ext.replace(/^\.+/, "").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  return `wrap-${slug(login)}-${year === "all" ? "all-time" : String(year)}-${slug(cardId)}-${slug(formatId)}.${extension}`;
}

export function shareGuidance(target: ShareTargetId, o: { hasFileShare: boolean; kind: ShareKind }): { title: string; steps: string[] } {
  const thing = o.kind === "video" ? "video" : "image";
  const save = o.kind === "video" ? "Save the video" : "Save the image";
  const inApp = isInAppBrowser();
  const openInBrowser = "If nothing downloads, open this page in Safari or Chrome first (⋯ menu → Open in browser).";
  const viaSheet = (app: string, pick: string) => ({
    title: `Share to ${app}`,
    steps: [`Tap Share, then pick ${pick} from the list.`, `If ${app} isn't listed, choose "${save}" and post it from the ${app} app.`],
  });
  const viaDownload = (app: string, where: string) => ({
    title: `Post to ${app}`,
    steps: [
      `Download the ${thing}.`,
      `Open ${app} on your phone and add it ${where}.`,
      ...(inApp ? [openInBrowser] : ["On a computer? Send the file to your phone first (AirDrop, Nearby Share or email)."]),
    ],
  });

  switch (target) {
    case "instagram":
      return o.hasFileShare
        ? viaSheet("Instagram", "Instagram, then Stories, Reels or Feed")
        : viaDownload("Instagram", "with + → Story, Reel or Post");
    case "whatsapp-status":
      return o.hasFileShare
        ? viaSheet("WhatsApp Status", 'WhatsApp, then "My status"')
        : viaDownload("WhatsApp", "from the Updates tab → My status");
    case "native":
      return o.hasFileShare
        ? { title: "Share", steps: ["Tap Share and pick any app."] }
        : { title: "Share", steps: [`This browser can't share files directly. Download the ${thing} and attach it in any app.`, ...(inApp ? [openInBrowser] : [])] };
    case "x":
    case "threads":
    case "linkedin":
    case "telegram":
    case "whatsapp": {
      const app = { x: "X", threads: "Threads", linkedin: "LinkedIn", telegram: "Telegram", whatsapp: "WhatsApp" }[target];
      if (o.hasFileShare) return viaSheet(app, app);
      return {
        title: `Post to ${app}`,
        steps: [`Download the ${thing}.`, `Open ${app}: we'll fill in the text and link, then attach the ${thing} you saved.`, ...(inApp ? [openInBrowser] : [])],
      };
    }
    case "copy-link":
      return { title: "Copy link", steps: ["Copy the link and paste it anywhere: it unfurls into a preview card."] };
    case "download":
      return {
        title: `Download ${thing}`,
        steps: [
          `The ${thing} is saved to your Downloads folder (on iPhone: Files → Downloads).`,
          ...(o.hasFileShare ? [`To put it straight into Photos, use Share → ${save} instead.`] : []),
          ...(inApp ? [openInBrowser] : []),
        ],
      };
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall back below (permission denied, document not focused…)
  }
  if (typeof document === "undefined") return false;
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, text.length);
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
