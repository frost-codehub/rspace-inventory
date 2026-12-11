# Chemical Importer

Add a chemical bottle to the RSpace inventory from your phone or laptop.

## Use it

1. Open the app link in a browser with a camera.
2. Paste your **RSpace API key** (RSpace → My RSpace → Profile → API key).
   Let your password manager store it. The app keeps it only in this tab and
   forgets it after 30 minutes without activity or when you close the tab.
3. **Scan a bottle**: hold the square code on the label in front of the camera.
   Carl Roth products are looked up automatically (name in German and English,
   CAS, pack size).
4. Scan the **shelf label** (QR code with the shelf id, e.g. `1.234-A02B-C`).
5. Check the fields, optionally add a photo of the bottle, press **Save to RSpace**.

No code on the bottle, or it will not read? Use **Manual entry**: manufacturer +
article number and *Look up* fills in Carl Roth products; everything else you type.

Saving an already-known product adds one more package to it. After each save the
chemical list document in the ELN is rewritten; RSpace's revision history keeps
every dated version.

## For maintainers

| File | Role |
|------|------|
| `index.html` | UI; loads zxing-wasm 3.1.8 from jsDelivr |
| `lib.js` | pure logic ported from `rspace_photos.py` / `rspace_inventory.py` |
| `session.js` | API key in sessionStorage, 30 min idle limit |
| `rspace.js` | RSpace + Roth calls through the Worker |
| `config.js` | `WORKER_URL`, `LIST_DOCUMENT_ID` - the only deployment settings |
| `worker/` | Cloudflare Worker: forwards to RSpace and the Roth API only, adds CORS |
| `docs/` | design, plan, ledger |

```bash
node --test test_*.mjs                                    # unit tests
cd worker && npx wrangler dev --port 8787                 # local Worker
python3 -m http.server 8000                               # page on http://localhost:8000
cd e2e && python make_videos.py && node e2e.mjs ../../rspace-api-key.md .   # browser test, fake camera
```

Deploy: `npx wrangler deploy` in `worker/` with `ALLOWED_ORIGIN` set to the page's
origin, then set `WORKER_URL` in `config.js` and publish the folder (GitHub Pages).
