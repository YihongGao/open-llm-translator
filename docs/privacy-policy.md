# Privacy Policy — Open LLM Translator

_Last updated: 2026-12-10_

Open LLM Translator ("the extension") translates web pages with a large language model (LLM) and shows each translation below the original text. This policy explains what data the extension handles and where it goes.

The extension has no server of its own. The developer does not receive, collect, or store any of your data.

## What is sent, and to whom

Only when you start a translation (by clicking the toolbar button or pressing the keyboard shortcut) on a tab, or translate an image (see below), the extension sends the following to the LLM provider of the model you selected, using **your own API key**:

| Data | Details |
|---|---|
| Text to translate | The paragraphs of the current page that are on screen or scrolled into view while translation is on |
| Page title | Up to 200 characters, used as translation context |
| Page address | Origin and path only (for example `https://example.com/docs/intro`). Query strings and fragments are removed before sending |
| Video subtitles (YouTube only) | When you turn on bilingual subtitles on a YouTube video: the video's caption text, a few minutes ahead of playback, with the video title as the page title. The video ID is not sent: the address is reduced to `https://www.youtube.com/watch` |
| Image (only when you translate an image) | When you choose "Translate this image" or "Translate images on screen" from the right-click menu, press the image shortcut (`Alt+I`), or turn on "Manga translation" in the toolbar menu (up to 4 pictures on screen; the last two turn on a mode that, until you turn it off, sends each page you turn to once it has settled on screen, with no further click per page, and ends when you leave the page; an image, a canvas or a CSS background picture): the picture you see, either read from the page, or, when the page does not allow that, the picture is not an `<img>`, or it is partly off screen, a screenshot of its visible part taken from the tab you are looking at. Either way it is resized and re-encoded as JPEG. The model reads the text in it. Sent to Anthropic only, with your own key, whatever model you selected for pages. The page title and address are not sent with it. Nothing sent is stored by the extension, and the result is not cached |
| Technical request headers (Anthropic only) | The official Anthropic SDK adds `X-Stainless-*` headers to each request: the SDK version, the JavaScript runtime and its version, the operating system, and the CPU architecture |
| Glossary names (only for a work you keep a name glossary for) | The original and translated names from your glossary for the work the page belongs to: those that occur in the text being translated, or, with an image, all of the work's names (up to 150), so the model writes them as listed |

To get the captions, the extension reads the caption data that YouTube's player downloads in that tab. When the player shows captions already in your target language, the extension downloads the original-language captions from YouTube itself, in the same way the player does. This happens only while subtitles are on.

Depending on the model you selected, the data goes to exactly one of these providers (images always go to Anthropic):

| Provider | Endpoint | Provider's terms |
|---|---|---|
| Anthropic (Claude models) | `api.anthropic.com` | https://www.anthropic.com/legal/privacy |
| OpenAI (GPT models) | `api.openai.com` | https://openai.com/policies/privacy-policy |
| Google (Gemini models) | `generativelanguage.googleapis.com` | https://policies.google.com/privacy |

How the provider stores or uses this data is governed by your agreement with that provider under your API key, not by this extension. Nothing is sent from pages where you have not started a translation.

Only when you click "Update from Wikipedia" on a name glossary in the extension's settings, the extension asks for your permission to read `ja.wikipedia.org` and, for the glossary's target language, `zh.wikipedia.org` or `en.wikipedia.org` (Chrome asks once for each), then sends the glossary's work title to Wikipedia, run by the Wikimedia Foundation (https://foundation.wikimedia.org/wiki/Policy:Privacy_policy), to find the work's articles, and reads the character names from them. Nothing else is sent, and no API key is involved.

## What is stored on your device

| Data | Where | Purpose |
|---|---|---|
| Your API keys, selected models (page and image), target language, interface language | `chrome.storage.local` | Settings. Not synced through Chrome Sync, and not readable by web pages or content scripts |
| Name glossaries: each work's title, the sites and page-title rule it applies to, its names, and where a name came from (typed by you, from Wikipedia, or learned from a translation, with the page title it was seen on) | `chrome.storage.local` | So that names in a work are translated the same way every time. Editable and deletable in the settings |
| Translations | IndexedDB inside the extension | Cache, so the same text is not translated (and billed) twice. Each entry holds the translated text, the model name and a timestamp, under a hashed key |

This data stays on your device. Removing the extension deletes all of it.

## What the extension does not do

- It does not collect analytics, telemetry, or usage statistics.
- It does not sell or transfer your data to anyone other than the LLM provider you chose, and only to perform the translation you asked for.
- It does not use your data for advertising, creditworthiness, or any purpose unrelated to translation.
- It does not run on pages until you start a translation, turn on subtitles, or translate an image on them. The right-click menu entries appear on images and on pages but do nothing until you choose one, and the image shortcut and toolbar button do nothing until you press them.

The extension's handling of user data complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

## Changes

Changes to this policy will be published at this address with a new "Last updated" date.

## Contact

Questions: luciferstut@gmail.com

---

# 隱私權政策（繁體中文）

_最後更新：2026-12-10_

Open LLM Translator（以下稱「本擴充功能」）用大型語言模型（LLM）翻譯網頁，並把譯文顯示在原文下方。本政策說明本擴充功能處理哪些資料、送到哪裡。

本擴充功能沒有自己的伺服器，開發者不會收到、蒐集或儲存您的任何資料。

## 送出哪些資料、送給誰

只有在您於某個分頁開始翻譯（點工具列按鈕或按快捷鍵）時，本擴充功能才會用**您自己的 API key**，把以下資料送到您所選 model 的服務商：

| 資料 | 說明 |
|---|---|
| 要翻譯的文字 | 翻譯開啟期間，畫面上或捲動進入畫面的段落 |
| 頁面標題 | 最多 200 字，作為翻譯的上下文 |
| 頁面網址 | 只含網域與路徑（例如 `https://example.com/docs/intro`），送出前會移除查詢字串與 `#` 之後的部分 |
| 影片字幕（僅 YouTube） | 您在 YouTube 影片開啟雙語字幕時：影片的字幕文字（翻譯播放位置前方幾分鐘的內容），並以影片標題作為頁面標題。不會送出影片 ID：網址只剩 `https://www.youtube.com/watch` |
| 請求的技術標頭（僅 Anthropic） | Anthropic 官方 SDK 會在每個請求加上 `X-Stainless-*` 標頭：SDK 版本、JavaScript 執行環境與版本、作業系統、CPU 架構 |
| 名稱對照表中的名稱（僅限您有建立對照表的作品） | 該頁所屬作品在您對照表裡的原文與譯名：出現在要翻譯的文字中的那些；翻譯圖片時則是該作品的全部名稱（最多 150 筆），讓模型照表翻譯 |
| 圖片（僅在您翻譯圖片時） | 您從右鍵選單選「翻譯這張圖片」或「翻譯畫面上的圖片」、按圖片快捷鍵（`Alt+I`），或在工具列選單開啟「漫畫翻譯」（畫面上最多 4 張；後兩者會開啟一個模式：在您關閉之前，每翻到並停在畫面上的新頁面都會自動送出一次，不必每頁再按一次，離開該頁面時結束；可以是圖片、canvas 或 CSS 背景圖）時：您看到的圖片，由頁面讀出，或在頁面不允許、不是 `<img>`、或圖片有一部分在畫面外時，改用您正在看的分頁上該圖片可見部分的截圖；兩者都會調整大小並重新編碼為 JPEG，由模型讀出其中的文字。只會用您自己的 key 送到 Anthropic，不論您為網頁選了哪個 model。不會連同頁面標題或網址一起送出。本擴充功能不會儲存送出的內容，結果也不會快取 |

為了取得字幕，本擴充功能會讀取 YouTube 播放器在該分頁下載的字幕資料。播放器顯示的字幕已經是目標語言時，本擴充功能會用和播放器相同的方式，向 YouTube 下載原文字幕。只有在字幕開啟期間才會這樣做。

依您選的 model，資料只會送到以下其中一家（圖片一律送到 Anthropic）：Anthropic（`api.anthropic.com`）、OpenAI（`api.openai.com`）、Google（`generativelanguage.googleapis.com`）。服務商如何保存與使用這些資料，依您和該服務商之間的 API 條款而定。沒有開始翻譯的頁面，不會送出任何資料。

只有在您於設定頁的名稱對照表按「從維基百科更新」時，本擴充功能才會請求讀取 `ja.wikipedia.org`，以及依對照表的目標語言讀取 `zh.wikipedia.org` 或 `en.wikipedia.org` 的權限（Chrome 對每個網站只會詢問一次），再把該對照表的作品名稱送到由 Wikimedia 基金會營運的維基百科（https://foundation.wikimedia.org/wiki/Policy:Privacy_policy），以找到該作品的條目並讀出其中的角色名稱。不會送出其他資料，也不涉及 API key。

## 存在您電腦上的資料

- **API key、所選 model（網頁與圖片）、目標語言、介面語言**：存在 `chrome.storage.local`，不經 Chrome Sync 同步，網頁與 content script 都讀不到。
- **名稱對照表**：每部作品的名稱、套用的網站與頁面標題規則、各個名稱，以及名稱的來源（您填寫、來自維基百科，或從翻譯中記下，並附上出現的頁面標題）。存在 `chrome.storage.local`，讓同一部作品的名稱每次都翻得一樣；可在設定頁編輯或刪除。
- **譯文快取**：存在本擴充功能的 IndexedDB，避免同一段文字重複翻譯和計費。每筆只有譯文、model 名稱和時間，key 是雜湊值。

這些資料只留在您的電腦上，移除本擴充功能就會一併刪除。

## 本擴充功能不會做的事

- 不蒐集分析、遙測或使用統計。
- 除了為完成您要求的翻譯而送到您選的服務商之外，不出售、不轉交資料給任何人。
- 不把資料用於廣告、信用評估或任何與翻譯無關的用途。
- 在您開始翻譯、開啟字幕或翻譯圖片之前，不會在頁面上執行。右鍵選單項目會出現在圖片上與頁面上，但您不選就什麼都不會做；圖片快捷鍵與工具列按鈕也要您按了才會動作。

## 聯絡方式

luciferstut@gmail.com
