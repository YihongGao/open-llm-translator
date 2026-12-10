// @vitest-environment happy-dom
// The image overlay's behaviour on the page: finding the image, drawing boxes
// at fractional positions, the chip, and cleanup. happy-dom has no layout, so
// each image's box is stubbed; font fitting needs real layout and is covered by
// the E2E journey.
import { setUiLanguage } from "../src/shared/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleImageMessage } from "../src/content/image-overlay";
import type { ImageLocateResult, ImageRegion, ImageTarget, LocatedImage } from "../src/shared/messages";

const SRC = "https://img.test/page-1.png";

function addImage(src: string, rect: { left: number; top: number; width: number; height: number }): HTMLImageElement {
  const img = document.createElement("img");
  img.src = src;
  img.getBoundingClientRect = () =>
    ({ ...rect, x: rect.left, y: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height, toJSON() {} }) as DOMRect;
  document.body.append(img);
  return img;
}

function stub(el: Element, rect: { left: number; top: number; width: number; height: number }): void {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({ ...rect, x: rect.left, y: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height, toJSON() {} }) as DOMRect;
}

function addCanvas(rect: { left: number; top: number; width: number; height: number }): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  stub(canvas, rect);
  document.body.append(canvas);
  return canvas;
}

function addBackground(url: string, rect: { left: number; top: number; width: number; height: number }): HTMLDivElement {
  const div = document.createElement("div");
  div.style.backgroundImage = `url("${url}")`;
  div.style.backgroundSize = "contain"; // a page drawn to fit its box, as pixivコミック does
  stub(div, rect);
  document.body.append(div);
  return div;
}

const frames = (n = 4) => new Promise((r) => setTimeout(r, 20 * n));

function locateTarget(target: ImageTarget): Promise<ImageLocateResult> {
  return new Promise((resolve) => handleImageMessage({ type: "llmt-image-locate", target, uiLanguage: "auto" }, (r) => resolve(r as ImageLocateResult)));
}
const locate = (srcUrl = SRC) => locateTarget({ kind: "src", srcUrl });

const region = (over: Partial<ImageRegion> = {}): ImageRegion => ({
  box: [0.1, 0.2, 0.5, 0.4],
  cover: [[0.1, 0.2], [0.5, 0.2], [0.5, 0.4], [0.1, 0.4]],
  text: "你好",
  fill: "rgb(255, 255, 255)",
  ink: "#111111",
  vertical: false,
  lang: "zh-TW",
  bubble: true,
  more: [],
  ...over,
});

const layer = () => document.querySelector("llmt-image-layer")?.shadowRoot ?? null;
const chipText = () => layer()?.querySelector(".status")?.textContent ?? null;
const regions = () => [...(layer()?.querySelectorAll<HTMLElement>(".region") ?? [])];

/** The one image a "src" locate finds, with the viewport. */
async function ok(src = SRC): Promise<LocatedImage & { viewport: { width: number; height: number } }> {
  const r = await locate(src);
  if (!r.ok) throw new Error(`locate failed: ${r.reason}`);
  expect(r.images).toHaveLength(1);
  return { ...r.images[0]!, viewport: r.viewport };
}

beforeEach(() => {
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(1000);
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
});

afterEach(async () => {
  // Jobs outlive a test: removing the images ends them on the next reposition, and the layer goes with the last one.
  document.body.innerHTML = "";
  await frames();
  document.querySelector("llmt-toast")?.remove();
  vi.restoreAllMocks();
});

describe("locate", () => {
  it("answers with the image's box, the visible part and the viewport", async () => {
    addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    const r = await ok();
    expect(r.image).toEqual({ x: 100, y: 50, width: 400, height: 600 });
    expect(r.visible).toEqual({ x: 100, y: 50, width: 400, height: 600 });
    expect(r.viewport).toEqual({ width: 1000, height: 800 });
    expect(r.jobId).toBeTruthy();
  });

  it("clips the visible part to the viewport", async () => {
    addImage(SRC, { left: 100, top: -200, width: 400, height: 1400 });
    const r = await ok();
    expect(r.image).toEqual({ x: 100, y: -200, width: 400, height: 1400 });
    expect(r.visible).toEqual({ x: 100, y: 0, width: 400, height: 800 });
  });

  it("reports not-found for an empty url, even when an <img> has no src", async () => {
    document.body.append(document.createElement("img"));
    expect(await locate("")).toEqual({ ok: false, reason: "not-found" });
  });

  it("reports not-found for an unknown url", async () => {
    addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    expect(await locate("https://img.test/other.png")).toEqual({ ok: false, reason: "not-found" });
  });

  it.each([
    ["a sliver at the bottom edge", { left: 100, top: 780, width: 400, height: 600 }],
    ["too narrow", { left: 100, top: 50, width: 40, height: 600 }],
  ])("reports not-visible for an image that is %s", async (_name, rect) => {
    addImage(SRC, rect);
    expect(await locate()).toEqual({ ok: false, reason: "not-visible" });
  });

  it("with the same picture shown twice, takes the one most on screen", async () => {
    addImage(SRC, { left: 0, top: 700, width: 300, height: 300 }); // 100 px visible
    addImage(SRC, { left: 400, top: 100, width: 300, height: 300 }); // fully visible
    expect((await ok()).image.x).toBe(400);
  });

  it("shows nothing of ours until the screenshot is taken", async () => {
    addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    const { jobId } = await ok();
    expect(layer()?.querySelector<HTMLElement>(".chip")?.hidden).toBe(true);
    handleImageMessage({ type: "llmt-image-captured", jobId }, () => {});
    expect(layer()?.querySelector<HTMLElement>(".chip")?.hidden).toBe(false);
    expect(chipText()).toBe("翻譯中…");
  });

  it("re-translating an image replaces its overlay", async () => {
    addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    const first = await ok();
    handleImageMessage({ type: "llmt-image-captured", jobId: first.jobId }, () => {});
    handleImageMessage({ type: "llmt-image-region", jobId: first.jobId, region: region() }, () => {});
    const second = await ok();
    expect(second.jobId).not.toBe(first.jobId);
    expect(layer()?.querySelectorAll(".image")).toHaveLength(1);
    expect(regions()).toHaveLength(0);
    // A late region of the replaced job is ignored.
    handleImageMessage({ type: "llmt-image-region", jobId: first.jobId, region: region() }, () => {});
    expect(regions()).toHaveLength(0);
  });
});

describe("locate: images on screen", () => {
  const xs = (r: ImageLocateResult) => (r.ok ? r.images.map((i) => i.image.x) : r);

  it("finds every image that is big enough on both sides, largest visible part first, at most four", async () => {
    addImage("https://img.test/a.png", { left: 0, top: 0, width: 200, height: 200 });
    addImage("https://img.test/b.png", { left: 210, top: 0, width: 300, height: 425 });
    addImage("https://img.test/c.png", { left: 520, top: 0, width: 300, height: 425 });
    addImage("https://img.test/icon.png", { left: 830, top: 0, width: 100, height: 100 });
    addImage("https://img.test/narrow.png", { left: 0, top: 500, width: 159, height: 250 });
    addImage("https://img.test/d.png", { left: 1, top: 430, width: 170, height: 170 });
    addImage("https://img.test/e.png", { left: 700, top: 430, width: 170, height: 170 });
    const r = await locateTarget({ kind: "visible" });
    // b and c tie on area (page order), then a (200x200), then d (170x170) before e; capped at four.
    expect(xs(r)).toEqual([210, 520, 0, 1]);
    expect(layer()?.querySelectorAll(".image")).toHaveLength(4);
  });

  it("measures the visible part of each image against the viewport", async () => {
    addImage("https://img.test/a.png", { left: 100, top: 500, width: 300, height: 425 });
    const r = await locateTarget({ kind: "visible" });
    expect(r.ok && r.images[0]!.visible).toEqual({ x: 100, y: 500, width: 300, height: 300 });
  });

  it("gives each image its own job", async () => {
    addImage("https://img.test/a.png", { left: 0, top: 0, width: 300, height: 425 });
    addImage("https://img.test/b.png", { left: 310, top: 0, width: 300, height: 425 });
    const r = await locateTarget({ kind: "visible" });
    expect(r.ok && new Set(r.images.map((i) => i.jobId)).size).toBe(2);
  });

  it("reports no-images when nothing on screen is big enough", async () => {
    addImage("https://img.test/icon.png", { left: 0, top: 0, width: 100, height: 100 });
    addImage("https://img.test/below.png", { left: 0, top: 700, width: 400, height: 400 });
    expect(await locateTarget({ kind: "visible" })).toEqual({ ok: false, reason: "no-images" });
  });

  it("skips images that are hidden", async () => {
    addImage("https://img.test/a.png", { left: 0, top: 0, width: 300, height: 425 }).style.visibility = "hidden";
    expect(await locateTarget({ kind: "visible" })).toEqual({ ok: false, reason: "no-images" });
  });

  it("finds a <canvas> and a background-image element, which have no original to send", async () => {
    addCanvas({ left: 0, top: 0, width: 300, height: 425 });
    addBackground("https://img.test/bg.png", { left: 310, top: 0, width: 300, height: 400 });
    const r = await locateTarget({ kind: "visible" });
    expect(xs(r)).toEqual([0, 310]);
    expect(r.ok && r.images.map((i) => i.original)).toEqual([undefined, undefined]);
  });

  it("takes the canvas, not the decorated wrapper around it", async () => {
    addBackground("https://img.test/texture.png", { left: 0, top: 0, width: 400, height: 500 });
    addCanvas({ left: 20, top: 20, width: 360, height: 460 });
    expect(xs(await locateTarget({ kind: "visible" }))).toEqual([20]);
  });

  it("ignores elements without a background image", async () => {
    const plain = document.createElement("div");
    stub(plain, { left: 0, top: 0, width: 300, height: 425 });
    document.body.append(plain);
    expect(await locateTarget({ kind: "visible" })).toEqual({ ok: false, reason: "no-images" });
  });

  it("ignores a large page-turn button whose background is a small arrow icon", async () => {
    const arrow = addBackground("https://img.test/arrow.svg", { left: 0, top: 0, width: 446, height: 758 });
    arrow.style.backgroundSize = "27px 49.5px";
    expect(await locateTarget({ kind: "visible" })).toEqual({ ok: false, reason: "no-images" });
  });

  it("sends no original for an image with no decoded pixels", async () => {
    addImage("https://img.test/a.png", { left: 0, top: 0, width: 300, height: 425 });
    const r = await locateTarget({ kind: "visible" });
    expect(r.ok && r.images[0]!.original).toBeUndefined();
  });
});

describe("locate: new pictures (continuous mode)", () => {
  const xs = (r: ImageLocateResult) => (r.ok ? r.images.map((i) => i.image.x) : r);
  const jobCount = () => layer()?.querySelectorAll(".image").length ?? 0;

  it("skips a picture that already has a job and leaves every job in place", async () => {
    const a = addCanvas({ left: 0, top: 0, width: 300, height: 425 });
    expect(xs(await locateTarget({ kind: "visible" }))).toEqual([0]);
    addCanvas({ left: 310, top: 0, width: 300, height: 425 });
    const r = await locateTarget({ kind: "new" });
    expect(xs(r)).toEqual([310]);
    expect(jobCount()).toBe(2);
    expect(a.isConnected).toBe(true);
  });

  it("does not re-create the overlay of a picture that is already translated", async () => {
    addCanvas({ left: 0, top: 0, width: 300, height: 425 });
    const first = await locateTarget({ kind: "visible" });
    const jobId = first.ok ? first.images[0]!.jobId : "";
    handleImageMessage({ type: "llmt-image-region", jobId, region: region() }, () => {});
    expect(await locateTarget({ kind: "new" })).toEqual({ ok: false, reason: "no-images" });
    expect(regions()).toHaveLength(1);
  });

  it("takes only pictures with at least 90% of their box on screen", async () => {
    addCanvas({ left: 0, top: 0, width: 300, height: 425 });
    addCanvas({ left: 310, top: 100, width: 300, height: 800 }); // 700 of 800 px visible: 87%
    addCanvas({ left: 620, top: 440, width: 300, height: 400 }); // 360 of 400 px visible: 90%
    expect(xs(await locateTarget({ kind: "new" }))).toEqual([0, 620]);
  });

  it("never takes a picture taller than the screen", async () => {
    addCanvas({ left: 0, top: -100, width: 300, height: 1000 });
    expect(await locateTarget({ kind: "new" })).toEqual({ ok: false, reason: "no-images" });
  });

  it("does not take a wrapper around a translated picture as new", async () => {
    const wrapper = addBackground("https://img.test/texture.png", { left: 0, top: 0, width: 400, height: 500 });
    const canvas = addCanvas({ left: 20, top: 20, width: 360, height: 460 });
    expect(xs(await locateTarget({ kind: "visible" }))).toEqual([20]);
    expect(wrapper.isConnected && canvas.isConnected).toBe(true);
    expect(await locateTarget({ kind: "new" })).toEqual({ ok: false, reason: "no-images" });
  });

  it("leaves a notice on screen alone, unlike a request from the user", async () => {
    addCanvas({ left: 0, top: 0, width: 300, height: 425 });
    handleImageMessage({ type: "llmt-image-end", jobId: "", count: 0, partial: false, error: { message: "x", settings: false }, uiLanguage: "auto" }, () => {});
    expect(document.querySelector("llmt-toast")).not.toBeNull();
    await locateTarget({ kind: "new" });
    expect(document.querySelector("llmt-toast")).not.toBeNull();
    await locateTarget({ kind: "visible" });
    expect(document.querySelector("llmt-toast")?.shadowRoot?.textContent ?? "").not.toContain("x");
  });
});

describe("regions", () => {
  async function started() {
    const img = addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    const { jobId } = await ok();
    handleImageMessage({ type: "llmt-image-captured", jobId }, () => {});
    return { img, jobId };
  }

  it("places each region by percentages of the image box, with its colours and text", async () => {
    const { jobId } = await started();
    handleImageMessage({ type: "llmt-image-region", jobId, region: region() }, () => {});
    const [box] = regions();
    expect(box!.style.left).toBe("10%");
    expect(box!.style.top).toBe("20%");
    expect(box!.style.width).toBe("40%");
    expect(box!.style.height).toBe("20%");
    expect(box!.style.color).toBe("#111111");
    expect(box!.textContent).toBe("你好");
  });

  it("paints the fill only inside the cover polygon, under the text", async () => {
    const { jobId } = await started();
    const cover: [number, number][] = [[0.2, 0.1], [0.6, 0.3], [0.2, 0.5]];
    handleImageMessage({ type: "llmt-image-region", jobId, region: region({ cover }) }, () => {});
    const patch = layer()!.querySelector<HTMLElement>(".patch")!;
    expect([patch.style.left, patch.style.top, patch.style.width, patch.style.height]).toEqual(["20%", "10%", "40%", "40%"]);
    expect(patch.style.background).toContain("255");
    expect(patch.style.clipPath.replace(/\s/g, "")).toBe("polygon(0%0%,100%50%,0%100%)");
    expect(patch.compareDocumentPosition(regions()[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("paints a region's other bubbles solid in their own colour, under the text, with no text of their own", async () => {
    // The user's report, 2026-12-09: two bubbles boxed as one region, a face between them, blurred whole.
    const { jobId } = await started();
    const more = [{ cover: [[0.6, 0.6], [0.9, 0.6], [0.9, 0.9], [0.6, 0.9]] as [number, number][], fill: "rgb(250, 250, 240)" }];
    handleImageMessage({ type: "llmt-image-region", jobId, region: region({ bubble: false, more }) }, () => {});
    const patches = [...layer()!.querySelectorAll<HTMLElement>(".patch")];
    expect(patches).toHaveLength(2);
    const other = patches.find((p) => p.style.left === "60%")!;
    for (const [v, want] of [[other.style.top, 60], [other.style.width, 30], [other.style.height, 30]] as const) expect(parseFloat(v)).toBeCloseTo(want);
    expect(other.classList.contains("open")).toBe(false);
    expect(other.style.background.replace(/\s/g, "")).toBe("rgb(250,250,240)");
    expect(regions()).toHaveLength(1);
    expect(other.compareDocumentPosition(regions()[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("on open artwork, tints and blurs the picture under the text instead of hiding it", async () => {
    const { jobId } = await started();
    handleImageMessage({ type: "llmt-image-region", jobId, region: region({ bubble: false, fill: "rgb(40, 120, 40)" }) }, () => {});
    const patch = layer()!.querySelector<HTMLElement>(".patch")!;
    expect(patch.classList.contains("open")).toBe(true);
    expect(patch.style.background.replace(/\s/g, "")).toContain("rgba(40,120,40,0.45)");
    expect(regions()[0]!.classList.contains("open")).toBe(true);
    expect(layer()!.querySelector("style")!.textContent).toMatch(/\.patch\.open \{ backdrop-filter: blur\(\d+px\); \}/);
  });

  it("gives the image's box no clip-path, which would leave the blur nothing to blur", async () => {
    const { jobId } = await started();
    handleImageMessage({ type: "llmt-image-region", jobId, region: region({ bubble: false }) }, () => {});
    await frames();
    expect(layer()!.querySelector<HTMLElement>(".image")!.style.clipPath).toBe("");
  });

  it("follows the image box", async () => {
    const { jobId } = await started();
    const container = layer()!.querySelector<HTMLElement>(".image")!;
    expect(container.style.left).toBe("100px");
    expect(container.style.top).toBe("50px");
    expect(container.style.width).toBe("400px");
    expect(container.style.height).toBe("600px");
    expect(jobId).toBeTruthy();
  });

  it("hides the job of a picture the viewer slid off screen, chip included", async () => {
    const { img } = await started();
    const container = layer()!.querySelector<HTMLElement>(".image")!;
    expect(container.style.display).toBe("");
    stub(img, { left: 1100, top: 50, width: 400, height: 600 });
    await frames();
    expect(container.style.display).toBe("none");
  });

  it("renders text as text, never as markup", async () => {
    const { jobId } = await started();
    handleImageMessage({ type: "llmt-image-region", jobId, region: region({ text: "<img src=x onerror=alert(1)>" }) }, () => {});
    expect(regions()[0]!.querySelector("img")).toBeNull();
    expect(regions()[0]!.textContent).toBe("<img src=x onerror=alert(1)>");
  });

  it("marks vertical regions", async () => {
    const { jobId } = await started();
    handleImageMessage({ type: "llmt-image-region", jobId, region: region({ vertical: true }) }, () => {});
    expect(regions()[0]!.classList.contains("vertical")).toBe(true);
  });

  describe("line breaks", () => {
    const words = (text: string, lang: string) => [...new Intl.Segmenter(lang, { granularity: "word" }).segment(text)].map((s) => s.segment);
    /** The text between <wbr>s: the pieces a line may break between. */
    const pieces = (e: Element) => e.innerHTML.replaceAll(/<span class="tcy">(.*?)<\/span>/g, "$1").split("<wbr>");

    async function draw(over: Partial<ImageRegion>) {
      const { jobId } = await started();
      handleImageMessage({ type: "llmt-image-region", jobId, region: region(over) }, () => {});
      return regions()[0]!;
    }

    it("breaks vertical zh-TW only between words, and sets lang", async () => {
      const box = await draw({ vertical: true, text: "是魔法收集之旅嗎。" });
      expect(box.lang).toBe("zh-TW");
      expect(box.textContent).toBe("是魔法收集之旅嗎。");
      const got = pieces(box.querySelector(".t")!);
      expect(got.join("")).toBe("是魔法收集之旅嗎。");
      // No break inside a word the Segmenter finds; punctuation stays with the word before it.
      for (const w of words("是魔法收集之旅嗎。", "zh-TW").filter((w) => w.length > 1)) expect(got.some((p) => p.includes(w))).toBe(true);
      expect(got.length).toBeGreaterThan(1);
      expect(got.at(-1)).toMatch(/。$/);
    });

    it("keeps the tate-chu-yoko run for digits inside the segmented text", async () => {
      const box = await draw({ vertical: true, text: "第50話" });
      expect(box.querySelector(".tcy")?.textContent).toBe("50");
      expect(box.querySelector(".t wbr")).not.toBeNull();
    });

    it("keeps an opening bracket with the word after it", async () => {
      const got = pieces((await draw({ text: "他說「你好」" })).querySelector(".t")!);
      expect(got.every((p) => !p.endsWith("「"))).toBe(true);
    });

    it("leaves English text readable and breaks only at spaces", async () => {
      const box = await draw({ text: "Hello brave world", lang: "en" });
      expect(box.textContent).toBe("Hello brave world");
      expect(box.lang).toBe("en");
    });

    it("falls back to the plain text without Intl.Segmenter", async () => {
      vi.spyOn(Intl, "Segmenter").mockImplementation(() => {
        throw new Error("unsupported");
      });
      const box = await draw({ text: "是魔法收集之旅嗎。" });
      expect(box.querySelector("wbr")).toBeNull();
      expect(box.textContent).toBe("是魔法收集之旅嗎。");
    });
  });

  it("lets clicks through the boxes to the page", async () => {
    const { jobId } = await started();
    handleImageMessage({ type: "llmt-image-region", jobId, region: region() }, () => {});
    expect(document.querySelector("llmt-image-layer")).not.toBeNull();
    // The host is pointer-events:none and only the chip opts back in.
    const css = layer()!.querySelector("style")!.textContent!;
    expect(css).toMatch(/:host \{[^}]*pointer-events: none/);
    expect(css).toMatch(/\.chip \{[^}]*pointer-events: auto/);
    expect(css).not.toMatch(/\.region \{[^}]*pointer-events: auto/);
  });
});

describe("chip", () => {
  async function translated(partial = false) {
    addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    const { jobId } = await ok();
    handleImageMessage({ type: "llmt-image-captured", jobId }, () => {});
    handleImageMessage({ type: "llmt-image-region", jobId, region: region() }, () => {});
    handleImageMessage({ type: "llmt-image-region", jobId, region: region({ box: [0.1, 0.5, 0.5, 0.7] }) }, () => {});
    handleImageMessage({ type: "llmt-image-end", jobId, count: 2, partial, uiLanguage: "auto" }, () => {});
    return jobId;
  }

  it("counts the regions when done", async () => {
    await translated();
    expect(chipText()).toBe("已翻譯 2 處文字");
  });

  it("says when only the visible part of the image was translated", async () => {
    await translated(true);
    expect(chipText()).toBe("已翻譯 2 處文字（僅可見部分）");
  });

  it("toggles between the original and the translation", async () => {
    await translated();
    const toggle = layer()!.querySelector<HTMLButtonElement>(".chip button")!;
    expect(toggle.textContent).toBe("顯示原圖");
    toggle.click();
    expect(layer()!.querySelector(".image")!.classList.contains("original")).toBe(true);
    expect(toggle.textContent).toBe("顯示翻譯");
    toggle.click();
    expect(layer()!.querySelector(".image")!.classList.contains("original")).toBe(false);
  });

  it("says so when no text was found, with nothing to toggle", async () => {
    addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    const { jobId } = await ok();
    handleImageMessage({ type: "llmt-image-end", jobId, count: 0, partial: false, uiLanguage: "auto" }, () => {});
    expect(chipText()).toBe("沒有找到文字");
    expect(layer()!.querySelector<HTMLButtonElement>(".chip button")!.hidden).toBe(true);
  });

  it("the remove button takes the overlay and the layer away", async () => {
    await translated();
    layer()!.querySelectorAll<HTMLButtonElement>(".chip button")[1]!.click();
    expect(document.querySelector("llmt-image-layer")).toBeNull();
  });

  it("keeps chip clicks from reaching the page", async () => {
    await translated();
    const onPage = vi.fn();
    document.addEventListener("click", onPage);
    layer()!.querySelector<HTMLButtonElement>(".chip button")!.click();
    document.removeEventListener("click", onPage);
    expect(onPage).not.toHaveBeenCalled();
  });
});

describe("errors", () => {
  const toast = () => document.querySelector("llmt-toast")?.shadowRoot ?? null;

  it("a failed job shows a failed chip and a notice with the reason", async () => {
    addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    const { jobId } = await ok();
    handleImageMessage({ type: "llmt-image-captured", jobId }, () => {});
    handleImageMessage({ type: "llmt-image-end", jobId, count: 0, partial: false, error: { message: "超過速率限制", settings: false }, uiLanguage: "auto" }, () => {});
    expect(chipText()).toBe("翻譯失敗");
    expect(toast()?.querySelector(".msg")?.textContent).toBe("無法翻譯這張圖片：超過速率限制");
    expect(toast()?.querySelector(".action")).toBeNull();
  });

  it("a notice without a job (no key, iframe) is only a notice, with 開啟設定 when the fix is in settings", () => {
    handleImageMessage(
      { type: "llmt-image-end", jobId: "", count: 0, partial: false, error: { message: "需要 key", settings: true }, uiLanguage: "auto" },
      () => {},
    );
    expect(layer()).toBeNull();
    expect(toast()?.querySelector(".msg")?.textContent).toBe("無法翻譯這張圖片：需要 key");
    expect(toast()?.querySelector(".action")?.textContent).toBe("開啟設定");
  });

  it("words the notice in the UI language the job was started with, not the browser's", () => {
    handleImageMessage(
      { type: "llmt-image-end", jobId: "", count: 0, partial: false, error: { message: "x", settings: false }, uiLanguage: "en" },
      () => {},
    );
    expect(toast()?.querySelector(".msg")?.textContent).toBe("Can't translate this image: x");
    setUiLanguage("auto");
  });

  it("ignores the end of a job that was replaced or removed", async () => {
    handleImageMessage({ type: "llmt-image-end", jobId: "img-999", count: 1, partial: false, uiLanguage: "auto" }, () => {});
    handleImageMessage(
      { type: "llmt-image-end", jobId: "img-999", count: 0, partial: false, error: { message: "x", settings: false }, uiLanguage: "auto" },
      () => {},
    );
    expect(toast()).toBeNull();
  });
});

describe("cleanup", () => {
  it("removes the overlay when the image's src changes", async () => {
    const img = addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    await ok();
    expect(layer()).not.toBeNull();
    img.src = "https://img.test/page-2.png";
    await frames();
    expect(document.querySelector("llmt-image-layer")).toBeNull();
  });

  it("notices a new src at once, while the browser still reports the old file as currentSrc", async () => {
    const img = addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    Object.defineProperty(img, "currentSrc", { get: () => SRC }); // updated only after the new file loads
    await ok();
    img.src = "https://img.test/page-2.png";
    await frames();
    expect(layer()).toBeNull();
  });

  it("keeps the overlay through class and style changes that leave the picture alone", async () => {
    const img = addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    await ok();
    img.className = "zoomed";
    img.style.opacity = "0.9";
    await frames();
    expect(layer()).not.toBeNull();
  });

  it("removes a background picture's overlay when its background-image changes, not when other styles do", async () => {
    const div = addBackground("https://img.test/p1.png", { left: 0, top: 0, width: 300, height: 425 });
    const r = await locateTarget({ kind: "visible" });
    expect(r.ok).toBe(true);
    div.style.opacity = "0.5";
    div.className = "turning";
    await frames();
    expect(layer()).not.toBeNull();
    div.style.backgroundImage = 'url("https://img.test/p2.png")';
    await frames();
    expect(layer()).toBeNull();
  });

  it("removes a canvas's overlay when the canvas is resized", async () => {
    const canvas = addCanvas({ left: 0, top: 0, width: 300, height: 425 });
    await locateTarget({ kind: "visible" });
    canvas.width = 640;
    await frames();
    expect(layer()).toBeNull();
  });

  it("removes the overlay when the image leaves the DOM", async () => {
    const img = addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    await ok();
    img.remove();
    await frames();
    expect(document.querySelector("llmt-image-layer")).toBeNull();
  });

  it("follows an element that moves with no scroll or resize event", async () => {
    const img = addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    await ok();
    stub(img, { left: 10, top: 20, width: 200, height: 300 });
    await frames();
    const container = layer()!.querySelector<HTMLElement>(".image")!;
    expect(container.style.left).toBe("10px");
    expect(container.style.top).toBe("20px");
    expect(container.style.width).toBe("200px");
  });

  it("writes nothing to the page's layer while the element stands still", async () => {
    addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    await ok();
    await frames();
    const container = layer()!.querySelector<HTMLElement>(".image")!;
    container.style.left = "999px"; // a sentinel: an unconditional rewrite would reset it
    await frames();
    expect(container.style.left).toBe("999px");
  });

  it("stops looking once the last overlay is gone", async () => {
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const img = addImage(SRC, { left: 100, top: 50, width: 400, height: 600 });
    await ok();
    img.remove();
    await frames();
    raf.mockClear();
    await frames();
    expect(raf).not.toHaveBeenCalled();
  });
});
