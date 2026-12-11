// Official names from Chinese or English Wikipedia, found through the work's Japanese article.
// Chinese articles on a manga introduce each character as "譯名（原名，Romaji…", and the variant
// parameter gives the Taiwan or mainland rendering (葬送的芙莉蓮, 2026-12-10: ヒンメル 欣梅爾 /
// 辛美尔). On 9 works checked that day this gave 0 to 321 names a work. English ones write
// "Name (原名, Romaji)" with the original marked lang="ja" (2026-12-11: 42 to 229 names on 6
// works). Either way the character list often lives in its own article.

import type { Name } from "../shared/glossary";

/** Where a target language's names are read: a Wikipedia, and how its articles give them. */
interface NameSource {
  /** The Wikipedia's language code: its host's subdomain and the langlinks language. */
  wiki: "zh" | "en";
  /** zh.wikipedia.org's script variant, which picks the Taiwan or mainland rendering. */
  variant?: string;
  /** The titles a work's character list article may have. */
  lists: (article: string) => string[];
  names: (html: string) => Name[];
}

const SOURCES: Record<string, NameSource> = {
  "zh-TW": { wiki: "zh", variant: "zh-tw", lists: (a) => ["角色列表", "登場人物列表", "人物列表"].map((s) => a + s), names: (html) => namesFromArticle(html) },
  "zh-CN": { wiki: "zh", variant: "zh-cn", lists: (a) => ["角色列表", "登場人物列表", "人物列表"].map((s) => a + s), names: (html) => namesFromArticle(html) },
  // "Monster (manga)" keeps its list at "List of Monster characters".
  en: { wiki: "en", lists: (a) => [`List of ${a.replace(/ \([^)]*\)$/, "")} characters`], names: (html) => namesFromEnglishArticle(html) },
};

export const hasWikipediaNames = (targetLang: string) => targetLang in SOURCES;

/** The hosts a lookup for targetLang reads, which the user grants on the click that asks for it. */
export const wikipediaOrigins = (targetLang: string) => ["https://ja.wikipedia.org/*", `https://${SOURCES[targetLang]?.wiki ?? "zh"}.wikipedia.org/*`];

/**
 * An original name, written as articles give it after the rendering:
 * - with katakana, the part a model transliterates its own way, kanji around it or not
 *   (ヒンメル, 愛月イムリ; 讓驅魔師免於墮落, 2026-12-11);
 * - kanji with its katakana reading next to it, the reading marking it as a name, and a title
 *   after it ("梨花妃（梨花（リファ）妃"; 藥師少女的獨語, 2026-12-11). Both the kanji and the
 *   reading become names, since a page may write either.
 * Plain kanji is left out: without a reading, "譯名（原文" there is as often a term as a name.
 */
const WITH_KANA = "(?=[一-鿿々]*[ァ-ヿ])[一-鿿々ァ-ヿ・＝=]{2,30}";
const WITH_READING = "([一-鿿々]{1,10})[（(]([ァ-ヿ・＝=]{2,30})[）)]([一-鿿]{0,2})";
const PAIR = new RegExp(String.raw`(?:^|\n)\s*([^\s（(，。、：:\n]{1,20})\s*[（(](?:(${WITH_KANA})|${WITH_READING})[，、,）)／/\s]`, "g");
/** A Chinese rendering: CJK only (with the name-part dots), no kana, Latin or digits. */
const RENDERING = /^[一-鿿・·]{1,20}$/;

/** "譯名（原名" pairs from a Chinese article's parsed HTML, first one per original. */
export function namesFromArticle(html: string): Name[] {
  // Parsed, not regex-stripped. Block ends become line breaks; inline elements (links, bold) only
  // give their text, so "菲伦（フェルン，Fern" stays on one line. Nothing parsed is put on the page.
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const el of doc.body.querySelectorAll("p, li, dd, dt, h1, h2, h3, h4, h5, h6, td, th, div, br")) el.after("\n");
  const text = doc.body.textContent ?? "";
  const seen = new Map<string, string>();
  const add = (source: string, target: string) => void (seen.has(source) || seen.set(source, target));
  for (const [, rendering, withKana, kanji, reading, title = ""] of text.matchAll(PAIR)) {
    if (withKana) {
      if (RENDERING.test(rendering!.trim())) add(withKana, rendering!.trim());
      continue;
    }
    const target = rendering!.trim().slice(0, rendering!.trim().length - title.length);
    // A kanji name renders character for character; a longer "rendering" is a sentence that opens
    // like one ("本名虞淵（虞淵（グエン））").
    if (!RENDERING.test(target) || Math.abs(target.length - kanji!.length) > 1) continue;
    // A short reading ("シン") is also part of other words ("シンプル"), where it would be taken for the name.
    if (reading!.length >= 3) add(reading!, target);
    if (kanji !== target) add(kanji!, target);
  }
  return [...seen].map(([source, target]) => ({ source, target }));
}

const MACRON: Record<string, string> = { ā: "a", ī: "i", ū: "u", ē: "e", ō: "o", â: "a", î: "i", û: "u", ê: "e", ô: "o" };
/** A romanized name part, compared without case, macrons or punctuation: "Yūji" is "Yuji". */
const romanKey = (s: string) => s.toLowerCase().replace(/[āīūēōâîûêô]/g, (c) => MACRON[c]!).replace(/[^a-z]/g, "");
/** An English name: capitalised, at most five words, letters and name punctuation only. */
const ENGLISH = /^\p{Lu}[\p{L}'’.-]*(?: [\p{L}'’.-]+){0,4}$/u;
/** A Japanese original: kanji and kana, the parts of a name split by a space, ・ or ＝. */
const ORIGINAL = /^[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー々・＝= 　]{1,30}$/u;
const PART_SPLIT = /[ 　・=＝]/;

/**
 * "Name (原名, Romaji)" pairs from an English article's parsed HTML, first one per original. The
 * original is the {{nihongo}} template's lang="ja" text, and the name is what the entry opens
 * with before it, or what follows the original before it for an alias: a list item, a definition
 * term, a table cell or a paragraph. One the template follows mid-sentence is left out, since
 * the text before it is no name.
 *
 * A full name also gives its parts, as a page often writes one alone: 虎杖 悠仁 (Itadori Yūji) is
 * "Yuji Itadori", matched part to part by the romanization; ロイド・フォージャー is "Loid
 * Forger", part for part in order. A part too short to tell from other words is left out.
 */
export function namesFromEnglishArticle(html: string): Name[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const seen = new Map<string, string>();
  const add = (source: string, target: string) => void (seen.has(source) || seen.set(source, target));
  for (const ja of doc.querySelectorAll('span[lang="ja"]')) {
    // <span> (<span title="Japanese-language text"><span lang="ja">…</span></span>, <i lang="ja-Latn">…</i>)</span>
    const paren = ja.closest('span[title="Japanese-language text"]')?.parentElement;
    if (!paren || !/^\s*\(/.test(paren.textContent ?? "")) continue;
    const entry = paren.closest("dt, dd, li, p, td, th, h2, h3, h4, h5, h6");
    if (!entry) continue;
    // The text from the entry's start, or from the original before it ("Loid Forger (…) / Twilight (黄昏…").
    let before = "";
    const walk = doc.createTreeWalker(entry, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n && !paren.contains(n); n = walk.nextNode()) {
      if (n.parentElement?.closest('span[title="Japanese-language text"], i[lang="ja-Latn"]')) before = "";
      else if (!n.parentElement?.closest("sup")) before += n.textContent;
    }
    const english = before.replace(/\s+/g, " ").replace(/^[\s,;/)]+|\s+$/g, "").replace(/^["“]|["”]$/g, "").replace(/^The /, "");
    const original = (ja.textContent ?? "").trim();
    if (!ENGLISH.test(english) || !ORIGINAL.test(original)) continue;
    add(original.replace(/[ 　]/g, ""), english);
    const parts = original.split(PART_SPLIT).filter(Boolean);
    const words = english.split(" ");
    if (parts.length < 2 || parts.length !== words.length) continue;
    const romaji = (paren.querySelector('i[lang="ja-Latn"]')?.textContent ?? "").trim().split(/\s+/);
    // A katakana name keeps its order in English; a Japanese one is often turned around.
    const inOrder = /[・=＝]/.test(original);
    parts.forEach((part, i) => {
      const word = inOrder ? words[i] : romaji.length === parts.length ? words.find((w) => romanKey(w) === romanKey(romaji[i]!)) : undefined;
      const long = /\p{sc=Han}/u.test(part) ? part.length >= 2 : part.length >= 3;
      if (word && long) add(part, word);
    });
  }
  return [...seen].map(([source, target]) => ({ source, target }));
}

/** Whether an article is the work's: one title holds the other, ignoring a "(漫画)" qualifier. */
function namesWork(article: string, work: string): boolean {
  const name = article.replace(/\s*[(（][^)）]*[)）]$/, "");
  return name.length > 1 && (work.includes(name) || name.includes(work));
}

async function api(host: string, params: Record<string, string>): Promise<any> {
  const url = `https://${host}/w/api.php?${new URLSearchParams({ ...params, format: "json", formatversion: "2", origin: "*" })}`;
  // Wikimedia asks scripts to say who they are; this names the extension, nothing about the user.
  const headers = { "Api-User-Agent": `OpenLLMTranslator/${chrome.runtime.getManifest().version} (name glossary lookup)` };
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers });
    // Rate limited: one lookup makes up to 7 requests, so wait once and retry.
    if (res.status === 429 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
    return res.json();
  }
}

export interface WikipediaNames {
  /** The article the names came from (the work's), for the user to check. */
  url: string;
  names: Name[];
}

/**
 * Looks the work up on Japanese Wikipedia by its title, follows the link to its article in the
 * target language's Wikipedia, and reads the names from it and from its character list. Null
 * where there is no such article.
 */
export async function fetchWikipediaNames(title: string, targetLang: string): Promise<WikipediaNames | null> {
  const source = SOURCES[targetLang];
  if (!source) return null;
  const { wiki, variant } = source;
  const host = `${wiki}.wikipedia.org`;
  const ja = await api("ja.wikipedia.org", { action: "query", prop: "langlinks", lllang: wiki, titles: title, redirects: "1" });
  let article: string | undefined = ja.query?.pages?.[0]?.langlinks?.[0]?.title;
  if (!article) {
    // Not the article's exact title: take the first search hit that names the work. Search matches
    // article text too, so a top hit can be anything (a voice actor's page, listing roles).
    const hits: { title: string }[] = (await api("ja.wikipedia.org", { action: "query", list: "search", srsearch: title, srlimit: "5" })).query?.search ?? [];
    const hit = hits.map((h) => h.title).find((h) => namesWork(h, title));
    if (!hit) return null;
    article = (await api("ja.wikipedia.org", { action: "query", prop: "langlinks", lllang: wiki, titles: hit, redirects: "1" })).query?.pages?.[0]?.langlinks?.[0]?.title;
    if (!article) return null;
  }
  const lists = await api(host, { action: "query", titles: source.lists(article).join("|"), redirects: "1" });
  const pages = [article, ...((lists.query?.pages ?? []) as { title: string; missing?: boolean }[]).filter((p) => !p.missing).map((p) => p.title)];
  const names = new Map<string, string>();
  for (const page of pages) {
    const parsed = await api(host, { action: "parse", page, prop: "text", redirects: "1", ...(variant ? { variant } : {}) });
    for (const n of source.names(parsed.parse?.text ?? "")) if (!names.has(n.source)) names.set(n.source, n.target);
  }
  return { url: `https://${host}/${variant ?? "wiki"}/${encodeURIComponent(article)}`, names: [...names].map(([source, target]) => ({ source, target })) };
}
