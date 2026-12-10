// Toolbar popup: quick settings + translate/restore for the current tab.

import { currentLocale, localizePage, setUiLanguage, t } from "../shared/i18n";
import {
  TARGET_LANGUAGES,
  apiKeyFor,
  fillModelSelect,
  loadSettings,
  providerLabel,
  providerOf,
  saveSettings,
} from "../shared/settings";
import { loadGlossary, originOf, workFor, workTitleOf } from "../shared/glossary";
import type { TranslateScreenImagesMessage } from "../shared/messages";
import { siteUrl } from "../shared/site";
import { getTabState, isRestrictedUrl, setTabLanguage, toggleTab } from "../shared/tab-control";
import { isYouTubeWatchUrl } from "../shared/youtube-bridge";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const warn = $<HTMLDivElement>("warn");
const targetLang = $<HTMLSelectElement>("targetLang");
const model = $<HTMLSelectElement>("model");
const toggleBtn = $<HTMLButtonElement>("toggle");
const subsBtn = $<HTMLButtonElement>("subs");
const imagesBtn = $<HTMLButtonElement>("images");
const note = $<HTMLParagraphElement>("note");
/** The text part of a button; its icon stays. */
const labelOf = (button: HTMLButtonElement) => button.querySelector<HTMLSpanElement>(".label")!;
const warnText = $<HTMLSpanElement>("warnText");

const website = $<HTMLAnchorElement>("website");
const localize = () => {
  localizePage();
  website.href = siteUrl(currentLocale());
};

localize();
for (const l of TARGET_LANGUAGES) targetLang.add(new Option(l.label, l.tag));
fillModelSelect(model);
$<HTMLSpanElement>("version").textContent = `v${chrome.runtime.getManifest().version}`;

const openSettings = () => {
  void chrome.runtime.openOptionsPage();
  window.close();
};
$("settings").addEventListener("click", openSettings);
$("warnSettings").addEventListener("click", openSettings);
$("shortcuts").addEventListener("click", () => {
  void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  window.close();
});

/** Shortcuts as the user actually configured them (e.g. "⌥A"), "" if unset. */
async function shortcutLabels(): Promise<{ page: string; subtitles: string; images: string }> {
  const commands = await chrome.commands.getAll();
  const of = (name: string) => commands.find((c) => c.name === name)?.shortcut ?? "";
  return { page: of("toggle-translation"), subtitles: of("toggle-subtitles"), images: of("translate-images") };
}

const withShortcut = (label: string, shortcut: string) => (shortcut ? t("popupWithShortcut", label, shortcut) : label);

async function init(): Promise<void> {
  const [settings, [tab], shortcuts] = await Promise.all([
    loadSettings(),
    chrome.tabs.query({ active: true, currentWindow: true }),
    shortcutLabels(),
  ]);
  const shortcut = shortcuts.page;
  // The first paint above used the browser's language; apply the user's choice (a no-op for "auto").
  if (settings.uiLanguage !== "auto") {
    setUiLanguage(settings.uiLanguage);
    localize();
    fillModelSelect(model);
  }
  targetLang.value = settings.targetLang;
  model.value = settings.model;
  const updateWarn = () => {
    const missing = !apiKeyFor(settings, model.value);
    warn.classList.toggle("show", missing);
    if (missing) warnText.textContent = t("popupWarnNoKeyFor", providerLabel(providerOf(model.value)));
  };
  updateWarn();

  const tabId = tab?.id;
  const setButton = (active: boolean) => {
    labelOf(toggleBtn).textContent = withShortcut(t(active ? "popupShowOriginal" : "popupTranslatePage"), shortcut);
  };

  labelOf(imagesBtn).textContent = withShortcut(t("popupTranslateImages"), shortcuts.images);
  if (tabId === undefined || isRestrictedUrl(tab?.url)) {
    toggleBtn.disabled = true;
    imagesBtn.disabled = true;
    labelOf(toggleBtn).textContent = t("popupCannotTranslate");
    note.textContent = t("popupNoteRestrictedPages");
  } else {
    const state = await getTabState(tabId);
    setButton(state?.active ?? false);
    imagesBtn.setAttribute("aria-checked", String(state?.images === true));
    toggleBtn.addEventListener("click", async () => {
      toggleBtn.disabled = true;
      const res = await toggleTab(tabId);
      if (res.ok) {
        window.close();
        return;
      }
      labelOf(toggleBtn).textContent = t("popupCannotTranslate");
      note.textContent = t("popupNoteNotAllowed");
    });

    // Continuous image translation on or off: for viewers that block the right-click menu. The popup closes after the request so only the page is left to capture.
    imagesBtn.addEventListener("click", async () => {
      imagesBtn.disabled = true;
      const msg: TranslateScreenImagesMessage = { type: "llmt-translate-screen-images", tabId };
      await chrome.runtime.sendMessage(msg);
      window.close();
    });

    void showWork(tab!, () => targetLang.value);
    targetLang.addEventListener("change", () => void showWork(tab!, () => targetLang.value));

    // Bilingual subtitles: on YouTube video pages, or wherever they are already on.
    const subsOn = state?.subtitles === true;
    if (isYouTubeWatchUrl(tab?.url) || subsOn) {
      labelOf(subsBtn).textContent = withShortcut(t("popupSubtitles"), shortcuts.subtitles);
      subsBtn.setAttribute("aria-checked", String(subsOn));
      subsBtn.classList.add("show");
      subsBtn.addEventListener("click", async () => {
        subsBtn.disabled = true;
        const res = await toggleTab(tabId, "subtitles");
        if (res.ok) {
          window.close();
          return;
        }
        note.textContent = t("popupNoteNotAllowed");
      });
    }
  }
  if (!shortcut) note.textContent ||= t("popupNoteNoShortcut");

  targetLang.addEventListener("change", async () => {
    await saveSettings({ targetLang: targetLang.value });
    if (tabId !== undefined) await setTabLanguage(tabId, targetLang.value);
  });
  model.addEventListener("change", () => {
    void saveSettings({ model: model.value });
    updateWarn();
    note.textContent = t("popupNoteNewModel");
  });
}

/** The page's work in the name glossary, or a link to start one; either opens it on the options page. */
async function showWork(tab: chrome.tabs.Tab, lang: () => string): Promise<void> {
  const origin = originOf(tab.url);
  const row = $<HTMLParagraphElement>("work");
  if (!origin) return;
  const work = workFor(await loadGlossary(), origin, tab.title ?? "", lang());
  const link = $<HTMLButtonElement>("workLink");
  const badge = $<HTMLSpanElement>("workNew");
  const learned = work?.entries.filter((e) => e.from === "auto").length ?? 0;
  link.textContent = work
    ? t("popupGlossaryFor", work.title, String(work.entries.length - learned))
    : t("popupGlossaryCreate");
  badge.textContent = t("glossaryNewBadge", String(learned));
  badge.hidden = learned === 0;
  link.onclick = () => {
    const hash = work ? `glossary=${work.id}` : `glossary-new=${origin}|${workTitleOf(tab.title ?? "")}`;
    void chrome.tabs.create({ url: chrome.runtime.getURL(`options.html#${encodeURIComponent(hash)}`) });
    window.close();
  };
  row.hidden = false;
}

void init();
