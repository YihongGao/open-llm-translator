// Journey: the landing site's image translation test page (site/manga/, linked from the store's reviewer
// instructions), built with scripts/build-site.mjs and served locally, with the API mocked.
// Checks that the comic page fits the screen on a small laptop viewport (continuous mode skips a picture taller
// than the screen), and that turning on 漫畫翻譯 from the popup (the same background function as Alt+I; the key
// press itself is NOT verified) translates it with one API call, the overlay over the picture.
// Usage: node .claude/skills/verify/scripts/journey-site-manga.mjs
// Exit 0 = every check passed. Evidence in the printed artifacts dir.
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { MOCK_IMAGE_REGIONS, REPO, hasImage, launch } from "./harness.mjs";

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b) => Math.abs(a - b) <= 2;

execFileSync(process.execPath, ["scripts/build-site.mjs"], { cwd: REPO });
const SITE = path.join(REPO, "dist-site");
const TYPES = { ".html": "text/html; charset=utf-8", ".png": "image/png", ".css": "text/css", ".js": "text/javascript" };
const server = createServer(async (req, res) => {
  let file = path.join(SITE, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (file.endsWith(path.sep) || file.endsWith("/")) file = path.join(file, "index.html");
  if (!file.startsWith(SITE)) return void res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/manga/`;

/** The picture's box, the viewport, and every overlay with its status and texts. */
const state = (page) =>
  page.evaluate(() => {
    const img = document.getElementById("page");
    const b = img.getBoundingClientRect();
    const root = document.querySelector("llmt-image-layer")?.shadowRoot ?? null;
    return {
      loaded: img.complete && img.naturalWidth > 0,
      img: { x: b.x, y: b.y, width: b.width, height: b.height },
      viewport: { width: innerWidth, height: innerHeight },
      images: [...(root?.querySelectorAll(".image") ?? [])].map((c) => ({
        box: { x: parseFloat(c.style.left), y: parseFloat(c.style.top), width: parseFloat(c.style.width), height: parseFloat(c.style.height) },
        status: c.querySelector(".status")?.textContent ?? null,
        texts: [...c.querySelectorAll(".region")].map((e) => e.textContent),
      })),
    };
  });
const fits = (st) => st.img.y >= 0 && st.img.y + st.img.height <= st.viewport.height && st.img.x >= 0 && st.img.x + st.img.width <= st.viewport.width;

const run = await launch({ name: "site-manga" });
try {
  const page = await run.newPage(url);
  await page.waitForFunction(() => document.getElementById("page").complete);
  const big = await state(page);
  check("the test page's picture loads from the built site", big.loaded, big);
  check("at 1280x900 the whole picture is on screen", fits(big), big);

  // A common laptop viewport: 1366x768 screen minus the browser's toolbars.
  await page.setViewportSize({ width: 1366, height: 657 });
  await sleep(200);
  const small = await state(page);
  check("at 1366x657 the whole picture is still on screen", fits(small), small);
  check("and it is large enough to translate (at least 160 px each way)", small.img.width >= 160 && small.img.height >= 160, small.img);

  const popup = await run.openPopup();
  await popup.click("#images");
  const until = Date.now() + 20000;
  let st = await state(page);
  while (Date.now() < until && !(st.images.length === 1 && st.images[0].status?.startsWith("已翻譯"))) {
    await sleep(200);
    st = await state(page);
  }
  await run.screenshot(page, "01-translated.png");
  const overlay = st.images[0];
  check("漫畫翻譯 translates the picture", !!overlay && overlay.status?.startsWith("已翻譯"), st.images);
  check(
    "the overlay sits over the picture",
    !!overlay && near(overlay.box.x, st.img.x) && near(overlay.box.y, st.img.y) && near(overlay.box.width, st.img.width) && near(overlay.box.height, st.img.height),
    { overlay: overlay?.box, img: st.img },
  );
  check("with the mocked translations", overlay?.texts.join() === MOCK_IMAGE_REGIONS.map((r) => r.text).join(), overlay?.texts);
  const calls = run.calls.filter((c) => hasImage(c.body)).length;
  check("one API call", calls === 1, calls);
} catch (err) {
  check("site manga journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.close();
  server.close();
}

const failed = results.filter((r) => !r.ok);
for (const f of failed) console.log(`  ${f.name}: ${JSON.stringify(f.detail)}`);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
console.log("NOT verified: the Alt+I key press (the popup button is the entry point driven), a real API response, the deployed GitHub Pages copy.");
process.exit(failed.length ? 1 : 0);
