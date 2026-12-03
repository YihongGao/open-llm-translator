// Journey: options page layout. Three section cards, the version in the header, a sticky action bar
// that stays inside the viewport, and a dark-mode page that is not white. Writes full-page screenshots
// to the run's artifact directory.
// Usage: node .claude/skills/verify/scripts/journey-options-layout.mjs   (after npm run build:e2e)
// Exit 0 = every check passed. The mock API answers; no real API is called.
import { launch } from "./harness.mjs";

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: ${JSON.stringify(detail)}`}`);
};

const fullShot = async (page, file) => {
  const { width } = page.viewportSize();
  await page.setViewportSize({ width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  await run.screenshot(page, file, { fullPage: true });
  await page.setViewportSize({ width, height: 900 });
};

const run = await launch({ name: "options-layout", locale: "zh-TW" });
try {
  const opt = await run.newPage(`chrome-extension://${run.extId}/options.html`);
  await opt.waitForFunction(() => document.querySelector("#website").textContent === "官網");

  const headings = await opt.$$eval("h2", (els) => els.map((e) => e.textContent));
  check("[zh-TW] section headings", JSON.stringify(headings) === JSON.stringify(["翻譯", "API key", "介面"]), headings);
  const version = await opt.textContent("#version");
  check("#version reads vN", /^v\d/.test(version ?? ""), version);

  await opt.setViewportSize({ width: 1280, height: 400 });
  await opt.evaluate(() => window.scrollTo(0, 0));
  const bar = await opt.evaluate(() => {
    const r = document.querySelector(".actions").getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, vh: innerHeight, docHeight: document.documentElement.scrollHeight };
  });
  check("page is taller than the viewport", bar.docHeight > bar.vh, bar);
  check("action bar visible at scroll top", bar.top >= 0 && bar.bottom <= bar.vh + 0.5, bar);
  const saveVisible = await opt.getByRole("button", { name: "儲存" }).isVisible();
  check("Save button visible at scroll top", saveVisible, saveVisible);

  await opt.setViewportSize({ width: 1280, height: 900 });
  await fullShot(opt, "options-zh-TW-light.png");

  await opt.emulateMedia({ colorScheme: "dark" });
  const bg = await opt.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check("dark mode body background is not white", bg !== "rgb(255, 255, 255)" && bg !== "rgba(0, 0, 0, 0)", bg);
  await fullShot(opt, "options-zh-TW-dark.png");

  await opt.emulateMedia({ colorScheme: "light" });
  await opt.setViewportSize({ width: 480, height: 900 });
  const overflow = await opt.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check("no horizontal overflow at 480px", overflow <= 0, overflow);
  await fullShot(opt, "options-zh-TW-480.png");
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}

const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
