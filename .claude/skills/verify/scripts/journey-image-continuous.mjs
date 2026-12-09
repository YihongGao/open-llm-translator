// Journey: continuous image translation on a page-turning viewer (one <canvas> per page in a strip moved by a CSS
// transform, no URL change, contextmenu cancelled; fixtures/manga-viewer.html), with the API mocked.
// Turned on from the popup's button (the shortcut goes through the same background function; the Alt+I key press
// itself is NOT verified). Then: the page on screen is translated; turning the page translates the next one
// with no further action; going back shows the first overlay again with no new API request; the pill's ✕ turns
// the mode off and removes everything, and a later page turn costs nothing.
// Usage: node .claude/skills/verify/scripts/journey-image-continuous.mjs
// Exit 0 = every check passed. Evidence in the printed artifacts dir.
import { MOCK_IMAGE_REGIONS, MOCK_PREFIX, hasImage, launch } from "./harness.mjs";

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOLERANCE_PX = 2;
const near = (a, b) => Math.abs(a - b) <= TOLERANCE_PX;
const sameRect = (a, b) => near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height);

/** The pages' boxes, the pill, and every overlay container with its chip text and visibility. */
const state = (page) =>
  page.evaluate(() => {
    const rect = (e) => {
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    };
    const root = document.querySelector("llmt-image-layer")?.shadowRoot ?? null;
    const pill = root?.querySelector(".pill") ?? null;
    return {
      pages: ["p0", "p1", "p2"].map((id) => rect(document.getElementById(id))),
      layer: root !== null,
      pill: pill ? { hidden: pill.hidden, text: pill.textContent } : null,
      images: [...(root?.querySelectorAll(".image") ?? [])].map((c) => ({
        // Where the overlay puts it (style), which holds while it is hidden off screen.
        box: { x: parseFloat(c.style.left), y: parseFloat(c.style.top), width: parseFloat(c.style.width), height: parseFloat(c.style.height) },
        shown: getComputedStyle(c).display !== "none",
        status: c.querySelector(".status")?.textContent ?? null,
        texts: [...c.querySelectorAll(".region")].map((e) => e.textContent),
      })),
    };
  });

async function waitFor(fn, pred, { timeout = 20000, label }) {
  const until = Date.now() + timeout;
  let last;
  while (Date.now() < until) {
    last = await fn();
    if (pred(last)) return last;
    await sleep(200);
  }
  throw new Error(`timeout waiting for ${label}; last state: ${JSON.stringify(last)}`);
}

const apiCalls = (run) => run.calls.filter((c) => hasImage(c.body)).length;
const DONE = "已翻譯 2 處文字";
const overlayOn = (st, i) => st.images.find((c) => sameRect(c.box, st.pages[i]));

const run = await launch({ name: "image-continuous" });
try {
  const page = await run.newPage(run.fixture("manga-viewer.html"));
  await page.waitForFunction(() => ["p0", "p1", "p2"].every((id) => document.getElementById(id).getContext("2d").getImageData(450, 640, 1, 1).data[3] > 0));
  const prevented = await page.evaluate(() => !document.getElementById("p0").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
  check("fixture: the viewer cancels contextmenu", prevented, prevented);

  /** Opens the popup over the page and reads its switch, waiting up to 3 s for `expected` (the state arrives from the page after the popup opens). */
  const switchState = async (expected) => {
    await page.bringToFront();
    const p = await run.openPopup();
    let on = null;
    for (let i = 0; i < 30 && on !== expected; i++) {
      on = await p.eval((w, doc) => doc.getElementById("images").getAttribute("aria-checked"));
      if (on !== expected) await sleep(100);
    }
    await p.eval((w) => w.close());
    await sleep(300);
    return on;
  };

  // 1. On from the popup.
  const popup = await run.openPopup();
  const button = await popup.eval((w, doc) => ({ text: doc.getElementById("images").textContent, on: doc.getElementById("images").getAttribute("aria-checked") }));
  check("the popup's button is 漫畫翻譯, shown off", button.text.includes("漫畫翻譯") && button.on === "false", button);
  await popup.click("#images");
  const first = await waitFor(() => state(page), (st) => st.pill && !st.pill.hidden && st.images.length === 1 && st.images[0].status === DONE, { label: "page 1 translated" });
  await run.screenshot(page, "01-first-page.png");
  check("the first page on screen is translated, with its overlay over it", !!overlayOn(first, 0) && overlayOn(first, 0).texts.join() === MOCK_IMAGE_REGIONS.map((r) => r.text).join(), first.images);
  check("the indicator shows while on", first.pill.text.includes("漫畫翻譯已開啟"), first.pill);
  check("the popup's switch shows it on", (await switchState("true")) === "true");
  check("one API call so far", apiCalls(run) === 1, apiCalls(run));

  // 2. Turn the page: nothing is pressed but the page's own key.
  await page.bringToFront();
  await page.keyboard.press("ArrowLeft");
  const second = await waitFor(() => state(page), (st) => st.images.length === 2 && st.images.every((c) => c.status === DONE) && st.pages[1].x > 100 && st.pages[1].x < 900, { label: "page 2 translated" });
  await run.screenshot(page, "02-second-page.png");
  check("the next page is translated with no further action", !!overlayOn(second, 1) && overlayOn(second, 1).shown, second.images);
  check("the first page keeps its overlay after leaving the screen, hidden off to the side", !!overlayOn(second, 0) && second.pages[0].x < 0 && !overlayOn(second, 0).shown, second);
  check("two API calls in all", apiCalls(run) === 2, apiCalls(run));

  // 3. Back to the first page: shown at once, no request.
  await page.keyboard.press("ArrowRight");
  await waitFor(() => state(page), (st) => st.pages[0].x > 100 && !!overlayOn(st, 0)?.shown, { label: "page 1 overlay back on screen" });
  await sleep(2500); // longer than a settle plus a scan: a wrongly repeated request would show by now
  const again = await state(page);
  check("going back shows the first page's translation again", !!overlayOn(again, 0)?.shown && overlayOn(again, 0).status === DONE && sameRect(overlayOn(again, 0).box, again.pages[0]), again.images);
  check("and sends no new API request", apiCalls(run) === 2, apiCalls(run));

  // 4. Off from the pill.
  await page.locator("llmt-image-layer .pill button").click();
  const off = await state(page);
  check("the pill's ✕ removes the indicator and every overlay", !off.layer && off.images.length === 0, off);
  check("the popup's switch shows it off again", (await switchState("false")) === "false");
  await page.keyboard.press("ArrowLeft");
  await sleep(2500);
  check("after that a page turn translates nothing", apiCalls(run) === 2 && !(await state(page)).layer, apiCalls(run));
} catch (err) {
  check("continuous journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.close();
}

const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
console.log("NOT verified: the Alt+I key press (the popup button is the entry point driven), a real API response.");
process.exit(failed.length ? 1 : 0);
