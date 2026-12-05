// Captures a real page as a static fixture for journey-corpus.mjs.
// Usage: node .claude/skills/verify/scripts/corpus-capture.mjs <name> <url> "<license>"
//   then: UPDATE_GOLDEN=1 node .claude/skills/verify/scripts/journey-corpus.mjs <name>
// HEADED=1 to watch (some sites refuse headless browsers).
//
// The page is loaded in plain Chromium (no extension) and saved after its own
// JavaScript has rendered it: scripts and frames are removed, every
// stylesheet is inlined as written in the CSSOM (so CSS-in-JS rules added
// with insertRule are kept), and nothing else is fetched when the fixture is
// served. Images and fonts keep their remote URLs; the journey blocks them,
// so the snapshot renders the same way every time.
//
// Fidelity check: the segmenter runs on the live page and on the saved
// snapshot, and any segment that differs is printed. Investigate those before
// recording a baseline: a difference means the snapshot is not the page.
//
// Only commit pages whose license allows it (fixtures/corpus/, listed in its
// README.md). Pages you may not redistribute go to the gitignored
// fixtures/corpus-local/ with --local.
import { build } from "esbuild";
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FIXTURES, REPO, lineDiff } from "./harness.mjs";

const args = process.argv.slice(2);
const local = args[0] === "--local";
const [name, url, license] = local ? args.slice(1) : args;
if (!name || !url || !license || !/^[a-z0-9-]+$/.test(name)) {
  console.error('usage: corpus-capture.mjs [--local] <name: a-z0-9-> <url> "<license>"');
  process.exit(2);
}

// The same segmenter the extension ships, as a global for page.evaluate.
const { outputFiles } = await build({
  entryPoints: [path.join(REPO, "src/content/segmenter.ts")],
  bundle: true,
  format: "iife",
  globalName: "LLMT_SEG",
  write: false,
  charset: "utf8",
});
const SEGMENTER = outputFiles[0].text;
/** Segment texts the extension would send, in document order. */
const segmentTexts = (page) =>
  page.evaluate((code) => {
    const seg = (0, eval)(`${code}
;LLMT_SEG`);
    return seg
      .collectSegments(document.body, { targetLang: "zh-TW" })
      .filter((s) => !seg.isHiddenForReader(s))
      .map((s) => s.text);
  }, SEGMENTER);

const browser = await chromium.launch({ headless: !process.env.HEADED });
try {
  const VIEW = { viewport: { width: 1280, height: 900 }, locale: "en-US" };
  const page = await browser.newPage({ ...VIEW, bypassCSP: true });
  await page.goto(url, { waitUntil: "load", timeout: 60_000 });
  // Sites with analytics beacons or sockets never go idle; wait a bounded time.
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  // Lazy content renders on scroll.
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 100));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(1000);
  const live = await segmentTexts(page);
  const locked = await page.evaluate(() => {
    window.scrollTo(0, 400);
    const stuck = window.scrollY === 0 && document.documentElement.scrollHeight > window.innerHeight + 400;
    window.scrollTo(0, 0);
    return stuck;
  });
  if (locked)
    console.warn("warning: the page does not scroll (a consent or sign-in dialog?); unlock it in the snapshot or the journey translates the first screen only");

  // Cross-origin stylesheets cannot be read through the CSSOM; fetch them here.
  const external = await page.evaluate(() => {
    const unreadable = (s) => {
      try {
        return [...s.cssRules].flatMap((r) => (r instanceof CSSImportRule && r.styleSheet ? unreadable(r.styleSheet) : []));
      } catch {
        return s.href ? [s.href] : [];
      }
    };
    return [...document.styleSheets].flatMap(unreadable);
  });
  const fetched = {};
  for (const href of external) fetched[href] = await (await page.request.get(href)).text();

  const html = await page.evaluate(
    ({ fetched, url, license }) => {
      // A style rule is kept when some selector in it matches an element,
      // ignoring states and pseudo-elements; fonts are dropped (the journey
      // blocks them anyway).
      const STATE = /::?(?:before|after|marker|placeholder|selection|backdrop|first-line|first-letter|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)|:(?:hover|focus(?:-visible|-within)?|active|visited|link|any-link|checked|disabled|enabled|target|placeholder-shown|invalid|valid|autofill|-webkit-[\w-]+|-moz-[\w-]+)/g;
      const matches = (selector) => {
        try {
          return document.querySelector(selector.replace(STATE, "") || "*") !== null;
        } catch {
          return true; // unknown syntax: keep
        }
      };
      const GROUPS = [CSSMediaRule, CSSSupportsRule, CSSLayerBlockRule, CSSContainerRule].filter(Boolean);
      const ruleText = (r) => {
        if (r instanceof CSSStyleRule) return r.selectorText.split(",").some((s) => matches(s.trim())) ? r.cssText : "";
        if (r instanceof CSSFontFaceRule) return "";
        if (r instanceof CSSImportRule) {
          // Inline what it imports: the URL would not resolve offline.
          const css = r.styleSheet ? cssOf(r.styleSheet) : "";
          return css && r.media.mediaText ? `@media ${r.media.mediaText} {\n${css}\n}` : css;
        }
        if (GROUPS.some((G) => r instanceof G)) {
          const inner = [...r.cssRules].map(ruleText).filter(Boolean).join("\n");
          return inner ? `${r.cssText.slice(0, r.cssText.indexOf("{"))}{\n${inner}\n}` : "";
        }
        return r.cssText;
      };
      const rulesOf = (sheet) => {
        try {
          return sheet.cssRules;
        } catch {
          const parsed = new CSSStyleSheet();
          parsed.replaceSync(fetched[sheet.href] ?? "");
          return parsed.cssRules;
        }
      };
      const cssOf = (sheet) => [...rulesOf(sheet)].map(ruleText).filter(Boolean).join("\n");
      const style = (text, media) => {
        const s = document.createElement("style");
        if (media) s.media = media;
        s.textContent = text;
        return s;
      };
      for (const sheet of [...document.styleSheets]) {
        const owner = sheet.ownerNode;
        if (owner instanceof Element) owner.replaceWith(style(cssOf(sheet), sheet.media.mediaText));
      }
      if (document.adoptedStyleSheets.length)
        document.head.append(style(document.adoptedStyleSheets.map(cssOf).join("\n")));
      document
        .querySelectorAll("script, noscript, iframe, object, embed, base, meta[http-equiv]")
        .forEach((n) => n.remove());
      // State set from script lives in properties, which outerHTML drops
      // (e.g. a nav tree opened with input:checked + ul).
      for (const input of document.querySelectorAll("input")) {
        if (input.type === "checkbox" || input.type === "radio") input.toggleAttribute("checked", input.checked);
        else input.setAttribute("value", input.value);
      }
      for (const option of document.querySelectorAll("option")) option.toggleAttribute("selected", option.selected);
      for (const el of document.querySelectorAll("*")) {
        for (const a of [...el.attributes]) if (a.name.startsWith("on")) el.removeAttribute(a.name);
        if (el.hasAttribute("srcset")) el.removeAttribute("srcset");
      }
      const note = `Snapshot of ${url}, captured ${new Date().toISOString().slice(0, 10)}. License: ${license}. Scripts removed, styles inlined.`;
      return `<!doctype html>\n<!-- ${note.replaceAll("--", "- -")} -->\n${document.documentElement.outerHTML}\n`;
    },
    { fetched, url, license },
  );
  const dir = path.join(FIXTURES, local ? "corpus-local" : "corpus");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${name}.html`);
  await writeFile(file, html);
  console.log(`wrote ${file} (${Math.round(html.length / 1024)} KB)`);

  const offline = await browser.newPage(VIEW);
  await offline.route((u) => u.protocol !== "file:", (route) => route.abort("blockedbyclient"));
  await offline.goto(pathToFileURL(file).href);
  const saved = await segmentTexts(offline);
  const changes = lineDiff(live, saved);
  console.log(`fidelity: ${live.length} live segments, ${saved.length} in the snapshot, ${changes.length} differ`);
  for (const l of changes.slice(0, 20)) console.log(`  ${l.slice(0, 150)}`);
} finally {
  await browser.close();
}
