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
