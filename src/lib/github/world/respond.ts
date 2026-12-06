/** Shared response helpers for the world routes. */

import { WorldError } from "./client";
import type { WorldErrorBody } from "./types";

export function successCache(seconds: number, staleSeconds: number): string {
  return `public, s-maxage=${seconds}, stale-while-revalidate=${staleSeconds}`;
}

export function errorResponse(status: number, message: string): Response {
  // A missing repo or account can be cached briefly; rate limits and upstream failures must not be.
  const cacheControl = status === 404 ? "public, s-maxage=300" : "no-store";
  const body: WorldErrorBody = { error: message };
  return Response.json(body, { status, headers: { "Cache-Control": cacheControl } });
}

export function failureResponse(error: unknown, label: string): Response {
  if (error instanceof WorldError) return errorResponse(error.status, error.message);
  console.error(`${label} failed`, error instanceof Error ? error.message : "unknown error");
  return errorResponse(502, "Could not reach GitHub. Try again in a moment.");
}
