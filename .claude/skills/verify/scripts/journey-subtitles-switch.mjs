// Journey: the popup's 雙語字幕 switch on a YouTube watch page, with the API mocked. The real player does not play in
// Playwright's Chromium (see features/youtube-subtitles.md), so the watch URL is served a stub page: this proves
// the popup side only. Shown off at first; switched on, the popup reopened shows it on; switched off, off again.
// The subtitles themselves (captions read from the player, the overlay) are NOT verified here.
// Usage: node .claude/skills/verify/scripts/journey-subtitles-switch.mjs
// Exit 0 = every check passed. Evidence in the printed artifacts dir.
import { launch } from "./harness.mjs";

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok && detail !== undefined) console.log("    ", JSON.stringify(detail));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WATCH = "https://www.youtube.com/watch?v=verify";

const run = await launch({ name: "subtitles-switch" });
try {
  await run.ctx.route("https://www.youtube.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>stub</title><div id=movie_player></div><p>A stub watch page.</p>" }),
  );
  const page = await run.newPage(WATCH);

  /** Opens the popup over the page and reads the subtitles button, waiting up to 3 s for `expected` (the state arrives after the popup opens). */
  const subsButton = async (expected) => {
    await page.bringToFront();
    const popup = await run.openPopup();
    let b = null;
    for (let i = 0; i < 30 && b?.on !== expected; i++) {
      b = await popup.eval((w, doc) => {
        const e = doc.getElementById("subs");
        return { shown: getComputedStyle(e).display !== "none", text: e.textContent.trim(), role: e.getAttribute("role"), on: e.getAttribute("aria-checked") };
      });
      if (b.on !== expected) await sleep(100);
    }
    return { popup, b };
  };

  const first = await subsButton("false");
  check("the popup shows the 雙語字幕 switch, off", first.b.shown && first.b.text.startsWith("雙語字幕") && first.b.role === "switch" && first.b.on === "false", first.b);
  await first.popup.click("#subs");
  await sleep(500);

  const on = await subsButton("true");
  check("reopened after switching it on, it shows on", on.b.on === "true" && on.b.text.startsWith("雙語字幕"), on.b);
  await on.popup.click("#subs");
  await sleep(500);

  const off = await subsButton("false");
  check("reopened after switching it off, it shows off", off.b.on === "false", off.b);
  await off.popup.eval((w) => w.close());
} catch (err) {
  check("subtitles switch journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.close();
}

const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
console.log("NOT verified: the subtitles themselves (the player does not play in Playwright), the Alt+S key press, a real API response.");
process.exit(failed.length ? 1 : 0);
