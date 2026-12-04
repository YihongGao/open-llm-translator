// Screenshots of the options page for the site's Gemini guide (site/{zh-tw,en}/gemini/).
// For each UI language it picks Gemini 3.5 Flash-Lite, types a dummy key, presses Test connection
// against a mocked Gemini reply, and saves two light-mode crops next to that language's guide:
// options-model.png (Translation card) and options-key.png (API keys card with the success status).
// Usage: node .claude/skills/verify/scripts/site-gemini-shots.mjs   (after npm run build:e2e)
// Not a journey: CI does not run it. Rerun it when the options page changes.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { REPO, launch } from "./harness.mjs";

const SHOTS = [
  { locale: "zh-TW", dir: "zh-tw", sample: "Kubernetes 是開源的容器編排引擎。", ok: "成功：" },
  { locale: "en", dir: "en", sample: "Kubernetes is an open source container orchestration engine.", ok: "Success:" },
];
const DUMMY_KEY = "EXAMPLE-not-a-real-key";

const sse = (sample) =>
  [
    { event_type: "interaction.created", interaction: { model: "gemini-3.5-flash-lite" } },
    { event_type: "step.delta", delta: { type: "text", text: `[1] ${sample}\n` } },
    { event_type: "interaction.completed", interaction: { status: "completed", usage: {} } },
  ]
    .map((ev) => `data: ${JSON.stringify(ev)}\n\n`)
    .join("") + "data: [DONE]\n\n";

let failed = false;
for (const { locale, dir, sample, ok } of SHOTS) {
  const run = await launch({ name: `gemini-shots-${dir}`, locale, settings: { anthropicApiKey: "", targetLang: null } });
  try {
    await run.ctx.route(/^https:\/\/generativelanguage\.googleapis\.com\//, (route) =>
      route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: sse(sample) }),
    );
    const opt = await run.newPage(`chrome-extension://${run.extId}/options.html`);
    await opt.emulateMedia({ colorScheme: "light" });
    await opt.setViewportSize({ width: 760, height: 1400 });
    await opt.waitForSelector("#model option[value='gemini-3.5-flash-lite']", { state: "attached" });

    await opt.locator("#model").selectOption("gemini-3.5-flash-lite");
    await opt.locator("#geminiApiKey").fill(DUMMY_KEY);
    await opt.click("#test");
    await opt.waitForFunction((want) => document.querySelector("#status").textContent.startsWith(want), ok);
    const status = await opt.textContent("#status");
    console.log(`${dir}: status "${status}"`);
    await opt.evaluate(() => document.activeElement?.blur());

    // 1.5x through CDP's clip scale: sharp on high-density screens, still under 1000px wide.
    const cdp = await run.ctx.newCDPSession(opt);
    const cards = opt.locator("section.card");
    for (const [i, file] of [[0, "options-model.png"], [1, "options-key.png"]]) {
      const box = await cards.nth(i).boundingBox();
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 1.5 } });
      await writeFile(path.join(REPO, "site", dir, "gemini", file), Buffer.from(data, "base64"));
    }
    const unmocked = run.calls.filter((c) => c.provider === "unmocked");
    if (unmocked.length) throw new Error(`unmocked calls: ${JSON.stringify(unmocked)}`);
  } catch (err) {
    failed = true;
    console.error(`FAIL ${dir}: ${err?.stack ?? err}`);
  } finally {
    await run.close();
  }
}
process.exit(failed ? 1 : 0);
