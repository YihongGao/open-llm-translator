import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { Window } from "happy-dom";
import { beforeAll, describe, expect, it } from "vitest";
import { pickSiteLang } from "../site/lang.js";

const SITE = "https://yihonggao.github.io/open-llm-translator/";
// The root page only redirects; the two language versions are the real pages.
const LANG_PAGES = { "zh-Hant-TW": "zh-tw/index.html", en: "en/index.html" } as const;
// The Gemini free-key tutorial, one per language version.
const GUIDE_PAGES = { "zh-Hant-TW": "zh-tw/gemini/index.html", en: "en/gemini/index.html" } as const;
const PAGES = ["index.html", ...Object.values(LANG_PAGES), ...Object.values(GUIDE_PAGES)];
const PRIVACY = "privacy/index.html";
// The image translation test page that the store's reviewer instructions link to.
const MANGA = "manga/index.html";

const read = (page: string) => readFileSync(posix.join("dist-site", page), "utf8");
const attrs = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[1] ?? "");

// The <body> as tags only: no text, no line-break wrappers (<span class="nw">,
// <span data-alt>), wording-only attribute values replaced by *, and each lang
// recorded as the page's own language or the other one. Two language versions
// with the same skeleton differ only in wording.
function skeleton(html: string): string[] {
  const pageLang = /<html lang="([^"]+)"/.exec(html)?.[1];
  const body = html.slice(html.indexOf("<body"), html.indexOf("</body>"));
  const out: string[] = [];
  const spans: boolean[] = []; // per open <span>: left out of the skeleton?
  for (const [, close, tag, rest = ""] of body.matchAll(/<(\/?)([a-z][\w-]*)([^>]*)>/g)) {
    if (tag === "span") {
      if (close) {
        if (spans.pop()) continue;
      } else if (/^ (?:class="nw"|data-alt)$/.test(rest)) {
        spans.push(true);
        continue;
      } else spans.push(false);
    }
    const normalized = rest.replace(/([\w-]+)="([^"]*)"/g, (_, name: string, value: string) => {
      if (name === "lang") return `lang="${value === pageLang ? "page" : "other"}"`;
      if (name === "href") return `href="${value.startsWith("#") ? value : "*"}"`;
      if (["data-tr", "aria-label", "hreflang", "data-site-lang", "alt", "width", "height"].includes(name)) return `${name}="*"`;
      return `${name}="${value}"`;
    });
    out.push(`<${close}${tag}${normalized}>`);
  }
  return out;
}

// The site is deployed from dist-site/ as-is, so every local file a page
// references must be in the build output.
describe("landing page build", () => {
  beforeAll(() => {
    execFileSync(process.execPath, ["scripts/build-site.mjs"]);
  });

  it.each([...PAGES, PRIVACY, MANGA])("%s ships every local file it references", (page) => {
    const html = read(page);
    const refs = [...attrs(html, /\b(?:href|src)="([^"#][^"]*)"/g), ...attrs(html, /\bfrom "(\.[^"]+)"/g)].filter(
      (r) => !/^(?:https?:|mailto:)/.test(r),
    );
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs.map((r) => r.split("#")[0]!)) {
      // Pages serves dist-site/ under /open-llm-translator/, so paths must stay inside it.
      const target = posix.normalize(posix.join(posix.dirname(page), ref));
      expect(target, `${page}: ${ref}`).not.toMatch(/^(?:\.\.|\/)/);
      expect(existsSync(posix.join("dist-site", target.endsWith("/") ? `${target}index.html` : target)), `${page}: ${ref}`).toBe(true);
    }
  });

  it.each(Object.entries(LANG_PAGES))("the %s page renders the demo with the extension's own stylesheet", (lang, page) => {
    const html = read(page);
    expect(html).toContain(`<html lang="${lang}"`);
    expect(attrs(html, /\bhref="([^"]*)"/g)).toContain("../content.css");
    expect(attrs(html, /\bsrc="([^"]*)"/g)).toContain("../demo.js");
  });

  it("ships the extension's stylesheet unchanged", () => {
    expect(read("content.css")).toBe(readFileSync("public/content.css", "utf8"));
  });

  const alternates = (page: string) =>
    Object.fromEntries([...read(page).matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]));

  it.each(["index.html", ...Object.values(LANG_PAGES)])("%s lists every language version as an alternate", (page) => {
    expect(alternates(page)).toEqual({ "zh-Hant-TW": `${SITE}zh-tw/`, en: `${SITE}en/`, "x-default": SITE });
  });

  it.each(Object.values(GUIDE_PAGES))("%s lists both language versions of the guide as alternates", (page) => {
    expect(alternates(page)).toEqual({ "zh-Hant-TW": `${SITE}zh-tw/gemini/`, en: `${SITE}en/gemini/` });
  });

  // The language link must land on the same guide in the other language and
  // carry data-site-lang, which demo.js stores for the root redirect.
  it.each(Object.entries(GUIDE_PAGES))("the %s guide switches language to the other guide and remembers the choice", (lang, page) => {
    const html = read(page);
    expect(html).toContain(`<html lang="${lang}"`);
    const other = lang === "en" ? "zh-tw" : "en";
    const link = /<a class="lang-switch"[^>]*>/.exec(html)?.[0] ?? "";
    expect(link).toContain(`href="../../${other}/gemini/"`);
    expect(link).toContain(`data-site-lang="${other}"`);
    expect(attrs(html, /\bsrc="([^"]*)"/g)).toContain("../../demo.js");
  });

  it.each(Object.values(LANG_PAGES))("%s links the Gemini guide from the setup step", (page) => {
    const step = read(page).split('id="start"')[1] ?? "";
    expect(attrs(step, /\bhref="([^"]*)"/g)).toContain("./gemini/");
  });

  it("publishes docs/privacy-policy.md as a page with both languages", () => {
    const policy = readFileSync("docs/privacy-policy.md", "utf8");
    const html = read(PRIVACY);
    expect(html).toContain('<article id="en" lang="en">');
    expect(html).toContain('<article id="zh-tw" lang="zh-Hant-TW">');
    const updated = /_(Last updated: [^_]+)_/.exec(policy)?.[1];
    expect(updated).toBeDefined();
    expect(html).toContain(updated);
    // No Markdown left in the rendered text.
    const text = html.slice(html.indexOf("<main>")).replace(/<[^>]*>/g, "\n");
    expect(text).not.toMatch(/\*\*|\]\(|`|^\s*\|/m);
  });

  it.each([
    ["home", LANG_PAGES],
    ["Gemini guide", GUIDE_PAGES],
  ] as const)("gives both language versions of the %s page the same structure", (_, pages) => {
    const [zh, en] = Object.values(pages).map(read);
    expect(skeleton(en!)).toEqual(skeleton(zh!));
  });

  // A visitor's installed extension translates the page like any other, so
  // one whose target differs from the page's language can read all of it.
  // translate="no" is kept only where the demo writes (it would feed its own
  // observer) or where a translation is already shown or simulated.
  const excluded = (page: string) =>
    [...read(page).matchAll(/<([a-z]+)([^>]*)\btranslate="no"/g)]
      .map(([, tag, rest]) => `${tag} ${/(?:class|id)="([\w-]+)/.exec(rest!)?.[1] ?? ""}`.trim())
      .sort();

  it.each(Object.values(LANG_PAGES))("%s leaves only demo parts out of the real extension's reach", (page) => {
    expect(excluded(page)).toEqual(
      ["head", "a lang-switch", "div try", "div try", "p ext-note", "div chrome", "span site-logo", "figure closeup", "div movie_player", "p sr-only"].sort(),
    );
  });

  it.each(Object.values(GUIDE_PAGES))("%s leaves only the language link out of the real extension's reach", (page) => {
    expect(excluded(page)).toEqual(["a lang-switch", "head"]);
  });

  // The guide tells readers which button to press and which error they see,
  // quoting the extension's own strings, so a wording change must update it.
  it.each([
    ["zh-Hant-TW", "zh_TW"],
    ["en", "en"],
  ] as const)("the %s guide quotes the extension's UI and error texts word for word", (lang, locale) => {
    const messages = JSON.parse(readFileSync(`public/_locales/${locale}/messages.json`, "utf8")) as Record<
      string,
      { message: string; placeholders?: Record<string, { content: string }> }
    >;
    const msg = (key: string, ...args: string[]) => {
      const { message, placeholders = {} } = messages[key]!;
      return message.replace(/\$(\w+)\$/g, (_, name: string) => args[Number(placeholders[name]!.content.slice(1)) - 1]!);
    };
    const toast = (text: string) => msg("toastTranslationFailed", text);
    const options = (text: string) => msg("optionsTestFail", text);
    const gemini = msg("providerLabel", "Google", "Gemini");
    const doc = new Window().document;
    doc.write(read(GUIDE_PAGES[lang]));
    const text = doc.body.textContent;
    for (const quoted of [
      toast(msg("errRateLimit", "Gemini")),
      options(msg("errRateLimit", "Gemini")),
      toast(msg("errKeyInvalid", "Gemini")),
      options(msg("errKeyInvalidOptions", "Gemini")),
      toast(msg("errModelNotFound", "Gemini")),
      options(msg("errModelNotFoundOptions", "Gemini")),
      toast(msg("errMissingKey", gemini)),
      msg("popupWarnNoKeyFor", gemini),
      msg("popupWarnNoKeyFor", msg("providerLabel", "Anthropic", "Claude")),
      msg("modelOption", "Gemini 3.5 Flash-Lite", msg("modelNoteCheapFast")),
      ...["popupSettings", "optionsSectionTranslation", "labelModel", "optionsTest", "optionsSave", "popupTranslatePage", "popupTranslateTo", "popupSubtitles"].map((k) => msg(k)),
    ])
      expect(text, quoted).toContain(quoted);
  });
});

describe("pickSiteLang", () => {
  it.each([
    [["zh-TW", "en-US"], "zh-tw"],
    [["zh-CN"], "zh-tw"],
    [["zh-Hant-HK"], "zh-tw"],
    [["en-GB", "zh-TW"], "en"],
    [["ja", "zh-TW"], "zh-tw"],
    [["ja", "ko"], "en"],
    [[], "en"],
  ])("sends browser languages %j to %s", (langs, expected) => {
    expect(pickSiteLang(langs, null)).toBe(expected);
  });

  it("prefers the version the visitor picked over the browser language", () => {
    expect(pickSiteLang(["zh-TW"], "en")).toBe("en");
    expect(pickSiteLang(["en-US"], "zh-tw")).toBe("zh-tw");
  });

  it("ignores a stored value that is not a language version", () => {
    expect(pickSiteLang(["zh-TW"], "fr")).toBe("zh-tw");
  });
});
