// MV3 service worker: owns API calls, cache and tab toggling.
// All listeners are registered synchronously at top level so Chrome can wake
// the worker for them.

import {
  PORT_NAME,
  type ImageAutoScanMessage,
  type ImageAutoScanReply,
  type ImageTarget,
  type OpenOptionsMessage,
  type TestConnectionMessage,
  type TestConnectionResult,
  type TranslateScreenImagesMessage,
  type TranslateEvent,
  type TranslateRequest,
} from "../shared/messages";
import { loadGlossary, promptNames, rememberLearned, workFor } from "../shared/glossary";
import { setUiLanguage, t } from "../shared/i18n";
import { TARGET_LANGUAGES, loadSettings, providerOf } from "../shared/settings";
import { toggleTab } from "../shared/tab-control";
import { isYouTubeUrl } from "../shared/youtube-bridge";
import { cacheGetMany, cacheKey, cachePut } from "./cache";
import { countSystemPromptTokens } from "./providers/anthropic";
import { createProvider, isAbort, missingKeyMessage } from "./providers/registry";
import { CacheWarmupGate, withWarmup } from "./cache-warmup";
import { estimateCostUsd } from "./pricing";
import { redactSecrets } from "./redact";
import { withSlot } from "./concurrency";
import { registerImageMenu, targetForClick, translateImages } from "./image-translate";
import { startAutoScan, toggleImageAuto } from "./image-auto";

const warmupGate = new CacheWarmupGate();
import { runBatch, type BatchStats } from "./translator";

// ---------------------------------------------------------------------------
// Translation over a long-lived port (one per page).

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;
  const controller = new AbortController();
  let connected = true;
  port.onDisconnect.addListener(() => {
    // Set when the page went into back/forward cache; reading it marks the
    // error as handled (otherwise Chrome logs "Unchecked runtime.lastError").
    void chrome.runtime.lastError;
    connected = false;
    controller.abort();
  });
  const emit = (ev: TranslateEvent) => {
    if (connected) port.postMessage(ev);
  };

  // Cache entries are partitioned by the page's origin, taken from Chrome's
  // view of the sender rather than anything the page reports, so a hostile
  // page cannot replay (or read back via timing) translations cached on
  // another site.
  const origin = senderOrigin(port.sender);

  port.onMessage.addListener((msg: TranslateRequest) => {
    if (msg?.type !== "translate") return;
    void handleTranslate(msg, origin, emit, controller.signal);
  });
});

function senderOrigin(sender: chrome.runtime.MessageSender | undefined): string {
  try {
    return new URL(sender?.url ?? sender?.tab?.url ?? "").origin;
  } catch {
    return "unknown";
  }
}

async function handleTranslate(
  req: TranslateRequest,
  origin: string,
  emit: (ev: TranslateEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const settings = await loadSettings();
  setUiLanguage(settings.uiLanguage);
  // The language travels with the request; only accept known tags, since the
  // name ends up in the system prompt.
  const targetLang = TARGET_LANGUAGES.some((l) => l.tag === req.targetLang) ? req.targetLang : settings.targetLang;
  const setup = createProvider(settings);
  if (!setup) {
    emit({
      type: "segment-error",
      batchId: req.batchId,
      ids: req.segments.map((s) => s.id),
      message: missingKeyMessage(settings),
      scope: "page",
      settings: true,
      uiLanguage: settings.uiLanguage,
    });
    emit({ type: "batch-done", batchId: req.batchId });
    return;
  }

  // The cached prefix (system prompt) depends on model and target language.
  // OpenAI and Gemini cache prompts implicitly, with nothing to warm up.
  const provider = setup.explicitPromptCache
    ? withWarmup(setup.provider, warmupGate, `${settings.model}\u0000${targetLang}`)
    : setup.provider;
  // Matched on the sender's origin: the page cannot claim another site's glossary.
  const work = workFor(await loadGlossary(), origin, req.page.title, targetLang);
  const names = promptNames(work);
  const stats = await withSlot(() =>
    runBatch(
      req,
      {
        provider,
        targetLang,
        model: settings.model,
        uiLanguage: settings.uiLanguage,
        names,
        cache: {
          key: (text, textNames) => cacheKey(origin, settings.model, targetLang, text, textNames),
          getMany: cacheGetMany,
          put: cachePut,
        },
        emit,
        describeError: setup.describeError,
        isAbort,
      },
      signal,
    ),
  );
  // Visible in chrome://extensions -> Service Worker -> Console.
  if (stats) console.info(formatBatchLog(req.batchId, settings.model, stats));
  if (work && stats) await rememberLearned(work.id, stats.learned, req.page.title);
}

function formatBatchLog(batchId: string, requested: string, s: BatchStats): string {
  let line =
    `[llmt] batch ${batchId}: ${s.segments} segs, ${s.unique} unique, ` +
    `${s.cacheHits} cached, ${s.sent} sent, ${s.failed} failed, ${s.ms} ms`;
  if (s.usage) {
    const u = s.usage;
    line += `, tokens in/out ${u.inputTokens}/${u.outputTokens}, cache r/w ${u.cacheReadTokens}/${u.cacheWriteTokens}`;
    const cost = estimateCostUsd(s.servedModel ?? requested, u);
    if (cost !== undefined) line += `, ≈ $${cost.toFixed(4)}`;
  }
  line += ` | requested ${requested}`;
  if (s.servedModel) line += ` → served ${s.servedModel}${s.fallback ? " (fallback)" : ""}`;
  return line;
}

// ---------------------------------------------------------------------------
// Debug helper, dev and E2E builds only (absent from release builds).
// Run from chrome://extensions -> Service Worker -> Console:
//   await llmtMeasurePrompts()
// Prints the system prompt's token count per target language (free API call),
// to check it stays above the model's minimum cacheable prefix.

if (__LLMT_DEBUG__) {
  (globalThis as { llmtMeasurePrompts?: () => Promise<void> }).llmtMeasurePrompts = async () => {
    const settings = await loadSettings();
    if (!settings.anthropicApiKey || !settings.model.startsWith("claude-")) {
      console.warn("[llmt] 只支援 Claude model，且需要 Anthropic API key");
      return;
    }
    const rows = await countSystemPromptTokens(
      settings.anthropicApiKey,
      settings.model,
      TARGET_LANGUAGES.map((l) => l.tag),
    );
    console.table(rows.map((r) => ({ ...r, model: settings.model, cacheable: r.tokens >= 512 })));
  };
  // For scripts/e2e.mjs: start translation through the same injection path as the popup.
  (globalThis as { llmtToggleTab?: typeof toggleTab }).llmtToggleTab = toggleTab;
}

// ---------------------------------------------------------------------------
// Keyboard shortcut.

/** Scheme and host only, so full URLs (paths, queries) stay out of the console. */
function describeTabOrigin(url: string | undefined): string {
  try {
    const { protocol, host } = new URL(url ?? "");
    return `${protocol}//${host}`;
  } catch {
    return "(unknown url)";
  }
}

// The toolbar icon opens the popup (manifest default_popup); the keyboard
// shortcut toggles directly.
chrome.commands.onCommand.addListener((command, tab) => {
  if (tab?.id === undefined) return;
  if (command === "toggle-translation") {
    void toggleTab(tab.id).then((res) => {
      // chrome://, the Web Store and similar pages cannot be scripted.
      if (!res.ok) console.info("[llmt] this tab cannot be translated:", describeTabOrigin(tab.url));
    });
  } else if (command === "translate-images") {
    // Works where right-click does not: viewers that cancel contextmenu. The shortcut grants activeTab.
    void toggleImageAuto(tab);
  } else if (command === "toggle-subtitles") {
    // Only offered on YouTube; elsewhere the shortcut does nothing. The URL is
    // read after the shortcut granted activeTab, rather than trusting the
    // event's tab object to carry it.
    const tabId = tab.id;
    void chrome.tabs.get(tabId).then((t) => {
      if (isYouTubeUrl(t.url)) void toggleTab(tabId, "subtitles");
    });
  }
});

// ---------------------------------------------------------------------------
// Right-click "translate this image" / "translate images on screen". The click grants activeTab for the tab,
// which allows injection and captureVisibleTab. The shortcut and the popup button reach the same handler.

chrome.runtime.onInstalled.addListener(registerImageMenu);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const target = targetForClick(info);
  if (target && tab) void translateImages(tab, target, info.frameId);
});

if (__LLMT_DEBUG__) {
  // Context menus are browser UI that automation cannot click: E2E runs reach
  // the same handler through here. Absent from release builds.
  (globalThis as { llmtTranslateImage?: (tabId: number, target: ImageTarget) => Promise<void> }).llmtTranslateImage = async (
    tabId,
    target,
  ) => translateImages(await chrome.tabs.get(tabId), target);
}

// ---------------------------------------------------------------------------
// Options page "Test connection".

chrome.runtime.onMessage.addListener(
  (msg: TestConnectionMessage | OpenOptionsMessage | TranslateScreenImagesMessage | ImageAutoScanMessage, sender, sendResponse) => {
    if (msg?.type === "llmt-open-options") {
      void chrome.runtime.openOptionsPage();
      return false;
    }
    if (msg?.type === "llmt-translate-screen-images") {
      // Only our popup: opening it granted activeTab for this tab, which captureVisibleTab needs.
      if (!sender.url?.startsWith(chrome.runtime.getURL("popup.html")) || typeof msg.tabId !== "number") return false;
      void chrome.tabs.get(msg.tabId).then(toggleImageAuto);
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.type === "llmt-image-auto-scan") {
      // Only our content script, in a tab: the scan is a screenshot and model calls on the user's key.
      if (sender.id !== chrome.runtime.id || sender.tab?.id === undefined) return false;
      const reply: ImageAutoScanReply = { started: startAutoScan(sender.tab) };
      sendResponse(reply);
      return false;
    }
    if (msg?.type !== "llmt-test-connection") return false;
    // Content scripts reach this listener too, and the typed key travels with the message.
    if (!sender.url?.startsWith(chrome.runtime.getURL("options.html"))) return false;
    const key = typeof msg.key === "string" ? msg.key.trim() : "";
    void testConnection(key).then(sendResponse);
    return true; // async response
  },
);

/** Tests the stored settings; a typed key replaces the selected provider's stored key in memory only. */
async function testConnection(typedKey: string): Promise<TestConnectionResult> {
  const stored = await loadSettings();
  const settings = typedKey ? { ...stored, [providerOf(stored.model).keySetting]: typedKey } : stored;
  setUiLanguage(settings.uiLanguage);
  const setup = createProvider(settings);
  if (!setup) return { ok: false, message: missingKeyMessage(settings) };
  try {
    for await (const ev of setup.provider.translate(
      {
        texts: ["Kubernetes is an open source container orchestration engine."],
        targetLang: settings.targetLang,
        page: { title: "Connection test", url: "about:blank" },
        names: null,
      },
      new AbortController().signal,
    )) {
      if (ev.kind === "segment") return { ok: true, sample: ev.text };
    }
    return { ok: false, message: t("errNoTranslationParsed") };
  } catch (err) {
    return { ok: false, message: redactSecrets(setup.describeError(err, "options").message) };
  }
}
