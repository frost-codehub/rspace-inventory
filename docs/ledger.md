# SDD ledger — plan: Chemical_importer_app/docs/plan.md

Setup: Ruling: no git repo → no worktree, no commits, no task-start/task-done scripts; ledger kept here, task completion = named test command green — cost if wrong: no per-task diff range for review.
Pre-flight:
- T3 consumes T1 (QR content) + T2 (shelf ids in containers.json): T1 step 2 needs a QR from the maintainer → Ruling: use `{BASE_URL}/globalId/<globalId>` (RSpace's documented global-id URL) until confirmed — cost if wrong: relabel print run.
- T6 consumes T1 (add-subsample endpoint) + T4 functions: consistent.
- T8 consumes T4/T5/T6 interfaces: consistent.
Task 1: Step 1 done (POST /subSamples verified, see design.md). Step 2 pending the maintainer's QR sample. Step 3 deferred to Task 9.
Task 1: complete (probe: POST /subSamples → 201, probe sample deleted=True)
Task 2: Ruling: Step 5 (fill Shelves in cabinets.csv + --apply) waits for the maintainer's real shelf counts — writes to RSpace need his go — cost if wrong: none, code path is inert without the column.
Task 2: complete (code + tests; python test_rspace_inventory_lookup.py → 15/15; build-containers dry run → 0 to create, unchanged behaviour)
Task 3: Ruling: refactored page_tex/build_tex to take pre-rendered cells so cabinet and shelf labels share one layout — cabinet .tex verified byte-identical to the old cabinet-labels-A.tex — cost if wrong: none observed.
Task 3: complete (python test_rspace_labels.py → 2/2; --shelves prints "no shelf has a known RSpace container id yet" until Task 2 step 5)
Task 4: Ruling: test runner is `node --test test_*.mjs` (Node 20 does not auto-discover `test_` names) — cost if wrong: none.
Task 4: Ruling: normaliseQuantity("1.000") -> "1", same as Python (its docstring claims "1000"; single separator = decimal) — both tools agree — cost if wrong: a German thousands-dotted pack size reads 1000x too small; review form shows it before save.
Task 4: complete (node --test test_*.mjs → 14/14)
Task 5: complete (node --test test_*.mjs → 19/19 at that point)
Task 6: Ruling: list rows come from GET /subSamples (embeds sample.fields + parentContainers, verified live: parentContainers[0] = direct shelf) instead of per-sample detail fetches — 2 requests instead of ~150 — cost if wrong: none observed.
Task 6: Ruling: createClient takes listDocumentId as an option; config.js is imported by index.html only, keeps rspace.js testable — cost if wrong: none.
Task 6: Ruling: list strips HTML tags from names (live names contain <i>…</i>) — cost if wrong: none.
Task 6: complete (node --test test_*.mjs → 29/29)
Task 7: Ruling: compatibility_date 2026-05-01 (local wrangler 4.86 rejects newer dates; Worker uses no new runtime features) — cost if wrong: none.
Task 7: Ruling: Worker sends a browser User-Agent upstream (Roth API 403s non-browser clients, same as rspace_photos.py) — cost if wrong: none.
Task 7: complete (node --test test_*.mjs → 36/36; wrangler dev live: RSpace 200+ACAO, bad key 401, Roth de/en 200 with CAS, foreign origin 403, preflight 204)
Task 8: Ruling: added an automated browser e2e (puppeteer-core + Chromium fake camera, e2e/) instead of a manual webcam walk — repeatable — cost if wrong: none.
Task 8: Ruling: stops before "Save" in e2e — a save is a real inventory write; save path is covered by unit tests + the live POST /subSamples probe — cost if wrong: first real save is the maintainer's.
Task 8: Bug found by e2e and fixed TDD: touch() revived an expired session on the next click (test_session "touch after the idle limit does not revive the session" RED→GREEN).
Task 8: complete (node --test test_*.mjs → 37/37; node e2e/e2e.mjs → 16/16 PASS twice)
Task 9: partial — README.md + CLAUDE.md (workstream 4, Shelves column, --shelves) done; deploy, phone test, second-account probe wait for the maintainer.
Final review: fresh reviewer (opus). Verdict before fixes: don't ship (C1, I1, I2).
Final: fixed C1 duplicate package on retry after a post-write failure — test_rspace "saveEntry reports a failed shelf move instead of throwing once the package exists" RED→GREEN; UI clears the form as soon as saveEntry resolves, list update isolated in refreshList (never re-enables Save); suite 41/41.
Final: fixed I1 product match by name — findProduct now searches the article number and compares article + manufacturer (live check: /search finds 3815.1, 1709.1, C1875, 1.04007.0250) — tests "finds an existing product by article number even when the name differs" RED→GREEN, "does not treat another manufacturer's article number as the same product"; suite 41/41.
Final: fixed I2 manual entry needs a camera for the shelf — "Choose from list" room→cabinet→shelf picker (client.rooms) — test "rooms lists the top-level containers" RED→GREEN, e2e "shelf picked from list without camera" RED→GREEN; e2e 17/17.
Final: fixed I4 cabinet fallback offered non-shelf containers — buttons filtered with isShelfName (covered by e2e cabinet scenario).
Final: fixed I5 --shelves overwrote cabinet-labels-*.tex — test_rspace_labels "shelf labels do not overwrite cabinet labels by default" RED→GREEN, 3/3.
Final: Ruling: I3 (list rebuilt from the saver's own /subSamples view may shrink if a non-owner's listing is filtered) — not fixed in code; the second-account probe (Task 9 step 3) is a precondition for rollout and decides it — cost if wrong: a colleague's save could drop rows from the list document (revision history keeps the old version).
Final: minor (deferred): M1 cancel during camera permission prompt leaves the camera running.
Final: minor (deferred): M2 a Roth lookup network error during the bottle step stalls the scanner (user must press Cancel).
Final: minor (deferred): M4 entity decoding narrower than Python html.unescape (&#946; etc.).
Final: minor (deferred): M5 Shelves column not validated to single letters.
Final: minor (deferred): M6 POST /subSamples without singleSubSampleQuantity (PUT sets it right after for grams).
Final: minor (deferred): M7 unit forces State solid/liquid, overriding a manual "solution".
Final: minor (deferred): M8 Worker forwards apikey to Roth too; Origin check is not a security boundary against non-browser clients.
Final: minor (deferred): M9 zxing-wasm from CDN without integrity check, runs beside the key.
Final: minor (deferred): M10 cabinets.csv header still says shelves are not listed (CLAUDE.md already updated) — changes with the Shelves column.
Final: M3 (retry panel stayed visible) resolved as part of the C1 rewrite (refreshList hides it on ok/skipped).
