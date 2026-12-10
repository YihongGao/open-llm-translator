import { describe, expect, it } from "vitest";
import { namesIn, originOf, promptNames, workFor, type Work } from "../src/shared/glossary";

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
    expect(promptNames(w).map((n) => n.source)).toEqual(["アイゼン", "ヒンメル", "ザイン"]);
    expect(promptNames(w)[0]).toEqual({ source: "アイゼン", target: "艾森" });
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
    const names = promptNames(w);
    expect(names[0]).toEqual({ source: "ヒン メル", target: "欣梅爾" });
    expect([...names[1]!.source]).toHaveLength(40);
    expect(names).toHaveLength(2);
  });

  it("is empty without a work", () => {
    expect(promptNames(undefined)).toEqual([]);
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
