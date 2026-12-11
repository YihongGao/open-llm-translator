# Open LLM Translator

English | [繁體中文](README.zh-TW.md)

A Chrome extension that translates web pages with the large language model (LLM) of your choice and shows each translation right below the original paragraph, so you can read both side by side. It also adds bilingual subtitles to YouTube videos.

Bring your own API key for Anthropic (Claude), OpenAI (GPT) or Google (Gemini). There is no account, no subscription and no server in between: your browser talks to the provider directly.

**Website**: [yihonggao.github.io/open-llm-translator](https://yihonggao.github.io/open-llm-translator/en/)

![Bilingual translation of an article](docs/store-assets/screenshot-2-article.png)

## Features

- **Bilingual view**: translations appear under each paragraph and keep the page's own fonts, colors and links.
- **Translates what you see**: only paragraphs on screen are sent; more are translated as you scroll, which keeps token costs low.
- **Streams as it goes**: each paragraph shows up as soon as its translation arrives.
- **Works on dynamic pages**: content loaded later and single-page apps are picked up automatically.
- **Local cache**: the same text on the same site is never translated (or billed) twice.
- **YouTube bilingual subtitles**: original and translated captions together in the player, including full screen. Captions are merged into full sentences first, so auto-generated captions translate cleanly.
- **Image translation (Claude)**: right-click an image, such as a manga or comic page, and choose **Translate this image**. On viewers that cover images or block the right-click menu, press `Alt+I` or turn on **Manga translation** in the toolbar menu instead: it translates the pictures on screen and every page you turn to, until you turn it off (the page's right-click menu has a one-time **Translate images on screen** item). It also works on pages drawn on a `<canvas>` or as CSS background images. Claude reads the text in each speech bubble and the translation is drawn over it, with a button to flip back to the original. It sends the image, or a screenshot of it, to Anthropic.
- **Name glossary**: keep a list of a work's character and place names, so they come out the same way every time, in page text and in images. With a Chinese or English target it can fill the list from Wikipedia's official names, and names the model meets while translating are added for you to review.
- **Target languages**: Traditional Chinese (Taiwan), Simplified Chinese, English, Japanese, Korean.

The interface is available in English, Japanese, Simplified Chinese and Traditional Chinese and follows your browser's language by default; any other language shows English. To pick one yourself, use **UI language** on the options page (Follow browser, English, 日本語, 简体中文 or 繁體中文); it applies at once to the options page and the toolbar menu. A tab that is already translated switches the next time you toggle translation or it shows an error. The extension's description on `chrome://extensions` and in the Chrome Web Store, and the shortcut descriptions on `chrome://extensions/shortcuts`, always follow the browser's language. A fresh install also starts with the target language matching your browser's language (English if it is not one of the five), and you can change it any time.

| Toolbar menu | YouTube subtitles |
|---|---|
| ![Toolbar menu](docs/store-assets/screenshot-1-docs-popup.png) | ![YouTube bilingual subtitles](docs/store-assets/screenshot-3-youtube.png) |

## Install

**Chrome Web Store**: [Open LLM Translator](https://chromewebstore.google.com/detail/open-llm-translator/kfpgaeciomngjohpbdpenmnknimkccgp)

**From a GitHub Release** (manual install):

1. Download `open-llm-translator-<version>.zip` from the [latest release](https://github.com/YihongGao/open-llm-translator/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder.

Manual installs do not update automatically. Each release zip carries a [build provenance attestation](https://docs.github.com/actions/security-for-github-actions/using-artifact-attestations), so you can check it was built from this repository by its CI:

```bash
gh attestation verify open-llm-translator-<version>.zip --repo YihongGao/open-llm-translator
```

## Get started

1. Get an API key from one provider. You only need one:
   - Anthropic: [console.anthropic.com](https://console.anthropic.com/settings/keys)
   - OpenAI: [platform.openai.com](https://platform.openai.com/api-keys)
   - Google Gemini: [aistudio.google.com](https://aistudio.google.com/apikey)

   No key yet? [Start free with Gemini](https://yihonggao.github.io/open-llm-translator/en/gemini/) shows step by step how to get a free Gemini API key and set up the extension.

   Worried about your key being stolen? Web pages, other extensions and the developer cannot read it, and it never leaves your computer except to go to the provider. See [How your API key is protected](docs/api-key-security.md) for what is and is not covered. As an extra safeguard, create a key just for this extension and set a spending limit with the provider ([Anthropic](https://console.anthropic.com/settings/limits), [OpenAI](https://platform.openai.com/settings/organization/limits), [Google](https://aistudio.google.com/spend)), so even a leaked key cannot cost much.
2. Right-click the extension icon and choose **Options**. Pick a model, paste the key for that provider, click **Test connection** to check it, then click **Save**.
3. On any page, click the extension icon and press **Translate this page**, or press `Alt+A` (`Option+A` on macOS). Press it again to show only the original.
4. To translate an image, right-click it and choose **Translate this image**. This needs an Anthropic API key whatever model you picked for pages; the image model is set under **Image translation model** in the options (default Claude Sonnet 5.5). Many manga sites cover the pages with invisible layers or cancel right-clicks altogether, so the menu never appears there. Press `Alt+I` (`Option+I` on macOS), or open the toolbar menu and turn on **Manga translation**: every picture with at least 160 px visible on both sides is translated (up to 4, largest first), and from then on every page you turn to is translated by itself once it has stopped moving, so you press the key once per chapter instead of once per page. A small indicator at the bottom right shows that the mode is on; press `Alt+I` again, turn the switch off or click the indicator's ✕ to stop, which also removes the translations. A page you have translated keeps its translation when you turn away and back, with no new request. Each newly translated page is sent to Anthropic, so it costs one request per page and stops when you do. The mode ends when you leave or reload the page, or when the API key is missing or rejected. A picture taller than the screen is skipped in this mode, and pages you have not turned to yet cannot be translated ahead of time. The right-click menu has a one-time **Translate images on screen** item (up to 4, as before). A picture can be an `<img>`, a `<canvas>` or an element with a CSS background image, which is how sites such as sunday-webry, Shonen Jump+, ComicWalker, Niconico Manga and pixiv Comic draw their pages. An `<img>` is read at its original resolution where the page allows it, which reads small text better than a screenshot; a canvas or background picture is always translated from a screenshot of what you see on screen. Scroll so most of an image is on screen first: if part of it is off screen, only the visible part is translated. A chip at the image's top-right corner switches between the original and the translation, and ✕ removes the translation. If a site redraws a canvas in place when you turn the page, the translation is not removed on its own: press ✕, or translate again.
5. On a YouTube video, the menu also has a **Bilingual subtitles** switch, shortcut `Alt+S` (`Option+S` on macOS). Subtitles and page translation are separate switches, so you can translate only the subtitles or only the comments. Subtitles stay on when you move to another video in the same tab; after a page reload, turn them on again.
6. To keep a work's names consistent (a manga or novel series, for example), open the toolbar menu on one of its pages and click **+ Name glossary for this work**, or click **Add work** under **Name glossary** on the options page. A glossary applies to the sites you list and, if you like, only to pages whose title contains some text. Names you type come first. With Traditional Chinese, Simplified Chinese or English as the target, **Update from Wikipedia** finds the work on Japanese Wikipedia and reads the official names from its Chinese or English articles; Chrome asks once for permission to read Wikipedia, and the original title works best, such as 葬送のフリーレン. Names the model meets while translating show up as new names to **Review**: until you confirm them they are used as the model wrote them, and only where neither you nor Wikipedia has one. **Bulk edit** takes one `original=translation` per line, and a glossary can be imported from and exported to CSV.

The target language must differ from the page's own language: on an English page with English as the target nothing is translated, and a notice tells you to pick another language under **Translate to** in the toolbar menu. You can change the target language and model from the toolbar menu at any time; a translated page is re-translated right away. Shortcuts can be changed at `chrome://extensions/shortcuts`.

If something fails (for example, a missing or invalid key), a notice appears in the top-right corner of the page. Click the ⚠ next to a paragraph to see why that paragraph failed; turning translation off and on again retries it.

## Cost

You pay your provider directly at its API prices. Each provider offers three tiers (prices per million input / output tokens, November 2026):

| Tier | Anthropic | OpenAI | Gemini |
|---|---|---|---|
| Cheap and fast | `claude-haiku-5-5` (default) $0.10 / $0.50 | `gpt-6-luna` $0.10 / $0.50 | `gemini-3.5-flash-lite` $0.30 / $2.50 |
| Balanced | `claude-sonnet-5-5` $2 / $10 | `gpt-6.2-sol` $2 / $10 | `gemini-4-hydrogen` $1.50 / $7.50 |
| Flagship | `claude-opus-5-5` $4 / $20 | `gpt-6.2-astra` $8 / $40 | `gemini-4-carbon` $4 / $20 (from 2026-12-01; $2 / $10 before) |

For scale, translating a full technical documentation page (about 75 paragraphs) costs about $0.0013 with Claude Haiku, $0.0015 with GPT-6 Luna and $0.005 with Gemini Flash-Lite. The larger models cost $0.03 to $0.05 for the same page.

Google also has a free tier for `gemini-3.5-flash-lite` and `gemini-4-hydrogen` (not `gemini-4-carbon`), used while the Google Cloud project has no billing account. It has per-project rate limits, and Google may use free-tier content to improve its products. See [Start free with Gemini](https://yihonggao.github.io/open-llm-translator/en/gemini/) and Google's [pricing](https://aistudio.google.com/docs/pricing) and [terms](https://aistudio.google.com/docs/terms).

Reasoning ("thinking") is set to the lowest level each model allows, because those tokens are billed as output.

Translating an image costs one request of about 2,500 input tokens plus the text it returns, roughly half a cent to one cent per page with Claude Sonnet 5.5 (input tokens measured on comic pages; output not measured). Image results are not cached: translating the same image again is billed again.

## Privacy

- Nothing is sent until you start a translation on a tab. Then only the paragraphs on screen, the page title and the page address (without query string) go to the provider you selected, with your key.
- Image translation sends data only when you choose **Translate this image** or **Translate images on screen**: the image you see goes to Anthropic, with your key, either as the image itself (resized, re-encoded as JPEG, read from the page when the page allows it) or, when it does not or the image is partly off screen, as a screenshot of the part that is on screen (anything the page draws over it, such as a sticky header, is in the shot). Nothing is stored.
- A name glossary's work title goes to Wikipedia only when you click **Update from Wikipedia**. The names themselves go with the text they appear in, or with an image, to the provider you selected.
- There is no developer server. No analytics or telemetry.
- Your API key is stored only on your device (`chrome.storage.local`). It is not synced through Chrome Sync, and web pages and other extensions cannot read it. What this does and does not protect against: [How your API key is protected](docs/api-key-security.md).
- OpenAI and Gemini requests are sent with `store: false`.

Full details: [Privacy Policy](docs/privacy-policy.md).

## Known limitations

- Translations are plain text: links and bold text inside a paragraph are not carried into the translation.
- Buttons, code blocks, editable fields and content marked `translate="no"` are not translated.
- Content inside iframes and Shadow DOM is not translated.
- Image translation supports Claude only, works on images in the top page (not inside iframes), and translates only the part of the image that is on screen. Box positions come from the model and can be slightly off; sound effects are skipped. Results are not cached.
- Hidden content (dropdown menus, accordions, scroll-in animations) is translated within about a second of becoming visible.
- The translation cache is never pruned. Removing the extension deletes it.
- Page text is treated as data, not instructions, but a page could still try to manipulate how its own text is translated. The effect stays limited to translations on that site.
- YouTube subtitles work only on `www.youtube.com/watch`. Shorts, embedded players, m.youtube.com, YouTube Music and live streams are not supported, and videos without captions get no subtitles. YouTube changes can break this feature until the extension is updated.

## Feedback and contributing

- Found a bug or want a feature? [Open an issue](https://github.com/YihongGao/open-llm-translator/issues/new/choose).
- Security problem? Please report it privately; see [SECURITY.md](SECURITY.md).
- Want to build it or send a pull request? See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache License 2.0](LICENSE)

YouTube and Gemini are trademarks of Google LLC, Claude is a trademark of Anthropic PBC, and OpenAI and GPT are trademarks of OpenAI. This extension is not affiliated with or endorsed by these companies.
