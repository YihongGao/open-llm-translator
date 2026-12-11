// Official names from Chinese Wikipedia. Its articles on a manga introduce each character as
// "譯名（原名，Romaji…", and the variant parameter gives the Taiwan or mainland rendering
// (葬送的芙莉蓮, 2026-12-10: ヒンメル 欣梅爾 / 辛美尔). On 9 works checked that day this gave
// 0 to 321 names a work; the character list often lives in its own article.

import type { Name } from "../shared/glossary";

/** The hosts the lookup reads: the user grants them when they first ask for an update. */
export const WIKIPEDIA_ORIGINS = ["https://ja.wikipedia.org/*", "https://zh.wikipedia.org/*"];

/** Target languages with a Wikipedia variant to read. */
const VARIANT: Record<string, string> = { "zh-TW": "zh-tw", "zh-CN": "zh-cn" };
export const hasWikipediaNames = (targetLang: string) => targetLang in VARIANT;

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

/** "譯名（原名" pairs from an article's parsed HTML, first one per original. */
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
 * Looks the work up on Japanese Wikipedia by its title, follows the link to its Chinese article,
 * and reads the names from it and from its character list. Null where there is no such article.
 */
export async function fetchWikipediaNames(title: string, targetLang: string): Promise<WikipediaNames | null> {
  const variant = VARIANT[targetLang];
  if (!variant) return null;
  const ja = await api("ja.wikipedia.org", { action: "query", prop: "langlinks", lllang: "zh", titles: title, redirects: "1" });
  let zh: string | undefined = ja.query?.pages?.[0]?.langlinks?.[0]?.title;
  if (!zh) {
    // Not the article's exact title: take the first search hit that names the work. Search matches
    // article text too, so a top hit can be anything (a voice actor's page, listing roles).
    const hits: { title: string }[] = (await api("ja.wikipedia.org", { action: "query", list: "search", srsearch: title, srlimit: "5" })).query?.search ?? [];
    const hit = hits.map((h) => h.title).find((h) => namesWork(h, title));
    if (!hit) return null;
    zh = (await api("ja.wikipedia.org", { action: "query", prop: "langlinks", lllang: "zh", titles: hit, redirects: "1" })).query?.pages?.[0]?.langlinks?.[0]?.title;
    if (!zh) return null;
  }
  const lists = await api("zh.wikipedia.org", { action: "query", titles: ["角色列表", "登場人物列表", "人物列表"].map((s) => zh + s).join("|"), redirects: "1" });
  const pages = [zh, ...((lists.query?.pages ?? []) as { title: string; missing?: boolean }[]).filter((p) => !p.missing).map((p) => p.title)];
  const names = new Map<string, string>();
  for (const page of pages) {
    const parsed = await api("zh.wikipedia.org", { action: "parse", page, prop: "text", variant, redirects: "1" });
    for (const n of namesFromArticle(parsed.parse?.text ?? "")) if (!names.has(n.source)) names.set(n.source, n.target);
  }
  return { url: `https://zh.wikipedia.org/${variant}/${encodeURIComponent(zh)}`, names: [...names].map(([source, target]) => ({ source, target })) };
}
