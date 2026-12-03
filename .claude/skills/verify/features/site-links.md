# Website and privacy links

The popup footer links to the official landing page, and the options page footer links to it and to the privacy policy. The website link follows the UI language: zh_TW and zh_CN go to `/zh-tw/`, en and ja go to `/en/` (the table in `src/shared/site.ts`). The privacy link is the same for every language.

## Sub-features

- `link-popup` popup footer `#website` (官網 under a zh-TW browser), opens in a new tab.
- `link-options` options page footer `#website` and `#privacy`, centered under the usage hint.
- `link-follow-language` choosing a UI language on the options page updates the `#website` href and the link texts at once.

## How to get to it (user POV)

- Click the toolbar icon, then the website link in the footer.
- Open the options page and scroll to the bottom.

## Driving it with harness.mjs

Preconditions: `launch({ name, locale: "zh-TW" })`, then `npm run build:e2e`.

- **Popup.** `popup = await run.openPopup()`, then `popup.eval((w, doc) => doc.querySelector("#website").href)`. The popup is not a Playwright page; for a screenshot open `chrome-extension://<id>/popup.html` in a tab with a 330px-wide viewport.
- **Options.** `opt.evaluate(() => document.querySelector("#privacy").href)`, and `opt.locator("#uiLanguage").selectOption("ja")` to prove the website link follows the language.
- **Proof.** `scripts/journey-site-links.mjs` (`popup-zh-TW.png`, `options-footer-zh-TW.png`, `options-footer-ja.png`, `result.json`).

## Gotchas

- Wait for the localized link text before reading the href: the options page paints English first.
- The links go to the live site; the journey checks the `href` only and never opens it.
