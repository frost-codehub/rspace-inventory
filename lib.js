// Pure logic of the chemical importer, ported from rspace_photos.py and
// rspace_inventory.py. No DOM, no network - everything here is unit-tested.

const ROTH_RE = /^roth(?<lot>\d+)!(?<art>[A-Za-z0-9.]+)/;
// Sigma-Aldrich: <product>-<packsize>,<lot>; a trailing grade letter ("-F") is not part of the amount.
const SIGMA_RE = /^(?<art>[A-Z]?\d{3,6}[A-Z]?)-(?<pack>[\d.]+[A-Z]{1,3})(?:-[A-Z]+)?,(?<lot>[A-Z0-9]+)$/;
// GS1 element strings as zxing renders them: (01)<GTIN>(10)<lot>(240)<product>...
const GS1_RE = /\((\d{2,4})\)([^(]+)/g;
const GS1_MAKERS = { "040618": "Sigma-Aldrich", "04022536": "Merck" };
const EAN_RE = /^\d{13}$/;
const UNITS = "kg|g|mg|µg|ug|mL|ml|L|l|µL|ul";
const ROTH_AMOUNT_RE = new RegExp(`,\\s*(?<value>[\\d.,]+)\\s*(?<unit>${UNITS})\\s*(?=,|$)`, "u");
const ROTH_CAS_RE = /CAS\s*(?:Nr\.|No\.)\s*(?<cas>\d{2,7}-\d{2}-\d)/;
const QUANTITY_RE = new RegExp(`^(?<value>[\\d.,]+)\\s*(?<unit>${UNITS})$`, "u");

export const UNIT_IDS = { items: 1, "µL": 2, mL: 3, L: 4, "µg": 5, mg: 6, g: 7, kg: 22 };
const TEMPLATE_UNIT = "g";

export function normaliseQuantity(value, unit) {
  const separators = (value.match(/[.,]/g) || []).length;
  let v = separators > 1 ? value.replaceAll(".", "").replace(",", ".") : value.replace(",", ".");
  if (v.includes(".")) v = v.replace(/0+$/, "").replace(/\.$/, "");
  const folded = { ml: "mL", l: "L", ug: "µg", ul: "µL" };
  return [v, folded[unit.toLowerCase()] ?? unit];
}

export function parseCode(text) {
  const roth = text.match(ROTH_RE);
  if (roth) {
    return { manufacturer: "Carl Roth", articleNo: roth.groups.art, lot: roth.groups.lot, source: "datamatrix" };
  }

  const gs1 = Object.fromEntries([...text.matchAll(GS1_RE)].map((m) => [m[1], m[2]]));
  const maker = Object.entries(GS1_MAKERS).find(([prefix]) => (gs1["01"] || "").startsWith(prefix))?.[1] || "";
  if (maker === "Sigma-Aldrich" && gs1["240"]) {
    text = `${gs1["240"]},${gs1["10"] || ""}`; // same shape as the old Sigma code
  } else if (maker === "Merck" && gs1["240"]) {
    const art = gs1["240"]; // 1040070250 -> 1.04007.0250, the way Merck prints it
    return { manufacturer: maker, articleNo: `${art[0]}.${art.slice(1, 6)}.${art.slice(6)}`,
      lot: gs1["10"] || "", source: "datamatrix" };
  }

  const sigma = text.match(SIGMA_RE);
  if (sigma) {
    const row = { manufacturer: "Sigma-Aldrich", articleNo: sigma.groups.art, lot: sigma.groups.lot, source: "datamatrix" };
    const amount = sigma.groups.pack.replaceAll("G", "g").replaceAll("ML", "mL").match(QUANTITY_RE);
    if (amount) [row.amount, row.unit] = normaliseQuantity(amount.groups.value, amount.groups.unit);
    return row;
  }

  if (EAN_RE.test(text)) {
    return { manufacturer: text.startsWith("4022536") ? "Carl Roth" : "", articleNo: "", lot: "",
      source: "ean", note: `EAN ${text}` };
  }
  return { source: "code", note: `unknown code format: ${text}` };
}

const unescapeHtml = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g,
  (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e]);

// Body of rspace_photos.roth_page after resp.json(): name, CAS, pack size.
export function parseRothProduct(data) {
  const name = unescapeHtml((data.name || "").trim());
  const characteristics = unescapeHtml(data.characteristics || "");
  if (!name) return null;

  let amount = name.match(ROTH_AMOUNT_RE);
  const base = amount ? name.slice(0, amount.index).replace(/^[ ,]+|[ ,]+$/g, "") : name;
  if (!amount) {
    // Some names carry no pack size ("Acetonitril"); it then sits in the pack-unit category.
    const pack = (data.categories || []).find((c) => (c.code || "").includes("_ATTR_VE_"))?.name || "";
    amount = `${name}, ${pack}`.match(ROTH_AMOUNT_RE);
  }
  const cas = characteristics.match(ROTH_CAS_RE);
  if (!amount || !cas) return null;

  const [value, unit] = normaliseQuantity(amount.groups.value, amount.groups.unit);
  return { name: base, cas: cas.groups.cas, amount: value, unit };
}

// 'Natriumchlorid / Sodium chloride' - or one name where both agree (HEPES, TRIS).
export function displayName(german, english) {
  const de = (german || "").trim();
  const en = (english || "").trim();
  if (!en || en.toLowerCase() === de.toLowerCase()) return de;
  return `${de} / ${en}`;
}

// A sample's aggregate quantity only works in the template's unit (grams).
export function sampleQuantityField(unit, amount, packageCount) {
  if (!unit || !amount || unit !== TEMPLATE_UNIT) return null;
  return { numericValue: Number(amount) * packageCount, unitId: UNIT_IDS[unit] };
}

// A subsample in another unit gets HTTP 422, so its amount goes into the description.
export function subsampleQuantityOrDescription(unit, amount) {
  if (!unit || !amount) return {};
  if (unit === TEMPLATE_UNIT) return { quantity: { numericValue: Number(amount), unitId: UNIT_IDS[unit] } };
  return { description: `${amount} ${unit}` };
}

export function containerIdFromQr(text) {
  const m = text.match(/\/globalId\/IC(\d+)\b/) || text.match(/\/inventory\/container\/(\d+)\b/);
  return m ? Number(m[1]) : null;
}

export const isShelfName = (name) => /^\d+\.\d+-[A-D]\d{2}[A-F]-[A-Z]$/.test(name);

const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const LIST_COLUMNS = [["name", "Name"], ["cas", "CAS"], ["manufacturer", "Manufacturer"],
  ["articleNo", "Article no."], ["location", "Location"], ["amount", "Amount"], ["lot", "Lot"]];

export function chemicalListHtml(rows, date) {
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  const head = LIST_COLUMNS.map(([, label]) => `<th>${label}</th>`).join("");
  const body = sorted.map((r) => `<tr>${LIST_COLUMNS.map(([key]) => `<td>${escapeHtml(r[key])}</td>`).join("")}</tr>`).join("\n");
  return `<h2>Chemical list – ${escapeHtml(date)}</h2>\n<p>${rows.length} packages.</p>\n`
    + `<table>\n<tr>${head}</tr>\n${body}\n</table>`;
}
