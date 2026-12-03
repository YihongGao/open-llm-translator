// Journey: website and privacy links. Under a zh-TW browser the popup footer and the options page
// footer link to the zh-tw landing page; choosing 日本語 in the UI language select switches the
// options page's website link to /en/ and 公式サイト.
// Usage: node .claude/skills/verify/scripts/journey-site-links.mjs   (after npm run build:e2e)
// Exit 0 = every check passed. The mock API answers; no real API is called.
import { launch } from "./harness.mjs";

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: ${JSON.stringify(detail)}`}`);
};
const eq = (name, actual, expected) => check(name, actual === expected, { actual, expected });

const SITE = "https://yihonggao.github.io/open-llm-translator/";

const run = await launch({ name: "site-links", locale: "zh-TW" });
try {
  const page = await run.newPage(run.fixture("article.html"));
  const popup = await run.openPopup();
  const link = await popup.eval((w, doc) => {
    const a = doc.querySelector("#website");
    return { text: a.textContent, href: a.href, target: a.target, rel: a.rel, fits: doc.documentElement.scrollWidth <= 300 + 28 };
  });
  eq("[zh-TW] popup #website text", link.text, "官網");
  eq("[zh-TW] popup #website href", link.href, `${SITE}zh-tw/`);
  eq("[zh-TW] popup #website opens a new tab", link.target, "_blank");
  check("[zh-TW] popup #website rel is noopener", link.rel.includes("noopener"), link.rel);
  check("[zh-TW] popup footer does not overflow", link.fits, link);
  await page.bringToFront();

  const shot = await run.newPage(`chrome-extension://${run.extId}/popup.html`);
  await shot.setViewportSize({ width: 330, height: 330 });
  await run.screenshot(shot, "popup-zh-TW.png");

  const opt = await run.newPage(`chrome-extension://${run.extId}/options.html`);
  await opt.waitForFunction(() => document.querySelector("#website").textContent === "官網");
  const read = (sel) => opt.evaluate((s) => ({ text: document.querySelector(s).textContent, href: document.querySelector(s).href }), sel);
  const web = await read("#website");
  const priv = await read("#privacy");
  eq("[zh-TW] options #website text", web.text, "官網");
  eq("[zh-TW] options #website href", web.href, `${SITE}zh-tw/`);
  eq("[zh-TW] options #privacy text", priv.text, "隱私權政策");
  eq("[zh-TW] options #privacy href", priv.href, `${SITE}privacy/`);
  await run.screenshot(opt, "options-footer-zh-TW.png", { fullPage: true });

  await opt.locator("#uiLanguage").selectOption("ja");
  await opt.waitForFunction(() => document.querySelector("#website").textContent === "公式サイト");
  eq("[ja] options #website href", (await read("#website")).href, `${SITE}en/`);
  eq("[ja] options #privacy text", (await read("#privacy")).text, "プライバシーポリシー");
  eq("[ja] options #privacy href", (await read("#privacy")).href, `${SITE}privacy/`);
  await run.screenshot(opt, "options-footer-ja.png", { fullPage: true });

  await opt.locator("#uiLanguage").selectOption("zh_CN");
  await opt.waitForFunction(() => document.querySelector("#website").textContent === "官网");
  eq("[zh_CN] options #website href", (await read("#website")).href, `${SITE}zh-tw/`);
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}

const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
