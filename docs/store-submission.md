# Chrome Web Store 送審資料

Developer Dashboard 各欄位要填的內容。理由類欄位用英文寫，給審查人員看；商店說明用繁中，給使用者看。

---

## Store listing

**Title**：取自 manifest 的 `name`：`Open LLM Translator`（Dashboard 不能改）

**Description（manifest，132 字元內）**：manifest 的 `description` 是 `__MSG_extDescription__`，實際文字在 `public/_locales/{en,ja,zh_CN,zh_TW}/messages.json`（`default_locale` 為 `en`）。四個語言各一句：

> en：Shows LLM translations below the original text (bilingual view)
> ja：原文の下に LLM 翻訳を表示します（対訳表示）
> zh_TW：在原文下方顯示 LLM 翻譯（雙語對照）
> zh_CN：在原文下方显示 LLM 翻译（双语对照）

商店頁的說明文字不讀 `_locales`，要在 Developer Dashboard 分語言各填一份（見下方 Language）。

**Detailed description — Chinese (Traditional)**

```
用大型語言模型（LLM）翻譯網頁，譯文直接顯示在每段原文下方，原文和譯文對照閱讀。

【需要自備 API key】
本擴充功能不提供翻譯額度。請在設定頁填入您自己的 API key，支援：
• Anthropic（Claude Haiku／Sonnet／Opus）
• OpenAI（GPT）
• Google（Gemini）
只需要填您要用的那一家。費用依各服務商的 API 價格，由您的帳號支付。

【功能】
• 雙語對照：譯文插在原文下方，沿用原頁面的字型與連結
• 只翻畫面上看得到的段落，捲動時再翻下一批，省 token
• 譯文邊產生邊顯示，不用等整頁翻完
• 支援動態載入的內容與單頁應用（SPA）
• 譯文快取在本機，同一網站上的同一段文字不重複計費
• 目標語言：繁體中文（台灣）、简体中文、English、日本語、한국어

【YouTube 雙語字幕】
在 YouTube 影片上開啟雙語字幕，原文和譯文一起顯示在影片下方，全螢幕也看得到。
• 把字幕合併成完整句子再翻，自動產生的字幕也能翻得通順
• 只翻播放位置前方幾分鐘，看多少翻多少
• 和網頁翻譯分開：可以只翻字幕，或只翻留言

【圖片翻譯】
在圖片上按右鍵，選「翻譯這張圖片」（例如漫畫頁）；若閱讀器擋掉右鍵選單，改按快捷鍵 Alt+I，或在工具列選單開啟「漫畫翻譯」（每翻一頁自動翻譯，再按一次關閉；canvas 與 CSS 背景圖畫的頁面也能翻）：Claude 讀出每個對話框的文字，譯文直接畫在對話框上，可一鍵切回原圖。需要 Anthropic API key；會將圖片或其截圖傳送給 Anthropic。

【名稱對照表】
為一部作品記下人名、地名的譯名，網頁和圖片裡的名稱每次都譯得一樣。目標語言是中文或英文時，可從維基百科讀入官方譯名（按下時才請求讀取維基百科的權限）；翻譯時遇到的新名稱會自動記下，等您確認。

【使用方式】
點工具列圖示開啟選單，按「翻譯此頁」；或直接按快捷鍵 Alt+A（macOS 為 Option+A）。
在 YouTube 影片頁，選單會多一個「雙語字幕」開關，快捷鍵 Alt+S（macOS 為 Option+S）。

【隱私】
只有您按下翻譯（或開啟字幕）的分頁，才會把要翻譯的文字、頁面標題與網址（不含查詢字串）送到您選擇的服務商。沒有開發者伺服器，不蒐集分析或遙測資料。API key 只存在本機，不經 Chrome Sync 同步。
```

**Detailed description — English**（Dashboard 的預設語言；內容與繁中版對應，改一邊時另一邊也要改）

```
Translate web pages with a large language model (LLM). Each translation appears directly below its original paragraph, so you can read the page bilingually.

[Bring your own API key]
This extension does not include any translation credit. Enter your own API key on the options page. Supported providers:
• Anthropic (Claude Haiku / Sonnet / Opus)
• OpenAI (GPT)
• Google (Gemini)
You only need a key for the provider you use. Usage is billed to your own account at that provider's API prices.

[Features]
• Bilingual view: translations are inserted below the original text and keep the page's fonts and links
• Translates only the paragraphs on screen, and the next ones as you scroll, to save tokens
• Translations stream in as they are generated; no waiting for the whole page
• Works with dynamically loaded content and single-page apps (SPA)
• Translations are cached on your device, so the same text on the same site is not billed twice
• Target languages: Traditional Chinese (Taiwan), Simplified Chinese, English, Japanese, Korean
• Interface in English, Japanese, Simplified Chinese and Traditional Chinese, following your browser's language

[Bilingual YouTube subtitles]
Turn on bilingual subtitles on a YouTube video: the original and the translation are shown together at the bottom of the player, also in full screen.
• Merges caption fragments into full sentences before translating, so auto-generated captions read naturally too
• Translates only the next few minutes ahead of the playback position
• Separate from page translation: translate only the subtitles, or only the comments

[Image translation]
Right-click an image, such as a manga page, and choose "Translate this image". If the viewer blocks the right-click menu, press Alt+I instead, or turn on "Manga translation" in the toolbar menu: it translates each page you turn to, until you turn it off. Pages drawn on a canvas or as CSS background images work too. Claude reads the text in each speech bubble and the translation is drawn over it, with one click back to the original. Needs an Anthropic API key; the image, or a screenshot of it, is sent to Anthropic.

[Name glossary]
Keep a list of a work's character and place names, so they are translated the same way every time, in pages and in images. With a Chinese or English target it can fill the list from Wikipedia's official names (permission to read Wikipedia is asked only when you click). New names met while translating are noted for you to confirm.

[How to use]
Click the toolbar icon and press "Translate this page", or press Alt+A (Option+A on macOS).
On a YouTube video page, the popup also has a "Bilingual subtitles" switch, shortcut Alt+S (Option+S on macOS).

[Privacy]
Only the tab where you press translate (or turn on subtitles) sends the text to translate, the page title and the URL (without the query string) to the provider you chose. There is no developer server, and no analytics or telemetry. Your API key stays on your device and is not synced through Chrome Sync.
```

**Detailed description — Chinese (Simplified)**：填上方繁中版的全文。

**Detailed description — Japanese**：填上方英文版的全文。

**Category**：Tools

**Language**：預設 English（manifest 的 `default_locale` 是 `en`），另有 Chinese (Traditional)、Chinese (Simplified) 與 Japanese 的在地化說明。

**Graphic assets**

| 素材 | 規格 | 狀態 |
|---|---|---|
| Store icon | 128×128 | `public/icons/icon-128.png` |
| Screenshot | 1280×800 或 640×400，1 到 5 張 | `docs/store-assets/screenshot-1-docs-popup.png`、`docs/store-assets/screenshot-2-article.png`、`docs/store-assets/screenshot-3-youtube.png` |
| Small promo tile | 440×280 | `docs/store-assets/promo-small-440x280.png` |
| Marquee promo tile | 1400×560（選填） | 未提供 |
| Global promo video | YouTube 網址（選填） | 未提供 |

**Additional fields**

| 欄位 | 內容 |
|---|---|
| Official URL | None（要先在 Google Search Console 驗證 github.io 網站才能選） |
| Homepage URL | `https://yihonggao.github.io/open-llm-translator/` |
| Support URL | `https://github.com/YihongGao/open-llm-translator/issues` |
| Mature content | No |

---

## Privacy practices

**Single purpose description**

```
Translates the text of the current web page with a large language model chosen by the user and shows each translation directly below the original paragraph, so the page can be read bilingually. On YouTube video pages, the same translation can be applied to the video's subtitles, shown bilingually in the player. On any page, an image can be translated from its right-click menu, the Alt+I shortcut or the toolbar menu (which keeps translating each page you turn to until you stop it): the text in the image is translated and drawn over it.
```

**Permission justification**

| Permission | Justification |
|---|---|
| `activeTab` | When the user clicks the toolbar button or presses the keyboard shortcut, the extension gets temporary access to the current tab so it can read the paragraphs to translate and insert the translations below them. It has no access to other tabs, and no access before the user acts. |
| `scripting` | Used only after the user acts. When the user starts a translation, it injects the packaged content.js and content.css into the active tab. Just before, it registers the extension's own <llmt-translation> tag as a custom element in the page's main world, so editors built on Lexical do not delete the translations. When the user turns on YouTube bilingual subtitles, it also injects the packaged youtube-hook.js into the page's main world. While subtitles are on, that script: (1) wraps XMLHttpRequest open and send to copy the caption responses (/api/timedtext) the player downloads, without changing any request or response; (2) clicks the player's CC button so the player requests captions, and turns CC back off if it turned it on; (3) if those captions are already in the target language, fetches the original-language track from /api/timedtext in the page. When subtitles are off, every request passes through unchanged. No content scripts run automatically on any site. |
| `contextMenus` | Adds two entries to the right-click menu: "Translate this image" on images, and "Translate images on screen" on pages (some comic viewers cover images with transparent layers and cancel right-clicks on them, so the image entry cannot appear there). Choosing one, pressing the Alt+I shortcut or clicking the same item in the toolbar menu is the user's request to translate those images (the shortcut and the button give the same activeTab grant, for sites that cancel right-clicks, and turn on a mode that repeats this for each page the user turns to in that tab until the user turns it off or leaves the page): the extension then reads the image from the page, or takes a screenshot of the visible part of the tab (allowed by activeTab, which the click, the shortcut or the toolbar menu grants), sends it to the Anthropic API with the user's own key, and draws the returned translations over the image. The entries do nothing until the user chooses one. It shows no install warning. |
| `storage` | Stores the user's settings (selected model, target language, interface language) and the API keys the user enters, in chrome.storage.local only (never synced). Access is restricted to extension pages with setAccessLevel(TRUSTED_CONTEXTS). |

**Host permission justification**（Dashboard 上的「要求網站存取權限的理由」，只有這一格，涵蓋 `host_permissions` 與 `optional_host_permissions`，1000 字元內）

```
Page translation calls exactly one of these LLM APIs, with the user's own API key, to translate the text the user asked to translate: api.anthropic.com when a Claude model is selected, api.openai.com when a GPT model is selected, and generativelanguage.googleapis.com when a Gemini model is selected. Image translation, which the user starts on an image, always uses api.anthropic.com. The optional host permissions ja.wikipedia.org, zh.wikipedia.org and en.wikipedia.org are requested only when the user clicks "Update from Wikipedia" on a name glossary in the settings page, and only Japanese plus the glossary's target language (Chinese or English); the extension then sends the work's title to Wikipedia's public API and reads the official names of its characters in that language. No other hosts are requested, and no content scripts run on any site by default.
```

**Are you using remote code?**：No, I am not using remote code.

**Data usage — What user data do you plan to collect?**

| 類別 | 勾選 | 理由 |
|---|---|---|
| Personally identifiable information | 否 | |
| Health information | 否 | |
| Financial and payment information | 否 | |
| Authentication information | **是** | 使用者的 LLM API key（只存在本機，只送到對應服務商） |
| Personal communications | **是** | 在 webmail 或聊天頁面上翻譯時，送出的文字可能包含私人訊息 |
| Location | 否 | |
| Web history | **是** | 送出所翻譯頁面的網域與路徑 |
| User activity | 否 | |
| Website content | **是** | 要翻譯的段落文字與頁面標題；YouTube 上開啟雙語字幕時，還有影片字幕文字；圖片翻譯時，還有圖片或其截圖 |

**Certifications**：三項全部勾選

- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL**：

```
https://yihonggao.github.io/open-llm-translator/privacy/
```

---

## Distribution

| 欄位 | 內容 |
|---|---|
| Payments | Free of charge |
| Visibility | Public |
| Distribution | All regions |

---

## Test instructions

Username：留空

Password：測試用 API key

Additional instructions（500 字元內）：

```
An Anthropic test API key is in Password.
1. Right-click the toolbar icon > Options.
2. Keep Claude Haiku 5.5. Set Target language to 繁體中文（台灣）.
3. Paste the key into Anthropic API key. Click Save, then Test connection.
4. Open https://kubernetes.io/docs/concepts/overview/, press Alt+A (Option+A on Mac): translations under paragraphs.
5. Open https://youtu.be/arj7oStGLkU, press Alt+S: bilingual subtitles.
6. Open https://yihonggao.github.io/open-llm-translator/manga/, press Alt+I.
```
