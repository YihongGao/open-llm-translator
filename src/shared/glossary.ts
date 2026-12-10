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

/** A work's names fit for a prompt: single-line, capped, the trusted ones first. */
export function promptNames(work: Work | undefined): Name[] {
  const clean = (s: string) => [...normalizeText(s)].slice(0, MAX_NAME_CHARS).join("");
  return [...(work?.entries ?? [])]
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
