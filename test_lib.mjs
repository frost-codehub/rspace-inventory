// Run: node --test Chemical_importer_app/
// Expected values mirror rspace_photos.py / rspace_inventory.py behaviour.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseCode, normaliseQuantity, parseRothProduct, displayName,
  sampleQuantityField, subsampleQuantityOrDescription,
  containerIdFromQr, isShelfName, chemicalListHtml,
} from "./lib.js";

test("parseCode reads Roth Data Matrix", () => {
  assert.deepEqual(parseCode("roth146389734!3957.1!1!"),
    { manufacturer: "Carl Roth", articleNo: "3957.1", lot: "146389734", source: "datamatrix" });
});

test("parseCode reads GS1 Sigma-Aldrich with pack size", () => {
  const row = parseCode("(01)04061833468197(10)STBL1730(240)C1875-100G(422)276");
  assert.deepEqual([row.manufacturer, row.articleNo, row.lot, row.amount, row.unit],
    ["Sigma-Aldrich", "C1875", "STBL1730", "100", "g"]);
  const liquid = parseCode("(01)04061832779140(10)SHBQ8286(17)240519(240)695076-100ML(422)840");
  assert.deepEqual([liquid.articleNo, liquid.lot, liquid.amount, liquid.unit],
    ["695076", "SHBQ8286", "100", "mL"]);
});

test("parseCode reads GS1 Merck and dots its article number", () => {
  const row = parseCode("(01)04022536046327(422)376(10)K50755007(240)1040070250");
  assert.deepEqual([row.manufacturer, row.articleNo, row.lot], ["Merck", "1.04007.0250", "K50755007"]);
});

test("parseCode reads legacy Sigma codes", () => {
  const row = parseCode("49914-5G-F,BCCF9258");
  assert.deepEqual([row.articleNo, row.lot, row.amount], ["49914", "BCCF9258", "5"]);
});

test("parseCode keeps EAN and unknown codes as notes instead of failing", () => {
  assert.equal(parseCode("4022536000000").manufacturer, "Carl Roth");
  assert.equal(parseCode("4022536000000").source, "ean");
  const unknown = parseCode("hello");
  assert.equal(unknown.source, "code");
  assert.match(unknown.note, /unknown code format: hello/);
});

test("normaliseQuantity folds thousands separators and unit spelling", () => {
  // Same as Python: a single separator is a decimal point ("1.000" -> "1");
  // two separators mean thousands ("1.000,5" -> "1000.5").
  assert.deepEqual(normaliseQuantity("1.000", "g"), ["1", "g"]);
  assert.deepEqual(normaliseQuantity("1.000,5", "g"), ["1000.5", "g"]);
  assert.deepEqual(normaliseQuantity("2,5", "l"), ["2.5", "L"]);
  assert.deepEqual(normaliseQuantity("2.50", "ml"), ["2.5", "mL"]);
});

test("parseRothProduct splits name, amount and CAS", () => {
  assert.deepEqual(
    parseRothProduct({ name: "Nicotinsäure, 100 g", characteristics: "CAS Nr. 59-67-6" }),
    { name: "Nicotinsäure", cas: "59-67-6", amount: "100", unit: "g" });
  assert.deepEqual(
    parseRothProduct({ name: "Hefeextrakt, mikro-granuliert, 500 g", characteristics: "CAS No. 8013-01-2" }),
    { name: "Hefeextrakt, mikro-granuliert", cas: "8013-01-2", amount: "500", unit: "g" });
});

test("parseRothProduct falls back to the pack-unit category", () => {
  assert.deepEqual(
    parseRothProduct({ name: "Acetonitril", characteristics: "CAS Nr. 75-05-8",
      categories: [{ code: "X_ATTR_VE_2.5_L", name: "2,5 l" }] }),
    { name: "Acetonitril", cas: "75-05-8", amount: "2.5", unit: "L" });
});

test("parseRothProduct returns null without amount or CAS", () => {
  assert.equal(parseRothProduct({ name: "X" }), null);
  assert.equal(parseRothProduct({}), null);
});

test("displayName is bilingual unless both names agree", () => {
  assert.equal(displayName("Nicotinsäure", "Nicotinic acid"), "Nicotinsäure / Nicotinic acid");
  assert.equal(displayName("HEPES", "hepes"), "HEPES");
  assert.equal(displayName("TRIS", ""), "TRIS");
});

test("quantities follow the gram-bound Chemical template", () => {
  assert.deepEqual(subsampleQuantityOrDescription("mL", "500"), { description: "500 mL" });
  assert.deepEqual(subsampleQuantityOrDescription("g", "250"), { quantity: { numericValue: 250, unitId: 7 } });
  assert.deepEqual(subsampleQuantityOrDescription("", ""), {});
  assert.equal(sampleQuantityField("L", "1", 2), null);
  assert.deepEqual(sampleQuantityField("g", "250", 2), { numericValue: 500, unitId: 7 });
});

test("containerIdFromQr reads RSpace container links", () => {
  assert.equal(containerIdFromQr("https://fgw.researchspace.com/globalId/IC1234"), 1234);
  assert.equal(containerIdFromQr("https://fgw.researchspace.com/inventory/container/1234"), 1234);
  assert.equal(containerIdFromQr("roth1!2!"), null);
  assert.equal(containerIdFromQr("https://fgw.researchspace.com/globalId/SA12"), null);
});

test("isShelfName tells shelves from cabinets", () => {
  assert.equal(isShelfName("1.234-A02B-C"), true);
  assert.equal(isShelfName("1.234-A02B"), false);
});

test("chemicalListHtml escapes text and sorts by name", () => {
  const blank = { cas: "", manufacturer: "", articleNo: "", location: "", amount: "", lot: "" };
  const html = chemicalListHtml(
    [{ ...blank, name: "zinc <b>" }, { ...blank, name: "Agarose" }], "2026-12-11");
  assert.match(html, /Chemical list – 2026-12-11/);
  assert.match(html, /zinc &lt;b&gt;/);
  assert.ok(html.indexOf("Agarose") < html.indexOf("zinc"));
});
