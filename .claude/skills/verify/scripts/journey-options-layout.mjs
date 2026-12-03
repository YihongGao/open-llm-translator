// Journey: options page. Three section cards, the version in the header, Save and Test connection at the
// bottom of the API keys card on one line, a dark-mode page that is not white with a readable Save
// button, a missing-key warning, a get-key link per provider. Model and target language save on change
// with an inline note, Test connection never writes storage and uses a typed unsaved key, and a change
// made elsewhere shows up in the open page. Writes screenshots to the run's artifact directory.
// Each API key label carries its provider icon in the label colour.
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

  const actions = await opt.evaluate(() => {
    const bar = document.querySelector(".actions");
    return { position: getComputedStyle(bar).position, inKeysCard: bar.closest(".card").querySelector("h2").textContent, scrollPadding: getComputedStyle(document.documentElement).scrollPaddingBottom };
  });
  check("Save and Test sit in the API keys card in normal flow", actions.position === "static" && actions.inKeysCard === "API key" && actions.scrollPadding === "auto", actions);

  await opt.setViewportSize({ width: 1280, height: 900 });
  const iconInfo = () => opt.$$eval(".key-field", (fields) => fields.map((f) => {
    const label = f.closest(".row").querySelector("label");
    const svg = label.querySelector("svg");
    const box = svg.getBoundingClientRect();
    const labelBox = label.getBoundingClientRect();
    return { text: label.textContent, w: box.width, h: box.height, aria: svg.getAttribute("aria-hidden"), fill: getComputedStyle(svg).fill, color: getComputedStyle(label).color, inside: box.top >= labelBox.top && box.bottom <= labelBox.bottom };
  }));
  const icons = await iconInfo();
  check(
    "each key label has a visible aria-hidden provider icon and its text is just the provider name",
    JSON.stringify(icons.map((i) => i.text)) === JSON.stringify(["Anthropic API key", "OpenAI API key", "Gemini API key"]) &&
      icons.every((i) => i.w > 0 && i.h > 0 && i.aria === "true" && i.inside),
    icons,
  );
  await opt.emulateMedia({ colorScheme: "dark" });
  const darkIcons = await iconInfo();
  check("dark mode: each icon is filled with its label's colour", darkIcons.every((i) => i.fill === i.color && i.color !== icons[0].color), darkIcons);
  await opt.emulateMedia({ colorScheme: "light" });
  await opt.setViewportSize({ width: 1280, height: 900 });
  await fullShot(opt, "options-r2-zh-TW-light.png");

  await opt.emulateMedia({ colorScheme: "dark" });
  const bg = await opt.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check("dark mode body background is not white", bg !== "rgb(255, 255, 255)" && bg !== "rgba(0, 0, 0, 0)", bg);
  await fullShot(opt, "options-r2-zh-TW-dark.png");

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

  const stored = (key) => run.sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
  const waitStored = async (key, value) => {
    for (let i = 0; i < 40 && (await stored(key)) !== value; i++) await opt.waitForTimeout(100);
    return stored(key);
  };

  check("the model change saved without pressing Save", (await waitStored("model", openaiModel)) === openaiModel, await stored("model"));
  const modelNote = await opt.evaluate(() => ({ text: document.querySelector("#modelNote").textContent, role: document.querySelector("#modelNote").getAttribute("role") }));
  check("model change shows an inline Saved note", modelNote.text === "已儲存" && modelNote.role === "status", modelNote);
  await opt.selectOption("#model", "claude-haiku-5-5");
  await waitStored("model", "claude-haiku-5-5");

  await opt.selectOption("#targetLang", "ja");
  check("target language saved without pressing Save", (await waitStored("targetLang", "ja")) === "ja", await stored("targetLang"));
  const langNote = await opt.evaluate(() => ({ text: document.querySelector("#targetLangNote").textContent, modelNote: document.querySelector("#modelNote").textContent }));
  check("target language note says to toggle open pages, and the model note is gone", /重新切換翻譯/.test(langNote.text) && langNote.modelNote === "", langNote);
  await opt.evaluate(() => scrollTo(0, 0));
  await run.screenshot(opt, "options-r2-target-lang-note.png", { clip: { x: 0, y: 0, width: 1280, height: 560 } });
  await opt.selectOption("#targetLang", "zh-TW");
  await waitStored("targetLang", "zh-TW");

  const SAVED_KEY = await stored("anthropicApiKey");
  run.setMock("401");
  await opt.fill("#anthropicApiKey", "sk-ant-typed-wrong");
  await opt.click("#test");
  await opt.waitForFunction(() => document.querySelector("#status").textContent.includes("401"));
  const failed = await opt.evaluate(() => ({ text: document.querySelector("#status").textContent, cls: document.querySelector("#status").className }));
  check("failed test with a typed key says to check the key above", failed.cls === "err" && failed.text.includes("上方") && !failed.text.includes("設定頁"), failed);
  check("failed test left the stored key unchanged", (await stored("anthropicApiKey")) === SAVED_KEY, "stored key changed");
  check("the typed key stays in the field after a failed test", (await opt.inputValue("#anthropicApiKey")) === "sk-ant-typed-wrong");
  const card = await opt.locator(".card", { has: opt.locator("#test") }).boundingBox();
  await run.screenshot(opt, "options-r2-keys-card-failed-test.png", { fullPage: true, clip: card });

  run.setMock("ok");
  await opt.click("#test");
  await opt.waitForFunction(() => document.querySelector("#status").textContent.startsWith("成功"));
  const okText = await opt.textContent("#status");
  check("successful test with an unsaved key says it is not saved yet", okText.includes("還沒儲存"), okText);
  check("successful test still did not save the key", (await stored("anthropicApiKey")) === SAVED_KEY, "stored key changed");
  await opt.fill("#anthropicApiKey", "");
  await opt.click("#test");
  await opt.waitForFunction(() => document.querySelector("#status").textContent === "測試中…" || document.querySelector("#status").textContent.startsWith("成功") && !document.querySelector("#status").textContent.includes("還沒"));
  await opt.waitForFunction(() => document.querySelector("#status").textContent !== "測試中…");
  const plainOk = await opt.textContent("#status");
  check("test with an empty field uses the stored key and shows no hint", plainOk.startsWith("成功") && !plainOk.includes("還沒"), plainOk);

  await run.sw.evaluate(() => chrome.storage.local.set({ targetLang: "ko", openaiApiKey: "sk-openai-from-elsewhere-ABCD" }));
  await opt.waitForFunction(() => document.querySelector("#targetLang").value === "ko");
  const synced = await opt.evaluate(() => ({ placeholder: document.querySelector("#openaiApiKey").placeholder, clearDisabled: document.querySelector('.clear-key[data-for="openaiApiKey"]').disabled, typed: document.querySelector("#anthropicApiKey").value }));
  check("a change made elsewhere updates the select and the stored-key placeholder", synced.placeholder.includes("ABCD") && !synced.clearDisabled, synced);
  await run.sw.evaluate(() => chrome.storage.local.set({ targetLang: "zh-TW" }));

  await opt.emulateMedia({ colorScheme: "dark" });
  const btn = await opt.evaluate(() => {
    const cs = getComputedStyle(document.querySelector("#save"));
    return { fg: cs.color, bg: cs.backgroundColor };
  });
  const ratio = contrast(btn.fg, btn.bg);
  check("dark-mode Save button contrast is at least 4.5:1", ratio >= 4.5, { ...btn, ratio });

  await opt.emulateMedia({ colorScheme: "light" });
  await opt.selectOption("#uiLanguage", "en");
  await opt.waitForFunction(() => document.querySelector("h1").textContent.includes("Settings"));
  await opt.setViewportSize({ width: 480, height: 900 });
  await opt.fill("#anthropicApiKey", "sk-ant-typed-wrong");
  run.setMock("401");
  await opt.click("#test");
  await opt.waitForFunction(() => document.querySelector("#status").textContent.includes("401"));
  const enText = await opt.textContent("#status");
  check("[en] failed test says to check the key above", /Check the key above/.test(enText) && !/settings page/.test(enText), enText);
  await opt.selectOption("#targetLang", "ja");
  await opt.waitForFunction(() => document.querySelector("#targetLangNote").textContent !== "");
  await fullShot(opt, "options-r2-en-480.png");
  check("[en 480px] no horizontal overflow", (await opt.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}

const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
