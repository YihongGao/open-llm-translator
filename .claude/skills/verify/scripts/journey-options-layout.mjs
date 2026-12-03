// Journey: options page layout. Three section cards, the version in the header, a floating action bar
// that stays inside the viewport, keeps its buttons on one line, and never covers a focused field, a
// dark-mode page that is not white with a readable Save button, a missing-key warning, and a get-key
// link per provider. Writes full-page screenshots to the run's artifact directory.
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

const channel = (c) => {
  const v = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((x) => {
    const n = x / 255;
    return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const contrast = (a, b) => {
  const [hi, lo] = [channel(a), channel(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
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

  await opt.click("#save");
  await opt.waitForFunction(() => document.querySelector("#status").textContent.length > 0);
  const lines = await opt.evaluate(() => ({
    save: document.querySelector("#save").getBoundingClientRect().height,
    test: document.querySelector("#test").getBoundingClientRect().height,
    status: document.querySelector("#status").textContent,
  }));
  check("[480px] Save and Test stay on one line with a status showing", lines.save < 48 && lines.test < 48, lines);

  await opt.setViewportSize({ width: 1280, height: 480 });
  await opt.evaluate(() => window.scrollTo(0, 0));
  await opt.focus("#openaiApiKey");
  for (let i = 0; i < 6 && (await opt.evaluate(() => document.activeElement.id)) !== "geminiApiKey"; i++) await opt.keyboard.press("Tab");
  await opt.waitForTimeout(300);
  const focus = await opt.evaluate(() => ({
    id: document.activeElement.id,
    bottom: document.activeElement.getBoundingClientRect().bottom,
    barTop: document.querySelector(".actions").getBoundingClientRect().top,
  }));
  check("focused #geminiApiKey sits fully above the action bar", focus.id === "geminiApiKey" && focus.bottom <= focus.barTop, focus);

  await opt.setViewportSize({ width: 1280, height: 900 });
  const hrefs = await opt.$$eval(".get-key", (as) => Object.fromEntries(as.map((a) => [a.dataset.for, [a.href, a.target, a.rel]])));
  const want = {
    anthropicApiKey: "https://console.anthropic.com/settings/keys",
    openaiApiKey: "https://platform.openai.com/api-keys",
    geminiApiKey: "https://aistudio.google.com/apikey",
  };
  check(
    "a get-key link per provider with the right href",
    Object.entries(want).every(([k, u]) => hrefs[k]?.[0] === u && hrefs[k][1] === "_blank" && hrefs[k][2] === "noopener noreferrer"),
    hrefs,
  );

  const noWarn = await opt.isHidden("#openaiApiKeyWarn");
  check("no key warning while the selected model's provider has a key", noWarn, noWarn);
  const openaiModel = await opt.$eval("#model optgroup:nth-of-type(2) option", (o) => o.value);
  await opt.selectOption("#model", openaiModel);
  const warn = await opt.evaluate(() => {
    const w = document.querySelector("#openaiApiKeyWarn");
    const i = document.querySelector("#openaiApiKey");
    return { visible: !w.hidden, text: w.textContent, invalid: i.getAttribute("aria-invalid"), describedby: i.getAttribute("aria-describedby") === w.id };
  });
  check("missing OpenAI key shows the inline warning", warn.visible && /OpenAI/.test(warn.text) && warn.invalid === "true" && warn.describedby, warn);
  await opt.click("#save");
  await opt.waitForFunction(() => document.querySelector("#status").textContent.includes("OpenAI"));
  const status = await opt.evaluate(() => ({ text: document.querySelector("#status").textContent, cls: document.querySelector("#status").className }));
  check("Save with the warning showing reports a warning, not Saved", status.cls === "warn" && /OpenAI/.test(status.text), status);
  await opt.fill("#openaiApiKey", "sk-typed");
  const cleared = await opt.evaluate(() => ({ hidden: document.querySelector("#openaiApiKeyWarn").hidden, status: document.querySelector("#status").textContent }));
  check("typing a key hides the warning and clears the stale status", cleared.hidden && cleared.status === "", cleared);
  await opt.fill("#openaiApiKey", "");

  await opt.emulateMedia({ colorScheme: "dark" });
  const btn = await opt.evaluate(() => {
    const cs = getComputedStyle(document.querySelector("#save"));
    return { fg: cs.color, bg: cs.backgroundColor };
  });
  const ratio = contrast(btn.fg, btn.bg);
  check("dark-mode Save button contrast is at least 4.5:1", ratio >= 4.5, { ...btn, ratio });
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}

const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
