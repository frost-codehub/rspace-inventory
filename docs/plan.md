# Chemical Importer Web App + Shelf Labels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anyone in the lab can inventory a chemical from a phone browser: key →
scan bottle → scan shelf → review → save. Every shelf carries its own RSpace QR label.

**Architecture:**
- A static ES-module page (`Chemical_importer_app/`) talks to RSpace and the Roth
  API through a Cloudflare Worker that only forwards and adds CORS headers.
- Pure logic (`lib.js`, `session.js`) and the API flow (`rspace.js`, with `fetch`
  injected) are unit-tested with `node --test`.
- Shelf containers and their labels come from the existing Python scripts.

**Tech Stack:** Vanilla JS (ES modules, no bundler, no npm deps), `zxing-wasm` via
pinned CDN URL, Cloudflare Worker (Wrangler via `npx`), Node 20 `node --test`;
Python 3.12 in `~/spyder-env` for the label part.

**Spec:** `Chemical_importer_app/docs/design.md`

## Global Constraints

- All UI text, code, comments: **English**. Chemical names bilingual
  `German / English` via `displayName` (one name when equal, case-insensitive).
- The key lives only in `sessionStorage`. It is cleared on `pagehide`, after
  **30 min** idle, and on "Log out". It is never written to `localStorage`, logs,
  or the Worker.
- The Worker forwards only to `https://fgw.researchspace.com/api/` and
  `https://api.carlroth.com/occ/v2/carlroth_DE_SPA/products/`; anything else → 403.
- Every write needs an explicit "Save" on the review screen.
- RSpace traps from CLAUDE.md apply verbatim:
  - Radio fields go in `selectedOptions`.
  - Subsample amount in a non-gram unit goes into `description`.
  - `pageSize` ≤ 100.
  - Nested containers are found via `/search?parentGlobalId=`.
- PubChem is only ever queried by CAS.
- Not a git repo: no commit steps. Every task ends with its tests green.
- Python: `source ~/spyder-env/bin/activate` (rebuilt for 3.12 on 2026-12-11).
- Publishing (GitHub Pages, Cloudflare deploy) only after asking the maintainer.

## Review Focus

1. **Product already in inventory** (same name + article no.) → a new package is
   added to the existing sample; no second sample. Test in Task 6.
2. **Unknown or unreadable code** (EAN only, foreign maker) → the review form opens
   with what is known plus a note; the app never blocks. Test in Task 4
   (`parseCode` unknown).
3. **List document locked (HTTP 409)** → the inventory entry stays saved; the UI
   offers "Retry list update". Test in Task 6.
4. **Expired/invalid key mid-session (401)** → back to the login screen with a
   message; the form content is kept. Test in Task 6 (client surfaces
   `AuthError`).
5. **Cabinet label scanned instead of shelf label** → the shelf buttons appear
   instead of a silent save into the cabinet. Test in Task 4 (`containerIdFromQr`
   returns the id, `isShelfName` distinguishes them).

---

### Task 1: Probe the unknowns

**Files:**
- Create: scratchpad probe script (throwaway, not in the project)
- Modify: `Chemical_importer_app/docs/design.md`, adding a section "Verified
  2026-12-…"

- [ ] **Step 1: Find the endpoint that adds a subsample to an existing sample.**
  - Read the API docs at `https://fgw.researchspace.com/public/apiDocs` (Inventory
    → subSamples).
  - Against a throwaway sample (create, then delete with `?forceDelete=true`):
    create one extra subsample and check that `GET /samples/{id}` lists 2
    subSamples.
  - Record the exact method, path and body.
- [ ] **Step 2: Ask the maintainer for one QR code printed or screenshotted from the RSpace
  web UI for any container.** Decode it with
  `python -c "import zxingcpp,cv2;print([r.text for r in zxingcpp.read_barcodes(cv2.imread('qr.png'))])"`
  and record the exact content. Expected:
  `https://fgw.researchspace.com/globalId/IC<id>`.
- [ ] **Step 3: Record a permission check plan.** the maintainer runs it with a
  colleague's key once the app is deployed (Task 9). It answers whether
  subsamples can be added to his shelves and whether his list document can be
  written.

### Task 2: Shelves declared in cabinets.csv and created by build-containers

**Files:**
- Modify: `rspace_inventory.py`:
  - `read_cabinets` (~L119)
  - `cmd_build_containers` (~L440)
- Modify: `cabinets.csv`:
  - Add a `Shelves` column.
  - Replace the comment "SHELVES are not listed here" with the new rule.
- Test: `test_rspace_inventory_lookup.py`

**Interfaces:**
- Produces: `read_cabinets(path) -> list[{id, room, description, temp, shelves: list[str]}]`.
  Shelf container name = `f"{cab['id']}-{letter}"`, e.g. `1.234-A02B-C`.

- [ ] **Step 1: Write failing tests**

```python
def test_read_cabinets_expands_shelves(tmp=Path(tempfile.mkdtemp())):
    p = tmp / "c.csv"
    p.write_text("Room,Row,Position,Height,Label,Temperature,Shelves\n1.234,A,2,B,,RT,A-D\n")
    assert read_cabinets(p)[0]["shelves"] == ["A", "B", "C", "D"]

def test_read_cabinets_without_shelves_column_gives_empty_list(tmp=Path(tempfile.mkdtemp())):
    p = tmp / "c.csv"
    p.write_text("Room,Row,Position,Height,Label,Temperature\n1.234,A,2,B,,RT\n")
    assert read_cabinets(p)[0]["shelves"] == []
```

- [ ] **Step 2:** Run `python test_rspace_inventory_lookup.py`. Expected: KeyError
  `shelves`.
- [ ] **Step 3: Implement.**
  - `read_cabinets`: `expand(shelves_spec, string.ascii_uppercase)` when the
    column is non-empty, else `[]`.
  - `cmd_build_containers`: after the cabinets, plan one item per shelf
    `{"name": f"{cab}-{letter}", "parent": cab}`, using the same
    NEW/present marking and printout.
  - The apply loop creates the missing shelves via
    `create_container(name, "", existing_or_new_cabinet_id)` and appends them to
    `created` (so `record()` writes them into `containers.json`).
- [ ] **Step 4:** Run the tests. Expected: all pass.
- [ ] **Step 5:**
  - Fill in `Shelves` in `cabinets.csv` (ask the maintainer for the real counts per
    cabinet).
  - `python rspace_inventory.py build-containers` (dry run) → shows `NEW` for
    exactly the expected shelves. Show the maintainer, then `--apply --notes "shelves for labels"`.
  - A second dry run shows `0 to create`.

### Task 3: Shelf labels

**Files:**
- Modify: `rspace_labels.py`
- Test: new `test_rspace_labels.py` (plain asserts, run as a script)

**Interfaces:**
- Consumes: `read_cabinets` (Task 2); `containers.json` entries
  `{name: {"id", "globalId"}}`; the QR content verified in Task 1, Step 2.
- Produces: `shelf_cell_tex(shelf_id: str, global_id: str) -> str`;
  CLI flag `--shelves`.

- [ ] **Step 1: Failing test**

```python
def test_shelf_cell_carries_rspace_url_and_shelf_id():
    tex = shelf_cell_tex("1.234-A02B-C", "IC1234")
    assert "https://fgw.researchspace.com/globalId/IC1234" in tex
    assert "1.234-A02B-C" in tex
```

- [ ] **Step 2:** `python test_rspace_labels.py`. Expected: ImportError.
- [ ] **Step 3: Implement.**
  - `shelf_cell_tex` uses the same `\qrcode` + `\textbf` layout as `cell_tex`,
    with the content = `global_id_url(global_id)` (or whatever Task 1 found).
    - My call: render the QR in LaTeX with RSpace's exact content rather than
      downloading PNGs from `/barcodes`. Same code, no image files.
  - `--shelves` switches `main()` to iterate over the shelves of every cabinet,
    write `shelf-labels-<row>.tex` and compile it the same way.
- [ ] **Step 4:** Run the tests. Expected: pass.
- [ ] **Step 5:**
  - `python rspace_labels.py --shelves --out shelf-labels.tex` → PDFs written.
  - Scan one printed label with the RSpace web UI's scanner → it opens that shelf.

### Task 4: `lib.js` — pure logic ported from Python

**Files:**
- Create: `Chemical_importer_app/lib.js`, `Chemical_importer_app/test_lib.mjs`

**Interfaces (all exported, all pure):**
- `parseCode(text: string) -> {manufacturer, articleNo, lot, amount?, unit?, source, note?}`:
  port of `rspace_photos.parse_code` incl. Roth, GS1 Sigma/Merck, Sigma legacy,
  EAN, unknown.
- `normaliseQuantity(value: string, unit: string) -> [string, string]`: port of
  `normalise_quantity`.
- `parseRothProduct(json: object) -> {name, cas, amount, unit} | null`: port of
  the body of `roth_page`, after `resp.json()`.
- `displayName(german: string, english: string) -> string`
- `sampleQuantityField(unit, amount, packageCount) -> object|null` and
  `subsampleQuantityOrDescription(unit, amount) -> object`, with `UNIT_IDS` as in
  `rspace_inventory.py:588`.
- `containerIdFromQr(text: string) -> number|null`: accepts
  `…/globalId/IC<n>` and `…/inventory/container/<n>`.
- `isShelfName(name: string) -> boolean`: `/^\d+\.\d+-[A-D]\d{2}[A-F]-[A-Z]$/`.
- `chemicalListHtml(rows: Array<{name, cas, manufacturer, articleNo, location, amount, lot}>, date: string) -> string`:
  an `<h2>` with "Chemical list – {date}", a `<table>` sorted by name
  (case-insensitive), all text HTML-escaped.

- [ ] **Step 1: Failing tests** (values copied from the Python behaviour and
  `.rspace-inventory/lookup-cache.json`)

```js
assert.deepEqual(parseCode("roth146389734!3957.1!1!"),
  {manufacturer: "Carl Roth", articleNo: "3957.1", lot: "146389734", source: "datamatrix"});
assert.equal(parseCode("(01)04022536123456(10)K123(240)1040070250").articleNo, "1.04007.0250");
assert.equal(parseCode("4022536000000").manufacturer, "Carl Roth");
assert.equal(parseCode("hello").source, "code");
assert.deepEqual(normaliseQuantity("1.000", "g"), ["1000", "g"]);
assert.deepEqual(normaliseQuantity("2,5", "l"), ["2.5", "L"]);
assert.equal(displayName("Nicotinsäure", "Nicotinic acid"), "Nicotinsäure / Nicotinic acid");
assert.equal(displayName("HEPES", "hepes"), "HEPES");
assert.deepEqual(parseRothProduct({name: "Nicotinsäure, 100 g", characteristics: "CAS Nr. 59-67-6"}),
  {name: "Nicotinsäure", cas: "59-67-6", amount: "100", unit: "g"});
assert.equal(parseRothProduct({name: "X"}), null);
assert.deepEqual(subsampleQuantityOrDescription("mL", "500"), {description: "500 mL"});
assert.deepEqual(subsampleQuantityOrDescription("g", "250"), {quantity: {numericValue: 250, unitId: 7}});
assert.equal(sampleQuantityField("L", "1", 2), null);
assert.equal(containerIdFromQr("https://fgw.researchspace.com/globalId/IC1234"), 1234);
assert.equal(containerIdFromQr("https://fgw.researchspace.com/inventory/container/1234"), 1234);
assert.equal(containerIdFromQr("roth1!2!"), null);
assert.equal(isShelfName("1.234-A02B-C"), true);
assert.equal(isShelfName("1.234-A02B"), false);
assert.match(chemicalListHtml([{name: "<b>", cas: "", manufacturer: "", articleNo: "", location: "", amount: "", lot: ""}], "2026-12-11"), /&lt;b&gt;/);
```

- [ ] **Step 2:** `node --test Chemical_importer_app/` → fails (module missing).
- [ ] **Step 3:** Implement `lib.js`. Regexes are copied from
  `rspace_photos.py:50-79`. The JS needs the `u` flag for `µ`.
- [ ] **Step 4:** `node --test Chemical_importer_app/` → all pass.

### Task 5: `session.js` — key handling

**Files:**
- Create: `Chemical_importer_app/session.js`, `Chemical_importer_app/test_session.mjs`

**Interfaces:**
- `createSession(storage: Storage, now: () => number, idleMs = 30*60*1000) -> {setKey(k), getKey() -> string|null, touch(), clear()}`.
  `getKey()` returns null and clears once `now() - lastTouch > idleMs`.
- `index.html` wires: `sessionStorage`, `Date.now`; `pagehide` → `clear()`; any
  user input → `touch()`.

- [ ] **Step 1: Failing tests:** a fake storage (a Map-backed object) and a fake
  clock.
  - `setKey("k")`, then `getKey() === "k"`.
  - Advance 30 min + 1 ms → `getKey() === null`, and storage is empty.
  - After `touch()` at 29 min, the key still exists at 31 min.
  - `clear()` empties it.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** Run → pass.

### Task 6: `rspace.js` — API flow through the Worker

**Files:**
- Create: `Chemical_importer_app/rspace.js`, `Chemical_importer_app/test_rspace.mjs`,
  `Chemical_importer_app/config.js`

**Interfaces:**
- `config.js` exports:
  - `WORKER_URL`
  - `TEMPLATE_NAME = "Chemical"`
  - `LIST_DOCUMENT_ID` (the maintainer creates the document once in a new notebook
    "Chemical list" and fills in the id)
- `createClient({key, fetch, workerUrl}) -> client`, all methods async. Each call
  goes to `${workerUrl}/rspace/<path>` or `${workerUrl}/roth/<article>?lang=de|en`
  with header `apiKey`. HTTP 401 → throws `AuthError`.
  - `client.checkKey() -> true`
  - `client.lookupRoth(article) -> {name, nameEn, cas, amount, unit} | null`
    (uses `parseRothProduct`)
  - `client.container(id) -> {id, globalId, name}`
  - `client.childShelves(globalId) -> [{id, name}]`
  - `client.findProduct(name, articleNo) -> sample|null`
  - `client.saveEntry(entry, shelfId, photoDataUrl?) -> {sampleGlobalId, subSampleId}`.
    `entry = {name, cas, manufacturer, articleNo, purity, packSize, state, note, amount, unit, lot}`.
  - `client.updateChemicalList(date) -> "ok" | "locked"`
- `saveEntry`:
  - If `findProduct` hits → use the add-subsample call from Task 1.
  - Else → `POST /inventory/v1/samples` with template fields in the
    `TEMPLATE_FIELDS` order, `State` via `selectedOptions`, and
    `newSampleSubSamplesCount: 1`.
  - Then `PUT /subSamples/{id}` with `parentContainers: [{id: shelfId}]`,
    `name: "<name> Lot <lot>"` when a lot is given, plus
    `subsampleQuantityOrDescription`.
  - Then, if there is a photo, `PUT {newBase64Image}`.
- `updateChemicalList`: lists all samples of the template and their subsamples'
  locations, then `PUT /api/v1/documents/{LIST_DOCUMENT_ID}` with
  `{fields: [{content: chemicalListHtml(rows, date)}]}`. HTTP 409 → `"locked"`.

- [ ] **Step 1: Failing tests** with a fake `fetch` that records calls and
  replies from a route table:
  - `saveEntry` for an unknown product → exactly one `POST …/samples`. The body
    has `fields[5]` = `{selectedOptions: ["liquid"]}`. Then one
    `PUT …/subSamples/<id>` whose body has `parentContainers: [{id: 99}]` and
    `description: "500 mL"`.
  - `saveEntry` for an existing product → **no** `POST …/samples`; the
    add-subsample call is made.
  - `updateChemicalList` with the fake answering 409 → `"locked"`.
  - Any call answering 401 → rejects with `AuthError`.
  - `lookupRoth` combines de+en → `nameEn` set.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** Run → pass.

### Task 7: Worker

**Files:**
- Create: `Chemical_importer_app/worker/worker.js`,
  `Chemical_importer_app/worker/wrangler.toml`,
  `Chemical_importer_app/test_worker.mjs`

**Interfaces:**
- `export function target(pathname: string, search: string) -> string|null`:
  - `/rspace/<rest>` → `https://fgw.researchspace.com/api/<rest><search>`
  - `/roth/<article>` → `https://api.carlroth.com/occ/v2/carlroth_DE_SPA/products/<article>?fields=FULL&lang=<de|en>`
  - Everything else → null.
  - Rejects `..` and articles that do not match `/^[A-Za-z0-9.]+$/`.
- `export default { fetch(request, env) }`:
  - OPTIONS → a 204 preflight.
  - Origin ≠ `env.ALLOWED_ORIGIN` → 403.
  - Otherwise forward method, body and the `apiKey` + `content-type` headers only.
  - Add `Access-Control-Allow-Origin: env.ALLOWED_ORIGIN`.
  - No `console.log`.

- [ ] **Step 1: Failing tests** for `target`:
  - The two good paths produce the exact URLs above.
  - `/rspace/../x`, `/evil/x` and `/roth/a;b` → null.
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** Run → pass.
- [ ] **Step 5:**
  - `npx wrangler dev worker/worker.js --var ALLOWED_ORIGIN:http://localhost:8000`
  - Then `curl -H 'Origin: http://localhost:8000' -H "apiKey: $KEY" localhost:8787/rspace/v1/status`
    → 200 with the ACAO header.

### Task 8: `index.html` — UI

**Files:**
- Create: `Chemical_importer_app/index.html` (markup + inline `<style>` + one
  `<script type="module">` that imports `lib.js`, `session.js`, `rspace.js`,
  `config.js`)

**Screens** (one `<section>` each, toggled with `hidden`):
1. **Login:** `<input type="password" autocomplete="current-password">` →
   `checkKey` → "Ready".
2. **Ready:** buttons "Scan" and "Manual entry", plus "Log out".
3. **Scan bottle:**
   - `zxing-wasm` (pinned jsDelivr version) on the `getUserMedia` stream, rear
     camera, formats DataMatrix + QR.
   - On a hit: `parseCode` → `lookupRoth` when it is Roth.
4. **Scan shelf:**
   - `containerIdFromQr` → `container(id)`.
   - If `!isShelfName(name)`, show the `childShelves` as buttons.
5. **Review form:**
   - All `entry` fields, editable; the shelf is shown with its name.
   - Optional photo: `<input type="file" accept="image/*" capture="environment">`,
     downscaled on a canvas to max 1600 px as a JPEG data URL.
   - "Save" → `saveEntry` → `updateChemicalList(today)`. "locked" → a notice +
     "Retry list update".
   - Then back to Ready with "Saved: <name> → <shelf>".
- Manual entry opens the review form empty. An "Look up" button next to the
  article number calls `lookupRoth`. The shelf is chosen by scan.
- `AuthError` anywhere → the login screen with "Session expired, please log in
  again"; the form state is kept in memory.

- [ ] **Step 1:**
  - `python -m http.server 8000` in `Chemical_importer_app/` with the
    `wrangler dev` Worker running.
  - Manual walk on desktop Chrome with a webcam:
    - Login → Ready.
    - Roth bottle → fields filled.
    - Shelf label → shelf name shown.
    - Save.
  - Then check with `python rspace_inventory.py tree`: the package is in the
    right shelf, and the list document has a new revision.
- [ ] **Step 2:** Session check: close the tab and reopen → login screen. Set
  `idleMs` to 10 s temporarily → after 10 s, the next action shows the login
  screen.

### Task 9: Deploy and handover

**Files:**
- Modify: `Chemical_importer_app/config.js` (`WORKER_URL`),
  `worker/wrangler.toml` (`ALLOWED_ORIGIN`)
- Create: `Chemical_importer_app/README.md`, a user guide of at most one screen:
  open the URL, log in with your RSpace API key, scan.
- Modify: `CLAUDE.md`:
  - A workstream 4 entry.
  - The shelves rule changes: shelves are declared in `cabinets.csv`.

- [ ] **Step 1:** **Ask the maintainer** before each:
  - Create the GitHub repo and enable Pages.
  - `npx wrangler deploy`.
- [ ] **Step 2:** On an Android and an iOS phone over HTTPS: the full scan flow
  for one real bottle.
- [ ] **Step 3:** A colleague runs the same flow with their own key (permission
  check from Task 1, Step 3). On failure: share the shelves and the list document
  with the RSpace group, then repeat.
