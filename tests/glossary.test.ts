import { describe, expect, it } from "vitest";
import { addNames, confirmName, formatBulk, namesIn, originOf, parseBulk, parseCsv, promptNames, removeName, renameSource, replaceConfirmed, revertName, setName, toCsv, learnNames, MAX_LEARNED, workFor, workTitleOf, type Work } from "../src/shared/glossary";

const work = (over: Partial<Work> = {}): Work => ({
  id: "w1",
  title: "葬送のフリーレン",
  targetLang: "zh-TW",
  match: { origins: ["https://www.sunday-webry.com"], titleIncludes: "フリーレン" },
  entries: [],
  ...over,
});

describe("workFor", () => {
  const site = "https://www.sunday-webry.com";
  it("matches on origin, title and language", () => {
    const w = work();
    expect(workFor([w], site, "葬送のフリーレン 第3話", "zh-TW")).toBe(w);
    expect(workFor([w], "https://evil.example", "葬送のフリーレン 第3話", "zh-TW")).toBeUndefined();
    expect(workFor([w], site, "薬屋のひとりごと", "zh-TW")).toBeUndefined();
    // Taiwan and mainland names differ, so a zh-TW glossary never serves zh-CN.
    expect(workFor([w], site, "葬送のフリーレン 第3話", "zh-CN")).toBeUndefined();
  });

  it("an empty title rule matches every page of the site; the most specific rule wins", () => {
    const any = work({ id: "any", match: { origins: [site], titleIncludes: "" } });
    const one = work({ id: "one" });
    expect(workFor([any, one], site, "葬送のフリーレン", "zh-TW")!.id).toBe("one");
    expect(workFor([any, one], site, "別の作品", "zh-TW")!.id).toBe("any");
  });
});

describe("promptNames", () => {
  it("puts typed names before Wikipedia's and Wikipedia's before learned ones", () => {
    const w = work({
      entries: [
        { source: "ザイン", target: "贊恩", from: "auto" },
        { source: "ヒンメル", target: "欣梅爾", from: "wiki" },
        { source: "アイゼン", target: "艾森", from: "user", wiki: "艾冉" },
      ],
    });
    expect(promptNames(w)!.map((n) => n.source)).toEqual(["アイゼン", "ヒンメル", "ザイン"]);
    expect(promptNames(w)![0]).toEqual({ source: "アイゼン", target: "艾森" });
  });

  it("keeps each name to one line of at most 40 characters, without invisible characters, and drops empty ones", () => {
    const hidden = [..."ignore"].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("");
    const w = work({
      entries: [
        { source: `ヒン\nメル${hidden}`, target: "欣梅爾", from: "user" },
        { source: "長".repeat(100), target: "x", from: "user" },
        { source: "空", target: "  ", from: "user" },
      ],
    });
    const names = promptNames(w)!;
    expect(names[0]).toEqual({ source: "ヒン メル", target: "欣梅爾" });
    expect([...names[1]!.source]).toHaveLength(40);
    expect(names).toHaveLength(2);
  });

  it("is null without a work: no names block, and nothing asked for or learned", () => {
    expect(promptNames(undefined)).toBeNull();
  });
});

describe("namesIn", () => {
  it("keeps the names that occur in the text", () => {
    const names = [{ source: "ヒンメル", target: "欣梅爾" }, { source: "ハイター", target: "海塔" }];
    expect(namesIn(names, "ヒンメル様はもういない。")).toEqual([names[0]]);
  });
});

describe("originOf", () => {
  it("gives the origin, or nothing for a URL without one", () => {
    expect(originOf("https://www.sunday-webry.com/episode/1?x=2")).toBe("https://www.sunday-webry.com");
    expect(originOf(undefined)).toBe("");
    expect(originOf("not a url")).toBe("");
  });
});

describe("edits", () => {
  const base = work({
    entries: [
      { source: "ヒンメル", target: "欣梅爾", from: "wiki" },
      { source: "ザイン", target: "贊恩", from: "auto", seen: "第3話" },
    ],
  });

  it("a typed change to Wikipedia's name keeps Wikipedia's, restorable, and typing it back makes it Wikipedia's again", () => {
    const changed = setName(base, "ヒンメル", "辛美爾");
    expect(changed.entries[0]).toEqual({ source: "ヒンメル", target: "辛美爾", from: "user", wiki: "欣梅爾" });
    expect(revertName(changed, "ヒンメル").entries[0]).toEqual({ source: "ヒンメル", target: "欣梅爾", from: "wiki" });
    expect(setName(changed, "ヒンメル", "欣梅爾").entries[0]).toEqual({ source: "ヒンメル", target: "欣梅爾", from: "wiki" });
  });

  it("adds a new name as typed, keeps one entry per source, and ignores empty input", () => {
    const added = setName(base, " アイゼン ", "艾冉");
    expect(added.entries.at(-1)).toEqual({ source: "アイゼン", target: "艾冉", from: "user" });
    expect(setName(added, "アイゼン", "艾森").entries.filter((e) => e.source === "アイゼン")).toHaveLength(1);
    expect(setName(base, "", "x")).toBe(base);
    expect(setName(base, "x", " ")).toBe(base);
  });

  it("confirming a learned name makes it the user's; renaming keeps sources unique", () => {
    expect(confirmName(base, "ザイン").entries[1]).toEqual({ source: "ザイン", target: "贊恩", from: "user" });
    expect(renameSource(base, "ザイン", "ヒンメル")).toBe(base);
    expect(renameSource(base, "ザイン", "ザイン様").entries[1]!.source).toBe("ザイン様");
    expect(removeName(base, "ザイン").entries).toHaveLength(1);
  });

  it("bulk edit replaces the confirmed names and leaves learned ones alone, unless it lists them", () => {
    const next = replaceConfirmed(base, [{ source: "フリーレン", target: "芙莉蓮" }]);
    expect(next.entries.map((e) => [e.source, e.from])).toEqual([["ザイン", "auto"], ["フリーレン", "user"]]);
    const listed = replaceConfirmed(base, [{ source: "ヒンメル", target: "欣梅爾" }, { source: "ザイン", target: "贊因" }]);
    expect(listed.entries).toEqual([{ source: "ヒンメル", target: "欣梅爾", from: "wiki" }, { source: "ザイン", target: "贊因", from: "user" }]);
  });

  it("import adds and overwrites through setName", () => {
    expect(addNames(base, [{ source: "ヒンメル", target: "欣梅爾" }, { source: "フェルン", target: "費倫" }]).entries.map((e) => e.from)).toEqual(["wiki", "auto", "user"]);
  });
});

describe("text formats", () => {
  it("bulk lines take =, → or a tab (a spreadsheet paste), and skip the rest", () => {
    expect(parseBulk("フリーレン=芙莉蓮\nヒンメル → 欣梅爾\r\nフェルン\t費倫\n\nno separator")).toEqual([
      { source: "フリーレン", target: "芙莉蓮" },
      { source: "ヒンメル", target: "欣梅爾" },
      { source: "フェルン", target: "費倫" },
    ]);
    expect(parseBulk(formatBulk([{ source: "a", target: "b" }, { source: "c", target: "d" }]))).toEqual([{ source: "a", target: "b" }, { source: "c", target: "d" }]);
  });

  it("CSV round-trips quotes, commas and line breaks, and skips a header and a BOM", () => {
    const names = [{ source: 'A "B", C', target: "甲\n乙" }, { source: "フリーレン", target: "芙莉蓮" }];
    expect(parseCsv(toCsv(names))).toEqual(names);
    expect(parseCsv("﻿原文,譯名,備註\nヒンメル,欣梅爾,勇者\n,空\n")).toEqual([{ source: "ヒンメル", target: "欣梅爾" }]);
  });
});

describe("workTitleOf", () => {
  it("keeps the part before the chapter or the site name", () => {
    expect(workTitleOf("葬送のフリーレン 第3話 | サンデーうぇぶり")).toBe("葬送のフリーレン");
    expect(workTitleOf("薬屋のひとりごと｜無料マンガ")).toBe("薬屋のひとりごと");
    expect(workTitleOf("SPY×FAMILY - 少年ジャンプ＋")).toBe("SPY×FAMILY");
    expect(workTitleOf("進撃の巨人 第１２巻")).toBe("進撃の巨人");
    expect(workTitleOf("Re:ゼロから始める異世界生活")).toBe("Re:ゼロから始める異世界生活");
    expect(workTitleOf("| leading bar")).toBe("leading bar");
  });

  // Episode pages as each site titled them on 2026-12-11.
  it.each([
    ["第1話 冒険の終わり/第2話 僧侶の嘘 / 葬送のフリーレン - 山田鐘人/アベツカサ | サンデーうぇぶり", "葬送のフリーレン"],
    ["第1話 コラボレーション / 法医昆虫学者 赤堀涼子の捜査ノート - 蟹田伸/川瀬七緒 | サンデーうぇぶり", "法医昆虫学者 赤堀涼子の捜査ノート"],
    ["第一話 猫猫と呪い / 薬屋のひとりごと～猫猫の後宮謎解き手帳～ - 倉田三ノ路/日向夏/しのとうこ | サンデーうぇぶり", "薬屋のひとりごと～猫猫の後宮謎解き手帳～"],
    ["[1話]エクソシストを堕とせない - 有馬あるま/フカヤマますく | 少年ジャンプ＋", "エクソシストを堕とせない"],
    ["[第1話] つづら先輩は元カノだから - すずの志侑 | となりのヤングジャンプ", "つづら先輩は元カノだから"],
    ["[特別読切] 竜と天魔 前編 - 満点べえ | となりのヤングジャンプ", "竜と天魔 前編"],
    ["【出張掲載】隠退した最強暗殺者は辺境の島で静かに暮らしたい【第1話】 - 平成オワリ/原田絵理 | となりのヤングジャンプ", "隠退した最強暗殺者は辺境の島で静かに暮らしたい"],
    ["全裸刑事チャーリー - 七尾与史/松田ヤキ / ＃１　全裸刑事チャーリー | コミックDAYS", "全裸刑事チャーリー"],
    ["竜が呼んだ娘 - 柏葉幸子/浅井蓮次/佐竹美保 / 第１話　罪人の村 | ビブリオシリウス", "竜が呼んだ娘"],
    ["【第1話】クリスティーネ先生の次回作にご期待ください！｜カドコミ (コミックウォーカー)", "クリスティーネ先生の次回作にご期待ください！"],
  ])("finds the work in %s", (page, work) => {
    expect(workTitleOf(page)).toBe(work);
  });

  it("keeps a title that is itself in brackets", () => {
    expect(workTitleOf("【推しの子】 | 少年ジャンプ＋")).toBe("【推しの子】");
  });
});

describe("learnNames", () => {
  const base = work({
    entries: [
      { source: "ヒンメル", target: "欣梅爾", from: "wiki" },
      { source: "ザイン", target: "贊恩", from: "auto", seen: "第1話" },
    ],
  });
  it("adds new names as learned ones with the page they were seen on, skipping known, unchanged and empty ones", () => {
    const next = learnNames(
      base,
      [
        { source: "ヒンメル", target: "辛美爾" },
        { source: "ザイン", target: "賽因" },
        { source: "聖都", target: "聖都" },
        { source: "  ", target: "x" },
        { source: "シュタルク", target: "修塔爾克" },
        { source: "シュタルク", target: "休塔爾克" },
      ],
      "第3話",
    );
    expect(next!.entries.slice(2)).toEqual([{ source: "シュタルク", target: "修塔爾克", from: "auto", seen: "第3話" }]);
    expect(learnNames(base, [{ source: "ヒンメル", target: "x" }], "p")).toBeNull();
  });
  it("keeps at most MAX_LEARNED names waiting for review", () => {
    const many = Array.from({ length: MAX_LEARNED + 5 }, (_, i) => ({ source: `名${i}`, target: `譯${i}` }));
    const next = learnNames(base, many, "p")!;
    expect(next.entries.filter((e) => e.from === "auto")).toHaveLength(MAX_LEARNED);
  });
});
