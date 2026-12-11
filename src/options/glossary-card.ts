// The options page's name glossary card: one row per work, opened into its names. Learned names
// wait in a review strip above the table, apart from the confirmed ones (the user's choice of
// layout, 2026-12-10). Every edit is written to storage at once; there is no save button.

import {
  GLOSSARY_KEY,
  addNames,
  confirmName,
  formatBulk,
  loadGlossary,
  mergeWikipedia,
  originOf,
  parseBulk,
  parseCsv,
  removeName,
  renameSource,
  replaceConfirmed,
  revertName,
  saveGlossary,
  setName,
  toCsv,
  type EntryFrom,
  type NameEntry,
  type Work,
} from "../shared/glossary";
import { t, type MessageKey } from "../shared/i18n";
import { TARGET_LANGUAGES } from "../shared/settings";
import { fetchWikipediaNames, hasWikipediaNames, wikipediaOrigins } from "./wikipedia";

type Child = Node | string | null | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children) if (c !== null && c !== false) el.append(c);
  return el;
}
function button(label: string, onClick: () => void, cls = "btn small", attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = h("button", { type: "button", class: cls, ...attrs }, label);
  b.addEventListener("click", onClick);
  return b;
}

const FROM_LABEL: Record<EntryFrom, MessageKey> = { user: "glossaryFromUser", wiki: "glossaryFromWiki", auto: "glossaryFromAuto" };

let works: Work[] = [];
/** What is open or being typed, kept across re-renders. */
const ui = {
  open: new Set<string>(),
  review: new Set<string>(),
  bulk: new Map<string, string>(),
  /** Work ids whose title and sites are being edited; "" is a new work. */
  editing: new Set<string>(),
  query: "",
};
let root: HTMLElement | undefined;
let search: HTMLInputElement;
let list: HTMLElement;
const csvInput = h("input", { type: "file", accept: ".csv,text/csv", hidden: "" });
let importInto = "";

export async function mountGlossaryCard(container: HTMLElement, defaultLang: () => string): Promise<void> {
  root = container;
  search = h("input", { type: "search", id: "glossarySearch" });
  search.addEventListener("input", () => {
    ui.query = search.value.trim();
    render();
  });
  list = h("div", { class: "gl-list" });
  const add = button("", () => {
    ui.editing.add("");
    render();
  }, "btn primary", { id: "glossaryAddWork" });
  root.replaceChildren(h("div", { class: "gl-tools" }, search, add), list, csvInput);
  newWorkLang = defaultLang;
  csvInput.addEventListener("change", async () => {
    const file = csvInput.files?.[0];
    csvInput.value = "";
    const work = works.find((w) => w.id === importInto);
    if (!file || !work) return;
    const names = parseCsv(await file.text());
    await commit(addNames(work, names));
    flash(work.id, t("glossaryImported", String(names.length)));
  });
  // Enter in a field acts on it here, never submits the settings form around the card.
  root.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      e.target.dispatchEvent(new Event("change", { bubbles: true }));
      e.target.closest<HTMLElement>("[data-enter]")?.querySelector<HTMLButtonElement>("button[data-default]")?.click();
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && GLOSSARY_KEY in changes) void loadGlossary().then((w) => ((works = w), render()));
  });
  works = await loadGlossary();
  openFromHash();
  relocalizeGlossaryCard();
}

let newWorkLang: () => string = () => "en";

/** Text that is not in the markup; call again when the UI language changes. */
export function relocalizeGlossaryCard(): void {
  if (!root) return; // not mounted yet: mounting localizes it
  search.placeholder = t("glossarySearch");
  root.querySelector("#glossaryAddWork")!.textContent = `＋ ${t("glossaryAddWork")}`;
  render();
}

/** `#glossary=<id>` opens a work; `#glossary-new=<origin>|<title>` starts a new one for a page (the popup's shortcut). */
function openFromHash(): void {
  const hash = decodeURIComponent(location.hash.slice(1));
  const [key, value = ""] = [hash.slice(0, hash.indexOf("=")), hash.slice(hash.indexOf("=") + 1)];
  if (key === "glossary") ui.open.add(value);
  if (key === "glossary-new") {
    const bar = value.indexOf("|");
    const [origin, title] = bar < 0 ? [value, ""] : [value.slice(0, bar), value.slice(bar + 1)];
    draft = { title, origins: origin, titleIncludes: title };
    ui.editing.add("");
  }
  if (key.startsWith("glossary")) requestAnimationFrame(() => root?.scrollIntoView({ block: "start" }));
}

async function commit(next: Work): Promise<void> {
  works = works.map((w) => (w.id === next.id ? next : w));
  await saveGlossary(works);
  render();
}

const notes = new Map<string, string>();
function flash(id: string, message: string): void {
  notes.set(id, message);
  render();
  setTimeout(() => (notes.delete(id), render()), 4000);
}

/** Rebuilds the list, keeping the focused field (by its data-key) and its caret. */
function render(): void {
  const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
  const focusKey = root?.contains(active) ? active?.dataset.key : undefined;
  const caret = focusKey && active instanceof HTMLInputElement ? ([active.selectionStart, active.selectionEnd] as const) : null;
  const q = ui.query.toLowerCase();
  const hits = (e: NameEntry) => !q || e.source.toLowerCase().includes(q) || e.target.toLowerCase().includes(q);
  const shown = works.filter((w) => !q || w.entries.some(hits));
  list.replaceChildren(
    ...(ui.editing.has("") ? [workForm(undefined)] : []),
    ...shown.map((w) => workView(w, hits, !!q)),
    ...(shown.length || ui.editing.has("") ? [] : [h("p", { class: "hint" }, t(q ? "glossaryNoMatch" : "glossaryEmpty"))]),
  );
  if (focusKey) {
    const el = list.querySelector<HTMLInputElement>(`[data-key="${CSS.escape(focusKey)}"]`);
    el?.focus();
    if (el && caret) el.setSelectionRange(caret[0], caret[1]);
  }
}

function langLabel(tag: string): string {
  return TARGET_LANGUAGES.find((l) => l.tag === tag)?.label ?? tag;
}

function workView(work: Work, hits: (e: NameEntry) => boolean, searching: boolean): HTMLElement {
  const learned = work.entries.filter((e) => e.from === "auto");
  const confirmed = work.entries.filter((e) => e.from !== "auto" && hits(e));
  const open = ui.open.has(work.id) || searching;
  const toggle = () => {
    if (ui.open.has(work.id)) ui.open.delete(work.id);
    else ui.open.add(work.id);
    render();
  };
  const head = h(
    "button",
    { type: "button", class: "work-head", "aria-expanded": String(open), "data-key": `${work.id}|head` },
    h("span", { class: "chev", "aria-hidden": "true" }, open ? "▾" : "▸"),
    h("span", { class: "work-title" }, work.title),
    h("span", { class: "pill" }, langLabel(work.targetLang)),
    h("span", { class: "count" }, t("glossaryCount", String(work.entries.length - learned.length))),
    learned.length > 0 && h("span", { class: "newbadge" }, t("glossaryNewBadge", String(learned.length))),
  );
  head.addEventListener("click", toggle);
  const el = h("div", { class: `work${open ? " open" : ""}`, "data-work": work.id }, head);
  if (!open) return el;
  const body = h("div", { class: "work-body" });
  body.append(ui.editing.has(work.id) ? workForm(work) : matchRow(work));
  if (learned.length) body.append(reviewStrip(work, learned));
  body.append(namesTable(work, confirmed), footer(work));
  const note = notes.get(work.id);
  if (note) body.append(h("p", { class: "save-note", role: "status" }, note));
  el.append(body);
  return el;
}

function matchRow(work: Work): HTMLElement {
  return h(
    "div",
    { class: "match" },
    t("glossaryAppliesTo"),
    ...work.match.origins.map((o) => h("span", { class: "chip" }, o.replace(/^https?:\/\//, ""))),
    h("span", { class: "chip" }, work.match.titleIncludes ? t("glossaryTitleRule", work.match.titleIncludes) : t("glossaryAnyTitle")),
    button(t("glossaryEditWork"), () => (ui.editing.add(work.id), render()), "btn small ghost"),
  );
}

let draft = { title: "", origins: "", titleIncludes: "" };

/** Title, sites and title rule of a work; `undefined` adds a new one. */
function workForm(work: Work | undefined): HTMLElement {
  const id = work?.id ?? "";
  const start = work ? { title: work.title, origins: work.match.origins.join("\n"), titleIncludes: work.match.titleIncludes } : draft;
  const title = h("input", { "data-key": `${id}|form-title`, value: start.title });
  const origins = h("textarea", { "data-key": `${id}|form-origins`, rows: "2" });
  origins.value = start.origins;
  const includes = h("input", { "data-key": `${id}|form-includes`, value: start.titleIncludes });
  const lang = h("select", { "data-key": `${id}|form-lang` });
  for (const l of TARGET_LANGUAGES) lang.add(new Option(l.label, l.tag));
  lang.value = work?.targetLang ?? newWorkLang();
  if (!work) for (const [el, k] of [[title, "title"], [origins, "origins"], [includes, "titleIncludes"]] as const) el.addEventListener("input", () => (draft[k] = el.value));
  const error = h("p", { class: "key-warn", role: "alert", hidden: "" });
  const close = () => {
    ui.editing.delete(id);
    if (!work) draft = { title: "", origins: "", titleIncludes: "" };
    render();
  };
  const save = async () => {
    const sites = origins.value.split(/\s+/).filter(Boolean).map((s) => originOf(/^https?:\/\//.test(s) ? s : `https://${s}`)).filter(Boolean);
    if (!title.value.trim() || !sites.length) {
      error.textContent = t("glossaryNeedSite");
      error.hidden = false;
      return;
    }
    const fields = { title: title.value.trim(), targetLang: lang.value, match: { origins: [...new Set(sites)], titleIncludes: includes.value.trim() } };
    if (work) await commit({ ...work, ...fields });
    else {
      const created: Work = { id: crypto.randomUUID(), entries: [], ...fields };
      works = [created, ...works];
      await saveGlossary(works);
      ui.open.add(created.id);
    }
    close();
  };
  const remove = async () => {
    if (!work || !confirm(t("glossaryConfirmDeleteWork", work.title))) return;
    works = works.filter((w) => w.id !== work.id);
    await saveGlossary(works);
    close();
  };
  const field = (label: MessageKey, control: HTMLElement, hint?: MessageKey) =>
    h("label", { class: "gl-field" }, h("span", {}, t(label)), control, hint ? h("span", { class: "hint" }, t(hint)) : null);
  return h(
    "div",
    { class: "gl-form", "data-enter": "" },
    field("glossaryWorkTitle", title),
    field("glossarySites", origins, "glossarySitesHint"),
    field("glossaryTitleIncludes", includes, "glossaryTitleIncludesHint"),
    field("glossaryLang", lang),
    error,
    h(
      "div",
      { class: "gl-actions" },
      work ? button(t("glossaryDeleteWork"), () => void remove(), "btn small danger") : null,
      h("span", { class: "spacer" }),
      button(t("glossaryCancel"), close, "btn small ghost"),
      button(t("glossarySave"), () => void save(), "btn small primary", { "data-default": "" }),
    ),
  );
}

function reviewStrip(work: Work, learned: NameEntry[]): HTMLElement {
  const open = ui.review.has(work.id);
  const strip = h(
    "div",
    { class: "review" },
    h(
      "div",
      { class: "review-head" },
      h("span", { class: "dot", "aria-hidden": "true" }),
      h("span", { class: "review-text" }, t("glossaryReviewText", String(learned.length))),
      button(t(open ? "glossaryReviewHide" : "glossaryReview"), () => {
        if (open) ui.review.delete(work.id);
        else ui.review.add(work.id);
        render();
      }, "btn small", { "aria-expanded": String(open) }),
    ),
  );
  if (!open) return strip;
  const rows = learned.map((e) =>
    h(
      "tr",
      {},
      h("td", { class: "cell" }, e.source),
      h("td", { class: "cell" }, cellInput(work, e, "target")),
      h("td", { class: "seen" }, e.seen ? t("glossarySeen", e.seen) : ""),
      h(
        "td",
        { class: "acts" },
        button(t("glossaryConfirm"), () => void commit(confirmName(work, e.source))),
        button(t("glossaryDelete"), () => void commit(removeName(work, e.source)), "btn small ghost", { "aria-label": t("glossaryDeleteName", e.source) }),
      ),
    ),
  );
  strip.append(
    h(
      "div",
      { class: "review-body" },
      h("table", { class: "gl" }, h("tbody", {}, ...rows)),
      h(
        "div",
        { class: "gl-actions" },
        h("span", { class: "spacer" }),
        button(t("glossaryDeleteAll"), () => void commit({ ...work, entries: work.entries.filter((e) => e.from !== "auto") }), "btn small ghost"),
        button(t("glossaryConfirmAll"), () => void commit(learned.reduce((w, e) => confirmName(w, e.source), work)), "btn small primary"),
      ),
    ),
  );
  return strip;
}

/** An entry's source or target as an input that saves on change. */
function cellInput(work: Work, e: NameEntry, field: "source" | "target"): HTMLInputElement {
  const input = h("input", { class: "cell-input", value: e[field], "data-key": `${work.id}|${e.source}|${field}`, "aria-label": t(field === "source" ? "glossaryColSource" : "glossaryColTarget") });
  input.addEventListener("change", () => {
    const value = input.value.trim();
    if (!value) return void (input.value = e[field]);
    const current = works.find((w) => w.id === work.id)!;
    void commit(field === "source" ? renameSource(current, e.source, value) : setName(current, e.source, value));
  });
  return input;
}

function namesTable(work: Work, entries: NameEntry[]): HTMLElement {
  const src = h("input", { "data-key": `${work.id}|new-source`, placeholder: t("glossaryColSource"), "aria-label": t("glossaryColSource") });
  const tgt = h("input", { "data-key": `${work.id}|new-target`, placeholder: t("glossaryColTarget"), "aria-label": t("glossaryColTarget") });
  const add = async () => {
    if (!src.value.trim() || !tgt.value.trim()) return;
    await commit(setName(work, src.value, tgt.value));
    list.querySelector<HTMLInputElement>(`[data-key="${CSS.escape(`${work.id}|new-source`)}"]`)?.focus();
  };
  return h(
    "table",
    { class: "gl" },
    h("thead", {}, h("tr", {}, h("th", {}, t("glossaryColSource")), h("th", {}, t("glossaryColTarget")), h("th", {}, t("glossaryColFrom")), h("th", {}))),
    h(
      "tbody",
      {},
      ...entries.map((e) =>
        h(
          "tr",
          {},
          h("td", { class: "cell" }, cellInput(work, e, "source")),
          h("td", { class: "cell" }, cellInput(work, e, "target"), e.wiki ? h("span", { class: "was" }, t("glossaryWikiWas", e.wiki)) : null),
          h("td", {}, h("span", { class: `src ${e.from}` }, t(FROM_LABEL[e.from]))),
          h(
            "td",
            { class: "acts" },
            e.wiki ? button(t("glossaryRevert"), () => void commit(revertName(work, e.source)), "btn small ghost") : null,
            button(t("glossaryDelete"), () => void commit(removeName(work, e.source)), "btn small ghost", { "aria-label": t("glossaryDeleteName", e.source) }),
          ),
        ),
      ),
      h("tr", { class: "add-row", "data-enter": "" }, h("td", {}, src), h("td", {}, tgt), h("td", { colspan: "2", class: "acts" }, button(t("glossaryAddEntry"), () => void add(), "btn small primary", { "data-default": "" }))),
    ),
  );
}

const fetching = new Set<string>();

/** Where the Wikipedia names came from, and the button that reads them (Chinese and English targets). */
function wikipediaControls(work: Work): Child[] {
  if (!hasWikipediaNames(work.targetLang)) return [];
  const update = async () => {
    // Asked on the click, so the user grants Wikipedia only if they use it.
    if (!(await chrome.permissions.request({ origins: wikipediaOrigins(work.targetLang) }))) return flash(work.id, t("glossaryWikiDenied"));
    fetching.add(work.id);
    render();
    try {
      const found = await fetchWikipediaNames(work.title, work.targetLang);
      if (!found?.names.length) return flash(work.id, t("glossaryWikiNone"));
      const current = works.find((w) => w.id === work.id)!;
      const { work: next, added } = mergeWikipedia(current, found.names, found.url, Date.now());
      await commit(next);
      flash(work.id, t("glossaryWikiDone", String(found.names.length), String(added)));
    } catch (err) {
      flash(work.id, t("glossaryWikiFailed", err instanceof Error ? err.message : String(err)));
    } finally {
      fetching.delete(work.id);
      render();
    }
  };
  const busy = fetching.has(work.id);
  return [
    work.wiki
      ? h(
          "span",
          { class: "wiki-src" },
          t("glossaryWikiSource", new Date(work.wiki.fetchedAt).toLocaleDateString(document.documentElement.lang)),
          " ",
          h("a", { href: work.wiki.url, target: "_blank", rel: "noopener noreferrer" }, decodeURIComponent(work.wiki.url.replace(/^https:\/\/[^/]+\/[^/]+\//, ""))),
        )
      : null,
    button(t(busy ? "glossaryWikiBusy" : "glossaryWikiUpdate"), () => void update(), "btn small", busy ? { disabled: "" } : {}),
  ];
}

function footer(work: Work): HTMLElement {
  const confirmed = work.entries.filter((e) => e.from !== "auto");
  const bulkOpen = ui.bulk.has(work.id);
  const row = h(
    "div",
    { class: "gl-foot" },
    ...wikipediaControls(work),
    h("span", { class: "spacer" }),
    button(t("glossaryBulk"), () => {
      if (bulkOpen) ui.bulk.delete(work.id);
      else ui.bulk.set(work.id, formatBulk(confirmed));
      render();
    }, `btn small${bulkOpen ? " primary" : ""}`, { "aria-expanded": String(bulkOpen) }),
    button(t("glossaryImportCsv"), () => {
      importInto = work.id;
      csvInput.click();
    }),
    button(t("glossaryExportCsv"), () => {
      const a = h("a", { href: URL.createObjectURL(new Blob([`﻿${toCsv(confirmed)}`], { type: "text/csv" })), download: `${work.title}-${work.targetLang}.csv` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }),
  );
  if (!bulkOpen) return row;
  const text = h("textarea", { class: "bulk-text", rows: "8", "data-key": `${work.id}|bulk`, "aria-label": t("glossaryBulk") });
  text.value = ui.bulk.get(work.id)!;
  text.addEventListener("input", () => ui.bulk.set(work.id, text.value));
  const close = () => (ui.bulk.delete(work.id), render());
  return h(
    "div",
    {},
    row,
    h(
      "div",
      { class: "bulk" },
      h("p", { class: "hint" }, t("glossaryBulkHint")),
      text,
      h(
        "div",
        { class: "gl-actions" },
        h("span", { class: "spacer" }),
        button(t("glossaryCancel"), close, "btn small ghost"),
        button(t("glossaryApply"), () => {
          ui.bulk.delete(work.id);
          void commit(replaceConfirmed(work, parseBulk(text.value)));
        }, "btn small primary"),
      ),
    ),
  );
}
