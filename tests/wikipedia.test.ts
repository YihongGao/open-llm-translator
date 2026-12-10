// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mergeWikipedia, type Work } from "../src/shared/glossary";
import { namesFromArticle } from "../src/options/wikipedia";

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
});
