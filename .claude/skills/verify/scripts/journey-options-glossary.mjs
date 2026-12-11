// Journey: edit name glossaries on the options page, as a user would, and check what is stored.
// Usage: node .claude/skills/verify/scripts/journey-options-glossary.mjs
// Exit 0 = every check passed. Evidence in the printed artifacts dir.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { launch } from "./harness.mjs";

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok && detail != null) console.log("    ", JSON.stringify(detail));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const run = await launch({ name: "options-glossary" });
const glossary = async () => (await run.storage()).glossary ?? [];
const waitStored = async (pred, label) => {
  for (let i = 0; i < 40; i++) {
    const g = await glossary();
    if (pred(g)) return g;
    await sleep(100);
  }
  throw new Error(`storage never reached: ${label}`);
};

try {
  // A work with a Wikipedia name and two learned ones, as the later steps would leave it.
  await run.sw.evaluate((g) => chrome.storage.local.set({ glossary: g }), [
    {
      id: "frieren",
      title: "葬送のフリーレン",
      targetLang: "zh-TW",
      match: { origins: ["https://www.sunday-webry.com"], titleIncludes: "フリーレン" },
      entries: [
        { source: "ヒンメル", target: "欣梅爾", from: "wiki" },
        { source: "ザイン", target: "贊恩", from: "auto", seen: "第3話" },
        { source: "聖都", target: "聖都", from: "auto", seen: "第3話" },
      ],
    },
  ]);
  const page = await run.ctx.newPage();
  await page.goto(`chrome-extension://${run.extId}/options.html`);
  const card = page.locator("#glossaryCard");
  await card.locator(".work").first().waitFor();

  // 1. The work row: confirmed count and the new-names badge; closed by default.
  const head = card.locator(".work-head").first();
  check("the work row shows its confirmed names and a badge for the learned ones", (await head.innerText()).includes("1 筆") && (await head.innerText()).includes("2 個新名稱"), await head.innerText());
  await head.click();
  await run.screenshot(page, "01-open.png", { fullPage: true });

  // 2. Review strip: learned names stay out of the table until reviewed.
  const tableNames = await card.locator("table.gl").last().locator(".cell-input").evaluateAll((els) => els.map((e) => e.value));
  check("learned names are not in the table", tableNames.includes("ヒンメル") && !tableNames.includes("ザイン"), tableNames);
  await card.getByRole("button", { name: "檢視" }).click();
  await run.screenshot(page, "02-review.png", { fullPage: true });
  await card.locator(".review tr", { hasText: "ザイン" }).getByRole("button", { name: "確認" }).click();
  let g = await waitStored((g) => g[0].entries.find((e) => e.source === "ザイン")?.from === "user", "ザイン confirmed");
  check("確認 makes a learned name the user's", g[0].entries.find((e) => e.source === "ザイン")?.from === "user", g[0].entries);
  await card.getByRole("button", { name: "刪除 聖都" }).click();
  g = await waitStored((g) => !g[0].entries.some((e) => e.source === "聖都"), "聖都 deleted");
  check("刪除 drops a learned name, and the strip goes with the last one", (await card.locator(".review").count()) === 0, null);

  // 3. Editing Wikipedia's name keeps it restorable.
  const himmel = card.locator('input[data-key="frieren|ヒンメル|target"]');
  await himmel.fill("辛美爾");
  await himmel.press("Tab");
  g = await waitStored((g) => g[0].entries.find((e) => e.source === "ヒンメル")?.from === "user", "ヒンメル edited");
  check("an edited Wikipedia name becomes the user's and keeps Wikipedia's", (({ target, from, wiki } = {}) => target === "辛美爾" && from === "user" && wiki === "欣梅爾")(g[0].entries.find((e) => e.source === "ヒンメル")), g[0].entries);
  check("the row shows Wikipedia's name and 還原", (await card.locator("tr", { hasText: "維基：欣梅爾" }).count()) === 1);
  await card.getByRole("button", { name: "還原" }).click();
  g = await waitStored((g) => g[0].entries.find((e) => e.source === "ヒンメル")?.from === "wiki", "ヒンメル restored");
  check("還原 brings Wikipedia's name back", g[0].entries.find((e) => e.source === "ヒンメル")?.target === "欣梅爾");

  // 4. Add a name with Enter, inside the settings form: it must not submit the form.
  await card.locator('input[data-key="frieren|new-source"]').fill("フェルン");
  await card.locator('input[data-key="frieren|new-target"]').fill("費倫");
  await card.locator('input[data-key="frieren|new-target"]').press("Enter");
  g = await waitStored((g) => g[0].entries.some((e) => e.source === "フェルン"), "フェルン added");
  check("Enter in the new-name row adds the name", g[0].entries.find((e) => e.source === "フェルン")?.target === "費倫");
  check("…and focus returns to the new original field", await page.evaluate(() => document.activeElement?.dataset.key === "frieren|new-source"));
  check("…without submitting the settings form", (await page.locator("#status").innerText()) === "", await page.locator("#status").innerText());

  // 5. Bulk edit: closed by default; applying replaces the confirmed names.
  check("bulk edit is closed by default", (await card.locator(".bulk-text").count()) === 0);
  await card.getByRole("button", { name: "批次編輯" }).click();
  const bulk = card.locator(".bulk-text");
  const listed = await bulk.inputValue();
  check("bulk edit lists the confirmed names as original=translation", listed.split("\n").includes("ヒンメル=欣梅爾") && listed.includes("フェルン=費倫"), listed);
  await bulk.fill("ヒンメル=欣梅爾\nフェルン=費倫\nシュタルク\t修塔爾克");
  await run.screenshot(page, "03-bulk.png", { fullPage: true });
  await card.getByRole("button", { name: "套用" }).click();
  g = await waitStored((g) => g[0].entries.some((e) => e.source === "シュタルク"), "bulk applied");
  check("套用 replaces the confirmed names (ザイン dropped, シュタルク added from a tab-separated line)", g[0].entries.map((e) => e.source).sort().join() === ["シュタルク", "ヒンメル", "フェルン"].sort().join(), g[0].entries);

  // 6. CSV out and back in.
  const [download] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "匯出 CSV" }).click()]);
  const csv = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  check("匯出 CSV writes a header and the names (with a BOM for spreadsheets)", csv.startsWith("﻿source,target\r\n") && csv.includes("フェルン,費倫"), csv);
  const file = path.join(run.artifacts, "import.csv");
  await writeFile(file, '原文,譯名\nアイゼン,艾冉\n"ハイター, 僧侶",海塔\n');
  const chooser = page.waitForEvent("filechooser");
  await card.getByRole("button", { name: "匯入 CSV" }).click();
  await (await chooser).setFiles(file);
  g = await waitStored((g) => g[0].entries.some((e) => e.source === "アイゼン"), "csv imported");
  check("匯入 CSV adds names, quoted commas included", g[0].entries.some((e) => e.source === "ハイター, 僧侶" && e.target === "海塔"), g[0].entries);
  check("…and says how many", (await card.innerText()).includes("已匯入 2 筆"), null);

  // 7. A new work.
  await card.getByRole("button", { name: "＋ 新增作品" }).click();
  const form = card.locator(".gl-form");
  await form.locator('[data-key="|form-title"]').fill("薬屋のひとりごと");
  await form.getByRole("button", { name: "儲存" }).click();
  check("a work with no site is refused, with a reason", (await form.locator('[role="alert"]').innerText()) === "請至少填寫一個網站。");
  await form.locator('[data-key="|form-origins"]').fill("comic-walker.com\nhttps://www.example.com/a/b");
  await form.locator('[data-key="|form-includes"]').fill("薬屋");
  await form.getByRole("button", { name: "儲存" }).click();
  g = await waitStored((g) => g.length === 2, "new work");
  const added = g.find((w) => w.title === "薬屋のひとりごと");
  check("新增作品 stores the work with origins normalised, the title rule, and the target language", JSON.stringify(added?.match) === JSON.stringify({ origins: ["https://comic-walker.com", "https://www.example.com"], titleIncludes: "薬屋" }) && added?.targetLang === "zh-TW", added);

  // 8. Search across works.
  await card.locator("#glossarySearch").fill("費倫");
  await sleep(100);
  check("search shows only the works and names that match", (await card.locator(".work").count()) === 1 && (await card.locator("table.gl").last().locator("tbody tr").count()) === 2, await card.innerText());
  await card.locator("#glossarySearch").fill("");

  // 9. Delete a work (after a confirm dialog).
  // A new work opens as it is added.
  check("the new work is open", (await card.locator(".work-head", { hasText: "薬屋" }).getAttribute("aria-expanded")) === "true");
  await card.locator(".work", { hasText: "薬屋" }).getByRole("button", { name: "編輯", exact: true }).click();
  page.once("dialog", (d) => void d.accept());
  await card.getByRole("button", { name: "刪除作品" }).click();
  g = await waitStored((g) => g.length === 1, "work deleted");
  check("刪除作品 removes the work", g.length === 1 && g[0].id === "frieren");

  // 9a. Wikipedia: served here from a fixture (CI has no network, and its content changes).
  const wikiHits = [];
  await run.ctx.route(/^https:\/\/(ja|zh)\.wikipedia\.org\/w\/api\.php/, (route) => {
    const u = new URL(route.request().url());
    const p = Object.fromEntries(u.searchParams);
    wikiHits.push(`${u.host} ${p.action} ${p.titles ?? p.page ?? ""} ${p.variant ?? ""}`);
    const body =
      u.host.startsWith("ja") ? { query: { pages: [{ title: p.titles, langlinks: [{ lang: "zh", title: "葬送的芙莉蓮" }] }] } }
      : p.action === "query" ? { query: { pages: p.titles.split("|").map((t) => (t === "葬送的芙莉蓮角色列表" ? { title: t } : { title: t, missing: true })) } }
      : { parse: { text: p.page === "葬送的芙莉蓮" ? "<dl><dt>欣梅爾（ヒンメル，Himmel）</dt></dl>" : "<dl><dt>費倫（フェルン，Fern）</dt><dt>修塔爾克（シュタルク，Stark）</dt><dt>贊恩（ザイン，Sein）</dt></dl>" } };
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  // The E2E build holds <all_urls>, so the permission request resolves without Chrome's prompt.
  await card.getByRole("button", { name: "從維基百科更新" }).click();
  g = await waitStored((g) => g[0].wiki, "wikipedia merged");
  const byName = Object.fromEntries(g[0].entries.map((e) => [e.source, e]));
  check("從維基百科更新 reads the work's article and its character list, in the Taiwan variant", wikiHits.some((h) => h.includes("parse 葬送的芙莉蓮 zh-tw")) && wikiHits.some((h) => h.includes("parse 葬送的芙莉蓮角色列表 zh-tw")), wikiHits);
  check("…adds its names as Wikipedia's (ザイン, gone after bulk edit, comes back)", byName["ザイン"]?.from === "wiki" && byName["ザイン"]?.target === "贊恩", byName);
  check("…and a typed name equal to Wikipedia's becomes Wikipedia's", byName["フェルン"]?.from === "wiki" && byName["シュタルク"]?.from === "wiki", byName);
  check("…and says what it read, and where from", (await card.innerText()).includes("已從維基百科讀取 4 筆（新增 1 筆）") && (await card.locator(".wiki-src a").getAttribute("href")) === "https://zh.wikipedia.org/zh-tw/%E8%91%AC%E9%80%81%E7%9A%84%E8%8A%99%E8%8E%89%E8%93%AE", await card.locator(".wiki-src").innerText().catch(() => null));
  await run.screenshot(page, "04b-wikipedia.png", { fullPage: true });

  // 9a-2. No article titled as the work, and the search's only hit is a voice actor's page (whose
  // role list once filled a glossary): nothing is taken.
  await run.ctx.unroute(/^https:\/\/(ja|zh)\.wikipedia\.org\/w\/api\.php/);
  const asked = [];
  await run.ctx.route(/^https:\/\/(ja|zh)\.wikipedia\.org\/w\/api\.php/, (route) => {
    const p = Object.fromEntries(new URL(route.request().url()).searchParams);
    asked.push(p.action);
    const body = p.list === "search" ? { query: { search: [{ title: "中村悠一" }] } }
      : p.titles === "中村悠一" ? { query: { pages: [{ title: "中村悠一", langlinks: [{ lang: "zh", title: "中村悠一" }] }] } }
      : p.prop === "langlinks" ? { query: { pages: [{ title: p.titles }] } }
      : { parse: { text: "<dl><dt>魔法少年賈修（ツァオロン，役）</dt></dl>" } };
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  const before = JSON.stringify(g[0].entries);
  await card.getByRole("button", { name: "從維基百科更新" }).click();
  await card.getByText("找不到列有這部作品名稱的維基百科條目", { exact: false }).waitFor();
  g = await run.sw.evaluate(async () => (await chrome.storage.local.get("glossary")).glossary);
  check("a search hit that is not the work is not read, and the glossary is unchanged", !asked.includes("parse") && JSON.stringify(g[0].entries) === before, asked);

  // 9a-3. Updating again from an article with fewer names drops Wikipedia's names it no longer has.
  await run.ctx.unroute(/^https:\/\/(ja|zh)\.wikipedia\.org\/w\/api\.php/);
  await run.ctx.route(/^https:\/\/(ja|zh)\.wikipedia\.org\/w\/api\.php/, (route) => {
    const u = new URL(route.request().url());
    const p = Object.fromEntries(u.searchParams);
    const body = u.host.startsWith("ja") ? { query: { pages: [{ title: p.titles, langlinks: [{ lang: "zh", title: "葬送的芙莉蓮" }] }] } }
      : p.action === "query" ? { query: { pages: p.titles.split("|").map((t) => ({ title: t, missing: true })) } }
      : { parse: { text: "<dl><dt>費倫（フェルン，Fern）</dt></dl>" } };
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  await card.getByRole("button", { name: "從維基百科更新" }).click();
  await card.getByText("已從維基百科讀取 1 筆", { exact: false }).waitFor();
  g = await run.sw.evaluate(async () => (await chrome.storage.local.get("glossary")).glossary);
  const after = Object.fromEntries(g[0].entries.map((e) => [e.source, e.from]));
  check("updating again drops Wikipedia's names the article no longer has, and keeps the rest", after["フェルン"] === "wiki" && !("ザイン" in after) && !("シュタルク" in after), after);
  await run.ctx.unroute(/^https:\/\/(ja|zh)\.wikipedia\.org\/w\/api\.php/);

  // 9a-4. An English target reads English Wikipedia: the work's article and "List of … characters".
  const enHits = [];
  await run.ctx.route(/^https:\/\/(ja|zh|en)\.wikipedia\.org\/w\/api\.php/, (route) => {
    const u = new URL(route.request().url());
    const p = Object.fromEntries(u.searchParams);
    enHits.push(`${u.host} ${p.action} ${p.lllang ?? ""} ${p.titles ?? p.page ?? ""}`);
    const nihongo = (ja, romaji) => ` (<span title="Japanese-language text"><span lang="ja">${ja}</span></span>, <i lang="ja-Latn">${romaji}</i>)`;
    const body = u.host.startsWith("ja") ? { query: { pages: [{ title: p.titles, langlinks: p.lllang === "en" ? [{ lang: "en", title: "Frieren" }] : [] }] } }
      : p.action === "query" ? { query: { pages: p.titles.split("|").map((t) => (t === "List of Frieren characters" ? { title: t } : { title: t, missing: true })) } }
      : { parse: { text: p.page === "Frieren" ? `<dl><dt>Frieren<span>${nihongo("フリーレン", "Furīren")}</span></dt></dl>` : `<dl><dt>Himmel<span>${nihongo("ヒンメル", "Hinmeru")}</span></dt><dt>Fern<span>${nihongo("フェルン", "Ferun")}</span></dt></dl>` } };
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  await card.getByRole("button", { name: "＋ 新增作品" }).click();
  const enForm = card.locator(".gl-form");
  await enForm.locator('[data-key="|form-title"]').fill("葬送のフリーレン (EN)");
  await enForm.locator('[data-key="|form-origins"]').fill("www.example.org");
  await enForm.locator('[data-key="|form-lang"]').selectOption("en");
  await enForm.getByRole("button", { name: "儲存" }).click();
  g = await waitStored((g) => g.some((w) => w.targetLang === "en"), "English work");
  const enWork = card.locator(".work", { hasText: "葬送のフリーレン (EN)" });
  await enWork.getByRole("button", { name: "從維基百科更新" }).click();
  g = await waitStored((g) => g.find((w) => w.targetLang === "en")?.wiki, "English wikipedia merged");
  const en = g.find((w) => w.targetLang === "en");
  const enNames = Object.fromEntries(en.entries.map((e) => [e.source, `${e.target}|${e.from}`]));
  check("從維基百科更新 on an English work asks Japanese Wikipedia for the English article, then reads it and its character list", enHits.some((h) => h.includes("ja.wikipedia.org query en")) && enHits.some((h) => h.includes("en.wikipedia.org parse  Frieren")) && enHits.some((h) => h.includes("en.wikipedia.org parse  List of Frieren characters")) && !enHits.some((h) => h.startsWith("zh.")), enHits);
  check("…and stores the English names as Wikipedia's", enNames["フリーレン"] === "Frieren|wiki" && enNames["ヒンメル"] === "Himmel|wiki" && enNames["フェルン"] === "Fern|wiki", enNames);
  check("…linking the English article", (await enWork.locator(".wiki-src a").getAttribute("href")) === "https://en.wikipedia.org/wiki/Frieren", await enWork.locator(".wiki-src").innerText().catch(() => null));
  await run.screenshot(page, "04c-wikipedia-en.png", { fullPage: true });
  await enWork.getByRole("button", { name: "編輯", exact: true }).click();
  page.once("dialog", (d) => void d.accept());
  await card.getByRole("button", { name: "刪除作品" }).click();
  g = await waitStored((g) => !g.some((w) => w.targetLang === "en"), "English work deleted");
  await run.ctx.unroute(/^https:\/\/(ja|zh|en)\.wikipedia\.org\/w\/api\.php/);

  // 9b. Narrow and dark: the open card fits a 480px window.
  if ((await card.locator(".work-head").first().getAttribute("aria-expanded")) !== "true") await card.locator(".work-head").first().click();
  await card.getByRole("button", { name: "批次編輯" }).click();
  await page.setViewportSize({ width: 480, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await sleep(100);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await run.screenshot(page, "05-480-dark.png", { fullPage: true });
  check("the open card fits a 480px window without sideways scrolling", overflow <= 0, { overflow });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });

  // 10. The card follows the UI language.
  await page.locator("#uiLanguage").selectOption("en");
  await sleep(200);
  check("the card switches language with the UI setting", (await card.locator("h2").innerText()) === "Name glossary" && (await card.locator("#glossarySearch").getAttribute("placeholder")).startsWith("Search names"), null);
  await run.screenshot(page, "04-english.png", { fullPage: true });
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
