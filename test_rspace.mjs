// Run: node --test test_*.mjs
// The client is driven against a fake fetch that answers from a route table
// keyed "METHOD path" (path relative to the Worker, query string stripped).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient, AuthError } from "./rspace.js";

function fakeFetch(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const key = `${init.method || "GET"} ${u.pathname}`;
    calls.push({ key, search: u.search, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers });
    const route = routes[key];
    if (!route) throw new Error(`unexpected call ${key}`);
    const { status = 200, body = {} } = typeof route === "function" ? route(u, init) : route;
    return { ok: status < 300, status, json: async () => body };
  };
  return { fetch, calls };
}

const W = "https://worker.example";
const TEMPLATES = { "GET /rspace/inventory/v1/sampleTemplates": { body: { templates: [{ id: 7, name: "Chemical" }] } } };
const ENTRY = {
  name: "Aceton / Acetone", cas: "67-64-1", manufacturer: "Carl Roth", articleNo: "9372.1",
  purity: "", packSize: "", state: "liquid", note: "", amount: "500", unit: "mL", lot: "123",
};

test("saveEntry creates a sample for an unknown product and files the package in the shelf", async () => {
  const { fetch, calls } = fakeFetch({
    ...TEMPLATES,
    "GET /rspace/inventory/v1/search": { body: { records: [] } },
    "POST /rspace/inventory/v1/samples": { status: 201, body: { globalId: "SA1", subSamples: [{ id: 55 }] } },
    "PUT /rspace/inventory/v1/subSamples/55": { body: {} },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  const saved = await client.saveEntry(ENTRY, 99);

  assert.deepEqual(saved, { sampleGlobalId: "SA1", subSampleId: 55, warnings: [] });
  const posts = calls.filter((c) => c.key === "POST /rspace/inventory/v1/samples");
  assert.equal(posts.length, 1);
  assert.equal(posts[0].body.templateId, 7);
  assert.deepEqual(posts[0].body.fields[5], { selectedOptions: ["liquid"] });
  assert.deepEqual(posts[0].body.fields[2], { content: "9372.1" });
  assert.equal(posts[0].body.newSampleSubSamplesCount, 1);
  const put = calls.find((c) => c.key === "PUT /rspace/inventory/v1/subSamples/55");
  assert.deepEqual(put.body.parentContainers, [{ id: 99 }]);
  assert.equal(put.body.description, "500 mL");
  assert.equal(put.body.name, "Aceton / Acetone Lot 123");
  assert.equal(calls[0].headers.apiKey, "k");
});

test("saveEntry adds a package to an existing product instead of a second sample", async () => {
  const { fetch, calls } = fakeFetch({
    ...TEMPLATES,
    "GET /rspace/inventory/v1/search": { body: { records: [{ id: 3, type: "SAMPLE", name: ENTRY.name }] } },
    "GET /rspace/inventory/v1/samples/3": { body: { id: 3, globalId: "SA3", name: ENTRY.name,
      fields: [{ name: "Manufacturer", content: "Carl Roth" }, { name: "Article number", content: "9372.1" }] } },
    "POST /rspace/inventory/v1/subSamples": { status: 201, body: [{ id: 77 }] },
    "PUT /rspace/inventory/v1/subSamples/77": { body: {} },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  const saved = await client.saveEntry(ENTRY, 99);

  assert.deepEqual(saved, { sampleGlobalId: "SA3", subSampleId: 77, warnings: [] });
  assert.equal(calls.some((c) => c.key === "POST /rspace/inventory/v1/samples"), false);
  const add = calls.find((c) => c.key === "POST /rspace/inventory/v1/subSamples");
  assert.deepEqual(add.body, { sampleId: 3, numSubSamples: 1 });
});

test("saveEntry finds an existing product by article number even when the name differs", async () => {
  const { fetch, calls } = fakeFetch({
    ...TEMPLATES,
    "GET /rspace/inventory/v1/search": { body: { records: [{ id: 8, type: "SAMPLE", name: "L-Phenylalanin / L-Phenylalanine" }] } },
    "GET /rspace/inventory/v1/samples/8": { body: { id: 8, globalId: "SA8", name: "L-Phenylalanin / L-Phenylalanine",
      fields: [{ name: "Manufacturer", content: "Carl Roth" }, { name: "Article number", content: "1709.1" }] } },
    "POST /rspace/inventory/v1/subSamples": { status: 201, body: [{ id: 81 }] },
    "PUT /rspace/inventory/v1/subSamples/81": { body: {} },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  const saved = await client.saveEntry({ ...ENTRY, name: "L-Phenyalanin", articleNo: "1709.1", unit: "g", amount: "25" }, 99);
  assert.equal(saved.sampleGlobalId, "SA8");
  assert.match(calls.find((c) => c.key === "GET /rspace/inventory/v1/search").search, /query=1709\.1/);
  assert.equal(calls.some((c) => c.key === "POST /rspace/inventory/v1/samples"), false);
});

test("saveEntry does not treat another manufacturer's article number as the same product", async () => {
  const { fetch, calls } = fakeFetch({
    ...TEMPLATES,
    "GET /rspace/inventory/v1/search": { body: { records: [{ id: 8, type: "SAMPLE", name: "Other" }] } },
    "GET /rspace/inventory/v1/samples/8": { body: { id: 8, globalId: "SA8", name: "Other",
      fields: [{ name: "Manufacturer", content: "Sigma-Aldrich" }, { name: "Article number", content: "9372.1" }] } },
    "POST /rspace/inventory/v1/samples": { status: 201, body: { globalId: "SA1", subSamples: [{ id: 55 }] } },
    "PUT /rspace/inventory/v1/subSamples/55": { body: {} },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  await client.saveEntry(ENTRY, 99);
  assert.equal(calls.filter((c) => c.key === "POST /rspace/inventory/v1/samples").length, 1);
});

test("saveEntry reports a failed shelf move instead of throwing once the package exists", async () => {
  const { fetch } = fakeFetch({
    ...TEMPLATES,
    "GET /rspace/inventory/v1/search": { body: { records: [] } },
    "POST /rspace/inventory/v1/samples": { status: 201, body: { globalId: "SA1", subSamples: [{ id: 55 }] } },
    "PUT /rspace/inventory/v1/subSamples/55": { status: 500 },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  const saved = await client.saveEntry(ENTRY, 99, "data:image/jpeg;base64,AAA");
  assert.equal(saved.sampleGlobalId, "SA1");
  assert.equal(saved.warnings.length, 2);
  assert.match(saved.warnings[0], /not moved/);
  assert.match(saved.warnings[1], /photo/);
});

test("rooms lists the top-level containers", async () => {
  const { fetch } = fakeFetch({
    "GET /rspace/inventory/v1/containers": { body: { containers: [{ id: 1, globalId: "IC1", name: "1.234", extra: 1 }] } },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  assert.deepEqual(await client.rooms(), [{ id: 1, globalId: "IC1", name: "1.234" }]);
});

test("saveEntry attaches the photo to the new package", async () => {
  const { fetch, calls } = fakeFetch({
    ...TEMPLATES,
    "GET /rspace/inventory/v1/search": { body: { records: [] } },
    "POST /rspace/inventory/v1/samples": { status: 201, body: { globalId: "SA1", subSamples: [{ id: 55 }] } },
    "PUT /rspace/inventory/v1/subSamples/55": { body: {} },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  await client.saveEntry(ENTRY, 99, "data:image/jpeg;base64,AAA");
  const puts = calls.filter((c) => c.key === "PUT /rspace/inventory/v1/subSamples/55");
  assert.equal(puts.length, 2);
  assert.deepEqual(puts[1].body, { newBase64Image: "data:image/jpeg;base64,AAA" });
});

test("updateChemicalList writes one row per package and reports a locked document", async () => {
  const sub = {
    name: "Aceton / Acetone Lot 123", description: "500 mL", quantity: { numericValue: 1, unitId: 7 },
    parentContainers: [{ name: "1.234-A02B-C" }],
    sample: { name: "Aceton / Acetone", fields: [
      { name: "CAS", content: "67-64-1" }, { name: "Manufacturer", content: "Carl Roth" },
      { name: "Article number", content: "9372.1" }] },
  };
  let written;
  const { fetch } = fakeFetch({
    "GET /rspace/inventory/v1/subSamples": { body: { totalHits: 1, subSamples: [sub] } },
    "PUT /rspace/v1/documents/42": (u, init) => { written = JSON.parse(init.body); return { status: 409 }; },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 42 });
  assert.equal(await client.updateChemicalList("2026-12-11"), "locked");
  const html = written.fields[0].content;
  for (const text of ["Aceton / Acetone", "67-64-1", "9372.1", "1.234-A02B-C", "500 mL", "123", "2026-12-11"]) {
    assert.ok(html.includes(text), `list misses ${text}`);
  }
});

test("updateChemicalList shows italic markup in names as plain text", async () => {
  const sub = { name: "<i>N</i>,<i>N</i>-Dimethylacetamid Lot 1", parentContainers: [],
    sample: { name: "<i>N</i>,<i>N</i>-Dimethylacetamid", fields: [] } };
  let written;
  const { fetch } = fakeFetch({
    "GET /rspace/inventory/v1/subSamples": { body: { totalHits: 1, subSamples: [sub] } },
    "PUT /rspace/v1/documents/42": (u, init) => { written = JSON.parse(init.body); return {}; },
  });
  await createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 42 }).updateChemicalList("2026-12-11");
  assert.ok(written.fields[0].content.includes("N,N-Dimethylacetamid"));
});

test("updateChemicalList answers ok when the document was written", async () => {
  const { fetch } = fakeFetch({
    "GET /rspace/inventory/v1/subSamples": { body: { totalHits: 0, subSamples: [] } },
    "PUT /rspace/v1/documents/42": { body: {} },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 42 });
  assert.equal(await client.updateChemicalList("2026-12-11"), "ok");
});

test("a 401 anywhere surfaces as AuthError", async () => {
  const { fetch } = fakeFetch({ "GET /rspace/v1/status": { status: 401 } });
  const client = createClient({ key: "bad", fetch, workerUrl: W, listDocumentId: 1 });
  await assert.rejects(client.checkKey(), AuthError);
});

test("lookupRoth combines the German and English catalogue entries", async () => {
  const { fetch } = fakeFetch({
    "GET /roth/3815.1": (u) => ({ body: u.searchParams.get("lang") === "de"
      ? { name: "Nicotinsäure, 100 g", characteristics: "CAS Nr. 59-67-6" }
      : { name: "Nicotinic acid, 100 g", characteristics: "CAS No. 59-67-6" } }),
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  assert.deepEqual(await client.lookupRoth("3815.1"),
    { name: "Nicotinsäure", nameEn: "Nicotinic acid", cas: "59-67-6", amount: "100", unit: "g" });
});

test("lookupRoth returns null for an unknown article", async () => {
  const { fetch } = fakeFetch({ "GET /roth/0000.0": { status: 404 } });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  assert.equal(await client.lookupRoth("0000.0"), null);
});

test("childShelves lists only containers inside the cabinet", async () => {
  const { fetch, calls } = fakeFetch({
    "GET /rspace/inventory/v1/search": { body: { records: [
      { id: 1, globalId: "IC1", type: "CONTAINER", name: "1.234-A02B-A" }, { id: 2, type: "SUBSAMPLE", name: "x" }] } },
  });
  const client = createClient({ key: "k", fetch, workerUrl: W, listDocumentId: 1 });
  assert.deepEqual(await client.childShelves("IC5"), [{ id: 1, globalId: "IC1", name: "1.234-A02B-A" }]);
  assert.match(calls[0].search, /parentGlobalId=IC5/);
});
