// Journey: the popup's link to the name glossary for the page's work, and where it leads.
// Usage: node .claude/skills/verify/scripts/journey-popup-glossary.mjs
// Exit 0 = every check passed. Evidence in the printed artifacts dir.
import { launch } from "./harness.mjs";

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok && detail != null) console.log("    ", JSON.stringify(detail));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const run = await launch({ name: "popup-glossary" });
try {
  // The fixture's title is "Verify fixture: scheduling basics".
  const page = await run.newPage(run.fixture("article.html"));
  const origin = new URL(page.url()).origin;

  /** Opens the popup over the article and reads the glossary row once it is filled. */
  const row = async () => {
    await page.bringToFront();
    const popup = await run.openPopup();
    let r = null;
    for (let i = 0; i < 30 && !r; i++) {
      r = await popup.eval((w, doc) =>
        doc.getElementById("work").hidden ? null : { link: doc.getElementById("workLink").textContent, badge: doc.getElementById("workNew").hidden ? null : doc.getElementById("workNew").textContent },
      );
      if (!r) await sleep(100);
    }
    return { popup, row: r };
  };
  /** Clicks the row's link and returns the options tab it opens. */
  const follow = async (popup) => {
    const opened = run.ctx.waitForEvent("page");
    await popup.click("#workLink");
    const options = await opened;
    await options.waitForLoadState();
    await options.locator("#glossaryCard").waitFor();
    return options;
  };

  // 1. No glossary yet: the row offers to start one, prefilled from the page.
  let { popup, row: r } = await row();
  check("with no glossary for the page, the popup offers to start one", r?.link === "＋ 為這部作品建立名稱對照表" && r.badge === null, r);
  let options = await follow(popup);
  const form = options.locator(".gl-form");
  const prefilled = {
    title: await form.locator('[data-key="|form-title"]').inputValue(),
    origins: await form.locator('[data-key="|form-origins"]').inputValue(),
    includes: await form.locator('[data-key="|form-includes"]').inputValue(),
  };
  await run.screenshot(options, "01-new-work.png");
  check("…which opens the new-work form with the page's site and title", JSON.stringify(prefilled) === JSON.stringify({ title: "Verify fixture: scheduling basics", origins: origin, includes: "Verify fixture: scheduling basics" }), prefilled);
  check("…scrolled into view", await options.evaluate(() => document.getElementById("glossaryCard").getBoundingClientRect().top < innerHeight));
  await options.close();

  // 1b. A manga site that puts the chapter first: the work is the title's middle part.
  const fixtureTitle = await page.title();
  await page.evaluate(() => (document.title = "第1話 冒険の終わり/第2話 僧侶の嘘 / 葬送のフリーレン - 山田鐘人/アベツカサ | サンデーうぇぶり"));
  ({ popup } = await row());
  options = await follow(popup);
  const chapterFirst = {
    title: await options.locator('.gl-form [data-key="|form-title"]').inputValue(),
    includes: await options.locator('.gl-form [data-key="|form-includes"]').inputValue(),
  };
  check("a chapter-first page title gives the work, not the chapter, as title and match", chapterFirst.title === "葬送のフリーレン" && chapterFirst.includes === "葬送のフリーレン", chapterFirst);
  await options.close();
  await page.evaluate((t) => (document.title = t), fixtureTitle);

  // 2. A glossary for the page's work: the row names it, counts it, and flags learned names.
  await run.sw.evaluate((g) => chrome.storage.local.set({ glossary: g }), [
    {
      id: "sched",
      title: "Scheduling",
      targetLang: "zh-TW",
      match: { origins: [origin], titleIncludes: "scheduling" },
      entries: [
        { source: "Scheduling", target: "排程術", from: "user" },
        { source: "Kernel", target: "核心", from: "wiki" },
        { source: "Runqueue", target: "執行佇列", from: "auto", seen: "Verify fixture: scheduling basics" },
      ],
    },
  ]);
  ({ popup, row: r } = await row());
  check("the popup names the page's work and its confirmed names, with a badge for learned ones", r?.link === "名稱對照表：Scheduling（2 筆）" && r.badge === "1 個新名稱", r);
  options = await follow(popup);
  await sleep(200);
  check("…which opens that work on the options page", (await options.locator(".work-head", { hasText: "Scheduling" }).getAttribute("aria-expanded")) === "true" && (await options.locator(".review").count()) === 1);
  await run.screenshot(options, "02-open-work.png");
  await options.close();

  // 3. The row follows the popup's target language: the glossary is zh-TW only.
  ({ popup } = await row());
  await popup.select("#targetLang", "zh-CN");
  await sleep(300);
  const cn = await popup.eval((w, doc) => doc.getElementById("workLink").textContent);
  check("switching the target language to one without a glossary shows the offer again", cn === "＋ 為這部作品建立名稱對照表", cn);
  await popup.select("#targetLang", "zh-TW");
  await sleep(300);
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
