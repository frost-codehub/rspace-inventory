// Cloudflare Worker: pass-through proxy so the static page can reach RSpace
// and the Carl Roth catalogue API, which send no CORS headers. It forwards
// only to those two hosts, only for the allowed page origin, and stores and
// logs nothing - the user's API key passes through in the apiKey header.
const RSPACE = "https://fgw.researchspace.com/api/";
const ROTH = "https://api.carlroth.com/occ/v2/carlroth_DE_SPA/products/";
const FORWARDED_HEADERS = ["apikey", "content-type", "accept"];

export function target(pathname, search) {
  let path;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (path.includes("..")) return null;

  if (path.startsWith("/rspace/")) return `${RSPACE}${pathname.slice("/rspace/".length)}${search}`;
  const roth = path.match(/^\/roth\/([A-Za-z0-9.]+)$/);
  if (roth) {
    const lang = new URLSearchParams(search).get("lang") === "en" ? "en" : "de";
    return `${ROTH}${roth[1]}?fields=FULL&lang=${lang}`;
  }
  return null;
}

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "apiKey, Content-Type, Accept",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin !== env.ALLOWED_ORIGIN) return new Response("Forbidden origin", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });

    const url = new URL(request.url);
    const upstream = target(url.pathname, url.search);
    if (!upstream) return new Response("Forbidden path", { status: 403, headers: cors(origin) });

    // The Roth API answers 403 to non-browser clients (same UA as rspace_photos.py).
    const headers = new Headers({ "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36" });
    for (const name of FORWARDED_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const hasBody = !["GET", "HEAD"].includes(request.method);
    const resp = await fetch(upstream, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
    });
    const out = new Response(resp.body, resp);
    for (const [k, v] of Object.entries(cors(origin))) out.headers.set(k, v);
    return out;
  },
};
