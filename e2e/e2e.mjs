// End-to-end check of index.html against the local Worker, with a fake camera.
import puppeteer from "puppeteer-core";
import fs from "node:fs";
const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const KEY = fs.readFileSync(process.argv[2], "utf8").split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
const APP = "http://localhost:8000/index.html";
// Real containers of your own inventory, kept out of git (see e2e/README note in make_videos.py):
// {"room": "...", "cabinet": "...", "shelfA": "<cabinet>-A", "shelfB": "<cabinet>-B"}
const L = JSON.parse(fs.readFileSync(new URL("./local.json", import.meta.url), "utf8"));
const results = [];
const check = (name, ok, detail = "") => results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);

async function run(video, fn) {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: [
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${video}`] });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The deliberate wrong-key login logs one 401; anything else is a real error.
  page.on("console", (m) => m.type() === "error" && !m.text().includes("status of 401") && errors.push(m.text()));
  await page.goto(APP, { waitUntil: "networkidle0" });
  try { await fn(page); } catch (e) { check(`${video} scenario`, false, e.message); }
  check(`${video.split("/").pop()} no page errors`, errors.length === 0, errors.join(" | "));
  await browser.close();
}
const visible = (page, id) => page.$eval(`#${id}`, (el) => !el.hidden);
const val = (page, id) => page.$eval(`#${id}`, (el) => el.value);
const text = (page, id) => page.$eval(`#${id}`, (el) => el.textContent);
async function login(page, key = KEY) {
  await page.type("#key", key);
  await page.click("#loginForm button[type=submit]");
  await page.waitForFunction(() => !document.getElementById("ready").hidden
    || /rejected|Cannot reach/.test(document.getElementById("status").textContent), { timeout: 15000 });
}

const dir = process.argv[3];
await run(`${dir}/bottle.y4m`, async (page) => {
  check("login screen first", await visible(page, "login"));
  await login(page, "definitely-wrong");
  check("bad key rejected", (await text(page, "status")).includes("rejected"), await text(page, "status"));
  await page.$eval("#key", (el) => (el.value = ""));
  await login(page);
  check("real key -> Ready", await visible(page, "ready"));
  check("key only in sessionStorage", await page.evaluate(() => localStorage.length === 0 && !!sessionStorage.getItem("rspaceKey")));
  await page.click("#startScan");
  await page.waitForFunction(() => document.getElementById("scanTitle").textContent.startsWith("2/2"), { timeout: 30000 });
  check("bottle scan -> shelf step", true);
  const got = { name: await val(page, "f-name"), cas: await val(page, "f-cas"), lot: await val(page, "f-lot"),
    art: await val(page, "f-articleNo"), amount: await val(page, "f-amount"), unit: await val(page, "f-unit") };
  check("Roth lookup filled the form",
    got.name === "Nicotinsäure / Nicotinic acid" && got.cas === "59-67-6" && got.lot === "146389734"
    && got.art === "3815.1" && got.amount === "100" && got.unit === "g", JSON.stringify(got));
  await page.click("#cancelScan");
  check("cancel returns to the filled form", await visible(page, "review"));
  await page.evaluate(() => sessionStorage.setItem("rspaceKeyTouched", "0"));
  await page.click("#lookup");
  await page.waitForFunction(() => !document.getElementById("login").hidden, { timeout: 5000 });
  check("idle session -> login, form kept", (await val(page, "f-name")).startsWith("Nicotins"), await text(page, "status"));
});

await run(`${dir}/shelf.y4m`, async (page) => {
  await login(page);
  await page.click("#startManual");
  await page.click("#scanShelf");
  await page.waitForFunction(() => document.getElementById("f-shelf").value, { timeout: 30000 });
  check("shelf QR -> shelf chosen", (await val(page, "f-shelf")) === L.shelfA, await val(page, "f-shelf"));
  await page.click("#save");
  check("save without name blocked by form", await visible(page, "review"));
});

await run(`${dir}/cabinet.y4m`, async (page) => {
  await login(page);
  await page.click("#startManual");
  await page.click("#scanShelf");
  await page.waitForFunction(() => !document.getElementById("shelfChoice").hidden, { timeout: 30000 });
  const buttons = await page.$$eval("#shelfButtons button", (bs) => bs.map((b) => b.textContent));
  check("cabinet QR -> shelf buttons", buttons.includes(L.shelfA), buttons.join(", "));
  await page.click("#shelfButtons button");
  check("picking a shelf fills the form", (await val(page, "f-shelf")).startsWith(`${L.cabinet}-`));
  const pick = async (label) => {
    await page.waitForFunction((l) => [...document.querySelectorAll("#pickerButtons button")]
      .some((b) => b.textContent === l), { timeout: 15000 }, label);
    await page.evaluate((l) => [...document.querySelectorAll("#pickerButtons button")]
      .find((b) => b.textContent === l).click(), label);
  };
  await page.click("#chooseShelf");
  await pick(L.room);
  await pick(L.cabinet);
  await pick(L.shelfB);
  check("shelf picked from list without camera", (await val(page, "f-shelf")) === L.shelfB, await val(page, "f-shelf"));
  await page.reload({ waitUntil: "networkidle0" });
  check("reload (pagehide) forgets the key", await visible(page, "login"));
});

console.log(results.join("\n"));
