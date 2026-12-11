# Chemical Importer Web App – Design

## Context

The chemical inventory currently runs through Python scripts (`rspace_photos.py` →
`stock.csv` → `rspace_inventory.py import`). Only the maintainer can use them. Goal: a
browser app in the style of WebSMLM that **anyone in the lab** can use on **any device
with a browser and camera**: enter the key, scan a bottle, scan a cabinet, check,
save.

Facts checked during brainstorming:
- `fgw.researchspace.com`, `carlroth.com` and `api.carlroth.com` reject browser
  cross-origin requests (no CORS headers, 403/405). PubChem allows them (`*`).
  → A static page alone cannot work; a pass-through proxy is required.
- Camera access needs HTTPS.
- Bottle codes are **Data Matrix** → in the browser, `zxing-wasm` (zxing-cpp as
  WASM, the same engine as in Python).
- The existing labels from `rspace_labels.py` encode
  `https://fgw.researchspace.com/inventory/container/<id>` **per cabinet**.
  Shelf labels do not exist yet.
- Shelf containers carry no stored barcodes (`barcodes: []`, checked on
  IC1234). RSpace renders QR codes on demand from the global ID;
  `GET /inventory/v1/barcodes?content=…&barcodeType=QR` returns a PNG (HTTP 200).
- Side note: `requests` is currently **missing** from `~/spyder-env`, contrary to
  CLAUDE.md. Reinstall it before running any Python script
  (`pip install requests`).

## Decisions (by the maintainer)

- **Approach A:** a static JS page (GitHub Pages) plus a small **Cloudflare Worker**
  as a pass-through proxy.
  - Rejected B (Python server at the university): needs someone to operate it, a
    certificate from IT, and is often reachable only through VPN.
  - Rejected C (ask RSpace for CORS): depends on the vendor, and the Roth lookup
    would still be missing.
- **Chemical list:** **one** ELN document in its own notebook, overwritten on every
  new entry; dated versions come from RSpace's revision history.
- Key via the password manager; held only for the session, deleted on leaving the
  page or after a time limit.
- **Every shelf gets its own label:** the RSpace QR code of the shelf container,
  with the shelf ID (e.g. `1.234-A02B-C`) printed underneath. In scan mode the
  shelf QR is scanned directly; no shelf selection.

## Goals / non-goals

- Goals: manual mode and scan mode, a review screen before every write, optional
  photo, updated chemical list.
- Non-goals: hazardous-substances register (GHS etc., as before), editing or
  deleting existing entries, an offline mode.
- Anti-goals: the key ends up persistently anywhere (localStorage, Worker logs);
  silent duplicates; a write without review.

## Design

**Files** in `Chemical_importer_app/` (no build step, no npm dependencies apart
from Wrangler for deployment):
- `index.html` – UI and logic as ES modules; zxing-wasm loaded from a CDN
  (pinned version).
- `lib.js` – pure functions ported from Python, testable:
  - `parseCode` (Roth `roth<lot>!<art>!`, GS1 – from `rspace_photos.parse_code`)
  - Roth JSON → name/CAS/purity (from `roth_page`/`lookup_roth`)
  - `displayName` (bilingual, from `rspace_inventory.display_name`)
  - quantity/unit logic (from `sample_quantity_field`,
    `subsample_quantity_or_description`)
  - container ID from the QR URL
  - chemical list HTML
- `rspace.js` – thin API client that calls everything through the Worker.
- `worker/worker.js` – proxy:
  - Forwards only to `fgw.researchspace.com/api/…` and
    `api.carlroth.com/occ/v2/carlroth_DE_SPA/products/…`.
  - CORS restricted to the Pages origin.
  - Passes the `apiKey` header through and **stores/logs nothing**.
- `test_lib.mjs` – `node --test`, plain asserts (in the style of the existing
  `test_*.py`).

**Session / key:**
- `<input type="password" autocomplete="current-password">`.
- Validated against `/api/v1/status` (or `/inventory/v1/sampleTemplates`) → "Ready".
- Kept in `sessionStorage`. Deleted on `pagehide`, after **30 min** without
  activity, and via "Log out".

**Scan mode:**
1. Camera → Data Matrix → `parseCode` → Roth lookup (de + en) via the Worker;
   PubChem only by CAS (never by catalogue number).
2. Scan the shelf QR → container id.
   - The parser accepts `/globalId/IC<id>` and `/inventory/container/<id>`.
   - A scanned cabinet label leads to the shelf buttons as a fallback.
3. Review form with all fields editable, including amount and unit.
4. Optional photo (`<input type="file" accept="image/*" capture>`, scaled down
   to ≤1600 px) → `newBase64Image` on the subsample.
5. Write, update the list, "Ready".

**Manual mode:** the same review form, empty. Manufacturer + article number
triggers the same lookup. Cabinet by scan or from a dropdown (top-level containers
plus `/search`).

**Write logic** (ported from `cmd_import`, verified traps from CLAUDE.md apply):
- A product exists (same name + article number, `existing_products`) → **add a new
  subsample to the existing sample.** Python skips it; that is wrong for a single
  scan. The builder verifies the endpoint against 1.124.3.
- Otherwise `POST /samples` with template `Chemical`, then `PUT /subSamples/{id}`
  with `parentContainers`, Lot name, amount.
- Radio fields go into `selectedOptions`.
- Liquids carry the amount in `description` (the template is in grams; mL → 422).

**Chemical list:**
- After a successful write, rebuild the complete list from all samples of the
  template and write it to the one document (`PUT /api/v1/documents/{id}`).
- Columns: name, CAS, manufacturer, article no., location, packages/amount, lot.
- On HTTP 409 (document open in the editor): show a notice and a "Retry" button;
  the inventory entry stays saved.
- Document id and notebook are constants in `config.js`. the maintainer creates the
  document once.

**UI language:** English (project rule); chemical names bilingual.

### Part 2: Shelf labels (Python, existing scripts)

Shelves must **exist in RSpace before printing**, because the QR carries their
container ID. This replaces the previous rule "shelves are never declared up
front".

- `cabinets.csv`: new column `Shelves` (e.g. `A-D`), expanded with the existing
  `expand()`. My call, because the shelf count is not recorded anywhere so far.
- `rspace_inventory.py build-containers`: also creates the shelf containers;
  dry run first, idempotent through `children_of`. Reuse `ensure_shelf` and
  `create_container`.
- `rspace_labels.py --shelves`:
  - One label per shelf: the QR is the RSpace QR from
    `GET /barcodes?content=<RSpace globalId URL>&barcodeType=QR` (PNG included in
    the LaTeX).
  - The shelf ID is printed in bold below it.
  - The cabinet labels stay as they are.
- The builder first checks what a QR printed from the RSpace web UI contains (the
  `globalId` URL is expected) and uses exactly that content, so RSpace's own
  scanner understands the labels too.
- Update CLAUDE.md: shelves are now declared up front; the dry run still lists
  every new shelf.

## Risks to clarify before building

1. **Permissions of other users:**
   - The cabinet containers and the list document belong to the maintainer's account.
   - Whether another person's key may place subsamples in them and write the
     document depends on sharing within the RSpace group.
   - → First implementation task: a probe with a second account. If that fails,
     share the containers and the document with the group.
2. The Worker sees keys in transit → check briefly with data protection/IT whether
   Cloudflare is acceptable as a pass-through service.
3. Publishing (GitHub repo, Cloudflare deploy) happens on the maintainer's accounts →
   ask before every deploy.

## Next steps after approval

0. `source ~/spyder-env/bin/activate && pip install requests` (confirmed missing
   on 2026-12-11), then `python check_rspace_api.py` as the regression test.
1. Save this design as `Chemical_importer_app/docs/design.md`.
2. `superpowers:writing-plans` → detailed task plan.
3. Implement with TDD (`superpowers:test-driven-development`): `lib.js` against
   fixtures from the existing Python tests/cache.

## Verification

- `node --test Chemical_importer_app/test_lib.mjs`: parser, displayName, units and
  list HTML produce the same results as the Python counterparts (fixtures from
  `.rspace-inventory/lookup-cache.json` and `stock.csv`).
- Run the Worker locally with `wrangler dev`, serve the page via
  `python -m http.server`, and on localhost:
  - Key → "Ready".
  - Scan a Roth bottle with the webcam → fields filled.
  - Scan a cabinet label → shelf.
  - Save → check in RSpace with `python rspace_inventory.py tree`.
  - The list document has a new revision.
- After deployment: the same flow on an Android and an iOS phone over HTTPS.
- Shelf labels:
  - `build-containers` dry run → shows the new shelves.
  - After `--apply`, a second run creates nothing.
  - Run `pdflatex` on the label sheet, and scan a label with the app and with the
    RSpace web UI → both open the right shelf.
  - Extend `test_rspace_inventory_lookup.py` with the `Shelves` expansion.
- Test the session: close the tab → key gone; 30 min idle → login screen.

## Verified 2026-12-11 (RSpace 1.129.0)

- Add a package to an existing sample: `POST /api/inventory/v1/subSamples`
  with `{"sampleId": <id>, "numSubSamples": 1, "singleSubSampleQuantity": {"numericValue": 250, "unitId": 7}}`
  → HTTP 201, body = array of the new subsamples (they land on the workbench,
  then are moved via `PUT /subSamples/{id}` as usual). Probed on a throwaway
  sample, deleted afterwards with `forceDelete=true`.
- `split` (`/subSamples/{id}/actions/split`) is NOT used: it divides the
  existing package's quantity.
