// Run: node --test test_*.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { target } from "./worker/worker.js";

test("target maps RSpace paths onto the API and keeps the query", () => {
  assert.equal(target("/rspace/inventory/v1/containers/5", "?a=1"),
    "https://fgw.researchspace.com/api/inventory/v1/containers/5?a=1");
});

test("target maps Roth articles onto the catalogue API", () => {
  assert.equal(target("/roth/3815.1", "?lang=en"),
    "https://api.carlroth.com/occ/v2/carlroth_DE_SPA/products/3815.1?fields=FULL&lang=en");
  assert.equal(target("/roth/3815.1", "?lang=fr"),
    "https://api.carlroth.com/occ/v2/carlroth_DE_SPA/products/3815.1?fields=FULL&lang=de");
});

test("target refuses anything else", () => {
  assert.equal(target("/rspace/../x", ""), null);
  assert.equal(target("/rspace/%2e%2e/x", ""), null);
  assert.equal(target("/evil/x", ""), null);
  assert.equal(target("/roth/a;b", ""), null);
});

const ENV = { ALLOWED_ORIGIN: "https://lab.example" };

test("preflight from the allowed origin is answered with CORS headers", async () => {
  const resp = await worker.fetch(new Request("https://w.example/rspace/v1/status",
    { method: "OPTIONS", headers: { Origin: ENV.ALLOWED_ORIGIN } }), ENV);
  assert.equal(resp.status, 204);
  assert.equal(resp.headers.get("Access-Control-Allow-Origin"), ENV.ALLOWED_ORIGIN);
  assert.match(resp.headers.get("Access-Control-Allow-Headers"), /apikey/i);
});

test("requests from other origins are refused", async () => {
  const resp = await worker.fetch(new Request("https://w.example/rspace/v1/status",
    { headers: { Origin: "https://evil.example" } }), ENV);
  assert.equal(resp.status, 403);
});

test("forwards apiKey and a browser User-Agent but not cookies, and adds CORS", async (t) => {
  let seen;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen = { url, headers: init.headers };
    return new Response("{}", { status: 200 });
  });
  const resp = await worker.fetch(new Request("https://w.example/rspace/v1/status",
    { headers: { Origin: ENV.ALLOWED_ORIGIN, apiKey: "k", Cookie: "secret=1" } }), ENV);
  assert.equal(seen.url, "https://fgw.researchspace.com/api/v1/status");
  assert.equal(seen.headers.get("apikey"), "k");
  assert.match(seen.headers.get("user-agent"), /Mozilla/);
  assert.equal(seen.headers.get("cookie"), null);
  assert.equal(resp.headers.get("Access-Control-Allow-Origin"), ENV.ALLOWED_ORIGIN);
});

test("unknown paths are refused", async () => {
  const resp = await worker.fetch(new Request("https://w.example/evil",
    { headers: { Origin: ENV.ALLOWED_ORIGIN } }), ENV);
  assert.equal(resp.status, 403);
});
