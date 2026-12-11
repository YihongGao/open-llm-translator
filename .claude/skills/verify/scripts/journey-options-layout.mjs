// Journey: options page. Four section cards, the version in the header, Save and Test connection at the
// bottom of the API keys card on one line, a dark-mode page that is not white with a readable Save
// button, a missing-key warning, a get-key link per provider. Model and target language save on change
// with an inline note, Test connection never writes storage and uses a typed unsaved key, and a change
// made elsewhere shows up in the open page. Writes screenshots to the run's artifact directory.
// Each API key label carries its provider icon in the label colour. The API keys card keeps its two notes
// (how the key is stored, data security) in <details> closed by default, with a learn-more link per UI language.
// The Interface card lists the keyboard commands with their keys and opens chrome://extensions/shortcuts.
// Usage: node .claude/skills/verify/scripts/journey-options-layout.mjs   (after npm run build:e2e)
// Exit 0 = every check passed. The mock API answers; no real API is called.
import { launch } from "./harness.mjs";

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: ${JSON.stringify(detail)}`}`);
};

const keysCardShot = async (page, file) => {
  await page.evaluate(() => { document.querySelectorAll("details.note")[1].open = true; });
  const clip = await page.evaluate(() => {
    const r = document.querySelector("#anthropicApiKey").closest(".card").getBoundingClientRect();
    return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height };
  });
  await run.screenshot(page, file, { fullPage: true, clip });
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
  check("[zh-TW] section headings", JSON.stringify(headings) === JSON.stringify(["翻譯", "名稱對照表", "API key", "介面"]), headings);
  const version = await opt.textContent("#version");
  check("#version reads vN", /^v\d/.test(version ?? ""), version);

  const notes = () => opt.$$eval("details.note", (ds) => ds.map((d) => ({ title: d.querySelector(".note-title").textContent, open: d.open })));
  const leads = () => opt.$$eval("details.note", (ds) => ds.map((d) => {
    const lead = d.querySelector(".note-lead");
    const title = d.querySelector(".note-title");
    return { text: lead.textContent, visible: lead.checkVisibility(), inSummary: d.querySelector("summary").contains(lead), leadWeight: getComputedStyle(lead).fontWeight, titleWeight: getComputedStyle(title).fontWeight, leadSize: parseFloat(getComputedStyle(lead).fontSize) < parseFloat(getComputedStyle(title).fontSize) };
  }));
  const closed = await notes();
  check("[zh-TW] both notes are closed by default with their titles", JSON.stringify(closed) === JSON.stringify([{ title: "API key 儲存方式", open: false }, { title: "資料安全", open: false }]), closed);
  const closedLeads = await leads();
  const wantLeads = ["API key 只存在您這個瀏覽器，不會傳給開發者。", "本擴充功能沒有自己的伺服器，開發者不會收到、也不會收集您的任何資料。"];
  check(
    "[zh-TW] while closed, both reassuring leads are visible inside their summaries, in a lighter smaller weight than the 600 title",
    closedLeads.every((l, i) => l.text === wantLeads[i] && l.visible && l.inSummary && l.titleWeight === "600" && l.leadWeight === "400" && l.leadSize),
    closedLeads,
  );
  check("[zh-TW] the fact lists are hidden while closed", !(await opt.isVisible("#dataNotice")) && !(await opt.isVisible("#keyFacts")), "visible");
  await run.screenshot(opt, "options-r5-keys-closed-zh-TW-light.png", { fullPage: true, clip: await opt.locator(".card", { has: opt.locator("#test") }).boundingBox() });
  await opt.click("details.note:nth-of-type(2) summary");
  const dataOpen = await opt.evaluate(() => ({ facts: [...document.querySelectorAll("#dataNotice li")].map((li) => li.textContent), visible: document.querySelector("#dataNotice").checkVisibility(), privacy: document.querySelector("#privacyNote").href }));
  check(
    "[zh-TW] opening Data security shows its four facts and the privacy link",
    JSON.stringify(dataOpen.facts) === JSON.stringify(["只有您開始翻譯的分頁會送出資料。", "送出的內容：要翻譯的段落、頁面標題、網址（只含網域與路徑）；YouTube 雙語字幕則送出字幕文字。", "只送到您選的服務商，使用您自己的 API key，依該服務商的 API 條款處理。", "譯文快取在這台電腦，不會送到其他地方。"]) && dataOpen.visible && dataOpen.privacy.endsWith("/privacy/"),
    dataOpen,
  );
  await opt.click("details.note:nth-of-type(1) summary");
  const learn = () => opt.$eval("#learnMore", (a) => ({ href: a.href, visible: a.checkVisibility(), text: a.textContent }));
  const learnZh = await learn();
  const keyFacts = await opt.$$eval("#keyFacts li", (lis) => lis.map((li) => li.textContent));
  check(
    "[zh-TW] opening the storage note shows its three facts",
    JSON.stringify(keyFacts) === JSON.stringify(["只在翻譯時，經由 HTTPS 送到您選的服務商（Anthropic、OpenAI 或 Google）。", "不會透過 Chrome Sync 同步到其他裝置，網頁也讀不到。", "儲存後不會再完整顯示，也無法從這裡複製；移除擴充功能時會一併刪除。"]),
    keyFacts,
  );
  await opt.waitForTimeout(400);
  await run.screenshot(opt, "options-r5-keys-open-zh-TW-light.png", { fullPage: true, clip: await opt.locator(".card", { has: opt.locator("#test") }).boundingBox() });
  check("[zh-TW] opening the storage note shows a learn-more link to the zh-TW doc", learnZh.visible && learnZh.text === "了解更多" && learnZh.href.endsWith("/docs/api-key-security.zh-TW.md"), learnZh);
  await opt.waitForTimeout(400);
  await run.screenshot(opt, "options-r3-keys-open-zh-TW.png", { fullPage: true, clip: await opt.locator(".card", { has: opt.locator("#test") }).boundingBox() });
  await opt.click("details.note:nth-of-type(1) summary");
  await opt.click("details.note:nth-of-type(2) summary");
  const reclosed = (await notes()).every((n) => !n.open);
  check("[zh-TW] clicking the summaries again closes both notes", reclosed, await notes());

  const wantKeys = await run.sw.evaluate(async () => Object.fromEntries((await chrome.commands.getAll()).map((c) => [c.name, c.shortcut || ""])));
  const shortcutRows = () => opt.$$eval("#shortcutList li", (lis) => lis.map((li) => [li.querySelector("span").textContent, li.querySelector("kbd").textContent]));
  await opt.waitForSelector("#shortcutList li");
  const rows = await shortcutRows();
  check(
    "[zh-TW] the shortcuts row lists every command with its current key",
    JSON.stringify(rows) === JSON.stringify([["切換此頁翻譯", wantKeys["toggle-translation"] || "未設定"], ["切換 YouTube 雙語字幕", wantKeys["toggle-subtitles"] || "未設定"], ["開啟或關閉漫畫翻譯", wantKeys["translate-images"] || "未設定"]]),
    { rows, wantKeys },
  );
  const [shortcutsTab] = await Promise.all([run.ctx.waitForEvent("page"), opt.click("#changeShortcuts")]);
  await shortcutsTab.waitForURL("chrome://extensions/shortcuts").catch(() => {});
  check("Change shortcuts opens chrome://extensions/shortcuts in a new tab", shortcutsTab.url() === "chrome://extensions/shortcuts", shortcutsTab.url());
  await shortcutsTab.close();
  await opt.bringToFront();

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
  const brandFills = (list) => list[0].fill === "rgb(217, 119, 87)" && list[2].fill === "rgb(142, 117, 178)";
  check("light mode: Claude and Gemini keep their brand colours", brandFills(icons), icons);
  check("dark mode: Claude and Gemini keep their brand colours, OpenAI follows its label's colour", brandFills(darkIcons) && darkIcons[1].fill === darkIcons[1].color && darkIcons[1].color !== icons[1].color, darkIcons);
  await opt.emulateMedia({ colorScheme: "light" });
  await opt.setViewportSize({ width: 1280, height: 900 });
  await fullShot(opt, "options-r3-zh-TW-light.png");
  await keysCardShot(opt, "options-r4-keys-zh-TW-light.png");

  await opt.emulateMedia({ colorScheme: "dark" });
  await opt.evaluate(() => document.querySelectorAll("details.note").forEach((d) => { d.open = true; }));
  await opt.waitForTimeout(300);
  await run.screenshot(opt, "options-r5-keys-open-zh-TW-dark.png", { fullPage: true, clip: await opt.locator(".card", { has: opt.locator("#test") }).boundingBox() });
  await opt.evaluate(() => { const [k, d] = document.querySelectorAll("details.note"); k.open = false; d.open = true; });
  const bg = await opt.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check("dark mode body background is not white", bg !== "rgb(255, 255, 255)" && bg !== "rgba(0, 0, 0, 0)", bg);
  await fullShot(opt, "options-r3-zh-TW-dark.png");
  await keysCardShot(opt, "options-r4-keys-zh-TW-dark.png");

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

  const limits = await opt.$$eval(".note-body a[href*='limits'], .note-body a[href*='/spend']", (as) => as.map((a) => a.href));
  const wantLimits = [
    "https://console.anthropic.com/settings/limits",
    "https://platform.openai.com/settings/organization/limits",
    "https://aistudio.google.com/spend",
  ];
  check("spending-limit links match docs/api-key-security.md", JSON.stringify(limits) === JSON.stringify(wantLimits), limits);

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
  await fullShot(opt, "options-r3-en-480.png");
  await opt.click("details.note:nth-of-type(1) summary");
  const learnEn = await learn();
  check("[en] the learn-more link points at the English doc", learnEn.text === "Learn more" && learnEn.href.endsWith("/docs/api-key-security.md"), learnEn);
  await opt.evaluate(() => document.querySelectorAll("details.note").forEach((d) => { d.open = true; }));
  await opt.waitForTimeout(300);
  await run.screenshot(opt, "options-r5-keys-open-en-480.png", { fullPage: true, clip: await opt.locator(".card", { has: opt.locator("#test") }).boundingBox() });
  const enTitles = (await notes()).map((n) => n.title);
  check("[en] note titles are English", JSON.stringify(enTitles) === JSON.stringify(["How your API key is stored", "Data security"]), enTitles);
  const enRows = await shortcutRows();
  check("[en] the shortcuts list is in English", enRows[0][0] === "Toggle translation on this page", enRows);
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
