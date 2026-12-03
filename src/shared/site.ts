import type { UiLocale } from "./i18n";

export const SITE_URL = "https://yihonggao.github.io/open-llm-translator/";
/** Built by scripts/build-site.mjs from docs/privacy-policy.md. */
export const PRIVACY_URL = `${SITE_URL}privacy/`;

/** The landing page for each UI language; site/lang.js sends every Chinese variant to zh-tw. */
const SITE_PAGES: Record<UiLocale, "zh-tw/" | "en/"> = {
  zh_TW: "zh-tw/",
  zh_CN: "zh-tw/",
  en: "en/",
  ja: "en/",
};

export function siteUrl(locale: UiLocale): string {
  return `${SITE_URL}${SITE_PAGES[locale]}`;
}

const DOCS_URL = "https://github.com/YihongGao/open-llm-translator/blob/main/docs/";

/** The API key security document in each UI language; only Traditional Chinese has a translation, and Simplified Chinese readers are sent to it as for the site. */
const KEY_SECURITY_DOCS: Record<UiLocale, "api-key-security.zh-TW.md" | "api-key-security.md"> = {
  zh_TW: "api-key-security.zh-TW.md",
  zh_CN: "api-key-security.zh-TW.md",
  en: "api-key-security.md",
  ja: "api-key-security.md",
};

export function keySecurityDocUrl(locale: UiLocale): string {
  return `${DOCS_URL}${KEY_SECURITY_DOCS[locale]}`;
}
