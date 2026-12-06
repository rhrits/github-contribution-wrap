import { AVATAR_DEFAULT_SIZE, AVATAR_MAX_SIZE, AVATAR_MIN_SIZE } from "@/lib/github/avatar";
import { USERNAME_PATTERN } from "@/lib/github/username";

const MAX_BYTES = 2 * 1024 * 1024;
const CACHE = "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800";

function fail(status: number, message: string) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": status === 400 ? "public, max-age=3600" : "no-store" },
  });
}

/** Same-origin avatar proxy so canvases that draw avatars can still be exported. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("u");
  const login = params.get("login");
  const sizeParam = params.get("s");

  let size = AVATAR_DEFAULT_SIZE;
  if (sizeParam !== null) {
    if (!/^\d{2,3}$/.test(sizeParam)) return fail(400, "Bad size.");
    size = Number(sizeParam);
    if (size < AVATAR_MIN_SIZE || size > AVATAR_MAX_SIZE) return fail(400, "Bad size.");
  }

  let path: string;
  if (id !== null && login === null && /^[1-9]\d{0,11}$/.test(id)) path = `/u/${id}`;
  else if (login !== null && id === null && USERNAME_PATTERN.test(login)) path = `/${login}`;
  else return fail(400, "Pass a numeric ?u= id or a ?login=.");

  let upstream: Response;
  try {
    upstream = await fetch(`https://avatars.githubusercontent.com${path}?s=${size}`, {
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      next: { revalidate: 86_400 },
    });
  } catch {
    return fail(502, "Avatar unavailable.");
  }
  if (upstream.status === 404) return fail(404, "No such avatar.");
  if (!upstream.ok) return fail(502, "Avatar unavailable.");

  const type = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(type)) return fail(502, "Unexpected avatar type.");
  const declared = Number(upstream.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BYTES) return fail(502, "Avatar too large.");
  const body = await upstream.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return fail(502, "Avatar too large.");

  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(body.byteLength),
      "Cache-Control": CACHE,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
