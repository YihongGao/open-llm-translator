// Journey: a stored name glossary reaches the model, for page text and for images, on the pages it is meant for only.
// Usage: node .claude/skills/verify/scripts/journey-name-glossary.mjs
// Exit 0 = every check passed. Evidence in the printed artifacts dir.
import { hasImage, launch, userText, waitForPage } from "./harness.mjs";

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok && detail != null) console.log("    ", JSON.stringify(detail));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const textOf = (body) => (body?.messages?.at(-1)?.content ?? []).filter?.((c) => c.type === "text").map((c) => c.text).join("\n") ?? "";

// The fixture server's origin is only known after launch, so the glossary is stored then.
const run = await launch({ name: "name-glossary" });
try {
  const origin = new URL(run.fixture()).origin;
  const work = (id, over) => ({
    id,
    title: "Verify fixture",
    targetLang: "zh-TW",
    match: { origins: [origin], titleIncludes: "Verify fixture" },
    entries: [
      { source: "Scheduling", target: "排程術", from: "user" },
      { source: "kube-scheduler", target: "調度官", from: "wiki" },
      { source: "Unused", target: "沒用到", from: "auto" },
    ],
    ...over,
  });
  await run.sw.evaluate((g) => chrome.storage.local.set({ glossary: g }), [
    work("tw"),
    // Same site and title, other language: must never be sent for zh-TW.
    work("cn", { targetLang: "zh-CN", entries: [{ source: "Scheduling", target: "调度学", from: "user" }] }),
    // Other site: must never be sent here.
    work("elsewhere", { match: { origins: ["https://elsewhere.example"], titleIncludes: "" }, entries: [{ source: "Scheduling", target: "別處", from: "user" }] }),
  ]);

  // 1. Page text: the names in the batch go with it.
  const page = await run.newPage(run.fixture("article.html"));
  const popup = await run.openPopup();
  await popup.click("#toggle");
  await waitForPage(page, (s) => s.done >= 5 && s.pending === 0, { label: "first-screen translations" });
  const textCalls = run.calls.filter((c) => !hasImage(c.body));
  const sent = textCalls.map((c) => userText(c.body));
  await run.writeJson("01-text-requests.json", sent);
  const withName = sent.find((t) => /\[\d+\] [^\n]*Scheduling/.test(t)) ?? "";
  check("a batch with 'Scheduling' carries its glossary name", withName.includes("<names>") && withName.includes("Scheduling → 排程術"), withName);
  check("names not in the batch's text are left out", !sent.some((t) => t.includes("Unused → ")), sent);
  check("the zh-CN and other-site glossaries are never sent", !sent.some((t) => /调度学|別處/.test(t)), sent);

  // 1b. Names the model reports translating become learned names, waiting for review.
  const learned = async (id) => ((await run.storage()).glossary ?? []).find((w) => w.id === id)?.entries.filter((e) => e.from === "auto") ?? [];
  check("every batch asks for the names the model translated", sent.length > 0 && sent.every((t) => t.includes('"[name] original → translation"')), sent.length);
  let auto = [];
  for (let i = 0; i < 30 && !auto.some((e) => e.source === "Node"); i++) (auto = await learned("tw")), await sleep(100);
  check("a reported name found in the page text is stored as learned, with the page it was seen on", auto.some((e) => e.source === "Node" && e.target === "節點君" && e.seen === "Verify fixture: scheduling basics"), auto);
  check("…and one not in the text is not", !auto.some((e) => e.source === "Phantom"), auto);
  check("…once, however many batches reported it", auto.filter((e) => e.source === "Node").length === 1, auto);
  check("other glossaries learn nothing", (await learned("cn")).length === 0 && (await learned("elsewhere")).length === 0);

  // 2. Images on a matching page: all the work's names, trusted ones first.
  const manga = await run.newPage(run.fixture("manga.html"));
  await manga.waitForFunction(() => document.querySelector("#page")?.complete);
  const src = await manga.evaluate(() => document.querySelector("#page").currentSrc);
  const tabId = await run.sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, manga.url());
  await run.sw.evaluate(([id, s]) => globalThis.llmtTranslateImage(id, { kind: "src", srcUrl: s }), [tabId, src]);
  for (let i = 0; i < 50 && !run.calls.some((c) => hasImage(c.body)); i++) await sleep(100);
  const prompt = textOf(run.calls.find((c) => hasImage(c.body))?.body);
  await run.writeJson("02-image-prompt.txt", prompt);
  const order = ["Scheduling → 排程術", "kube-scheduler → 調度官", "Unused → 沒用到"].map((l) => prompt.indexOf(l));
  check("the image prompt lists every name of the work, typed before Wikipedia's before learned", order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], { order });
  check("the image prompt carries no other glossary", !/调度学|別處/.test(prompt), null);
  // A picture's text is unknown to the extension, so every name reported for it is kept for review.
  for (let i = 0; i < 30 && !auto.some((e) => e.source === "Phantom"); i++) (auto = await learned("tw")), await sleep(100);
  check("names reported for a picture are stored as learned too", auto.some((e) => e.source === "Phantom" && e.seen === "Verify fixture: manga page"), auto);
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
