// RSpace + Roth calls, all routed through the Worker (RSpace and Roth send no
// CORS headers). `fetch` is injected so the flows are unit-testable.
import { parseRothProduct, subsampleQuantityOrDescription, sampleQuantityField, UNIT_IDS,
  chemicalListHtml } from "./lib.js";

export class AuthError extends Error {}

const TEMPLATE_NAME = "Chemical";
const UNIT_LABELS = Object.fromEntries(Object.entries(UNIT_IDS).map(([k, v]) => [v, k]));
const fieldOf = (sample, name) => (sample?.fields || []).find((f) => f.name === name)?.content || "";

// RSpace PUT does not clear an old quantity when only a description is sent,
// so the description (a liquid's real amount) wins - same as quantity_label().
function quantityLabel(sub) {
  if (sub.description) return sub.description;
  const q = sub.quantity || {};
  if (q.numericValue == null || q.unitId == null) return "";
  return `${Number(q.numericValue)} ${UNIT_LABELS[q.unitId] ?? "?"}`;
}

export function createClient({ key, fetch, workerUrl, listDocumentId }) {
  async function call(method, path, body, { allow = [] } = {}) {
    const resp = await fetch(`${workerUrl}/rspace/${path}`, {
      method,
      headers: { apiKey: key, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (resp.status === 401) throw new AuthError("RSpace rejected the API key");
    if (allow.includes(resp.status)) return { status: resp.status };
    if (!resp.ok) throw new Error(`RSpace ${method} ${path.split("?")[0]} failed: HTTP ${resp.status}`);
    return resp.json();
  }
  const get = (path, params = {}) => call("GET", `${path}?${new URLSearchParams(params)}`);

  let templateId;
  async function chemicalTemplateId() {
    if (templateId) return templateId;
    const body = await get("inventory/v1/sampleTemplates", { pageSize: 100 });
    const found = (body.templates || body.records || []).find((t) => t.name === TEMPLATE_NAME);
    if (!found) throw new Error(`RSpace template "${TEMPLATE_NAME}" is missing`);
    return (templateId = found.id);
  }

  async function rothPage(article, lang) {
    const resp = await fetch(`${workerUrl}/roth/${encodeURIComponent(article)}?lang=${lang}`);
    return resp.ok ? parseRothProduct(await resp.json()) : null;
  }

  // Product identity is manufacturer + article number (CLAUDE.md), not the
  // name: stored names carry <i> markup and manual.csv corrections. RSpace's
  // search indexes field contents, so the article number finds the sample.
  async function findProduct(entry) {
    if (!entry.articleNo) return null;
    const hits = await get("inventory/v1/search", { query: entry.articleNo, resultType: "SAMPLE", pageSize: 100 });
    for (const hit of (hits.records || []).filter((r) => r.type === "SAMPLE")) {
      const sample = await get(`inventory/v1/samples/${hit.id}`);
      const maker = fieldOf(sample, "Manufacturer");
      if (fieldOf(sample, "Article number") === entry.articleNo
          && (!entry.manufacturer || !maker || maker === entry.manufacturer)) return sample;
    }
    return null;
  }

  return {
    async checkKey() {
      await get("v1/status");
      return true;
    },

    async lookupRoth(article) {
      const german = await rothPage(article, "de");
      if (!german) return null;
      const english = await rothPage(article, "en");
      return { name: german.name, nameEn: english?.name || "", cas: german.cas, amount: german.amount, unit: german.unit };
    },

    async container(id) {
      const c = await get(`inventory/v1/containers/${id}`);
      return { id: c.id, globalId: c.globalId, name: c.name };
    },

    async rooms() {
      const body = await get("inventory/v1/containers", { pageSize: 100 });
      return (body.containers || []).map((c) => ({ id: c.id, globalId: c.globalId, name: c.name }));
    },

    async childShelves(globalId) {
      const body = await get("inventory/v1/search", { parentGlobalId: globalId, pageSize: 100 });
      return (body.records || []).filter((r) => r.type === "CONTAINER")
        .map((r) => ({ id: r.id, globalId: r.globalId, name: r.name }));
    },

    findProduct,

    // Throws only while nothing has been written. Once the package exists,
    // later failures come back as warnings: a thrown error would make the user
    // press Save again and add a second package.
    async saveEntry(entry, shelfId, photoDataUrl) {
      const existing = await findProduct(entry);
      let sampleGlobalId, subSampleId;
      if (existing) {
        const added = await call("POST", "inventory/v1/subSamples", { sampleId: existing.id, numSubSamples: 1 });
        [sampleGlobalId, subSampleId] = [existing.globalId, added[0].id];
      } else {
        // Field order follows TEMPLATE_FIELDS in rspace_inventory.py; a radio
        // field keeps its value in selectedOptions, content would be lost.
        const packSize = `${entry.amount || ""} ${entry.unit || ""}`.trim();
        const values = [entry.cas, entry.manufacturer, entry.articleNo, entry.purity,
          entry.packSize || packSize, entry.state || "solid", entry.note];
        const fields = values.map((v, i) => (i === 5 ? { selectedOptions: [v] } : { content: v || "" }));
        const payload = { name: entry.name, templateId: await chemicalTemplateId(), fields, newSampleSubSamplesCount: 1 };
        const quantity = sampleQuantityField(entry.unit, entry.amount, 1);
        if (quantity) payload.quantity = quantity;
        const sample = await call("POST", "inventory/v1/samples", payload);
        [sampleGlobalId, subSampleId] = [sample.globalId, sample.subSamples[0].id];
      }

      const warnings = [];
      const move = { parentContainers: [{ id: shelfId }], ...subsampleQuantityOrDescription(entry.unit, entry.amount) };
      if (entry.lot) move.name = `${entry.name} Lot ${entry.lot}`;
      try {
        await call("PUT", `inventory/v1/subSamples/${subSampleId}`, move);
      } catch (err) {
        warnings.push(`Package SS${subSampleId} was saved but not moved to the shelf (${err.message}) - it is on your RSpace workbench.`);
      }
      if (photoDataUrl) {
        try {
          await call("PUT", `inventory/v1/subSamples/${subSampleId}`, { newBase64Image: photoDataUrl });
        } catch (err) {
          warnings.push(`The photo was not attached to SS${subSampleId} (${err.message}).`);
        }
      }
      return { sampleGlobalId, subSampleId, warnings };
    },

    async updateChemicalList(date) {
      const subs = [];
      for (let page = 0; ; page++) {
        const body = await get("inventory/v1/subSamples", { pageSize: 100, pageNumber: page, deletedItems: "EXCLUDE" });
        const batch = body.subSamples || [];
        subs.push(...batch);
        if (!batch.length || subs.length >= (body.totalHits || 0)) break;
      }
      const rows = subs.map((s) => ({
        name: (s.sample?.name || s.name).replace(/<[^>]+>/g, ""), // names carry <i> markup
        cas: fieldOf(s.sample, "CAS"),
        manufacturer: fieldOf(s.sample, "Manufacturer"),
        articleNo: fieldOf(s.sample, "Article number"),
        location: s.parentContainers?.[0]?.name || "",
        amount: quantityLabel(s),
        lot: (s.name.match(/ Lot (\S+)$/) || [])[1] || "",
      }));
      const result = await call("PUT", `v1/documents/${listDocumentId}`,
        { fields: [{ content: chemicalListHtml(rows, date) }] }, { allow: [409] });
      return result.status === 409 ? "locked" : "ok";
    },
  };
}
