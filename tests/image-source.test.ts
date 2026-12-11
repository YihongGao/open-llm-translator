import { describe, expect, it } from "vitest";
import { backgroundFillsBox, canSendOriginal, mostlyVisible, pickScreenImages, rectsSignature, type OriginalFacts } from "../src/content/image-source";

// Each call lands in its own column: candidates that share a spot are one picture drawn twice (tested below).
let column = 0;
const vis = (width: number, height: number) => ({ visible: { x: 1000 * column++, y: 0, width, height } });

describe("pickScreenImages", () => {
  it("keeps images whose visible part is at least 160 px on both sides", () => {
    const picked = pickScreenImages([{ n: "ok", ...vis(160, 160) }, { n: "narrow", ...vis(159, 400) }, { n: "short", ...vis(400, 159) }]);
    expect(picked.map((p) => p.n)).toEqual(["ok"]);
  });

  it("puts the largest visible area first and keeps page order among equals", () => {
    const picked = pickScreenImages([{ n: "small", ...vis(200, 200) }, { n: "big1", ...vis(300, 400) }, { n: "big2", ...vis(300, 400) }, { n: "mid", ...vis(250, 300) }]);
    expect(picked.map((p) => p.n)).toEqual(["big1", "big2", "mid", "small"]);
  });

  it("takes at most four", () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ n: i, ...vis(200 + i, 200) }));
    expect(pickScreenImages(items).map((p) => p.n)).toEqual([6, 5, 4, 3]);
  });

  it("returns nothing for no candidates", () => {
    expect(pickScreenImages([])).toEqual([]);
  });

  const at = (x: number, y: number, width: number, height: number) => ({ visible: { x, y, width, height } });

  it("counts stacked backgrounds of the same box once, keeping the first", () => {
    // pixiv: a low-res div and a blob: div of the same size per page.
    const picked = pickScreenImages([
      { n: "low", kind: "background" as const, ...at(0, 0, 300, 425) },
      { n: "blob", kind: "background" as const, ...at(0, 0, 300, 425) },
      { n: "next", kind: "background" as const, ...at(310, 0, 300, 425) },
    ]);
    expect(picked.map((p) => p.n)).toEqual(["low", "next"]);
  });

  it("prefers the canvas over a larger decorative background wrapper around it", () => {
    const picked = pickScreenImages([
      { n: "wrapper", kind: "background" as const, ...at(0, 0, 400, 500) },
      { n: "canvas", kind: "canvas" as const, ...at(20, 20, 360, 460) },
    ]);
    expect(picked.map((p) => p.n)).toEqual(["canvas"]);
  });

  it("drops a background that mostly contains a smaller picture, even when the picture is under 80% of it", () => {
    const picked = pickScreenImages([
      { n: "wrapper", kind: "background" as const, ...at(0, 0, 600, 600) },
      { n: "canvas", kind: "canvas" as const, ...at(50, 50, 500, 500) },
    ]);
    expect(picked.map((p) => p.n)).toEqual(["canvas"]);
  });

  it("keeps pictures that only touch or overlap a little", () => {
    const picked = pickScreenImages([
      { n: "a", kind: "canvas" as const, ...at(0, 0, 300, 400) },
      { n: "b", kind: "img" as const, ...at(290, 0, 300, 400) },
      { n: "c", kind: "background" as const, ...at(600, 0, 300, 400) },
    ]);
    expect(picked.map((p) => p.n).sort()).toEqual(["a", "b", "c"]);
  });
});

describe("canSendOriginal", () => {
  // The measured manga viewer: a 1190x1684 blob shown at 300x425 with object-fit: fill.
  const manga: OriginalFacts = {
    complete: true,
    naturalWidth: 1190,
    naturalHeight: 1684,
    renderedWidth: 300,
    renderedHeight: 425,
    fullyVisible: true,
    objectFit: "fill",
    plainBox: true,
    transformed: false,
  };

  it("sends the original for a fully visible, decoded image shown with object-fit: fill", () => {
    expect(canSendOriginal(manga)).toBe(true);
  });

  it.each<[string, Partial<OriginalFacts>]>([
    ["not loaded yet", { complete: false }],
    ["broken (no natural size)", { naturalWidth: 0 }],
    ["partly scrolled out of view", { fullyVisible: false }],
    ["rotated or flipped by the page", { transformed: true }],
    ["padded or bordered", { plainBox: false }],
    ["not rendered", { renderedWidth: 0 }],
    ["cropped by object-fit: cover to another shape", { objectFit: "cover", renderedWidth: 300, renderedHeight: 300 }],
  ])("falls back to the screenshot when the image is %s", (_name, over) => {
    expect(canSendOriginal({ ...manga, ...over })).toBe(false);
  });

  it("accepts cover or contain when the shapes match within 1%", () => {
    expect(canSendOriginal({ ...manga, objectFit: "contain", renderedHeight: 425.5 })).toBe(true);
    expect(canSendOriginal({ ...manga, objectFit: "cover", renderedHeight: 440 })).toBe(false);
  });
});

describe("backgroundFillsBox", () => {
  const box = { width: 446, height: 758 };
  it("takes a page drawn to fit its box (pixivコミック: contain)", () => {
    expect(backgroundFillsBox("contain", box)).toBe(true);
    expect(backgroundFillsBox("cover", box)).toBe(true);
    expect(backgroundFillsBox("100% 100%", box)).toBe(true);
    expect(backgroundFillsBox("100% auto", box)).toBe(true);
    expect(backgroundFillsBox("400px 700px", box)).toBe(true);
  });
  it("skips an icon on a large button (sunday-webry's page arrow: 27px 49.5px)", () => {
    expect(backgroundFillsBox("27px 49.5px", box)).toBe(false);
    expect(backgroundFillsBox("10%", box)).toBe(false);
    expect(backgroundFillsBox("400px 40px", box)).toBe(false);
  });
  it("skips a background at its own size, which cannot be measured without loading it", () => {
    expect(backgroundFillsBox("auto", box)).toBe(false);
    expect(backgroundFillsBox("auto auto", box)).toBe(false);
  });
  it("reads the first layer of several", () => {
    expect(backgroundFillsBox("contain, 20px 20px", box)).toBe(true);
    expect(backgroundFillsBox("20px 20px, contain", box)).toBe(false);
  });
});

describe("mostlyVisible", () => {
  const box = { x: 0, y: 0, width: 300, height: 400 };

  it("accepts a picture with 90% or more of its box in view", () => {
    expect(mostlyVisible(box, box)).toBe(true);
    expect(mostlyVisible({ ...box, height: 360 }, box)).toBe(true);
  });

  it("rejects less than 90%, and an empty box", () => {
    expect(mostlyVisible({ ...box, height: 359 }, box)).toBe(false);
    expect(mostlyVisible({ x: 0, y: 0, width: 0, height: 0 }, { x: 0, y: 0, width: 0, height: 0 })).toBe(false);
  });
});

describe("rectsSignature", () => {
  const vp = { width: 1000, height: 800 };
  const r = { x: 10, y: 20, width: 300, height: 400 };

  it("is the same for the same boxes, and ignores sub-pixel jitter", () => {
    expect(rectsSignature([r], vp)).toBe(rectsSignature([{ ...r, x: 10.2 }], vp));
  });

  it("changes when a box moves, when one appears, and when the viewport resizes", () => {
    const base = rectsSignature([r], vp);
    expect(rectsSignature([{ ...r, x: 12 }], vp)).not.toBe(base);
    expect(rectsSignature([r, r], vp)).not.toBe(base);
    expect(rectsSignature([r], { width: 900, height: 800 })).not.toBe(base);
  });
});
