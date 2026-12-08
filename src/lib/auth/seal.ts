/**
 * Server-only: authenticated encryption for the sign-in cookies (AES-256-GCM, one HKDF key per purpose).
 * A sealed value carries its own expiry, so a copied cookie stops working even if the browser keeps it.
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_SALT = "wrap-auth";
const MAX_RETURN_LENGTH = 512;

export type SealPurpose = "session" | "oauth";

type Envelope = { d: unknown; e: number };

function keyFor(secret: string, purpose: SealPurpose): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, KEY_SALT, purpose, 32));
}

/** Encrypts `data` (JSON) so it opens only with the same secret and purpose, until `ttlSeconds` pass. */
export function seal(data: unknown, purpose: SealPurpose, secret: string, ttlSeconds: number, now: number = Date.now()): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret, purpose), iv);
  cipher.setAAD(Buffer.from(`${VERSION}:${purpose}`));
  const envelope: Envelope = { d: data, e: now + ttlSeconds * 1000 };
  const body = Buffer.concat([cipher.update(JSON.stringify(envelope), "utf8"), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64url")}`;
}

/** Returns the sealed data, or null when the value is missing, tampered with, for another purpose, or expired. */
export function unseal(value: string | undefined | null, purpose: SealPurpose, secret: string, now: number = Date.now()): unknown {
  if (!value || !value.startsWith(`${VERSION}.`)) return null;
  try {
    const raw = Buffer.from(value.slice(VERSION.length + 1), "base64url");
    if (raw.length <= IV_BYTES + TAG_BYTES) return null;
    const decipher = createDecipheriv("aes-256-gcm", keyFor(secret, purpose), raw.subarray(0, IV_BYTES));
    decipher.setAAD(Buffer.from(`${VERSION}:${purpose}`));
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    const text = Buffer.concat([decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]).toString("utf8");
    const envelope = JSON.parse(text) as Partial<Envelope> | null;
    if (!envelope || typeof envelope.e !== "number" || envelope.e <= now) return null;
    return envelope.d ?? null;
  } catch {
    return null;
  }
}

/** Constant-time string comparison; hashing first hides the lengths as well. */
export function safeEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

export function randomState(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Reduces a caller-supplied return address to a path on this site ("/" when it is anything else),
 * so sign-in can never be used to bounce a visitor to another origin.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || value.length > MAX_RETURN_LENGTH) return "/";
  // Browsers treat "\" like "/" and drop tabs and newlines, which would turn "/\evil.example" into "//evil.example".
  if (!value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) return "/";
  try {
    const base = "http://local.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return "/";
    const path = `${url.pathname}${url.search}`;
    return path.startsWith("//") || path.startsWith("/api/") ? "/" : path;
  } catch {
    return "/";
  }
}

/** Adds one query parameter to a same-site path. */
export function withParam(path: string, name: string, value: string): string {
  const url = new URL(path, "http://local.invalid");
  url.searchParams.set(name, value);
  return `${url.pathname}${url.search}`;
}
