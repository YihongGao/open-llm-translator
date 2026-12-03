import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { UI_LOCALES } from "../src/shared/i18n";
import { PRIVACY_URL, SITE_URL, keySecurityDocUrl, siteUrl } from "../src/shared/site";

describe("site links", () => {
  it("maps every UI locale to the landing page site/lang.js would pick", () => {
    expect(siteUrl("zh_TW")).toBe(`${SITE_URL}zh-tw/`);
    expect(siteUrl("zh_CN")).toBe(`${SITE_URL}zh-tw/`);
    expect(siteUrl("en")).toBe(`${SITE_URL}en/`);
    expect(siteUrl("ja")).toBe(`${SITE_URL}en/`);
  });

  it("matches the site's own canonical root", () => {
    const html = readFileSync("site/index.html", "utf8");
    expect(html).toContain(`hreflang="x-default" href="${SITE_URL}"`);
  });

  it("points every locale at a page that exists in site/", () => {
    for (const locale of UI_LOCALES) {
      const page = siteUrl(locale).slice(SITE_URL.length);
      expect(existsSync(`site/${page}index.html`), page).toBe(true);
    }
  });

  it("points the privacy link at the page build-site.mjs writes", () => {
    const build = readFileSync("scripts/build-site.mjs", "utf8");
    const path = PRIVACY_URL.slice(SITE_URL.length);
    expect(build).toContain(`\${OUT}/${path}index.html`);
  });
  it("links the API key security document of the UI language, and both files exist in docs/", () => {
    const base = "https://github.com/YihongGao/open-llm-translator/blob/main/docs/";
    expect(keySecurityDocUrl("zh_TW")).toBe(`${base}api-key-security.zh-TW.md`);
    expect(keySecurityDocUrl("zh_CN")).toBe(`${base}api-key-security.zh-TW.md`);
    expect(keySecurityDocUrl("en")).toBe(`${base}api-key-security.md`);
    expect(keySecurityDocUrl("ja")).toBe(`${base}api-key-security.md`);
    for (const locale of UI_LOCALES) {
      const file = keySecurityDocUrl(locale).slice(base.length);
      expect(existsSync(`docs/${file}`), file).toBe(true);
    }
  });
});
