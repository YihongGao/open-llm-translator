// Per-work name glossary: how a work's character and place names are rendered in one target
// language, so translations use the official names instead of the model's own transliterations
// (measured 2026-12-10: 14-33% of names right without one, 100% with one, Haiku and Sonnet, zh-TW
// and zh-CN). Stored in chrome.storage.local next to the settings; only the background applies it.

import { normalizeText } from "./text";

/** Where an entry came from. Typed by the user beats Wikipedia beats one the model was seen using. */
export type EntryFrom = "user" | "wiki" | "auto";

export interface NameEntry {
  /** The name as written in the original. */
  source: string;
  target: string;
  from: EntryFrom;
  /** "wiki" entries the user changed keep Wikipedia's rendering, so it can be restored. */
  wiki?: string;
  /** "auto" entries: the page title where the model first used it. */
  seen?: string;
}

export interface Work {
  id: string;
  title: string;
  /** A glossary holds one language: official names differ between regions (ヒンメル: 欣梅爾 in Taiwan, 辛美尔 in mainland China). */
  targetLang: string;
  /** Pages it applies to: on one of these origins, with this in the page title ("" for any title). */
  match: { origins: string[]; titleIncludes: string };
  wiki?: { url: string; fetchedAt: number };
  /** At most one entry per source. */
  entries: NameEntry[];
}

export type Name = Pick<NameEntry, "source" | "target">;

export const GLOSSARY_KEY = "glossary";

export async function loadGlossary(): Promise<Work[]> {
  const stored = await chrome.storage.local.get(GLOSSARY_KEY);
  return (stored[GLOSSARY_KEY] as Work[] | undefined) ?? [];
}

export async function saveGlossary(works: readonly Work[]): Promise<void> {
  await chrome.storage.local.set({ [GLOSSARY_KEY]: works });
}

/** The glossary for a page, or undefined. Where several match, the most specific title wins. */
export function workFor(works: readonly Work[], origin: string, title: string, targetLang: string): Work | undefined {
  return works
    .filter((w) => w.targetLang === targetLang && w.match.origins.includes(origin) && title.includes(w.match.titleIncludes))
    .sort((a, b) => b.match.titleIncludes.length - a.match.titleIncludes.length)[0];
}

/** Longest name in the prompt (code points); entries are typed, fetched or learned from pages. */
const MAX_NAME_CHARS = 40;
const ORDER: Record<EntryFrom, number> = { user: 0, wiki: 1, auto: 2 };

const clean = (s: string) => [...normalizeText(s)].slice(0, MAX_NAME_CHARS).join("");

/** A work's names fit for a prompt: single-line, capped, the trusted ones first. Null for no work (see buildUserMessage). */
export function promptNames(work: Work | undefined): Name[] | null {
  if (!work) return null;
  return [...work.entries]
    .sort((a, b) => ORDER[a.from] - ORDER[b.from])
    .map((e) => ({ source: clean(e.source), target: clean(e.target) }))
    .filter((n) => n.source && n.target);
}

/** The names that occur in `text`. */
export function namesIn(names: readonly Name[], text: string): Name[] {
  return names.filter((n) => text.includes(n.source));
}

/** The origin a glossary matches on; "" where the URL has none. */
export function originOf(url: string | undefined): string {
  try {
    return new URL(url ?? "").origin;
  } catch {
    return "";
  }
}

// Edits. Each returns a new work and keeps at most one entry per source.

/** Sets a name as the user typed it. A Wikipedia entry changed this way keeps Wikipedia's rendering; typed back, it is Wikipedia's again. */
export function setName(work: Work, source: string, target: string): Work {
  [source, target] = [source.trim(), target.trim()];
  if (!source || !target) return work;
  const old = work.entries.find((e) => e.source === source);
  const wiki = old?.from === "wiki" ? old.target : old?.wiki;
  const entry: NameEntry = wiki === target ? { source, target, from: "wiki" } : { source, target, from: "user", ...(wiki ? { wiki } : {}) };
  return { ...work, entries: old ? work.entries.map((e) => (e === old ? entry : e)) : [...work.entries, entry] };
}

/** Renames an entry's source, keeping the rest of it; no-op where the new source is taken. */
export function renameSource(work: Work, from: string, to: string): Work {
  to = to.trim();
  if (!to || to === from || work.entries.some((e) => e.source === to)) return work;
  return { ...work, entries: work.entries.map((e) => (e.source === from ? { ...e, source: to } : e)) };
}

export function removeName(work: Work, source: string): Work {
  return { ...work, entries: work.entries.filter((e) => e.source !== source) };
}

/** A learned name the user accepts becomes theirs. */
export function confirmName(work: Work, source: string): Work {
  return { ...work, entries: work.entries.map((e) => (e.source === source && e.from === "auto" ? { source: e.source, target: e.target, from: "user" } : e)) };
}

export function revertName(work: Work, source: string): Work {
  return { ...work, entries: work.entries.map((e) => (e.source === source && e.wiki ? { source: e.source, target: e.wiki, from: "wiki" } : e)) };
}

/**
 * Replaces the confirmed names (typed and Wikipedia's) with `names`, as bulk edit does: names left
 * out are removed, changed ones go through setName. Learned names are not part of bulk edit and stay.
 */
export function replaceConfirmed(work: Work, names: readonly Name[]): Work {
  const keep = new Set(names.map((n) => n.source));
  let next: Work = { ...work, entries: work.entries.filter((e) => e.from === "auto" ? !keep.has(e.source) : keep.has(e.source)) };
  for (const n of names) next = setName(next, n.source, n.target);
  return next;
}

/** Adds names (an import) through setName; existing names are overwritten. */
export function addNames(work: Work, names: readonly Name[]): Work {
  return names.reduce((w, n) => setName(w, n.source, n.target), work);
}

// Text formats. Bulk edit: one "original=translation" per line. CSV: original,translation[,note].

/** Lines of "a=b", "a→b" or "a<TAB>b" (a spreadsheet paste); lines without one are skipped. */
export function parseBulk(text: string): Name[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const m = /^(.+?)\s*(?:=|→|\t)\s*(.+)$/.exec(line.trim());
    return m ? [{ source: m[1]!.trim(), target: m[2]!.trim() }] : [];
  });
}

export function formatBulk(names: readonly Name[]): string {
  return names.map((n) => `${n.source}=${n.target}`).join("\n");
}

/** RFC 4180 rows; a first row reading source/target (or 原文/譯名) is a header and skipped. */
export function parseCsv(text: string): Name[] {
  const rows: string[][] = [];
  let [row, field, quoted] = [[] as string[], "", false];
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field), rows.push(row), ([row, field] = [[], ""]);
    } else field += c;
  }
  if (field || row.length) row.push(field), rows.push(row);
  const header = /^(source|original|原文)$/i.test(rows[0]?.[0]?.replace(/^﻿/, "").trim() ?? "");
  return rows.slice(header ? 1 : 0).flatMap((r) => {
    const [source, target] = [r[0]?.replace(/^﻿/, "").trim() ?? "", r[1]?.trim() ?? ""];
    return source && target ? [{ source, target }] : [];
  });
}

export function toCsv(names: readonly Name[]): string {
  const cell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return ["source,target", ...names.map((n) => `${cell(n.source)},${cell(n.target)}`)].join("\r\n") + "\r\n";
}

/**
 * Takes in names fetched from Wikipedia: they replace the previous lookup's, and learned ones give
 * way. A typed name stays as typed, with Wikipedia's rendering kept beside it for restoring.
 * `added` counts names the work did not have at all.
 */
export function mergeWikipedia(work: Work, names: readonly Name[], url: string, fetchedAt: number): { work: Work; added: number } {
  const kept = work.entries.flatMap((e): NameEntry[] => {
    if (e.from === "wiki") return [];
    if (e.wiki === undefined) return [e];
    const { wiki: _, ...typed } = e;
    return [typed];
  });
  const had = new Set(work.entries.map((e) => e.source));
  const bySource = new Map(kept.map((e) => [e.source, e]));
  let added = 0;
  for (const { source, target } of names) {
    const old = bySource.get(source);
    if (!had.has(source)) added++;
    bySource.set(
      source,
      old?.from === "user" && old.target !== target ? { source, target: old.target, from: "user", wiki: target } : { source, target, from: "wiki" },
    );
  }
  return { work: { ...work, entries: [...bySource.values()], wiki: { url, fetchedAt } }, added };
}

/** "第3話", "第一話", "第１２巻", "1話", "＃１": where a chapter starts. */
const CHAPTER = /第\s*[0-9０-９一二三四五六七八九十百千]+\s*[話话回章巻卷集]|[0-9０-９]+\s*[話话]|[#＃]\s*[0-9０-９]+/;
/** Between the parts of a page title: site name, author, chapter ("|", " - ", " / "). */
const PART = /\s*[|｜–—]\s*|\s+[-/／]\s+/;
/** A bracketed tag: "[1話]", "【第1話】", "【出張掲載】". */
const TAG = /[[【［][^\]】］]*[\]】］]/g;
const LEADING_TAGS = /^(?:[[【［][^\]】］]*[\]】］]\s*)+/;

/**
 * A work's title guessed from a page title, for a new glossary. Sites put the chapter before or
 * after the work, and the site and author after it ("第1話 冒険の終わり / 葬送のフリーレン - 山田鐘人 |
 * サンデーうぇぶり" → "葬送のフリーレン"), so the work is the first part left once chapters and tags
 * are taken out. A title that is all tag ("【推しの子】") stays. The user can edit it.
 */
export function workTitleOf(pageTitle: string): string {
  for (const part of pageTitle.split(PART)) {
    const text = part.replace(TAG, (tag) => (CHAPTER.test(tag) ? " " : tag));
    const cut = text.search(CHAPTER);
    const work = (cut < 0 ? text : text.slice(0, cut)).trim();
    const title = work.replace(LEADING_TAGS, "") || work;
    if (title) return title;
  }
  return pageTitle.trim();
}

/** Most learned names a work keeps waiting for review; later ones are dropped until some are reviewed. */
export const MAX_LEARNED = 200;

/**
 * Adds names a model reported translating as learned ones, to be reviewed, noting the page they
 * were seen on. Names the work already has, and names left as they were, are skipped. Null when
 * nothing is new.
 */
export function learnNames(work: Work, names: readonly Name[], seen: string): Work | null {
  const known = new Set(work.entries.map((e) => e.source));
  let room = MAX_LEARNED - work.entries.filter((e) => e.from === "auto").length;
  const added: NameEntry[] = [];
  for (const n of names) {
    const [source, target] = [clean(n.source), clean(n.target)];
    if (room <= 0 || !source || !target || source === target || known.has(source)) continue;
    known.add(source);
    room--;
    added.push({ source, target, from: "auto", seen: clean(seen) });
  }
  return added.length ? { ...work, entries: [...work.entries, ...added] } : null;
}

let learning: Promise<unknown> = Promise.resolve();

/**
 * Stores learned names in a work (see learnNames). Batches and images finish concurrently, so the
 * read-modify-write runs one at a time; a work deleted meanwhile is left alone.
 */
export function rememberLearned(workId: string, names: readonly Name[], seen: string): Promise<void> {
  if (!names.length) return Promise.resolve();
  const run = learning
    .then(async () => {
      const works = await loadGlossary();
      const work = works.find((w) => w.id === workId);
      const next = work && learnNames(work, names, seen);
      if (next) await saveGlossary(works.map((w) => (w.id === workId ? next : w)));
    })
    .catch(() => {}); // a failed write loses these names, nothing else
  learning = run;
  return run;
}
