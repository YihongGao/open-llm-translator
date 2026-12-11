// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mergeWikipedia, type Work } from "../src/shared/glossary";
import { readFileSync } from "node:fs";
import { fetchWikipediaNames, hasWikipediaNames, namesFromArticle, namesFromEnglishArticle, wikipediaOrigins } from "../src/options/wikipedia";

// The shape of zh.wikipedia.org's parsed HTML for 葬送的芙莉蓮 (variant zh-tw), 2026-12-10, trimmed.
const ARTICLE = `
<h3><span class="mw-headline">勇者一行人</span></h3>
<dl><dt><a href="/wiki/x">欣梅爾</a>（<span lang="ja">ヒンメル</span>，Himmel，聲：<a>岡本信彥</a>&#91;1&#93;）</dt>
<dd>勇者。</dd>
<dt>海塔（<span lang="ja">ハイター</span>，Heiter）</dt>
<dt><b>艾冉</b>（アイゼン，Eisen）</dt></dl>
<p>在<a>北部高原</a>（ほくぶこうげん）旅行。</p>
<dl><dt>贊恩的哥哥（ザインの兄，Sein's Brother）</dt>
<dt>欣梅爾（ヒンメル，重複）</dt>
<dt>首刷限定版（しょさつ）</dt>
<dt>Frieren（フリーレン，英語）</dt></dl>`;

describe("namesFromArticle", () => {
  it("reads each 譯名（原名 pair once, across inline tags, and only Chinese renderings of katakana names", () => {
    expect(namesFromArticle(ARTICLE)).toEqual([
      { source: "ヒンメル", target: "欣梅爾" },
      { source: "ハイター", target: "海塔" },
      { source: "アイゼン", target: "艾冉" },
    ]);
  });

  // 讓驅魔師免於墮落 (zh-tw), 2026-12-11, trimmed: a name of kanji and katakana.
  it("reads an original that mixes kanji and katakana, and skips one that is all kanji", () => {
    const html = "<dl><dt>神父（神父，聲：齊藤壯馬）</dt><dd>本作主人公。</dd></dl><dl><dt>愛月音莉（愛月イムリ，聲：高橋李依）</dt></dl>";
    expect(namesFromArticle(html)).toEqual([{ source: "愛月イムリ", target: "愛月音莉" }]);
  });

  // 藥師少女的獨語 (zh-tw), 2026-12-11, trimmed: kanji names with their katakana readings.
  it("reads a kanji name by its reading too, and drops a title after it", () => {
    const html = `
<dl><dt>貓貓（猫猫（マオマオ），聲：悠木碧（電視動畫版））</dt>
<dt>壬氏（壬氏（ジンシ），聲：大塚剛央）</dt>
<dt>梨花妃（梨花（リファ）妃，聲：石川由依）</dt>
<dt>劉醫官（劉（リュウ）医官）</dt>
<dt>杏（杏（シン），聲：木下紗華）</dt>
<dt>醫官（医官，聲：鹿糠光明）</dt>
<dt>靜（靜（しずか））</dt></dl>
<dl><dd>本名虞淵（虞淵（グエン）），負責診治後宮成員的中年男性宦官。</dd></dl>`;
    expect(namesFromArticle(html)).toEqual([
      { source: "マオマオ", target: "貓貓" },
      { source: "猫猫", target: "貓貓" },
      { source: "ジンシ", target: "壬氏" },
      { source: "リファ", target: "梨花" },
      { source: "リュウ", target: "劉" },
    ]);
  });
});

// en.wikipedia.org's {{nihongo}} markup, as its character lists render it on 2026-12-11, trimmed:
// List of Frieren characters, List of Jujutsu Kaisen characters, List of Spy × Family characters,
// List of Demon Slayer: Kimetsu no Yaiba characters.
const nihongo = (ja: string, romaji: string) =>
  `<span style="font-weight: normal"> (<span title="Japanese-language text"><span lang="ja">${ja}</span></span>, <span title="Hepburn transliteration"><i lang="ja-Latn">${romaji}</i></span>)</span><sup class="reference"><a href="#n">[a]</a></sup>`;
const EN_ARTICLE = `
<dl><dt>Frieren${nihongo("フリーレン", "Furīren")}</dt>
<dd>She earned the feared moniker "Frieren the Slayer"${nihongo("葬送のフリーレン", "Sōsō no Furīren")} long ago.</dd>
<dt>Himmel${nihongo("ヒンメル", "Hinmeru")}</dt>
<dt>Yuji Itadori${nihongo("虎杖 悠仁", "Itadori Yūji")}</dt>
<dt>Kei Ai${nihongo("愛 恵", "Ai Kei")}</dt>
<dt>Loid Forger${nihongo("ロイド・フォージャー", "Roido Fōjā")} / <b>Twilight</b>${nihongo("黄昏", "Tasogare")}</dt></dl>
<p>The Demon Slayer Corps${nihongo("鬼殺隊", "Kisatsutai")} are an organization.</p>
<dl><dt>Himmel the Hero${nihongo("ヒンメル", "Hinmeru")}</dt></dl>`;

describe("namesFromEnglishArticle", () => {
  it("reads each entry's name for its Japanese original, a full name's parts, and an alias, but no name mid-sentence", () => {
    expect(namesFromEnglishArticle(EN_ARTICLE)).toEqual([
      { source: "フリーレン", target: "Frieren" },
      { source: "ヒンメル", target: "Himmel" },
      { source: "虎杖悠仁", target: "Yuji Itadori" },
      { source: "虎杖", target: "Itadori" },
      { source: "悠仁", target: "Yuji" },
      { source: "愛恵", target: "Kei Ai" },
      { source: "ロイド・フォージャー", target: "Loid Forger" },
      { source: "ロイド", target: "Loid" },
      { source: "フォージャー", target: "Forger" },
      { source: "黄昏", target: "Twilight" },
      { source: "鬼殺隊", target: "Demon Slayer Corps" },
    ]);
  });
});

describe("Wikipedia's hosts", () => {
  it("are asked per target language: Japanese to find the work, and the target's own", () => {
    expect(wikipediaOrigins("zh-TW")).toEqual(["https://ja.wikipedia.org/*", "https://zh.wikipedia.org/*"]);
    expect(wikipediaOrigins("en")).toEqual(["https://ja.wikipedia.org/*", "https://en.wikipedia.org/*"]);
  });

  it("are all optional host permissions in the manifest, or Chrome refuses the request", () => {
    const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8"));
    for (const lang of ["zh-TW", "zh-CN", "en", "ja", "ko"].filter(hasWikipediaNames)) {
      expect(manifest.optional_host_permissions).toEqual(expect.arrayContaining(wikipediaOrigins(lang)));
    }
  });
});

describe("namesFromArticle on broken markup", () => {
  it("leaves no angle bracket from nested tags in a name", () => {
    const names = namesFromArticle("<dt>欣梅<<b>b>爾（ヒンメル，Himmel）</dt><dt>海塔（ハイ<scr<script>ipt>ター，Heiter）</dt>");
    expect(names.every((n) => !/[<>]/.test(n.source + n.target))).toBe(true);
  });
});

describe("mergeWikipedia", () => {
  const work: Work = {
    id: "w",
    title: "葬送のフリーレン",
    targetLang: "zh-TW",
    match: { origins: ["https://x.example"], titleIncludes: "" },
    entries: [
      { source: "ヒンメル", target: "辛美爾", from: "user" },
      { source: "ハイター", target: "海塔", from: "user" },
      { source: "アイゼン", target: "艾森", from: "auto" },
      { source: "フェルン", target: "菲倫", from: "wiki" },
    ],
  };
  it("adds new names, updates Wikipedia's, replaces learned ones, and keeps typed ones with Wikipedia's beside them", () => {
    const names = [
      { source: "ヒンメル", target: "欣梅爾" },
      { source: "ハイター", target: "海塔" },
      { source: "アイゼン", target: "艾冉" },
      { source: "フェルン", target: "費倫" },
      { source: "シュタルク", target: "修塔爾克" },
    ];
    const { work: next, added } = mergeWikipedia(work, names, "https://zh.wikipedia.org/zh-tw/x", 1);
    expect(added).toBe(1);
    expect(next.entries).toEqual([
      { source: "ヒンメル", target: "辛美爾", from: "user", wiki: "欣梅爾" },
      { source: "ハイター", target: "海塔", from: "wiki" },
      { source: "アイゼン", target: "艾冉", from: "wiki" },
      { source: "フェルン", target: "費倫", from: "wiki" },
      { source: "シュタルク", target: "修塔爾克", from: "wiki" },
    ]);
    expect(next.wiki).toEqual({ url: "https://zh.wikipedia.org/zh-tw/x", fetchedAt: 1 });
  });

  it("drops Wikipedia's names that the new article no longer has, keeping typed and learned ones", () => {
    const stale: Work = {
      ...work,
      entries: [
        { source: "ツァオロン", target: "魔法少年賈修", from: "wiki" },
        { source: "ヒンメル", target: "辛美爾", from: "user", wiki: "魔法少年賈修" },
        { source: "アイゼン", target: "艾森", from: "auto" },
      ],
    };
    const { work: next, added } = mergeWikipedia(stale, [{ source: "フェルン", target: "菲倫" }], "https://zh.wikipedia.org/zh-tw/y", 2);
    expect(added).toBe(1);
    expect(next.entries).toEqual([
      { source: "ヒンメル", target: "辛美爾", from: "user" },
      { source: "アイゼン", target: "艾森", from: "auto" },
      { source: "フェルン", target: "菲倫", from: "wiki" },
    ]);
  });
});

describe("fetchWikipediaNames", () => {
  // Answers the API calls the lookup makes, by the query each one sends.
  function stubWikipedia(answers: { exact?: string; search: string[]; langlink?: Record<string, string>; lists?: string[] }) {
    const asked: URLSearchParams[] = [];
    vi.stubGlobal("chrome", { runtime: { getManifest: () => ({ version: "0" }) } });
    vi.stubGlobal("fetch", async (url: string) => {
      const q = new URL(url).searchParams;
      asked.push(q);
      const body = (() => {
        if (q.get("list") === "search") return { query: { search: answers.search.map((title) => ({ title })) } };
        if (q.get("prop") === "langlinks") {
          const zh = q.get("titles") === "葬送のフリーレン" ? answers.exact : answers.langlink?.[q.get("titles")!];
          return { query: { pages: [{ langlinks: zh ? [{ title: zh }] : [] }] } };
        }
        if (q.get("action") === "parse") return { parse: { text: new URL(url).host === "en.wikipedia.org" ? EN_ARTICLE : ARTICLE } };
        return { query: { pages: q.get("titles")!.split("|").map((title) => (answers.lists?.includes(title) ? { title } : { title, missing: true })) } };
      })();
      return new Response(JSON.stringify(body));
    });
    return asked;
  }
  afterEach(() => vi.unstubAllGlobals());

  it("takes no search hit that is not the work", async () => {
    const asked = stubWikipedia({ search: ["中村悠一"], langlink: { 中村悠一: "中村悠一" } });
    expect(await fetchWikipediaNames("天狼の剣", "zh-TW")).toBeNull();
    expect(asked.some((q) => q.get("action") === "parse")).toBe(false);
  });

  it("takes the first search hit whose title is the work's", async () => {
    stubWikipedia({ search: ["中村悠一", "薬屋のひとりごと"], langlink: { 薬屋のひとりごと: "藥師少女的獨語" } });
    const found = await fetchWikipediaNames("薬屋のひとりごと～猫猫の後宮謎解き手帳～", "zh-TW");
    expect(found?.url).toBe(`https://zh.wikipedia.org/zh-tw/${encodeURIComponent("藥師少女的獨語")}`);
    expect(found?.names.length).toBeGreaterThan(0);
  });

  it("reads English names from the English article and its character list, for an English target", async () => {
    const asked = stubWikipedia({ exact: "Frieren", search: [], lists: ["List of Frieren characters"] });
    const found = await fetchWikipediaNames("葬送のフリーレン", "en");
    expect(asked.find((q) => q.get("prop") === "langlinks")?.get("lllang")).toBe("en");
    expect(asked.filter((q) => q.get("action") === "parse").map((q) => [q.get("page"), q.get("variant")])).toEqual([
      ["Frieren", null],
      ["List of Frieren characters", null],
    ]);
    expect(found?.url).toBe("https://en.wikipedia.org/wiki/Frieren");
    expect(found?.names).toContainEqual({ source: "ヒンメル", target: "Himmel" });
  });

  it("looks for nothing for a target language with no Wikipedia names", async () => {
    const asked = stubWikipedia({ exact: "x", search: [] });
    expect(await fetchWikipediaNames("葬送のフリーレン", "ja")).toBeNull();
    expect(asked).toEqual([]);
  });

  it("takes the article with the work's exact title without searching", async () => {
    const asked = stubWikipedia({ exact: "葬送的芙莉蓮", search: [] });
    expect((await fetchWikipediaNames("葬送のフリーレン", "zh-TW"))?.names.length).toBeGreaterThan(0);
    expect(asked.some((q) => q.get("list") === "search")).toBe(false);
  });
});
