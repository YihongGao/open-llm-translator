import {
  UI_LOCALES,
  UI_LOCALE_LABELS,
  browserLanguage,
  currentLocale,
  localeFor,
  localizePage,
  parseUiLanguage,
  setUiLanguage,
  t,
  type MessageKey,
} from "../shared/i18n";
import type { TestConnectionResult } from "../shared/messages";
import { PRIVACY_URL, keySecurityDocUrl, siteUrl } from "../shared/site";
import { mountGlossaryCard, relocalizeGlossaryCard } from "./glossary-card";
import {
  PROVIDERS,
  clearApiKey,
  TARGET_LANGUAGES,
  IMAGE_MODELS,
  fillModelSelect,
  keyFieldHint,
  loadSettings,
  providerLabel,
  providerOf,
  resolveImageModel,
  saveSettings,
  typedKeyPatch,
  type KeySetting,
  type Settings,
} from "../shared/settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

$<HTMLSpanElement>("version").textContent = `v${chrome.runtime.getManifest().version}`;
const website = $<HTMLAnchorElement>("website");
$<HTMLAnchorElement>("privacy").href = PRIVACY_URL;
$<HTMLAnchorElement>("privacyNote").href = PRIVACY_URL;
const learnMore = $<HTMLAnchorElement>("learnMore");
const localize = () => {
  localizePage();
  website.href = siteUrl(currentLocale());
  learnMore.href = keySecurityDocUrl(currentLocale());
};

localize();

const form = $<HTMLFormElement>("form");
const model = $<HTMLSelectElement>("model");
const targetLang = $<HTMLSelectElement>("targetLang");
const uiLanguage = $<HTMLSelectElement>("uiLanguage");
const imageModel = $<HTMLSelectElement>("imageModel");
const status = $<HTMLSpanElement>("status");
const modelNote = $<HTMLParagraphElement>("modelNote");
const targetLangNote = $<HTMLParagraphElement>("targetLangNote");
const imageModelNote = $<HTMLParagraphElement>("imageModelNote");
const testBtn = $<HTMLButtonElement>("test");
/**
 * One write-only password field per provider, id = its settings key. A saved
 * key is never put back into the page; the placeholder shows its last four
 * characters instead, so the key cannot be copied out of the options page.
 */
const keyInputs = PROVIDERS.map((p) => {
  const input = $<HTMLInputElement>(p.keySetting);
  const label = document.querySelector<HTMLLabelElement>(`label[for="${input.id}"]`)!;
  const clearBtn = document.querySelector<HTMLButtonElement>(`.clear-key[data-for="${p.keySetting}"]`)!;
  const warning = $<HTMLParagraphElement>(`${p.keySetting}Warn`);
  const getKey = document.querySelector<HTMLAnchorElement>(`.get-key[data-for="${p.keySetting}"]`)!;
  return { provider: p, input, label, example: input.placeholder, clearBtn, warning, getKey };
});

for (const l of TARGET_LANGUAGES) targetLang.add(new Option(l.label, l.tag));

const shortcutList = $<HTMLUListElement>("shortcutList");

/**
 * Lists every command in the manifest with the key Chrome has bound to it now; the user changes
 * them on chrome://extensions/shortcuts. Each label is the message its manifest description names
 * ("__MSG_cmdTogglePage__"), read through t() so it follows the UI language setting. The packaged
 * manifest.json is read as written: getManifest() gives the descriptions already localized to the
 * browser's language, and the commands in another order.
 */
async function renderShortcuts(): Promise<void> {
  const commands = await chrome.commands.getAll();
  const manifest: chrome.runtime.Manifest = await (await fetch(chrome.runtime.getURL("manifest.json"))).json();
  const declared = Object.entries(manifest.commands ?? {});
  shortcutList.replaceChildren(
    ...declared.map(([name, { description = "" }]) => {
      const label = description.replace(/^__MSG_(\w+)__$/, "$1") as MessageKey;
      const key = commands.find((c) => c.name === name)?.shortcut;
      const kbd = document.createElement("kbd");
      kbd.textContent = key || t("optionsShortcutNotSet");
      kbd.classList.toggle("unset", !key);
      const item = document.createElement("li");
      const text = document.createElement("span");
      text.textContent = t(label);
      item.append(text, kbd);
      return item;
    }),
  );
}

$<HTMLButtonElement>("changeShortcuts").addEventListener("click", () => {
  void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void renderShortcuts();
});

/** Last settings read from or written to storage; what the key placeholders mirror. */
let stored: Settings | undefined;

/** Text that is not in the markup, rebuilt whenever the UI language changes. Selections stay. */
function fillGeneratedText(): void {
  const selectedModel = model.value;
  fillModelSelect(model);
  model.value = selectedModel;
  const selectedImageModel = imageModel.value;
  fillModelSelect(imageModel, IMAGE_MODELS);
  imageModel.value = selectedImageModel;
  const chosen = uiLanguage.value || "auto";
  uiLanguage.replaceChildren(
    new Option(t("optionsUiLangAuto", UI_LOCALE_LABELS[localeFor(browserLanguage())]), "auto"),
    ...UI_LOCALES.map((l) => new Option(UI_LOCALE_LABELS[l], l)),
  );
  uiLanguage.value = chosen;
  for (const { label, clearBtn, getKey } of keyInputs) {
    // The label reads "Anthropic API key", the same in every UI language.
    clearBtn.setAttribute("aria-label", t("optionsClearAria", label.textContent ?? ""));
    getKey.setAttribute("aria-label", `${t("optionsGetKey")} (${label.textContent ?? ""})`);
    label.dataset.activeLabel = t("optionsActiveKeyLabel");
  }
  if (stored) showStoredKeys(stored);
  showKeyWarning();
  void renderShortcuts();
}

/** Re-renders the page in the current UI language, in place: typed key fields and selections are untouched. */
function relocalize(): void {
  localize();
  fillGeneratedText();
  relocalizeGlossaryCard();
}

fillGeneratedText();

function show(message: string, kind: "ok" | "err" | "warn" | "" = ""): void {
  status.textContent = message;
  status.className = kind;
}

/** Marks the key field the selected model uses. */
function markActiveKey(): void {
  const active = providerOf(model.value).id;
  for (const { provider, input } of keyInputs)
    document.querySelector(`label[for="${input.id}"]`)?.classList.toggle("active", provider.id === active);
}

/** The provider of the selected model when no key is stored for it and none is typed. */
function missingKeyProvider() {
  const active = providerOf(model.value);
  const entry = keyInputs.find((k) => k.provider.id === active.id)!;
  return stored && !stored[active.keySetting] && !entry.input.value.trim() ? active : undefined;
}

/** Warns under the key row of the selected model's provider while that provider has no key. */
function showKeyWarning(): void {
  const missing = missingKeyProvider();
  for (const { provider, input, warning } of keyInputs) {
    const on = provider.id === missing?.id;
    warning.hidden = !on;
    warning.textContent = on ? t("popupWarnNoKeyFor", providerLabel(provider)) : "";
    if (on) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", warning.id);
    } else {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    }
  }
}

/** Placeholders and clear buttons mirror what is stored, not what is typed. */
function showStoredKeys(stored: Settings): void {
  for (const { provider, input, example, clearBtn } of keyInputs) {
    input.placeholder = keyFieldHint(stored[provider.keySetting], example);
    clearBtn.disabled = !stored[provider.keySetting];
  }
  showKeyWarning();
}

/** The key typed for the selected model's provider, trimmed; empty when the field is empty. */
function typedKeyForModel(): string {
  const active = providerOf(model.value);
  return keyInputs.find((k) => k.provider.id === active.id)!.input.value.trim();
}

function showNote(note: HTMLElement, message: string): void {
  for (const n of [targetLangNote, modelNote, imageModelNote]) n.textContent = "";
  note.textContent = message;
  note.className = "save-note ok";
}

async function save(): Promise<void> {
  const typed = Object.fromEntries(keyInputs.map(({ provider, input }) => [provider.keySetting, input.value])) as Record<KeySetting, string>;
  await saveSettings(typedKeyPatch(typed));
  for (const { input } of keyInputs) input.value = "";
  stored = await loadSettings();
  showStoredKeys(stored);
}

/** Shows settings read from storage in the selects and the stored-key placeholders; typed key fields stay as typed. */
function applyStored(s: Settings): void {
  stored = s;
  if (uiLanguage.value !== s.uiLanguage) {
    uiLanguage.value = s.uiLanguage;
    // The first paint used the browser's language; apply the user's choice (a no-op for "auto").
    setUiLanguage(s.uiLanguage);
    relocalize();
  }
  model.value = s.model;
  targetLang.value = s.targetLang;
  imageModel.value = resolveImageModel(s.imageModel);
  markActiveKey();
  showStoredKeys(s);
}

void loadSettings()
  .then(applyStored)
  .then(() => mountGlossaryCard($("glossary"), () => targetLang.value));

// A change made elsewhere (the toolbar menu, another options tab) shows up here without a reload.
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === "local") void loadSettings().then(applyStored);
});

// These selects apply and save at once, like the toolbar menu's. Only the changed setting is written.
uiLanguage.addEventListener("change", () => {
  const value = parseUiLanguage(uiLanguage.value);
  setUiLanguage(value);
  relocalize();
  show("");
  void saveSettings({ uiLanguage: value });
});

model.addEventListener("change", () => {
  markActiveKey();
  showKeyWarning();
  void saveSettings({ model: model.value }).then(() => showNote(modelNote, t("optionsSaved")));
});

targetLang.addEventListener("change", () => {
  void saveSettings({ targetLang: targetLang.value }).then(() => showNote(targetLangNote, t("optionsTargetLangSaved")));
});

imageModel.addEventListener("change", () => {
  void saveSettings({ imageModel: imageModel.value }).then(() => showNote(imageModelNote, t("optionsSaved")));
});

for (const { input } of keyInputs) input.addEventListener("input", showKeyWarning);

for (const type of ["input", "change"])
  form.addEventListener(type, (e) => {
    if (e.target !== uiLanguage) show("");
  });

form.addEventListener("submit", (e) => {
  e.preventDefault();
  void save().then(() => {
    const missing = missingKeyProvider();
    if (missing) show(t("popupWarnNoKeyFor", providerLabel(missing)), "warn");
    else show(t("optionsSaved"), "ok");
  });
});

for (const { provider, input, example, clearBtn } of keyInputs) {
  clearBtn.addEventListener("click", () => {
    if (!confirm(t("optionsConfirmDeleteKey", providerLabel(provider)))) return;
    void clearApiKey(provider).then(() => {
      if (stored) stored = { ...stored, [provider.keySetting]: "" };
      input.value = "";
      input.placeholder = example;
      clearBtn.disabled = true;
      showKeyWarning();
      show(t("optionsKeyDeleted", providerLabel(provider)), "ok");
    });
  });
}

testBtn.addEventListener("click", async () => {
  testBtn.disabled = true;
  show(t("optionsTesting"));
  try {
    const key = typedKeyForModel();
    const res = (await chrome.runtime.sendMessage({ type: "llmt-test-connection", ...(key && { key }) })) as TestConnectionResult;
    if (res.ok) show(t(key ? "optionsTestOkUnsaved" : "optionsTestOk", res.sample), "ok");
    else show(t("optionsTestFail", res.message), "err");
  } catch (err) {
    show(t("optionsTestFail", err instanceof Error ? err.message : String(err)), "err");
  } finally {
    testBtn.disabled = false;
  }
});
