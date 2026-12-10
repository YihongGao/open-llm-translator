import { describe, expect, it } from "vitest";
import {
  bubbleBackground,
  coverFor,
  cropFor,
  isVertical,
  padFor,
  pickFill,
  sentSize,
  regionPlacer,
  snapToText,
  toImageFractions,
  type Rgb,
} from "../src/background/image-geometry";

const viewport = { width: 1000, height: 800 };

describe("cropFor", () => {
  it("is the visible rect itself at 1x", () => {
    expect(cropFor({ x: 100, y: 50, width: 400, height: 600 }, viewport, { width: 1000, height: 800 })).toEqual({
      x: 100, y: 50, width: 400, height: 600,
    });
  });

  it("scales by the screenshot's size, so devicePixelRatio 2 doubles the crop", () => {
    expect(cropFor({ x: 100, y: 50, width: 400, height: 600 }, viewport, { width: 2000, height: 1600 })).toEqual({
      x: 200, y: 100, width: 800, height: 1200,
    });
  });

  it("handles page zoom: 150% zoom shrinks the CSS viewport, the screenshot keeps its pixels", () => {
    // 1500x1200 device px showing a 1000x800 CSS px viewport.
    const crop = cropFor({ x: 10, y: 10, width: 100, height: 100 }, viewport, { width: 1500, height: 1200 });
    expect(crop).toEqual({ x: 15, y: 15, width: 150, height: 150 });
  });

  it("rounds outward so no edge of the image is cut, and stays inside the screenshot", () => {
    expect(cropFor({ x: 0.4, y: 0.4, width: 10.2, height: 10.2 }, viewport, { width: 1000, height: 800 })).toEqual({
      x: 0, y: 0, width: 11, height: 11,
    });
    const edge = cropFor({ x: 900, y: 700, width: 100.5, height: 100.5 }, viewport, { width: 1000, height: 800 });
    expect(edge.x + edge.width).toBe(1000);
    expect(edge.y + edge.height).toBe(800);
  });
});

describe("sentSize", () => {
  it("scales a small crop (a low-DPR screenshot) up to a 1024 px long edge", () => {
    expect(sentSize({ width: 533, height: 766 })).toEqual({ width: 713, height: 1024 });
  });

  it("scales a page down to a 1024 px long edge, where the model places boxes best", () => {
    expect(sentSize({ width: 1066, height: 1532 })).toEqual({ width: 713, height: 1024 });
    expect(sentSize({ width: 4096, height: 1024 })).toEqual({ width: 1024, height: 256 });
  });
});

describe("toImageFractions", () => {
  const image = { x: 100, y: 100, width: 400, height: 600 };

  it("maps a box of the sent image onto the image element, padded by 15% per side", () => {
    // The whole image is visible and sent 1:1; the box is 100x100 px at (100,200) in the image.
    const sent = { width: 400, height: 600 };
    const [x0, y0, x1, y1] = toImageFractions([100, 200, 200, 300], sent, image, image);
    expect(x0).toBeCloseTo(85 / 400);
    expect(y0).toBeCloseTo(185 / 600);
    expect(x1).toBeCloseTo(215 / 400);
    expect(y1).toBeCloseTo(315 / 600);
  });

  it("is independent of the downscale: the sent size only sets the pixel unit", () => {
    const a = toImageFractions([100, 200, 200, 300], { width: 400, height: 600 }, image, image);
    const b = toImageFractions([50, 100, 100, 150], { width: 200, height: 300 }, image, image);
    a.forEach((v, i) => expect(b[i]).toBeCloseTo(v));
  });

  it("measures against the whole image when only its lower part was visible", () => {
    // The image's top edge is 100 px above the viewport, so the sent image starts 100 px into it.
    const scrolled = { x: 100, y: -100, width: 400, height: 600 };
    const visible = { x: 100, y: 0, width: 400, height: 500 };
    // Box at the very top of the visible part, 10px tall, in a 1:1 sent image.
    const [, y0, , y1] = toImageFractions([50, 0, 150, 10], { width: 400, height: 500 }, visible, scrolled, 0);
    expect(y0).toBeCloseTo(100 / 600);
    expect(y1).toBeCloseTo(110 / 600);
  });

  it("clamps to the image", () => {
    const sent = { width: 400, height: 600 };
    expect(toImageFractions([0, 0, 40, 60], sent, image, image)).toEqual([0, 0, expect.any(Number), expect.any(Number)]);
    const [, , x1, y1] = toImageFractions([380, 580, 400, 600], sent, image, image);
    expect(x1).toBe(1);
    expect(y1).toBe(1);
  });

  it("follows a zoomed page: the sent image covers the same CSS rect whatever the DPR", () => {
    // Same visible rect, but a 2x screenshot sent at 2x size: same fractions as 1x.
    const one = toImageFractions([100, 200, 200, 300], { width: 400, height: 600 }, image, image);
    const two = toImageFractions([200, 400, 400, 600], { width: 800, height: 1200 }, image, image);
    one.forEach((v, i) => expect(two[i]).toBeCloseTo(v));
  });
});

describe("isVertical", () => {
  it("needs a vertical-capable target language and a clearly tall box", () => {
    expect(isVertical([0, 0, 40, 200], "ja")).toBe(true);
    expect(isVertical([0, 0, 40, 200], "zh-TW")).toBe(true);
    expect(isVertical([0, 0, 40, 200], "zh-CN")).toBe(true);
    expect(isVertical([0, 0, 40, 200], "en")).toBe(false);
    expect(isVertical([0, 0, 40, 200], "ko")).toBe(false);
  });

  it("keeps squarish and wide boxes horizontal", () => {
    expect(isVertical([0, 0, 100, 100], "ja")).toBe(false);
    expect(isVertical([0, 0, 100, 105], "ja")).toBe(false);
    expect(isVertical([0, 0, 200, 40], "ja")).toBe(false);
  });

  it("sets a bubble only somewhat taller than wide vertically", () => {
    expect(isVertical([0, 0, 100, 140], "ja")).toBe(true);
    expect(isVertical([0, 0, 85, 110], "zh-TW")).toBe(true);
  });
});

describe("pickFill", () => {
  const px = (r: number, g: number, b: number): Rgb => [r, g, b];

  it("fills with the background and picks ink that reads on it", () => {
    expect(pickFill(px(250, 250, 250))).toEqual({ fill: "rgb(250, 250, 250)", ink: "#111111" });
    expect(pickFill(px(20, 20, 30)).ink).toBe("#ffffff");
    expect(pickFill(px(255, 220, 0)).ink).toBe("#111111");
    expect(pickFill(px(40, 60, 200)).ink).toBe("#ffffff");
  });
});

describe("bubbleBackground", () => {
  const size = { width: 100, height: 100 };
  /** 100x100 page: `paint(x, y)` gives each pixel's grey level. */
  function page(paint: (x: number, y: number) => number): Uint8ClampedArray {
    const data = new Uint8ClampedArray(100 * 100 * 4);
    for (let y = 0; y < 100; y++)
      for (let x = 0; x < 100; x++) {
        const v = paint(x, y);
        data.set([v, v, v, 255], (y * 100 + x) * 4);
      }
    return data;
  }
  /** Vertical text: black columns 3 px wide every 8 px inside `box`, on `bg`. */
  const text = (x: number, y: number, [x0, y0, x1, y1]: readonly [number, number, number, number], ink: number, bg: number) =>
    x >= x0 && x < x1 && y >= y0 && y < y1 && (x - x0) % 8 < 3 ? ink : bg;

  it("is the bubble's white behind black text", () => {
    const rgba = page((x, y) => (x >= 20 && x < 80 && y >= 20 && y < 80 ? text(x, y, [30, 30, 70, 70], 0, 255) : 128));
    expect(bubbleBackground(rgba, size, [30, 30, 70, 70])).toEqual([255, 255, 255]);
  });

  it("stays white when the box spills past the bubble onto dark artwork (sunday-webry: a black door beside the bubble)", () => {
    // White bubble x 20..60 beside a black panel x 60..100; the model boxed the text out to x 75.
    const rgba = page((x, y) => (x >= 60 ? 20 : text(x, y, [25, 20, 55, 80], 0, 255)));
    expect(bubbleBackground(rgba, size, [25, 15, 75, 85])).toEqual([255, 255, 255]);
  });

  it("is black for white text on a black caption box", () => {
    const rgba = page((x, y) => text(x, y, [20, 20, 80, 80], 255, 0));
    expect(bubbleBackground(rgba, size, [20, 20, 80, 80])).toEqual([0, 0, 0]);
  });

  it("is white for a box with no pixels inside the image", () => {
    expect(bubbleBackground(page(() => 0), size, [120, 120, 130, 130])).toEqual([255, 255, 255]);
  });
});

describe("padFor", () => {
  it("pads tall boxes (vertical text) more on the left and right, where the model cuts columns off", () => {
    expect(padFor([0, 0, 100, 200])).toEqual({ x: 0.3, y: 0.15 });
  });

  it("pads wide and square boxes evenly", () => {
    expect(padFor([0, 0, 200, 100])).toEqual({ x: 0.15, y: 0.15 });
    expect(padFor([0, 0, 100, 100])).toEqual({ x: 0.15, y: 0.15 });
  });

  it("is what toImageFractions applies by default", () => {
    const image = { x: 0, y: 0, width: 1000, height: 1000 };
    const sent = { width: 1000, height: 1000 };
    expect(toImageFractions([400, 300, 500, 500], sent, image, image)).toEqual([0.37, 0.27, 0.53, 0.53]);
  });
});

describe("coverFor", () => {
  const size = { width: 200, height: 200 };
  const white = [255, 255, 255] as const;
  /** Grey artwork (128), a white ellipse bubble with a black outline, black text in its middle. */
  function bubble(): Uint8ClampedArray {
    const data = new Uint8ClampedArray(200 * 200 * 4);
    for (let y = 0; y < 200; y++)
      for (let x = 0; x < 200; x++) {
        const e = ((x - 100) / 28) ** 2 + ((y - 100) / 55) ** 2;
        const text = x >= 85 && x < 115 && y >= 60 && y < 140 && x % 6 < 4;
        const v = e > 1.08 ? 128 : e > 1 || text ? 0 : 255;
        data.set([v, v, v, 255], (y * 200 + x) * 4);
      }
    return data;
  }
  const insideEllipse = ([x, y]: readonly [number, number]) => ((x - 100) / 31) ** 2 + ((y - 100) / 58) ** 2 <= 1;

  it("follows a round bubble instead of covering the artwork outside it", () => {
    const box = [85, 60, 115, 140] as const;
    const { shape } = coverFor(bubble(), size, box, white);
    // The padded rectangle the overlay used before reaches the grey artwork at its corners...
    const [px0, py0] = [85 - 30 * padFor(box).x, 60 - 80 * padFor(box).y];
    expect(insideEllipse([px0, py0])).toBe(false);
    // ...the cover stays inside the bubble.
    expect(shape.every(insideEllipse)).toBe(true);
  });

  it("covers every glyph, and reaches past a column the model's box cut off", () => {
    const tight = [91, 60, 115, 140] as const; // misses the column at x 85..89
    const { shape } = coverFor(bubble(), size, tight, white);
    const xs = shape.map(([x]) => x);
    expect(Math.min(...xs)).toBeLessThanOrEqual(85);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(115);
  });

  it("finds a column far outside a one-column box", () => {
    // The model boxed only the column at x 109..115; the bubble holds columns from x 85 on.
    const { shape } = coverFor(bubble(), size, [109, 60, 115, 140], white);
    expect(Math.min(...shape.map(([x]) => x))).toBeLessThanOrEqual(85);
    expect(shape.every(insideEllipse)).toBe(true);
  });

  it("lays the text out inside the bubble and around the whole text box", () => {
    const box = [85, 60, 115, 140] as const;
    const { text } = coverFor(bubble(), size, box, white);
    expect(text[0]).toBeLessThanOrEqual(85);
    expect(text[2]).toBeGreaterThanOrEqual(115);
    for (const corner of [[text[0], text[1]], [text[2], text[1]], [text[0], text[3]], [text[2], text[3]]] as const)
      expect(insideEllipse(corner)).toBe(true);
  });

  it("cuts a side where the outline has a gap (a spiky burst) back to the padded rectangle", () => {
    const data = bubble();
    // A gap in the outline on the right at y 95..105 opens the bubble onto white artwork beyond it.
    for (let y = 95; y < 106; y++) for (let x = 120; x < 200; x++) data.set([255, 255, 255, 255], (y * 200 + x) * 4);
    const box = [85, 60, 115, 140] as const;
    const { shape } = coverFor(data, size, box, white);
    expect(Math.max(...shape.map(([x]) => x))).toBeLessThanOrEqual(115 + 30 * padFor(box).x + 1);
  });

  it("does not flood the artwork from a box that sticks out of the bubble", () => {
    const data = bubble();
    // White artwork (a road) below the bubble, which the box reaches into.
    for (let y = 160; y < 200; y++) for (let x = 0; x < 200; x++) data.set([255, 255, 255, 255], (y * 200 + x) * 4);
    const { shape } = coverFor(data, size, [85, 60, 115, 175], white);
    // Not even the part of the box on the road: the glyphs are all inside the bubble.
    expect(shape.every(insideEllipse)).toBe(true);
  });

  /** Pixels whose centre the polygon covers (even-odd rule). */
  function covered(shape: readonly (readonly [number, number])[], side = 200): [number, number][] {
    const out: [number, number][] = [];
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const [cx, cy] = [x + 0.5, y + 0.5];
        let inside = false;
        for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
          const [xi, yi] = shape[i]!;
          const [xj, yj] = shape[j]!;
          if (yi > cy !== yj > cy && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) out.push([x, y]);
      }
    return out;
  }
  const onOutline = ([x, y]: [number, number]) => {
    const e = ((x - 100) / 28) ** 2 + ((y - 100) / 55) ** 2; // as bubble() draws it
    return e > 1 && e <= 1.08;
  };

  it("keeps the bubble's outline: it paints no outline pixel (sunday-webry, outlines erased)", () => {
    const { shape } = coverFor(bubble(), size, [85, 60, 115, 140], white);
    const pixels = covered(shape);
    expect(pixels.length).toBeGreaterThan(30 * 80);
    expect(pixels.filter(onOutline)).toEqual([]);
  });

  it("stays inside the bubble when the model's box sticks out of its side onto the artwork", () => {
    const { shape } = coverFor(bubble(), size, [85, 60, 150, 140], white);
    expect(Math.max(...shape.map(([x]) => x))).toBeLessThanOrEqual(128);
  });

  it("lays the text out inside the bubble even when the model's box reaches into its narrow top", () => {
    const { text } = coverFor(bubble(), size, [85, 46, 115, 140], white);
    expect(text[2] - text[0]).toBeGreaterThanOrEqual(30);
    for (const corner of [[text[0], text[1]], [text[2], text[1]], [text[0], text[3]], [text[2], text[3]]] as const)
      expect(((corner[0] - 100) / 28) ** 2 + ((corner[1] - 100) / 55) ** 2).toBeLessThanOrEqual(1);
  });

  it("covers text on a plain page solid, within the padded box", () => {
    // Nothing but paper round it: painting it over hides nothing else.
    const cover = coverFor(new Uint8ClampedArray(200 * 200 * 4).fill(255), size, [85, 60, 115, 140], white);
    expect(cover.bubble).toBe(true);
    const ys = cover.shape.map(([, y]) => y);
    expect(Math.min(...ys)).toBeGreaterThan(40);
    expect(Math.max(...ys)).toBeLessThan(160);
  });

  it("blurs text on light hatching rather than painting it over", () => {
    // No outline: the flood runs off over the hatching on every side. A cover cut at the padded box
    // would hide the hatching, light as it is.
    const data = new Uint8ClampedArray(400 * 400 * 4);
    for (let y = 0; y < 400; y++)
      for (let x = 0; x < 400; x++) {
        const text = x >= 175 && x < 225 && y >= 145 && y < 255 && x % 6 < 4 && y % 8 < 6;
        const v = text ? 0 : (x + y) % 6 < 1 ? 220 : 255;
        data.set([v, v, v, 255], (y * 400 + x) * 4);
      }
    expect(coverFor(data, { width: 400, height: 400 }, [175, 145, 225, 255], white).bubble).toBe(false);
  });

  /** Inside a white ellipse bubble 90x160 in the middle of a 400x400 page, its outline thin and black. */
  const inOpenBubble = ([x, y]: readonly [number, number]) => ((x - 200) / 46) ** 2 + ((y - 200) / 82) ** 2 <= 1;
  /** That bubble on white paper, open at the bottom (x 194..206), with text in [175, 145, 225, 255]. */
  function openBubble(): Uint8ClampedArray {
    const data = new Uint8ClampedArray(400 * 400 * 4);
    for (let y = 0; y < 400; y++)
      for (let x = 0; x < 400; x++) {
        const e = ((x - 200) / 45) ** 2 + ((y - 200) / 80) ** 2;
        const gap = y > 240 && Math.abs(x - 200) < 6;
        const text = x >= 175 && x < 225 && y >= 145 && y < 255 && x % 6 < 4 && y % 8 < 6;
        const v = (e > 1 && e <= 1.08 && !gap) || text ? 0 : 255;
        data.set([v, v, v, 255], (y * 400 + x) * 4);
      }
    return data;
  }

  it("covers a bubble that opens onto the page solid, inside its outline", () => {
    // The flood runs out through the gap and round the outside, but the outline, long and thin,
    // stops the cover (sunday-webry, 2026-12-09: a cover spilling past a bubble onto a girl's hair).
    const cover = coverFor(openBubble(), { width: 400, height: 400 }, [175, 145, 225, 255], white);
    expect(cover.bubble).toBe(true);
    // Past the outline only at the bottom, where it is open.
    expect(covered(cover.shape, 400).filter((p) => !inOpenBubble(p) && p[1] < 240)).toEqual([]);
  });

  it("leaves a panel alone that the page margin's flood runs round", () => {
    // A caption printed on the white margin, x 150..180. To its left a framed panel (x 105..140, grey)
    // stands in the margin, and further left a large dark panel closes the search area.
    const data = new Uint8ClampedArray(200 * 200 * 4);
    for (let y = 0; y < 200; y++)
      for (let x = 0; x < 200; x++) {
        const panel = x >= 105 && x < 140 && y >= 40 && y < 170;
        const text = x >= 150 && x < 180 && y >= 40 && y < 160 && x % 10 < 6 && y % 8 < 6;
        const v = x < 100 ? 20 : panel ? 128 : text ? 0 : 255;
        data.set([v, v, v, 255], (y * 200 + x) * 4);
      }
    const { shape, text } = coverFor(data, size, [150, 40, 180, 160], white);
    // Its white rows above and below the panel may be covered; no pixel of the panel.
    expect(covered(shape).filter(([x, y]) => x >= 105 && x < 140 && y >= 40 && y < 170)).toEqual([]);
    expect(text[0]).toBeGreaterThanOrEqual(140);
  });

  /** White between dark walls at x < 25 and x >= 175, with small glyphs in the box [80, 40, 120, 160]. */
  function panel(dark: (x: number, y: number) => boolean): Uint8ClampedArray {
    const data = new Uint8ClampedArray(200 * 200 * 4);
    for (let y = 0; y < 200; y++)
      for (let x = 0; x < 200; x++) {
        const glyph = x >= 85 && x < 115 && y >= 45 && y < 155 && x % 10 < 6 && y % 8 < 6;
        const v = x < 25 || x >= 175 || glyph || dark(x, y) ? 0 : 255;
        data.set([v, v, v, 255], (y * 200 + x) * 4);
      }
    return data;
  }

  it("cuts artwork out of the cover that reaches in beside the text (a figure in a white panel)", () => {
    // Narrower than a glyph gap from the text, so the cover's rows would reach across it.
    const data = panel((x, y) => x >= 125 && x < 160 && y >= 60 && y < 140);
    const cover = coverFor(data, size, [80, 40, 120, 160], white);
    expect(cover.bubble).toBe(true);
    expect(covered(cover.shape).filter(([x, y]) => x >= 125 && x < 160 && y >= 60 && y < 140)).toEqual([]);
  });

  it("is no bubble where artwork reaches into the middle of the text", () => {
    // An outline of the artwork (a strand of hair, 3 px thick) runs right across the text.
    const data = panel((x, y) => y > 20 && y < 180 && Math.abs(x - 40 - ((y - 20) * 120) / 160) < 2);
    expect(coverFor(data, size, [80, 40, 120, 160], white).bubble).toBe(false);
  });

  it("is no bubble where the flood runs on into a near colour (skin beside a bubble on a colour page)", () => {
    // Beside the text the paper turns skin-coloured, within the flood's tolerance of white. The rest of
    // the panel is plain paper, so the flood as a whole is flat; what the cover would paint over is not.
    const data = panel(() => false);
    for (let y = 40; y < 160; y++)
      for (let x = 120; x < 175; x++) if (data[(y * 200 + x) * 4] === 255) data.set([255, 222, 207, 255], (y * 200 + x) * 4);
    expect(coverFor(data, size, [80, 40, 120, 160], white).bubble).toBe(false);
  });

  /** Two columns of glyphs 8 px wide, 12 px apart, in the box [180, 145, 208, 255]. */
  const glyphAt = (x: number, y: number) => x >= 180 && x < 208 && y >= 145 && y < 255 && (x - 180) % 20 < 8 && y % 10 < 8;
  /** Hatching within the flood's tolerance of white, with openBubble()'s bubble on it, open at the bottom through a gap 6 px wide. */
  function bubbleOnHatching(gap = true): Uint8ClampedArray {
    const data = new Uint8ClampedArray(400 * 400 * 4);
    for (let y = 0; y < 400; y++)
      for (let x = 0; x < 400; x++) {
        const e = ((x - 200) / 45) ** 2 + ((y - 200) / 80) ** 2;
        const open = gap && y > 240 && Math.abs(x - 200) < 3;
        const text = glyphAt(x, y);
        const v = (e > 1 && e <= 1.08 && !open) || text ? 0 : e > 1.08 && (x + y) % 3 < 1 ? 210 : 255;
        data.set([v, v, v, 255], (y * 400 + x) * 4);
      }
    return data;
  }

  it("covers a bubble the model saw, whose outline opens onto light hatching, inside its outline", () => {
    // Through the gap the flood runs out over the hatching, so on pixels alone this is text on art.
    const data = bubbleOnHatching();
    const box = [180, 145, 208, 255] as const;
    expect(coverFor(data, { width: 400, height: 400 }, box, white).bubble).toBe(false);
    const cover = coverFor(data, { width: 400, height: 400 }, box, white, "bubble");
    expect(cover.bubble).toBe(true);
    const pixels = covered(cover.shape, 400);
    expect(pixels.filter((p) => !inOpenBubble(p))).toEqual([]);
    // Every glyph is under it.
    const under = new Set(pixels.map(([x, y]) => y * 400 + x));
    for (let y = 145; y < 255; y++) for (let x = 180; x < 208; x++) if (glyphAt(x, y)) expect(under.has(y * 400 + x)).toBe(true);
  });

  it("cuts the flood where it runs out through a narrow gap, even where the model's box reaches past it", () => {
    // The box sticks out over the right of the outline, which has a gap 6 px high at y 197..202.
    const data = bubbleOnHatching();
    for (let y = 197; y < 203; y++) for (let x = 238; x < 252; x++) if (data[(y * 400 + x) * 4] === 0) data.set([255, 255, 255, 255], (y * 400 + x) * 4);
    const cover = coverFor(data, { width: 400, height: 400 }, [180, 145, 250, 255], white, "bubble");
    expect(cover.bubble).toBe(true);
    expect(covered(cover.shape, 400).filter((p) => !inOpenBubble(p))).toEqual([]);
  });

  it("blurs where the model saw a bubble but its box holds next to no text (the box is off the bubble)", () => {
    // Hatching and one speck of ink: no bubble, nor text, to cover.
    const data = new Uint8ClampedArray(400 * 400 * 4);
    for (let i = 0; i < 400 * 400; i++) {
      const [x, y] = [i % 400, Math.floor(i / 400)];
      const v = x >= 198 && x < 201 && y >= 198 && y < 201 ? 0 : (x + y) % 6 < 1 ? 220 : 255;
      data.set([v, v, v, 255], i * 4);
    }
    expect(coverFor(data, { width: 400, height: 400 }, [175, 145, 225, 255], white, "bubble").bubble).toBe(false);
  });

  it("keeps the cover finite where rows of the flood are cut off from the text", () => {
    // A bar from the right wall across the box's middle: the flood goes round it on the left, so its rows
    // there hold no flood over the middle of the box.
    const data = panel((x, y) => x >= 50 && y >= 95 && y < 110);
    const { shape, text } = coverFor(data, size, [80, 40, 120, 160], white);
    expect(shape.flat().every(Number.isFinite)).toBe(true);
    expect(text.every(Number.isFinite)).toBe(true);
  });

  it("is no bubble where a closed area of one colour is textured (a tree trunk on a colour cover)", () => {
    // The bubble's shape, closed by its outline, but its inside is bark: within the flood's tolerance
    // of the colour everywhere, yet rough.
    const data = bubble();
    for (let i = 0; i < data.length; i += 4)
      if (data[i] === 255) data.set((i / 4) % 3 ? [230, 130, 60, 255] : [190, 100, 30, 255], i);
    const cover = coverFor(data, size, [85, 60, 115, 140], [190, 100, 30]);
    expect(cover.bubble).toBe(false);
  });

  it("is no bubble where the flood of the colour stays in scraps (colour artwork)", () => {
    // Dark artwork with small green specks: the flood from the box never leaves the search area, but
    // reaches only the specks.
    const data = new Uint8ClampedArray(200 * 200 * 4);
    for (let y = 0; y < 200; y++)
      for (let x = 0; x < 200; x++) data.set(x % 6 < 3 && y % 6 < 3 ? [60, 140, 60, 255] : [10, 30, 10, 255], (y * 200 + x) * 4);
    const cover = coverFor(data, size, [85, 60, 115, 140], [60, 140, 60]);
    expect(cover.bubble).toBe(false);
    expect(cover.text[0]).toBeLessThan(85); // the padded rectangle, not a scrap
  });

  it("covers text on open coloured artwork with a rounded rectangle, not a ragged shape", () => {
    // Textured green artwork, every pixel within the flood's tolerance: it runs out of the search
    // area on every side.
    const data = new Uint8ClampedArray(200 * 200 * 4);
    for (let i = 0; i < 200 * 200; i++) data.set(i % 2 ? [20, 100, 20, 255] : [60, 140, 60, 255], i * 4);
    const box = [85, 60, 115, 140] as const;
    const { shape, text } = coverFor(data, size, box, [60, 140, 60]);
    const [xs, ys] = [shape.map(([x]) => x), shape.map(([, y]) => y)];
    expect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]).toEqual([...text]);
    // Rounded: no vertex sits on a corner of the rectangle.
    expect(shape.some(([x, y]) => (x === text[0] || x === text[2]) && (y === text[1] || y === text[3]))).toBe(false);
  });

  it("without an outline (text on open white), stays within the padded rectangle", () => {
    const data = new Uint8ClampedArray(200 * 200 * 4).fill(255);
    const box = [85, 60, 115, 140] as const;
    const { shape } = coverFor(data, size, box, white);
    const pad = padFor(box);
    for (const [x, y] of shape) {
      expect(x).toBeGreaterThanOrEqual(85 - 30 * pad.x - 1);
      expect(x).toBeLessThanOrEqual(115 + 30 * pad.x + 1);
      expect(y).toBeGreaterThanOrEqual(60 - 80 * pad.y - 1);
      expect(y).toBeLessThanOrEqual(140 + 80 * pad.y + 1);
    }
  });

  /** Two text blocks in one flood, of glyphs 5 px square: own at x 155..183, y 100..198 (the box), the other at x 228..236, y 130..170. */
  function twoTexts(inBubble: (x: number, y: number) => number): Uint8ClampedArray {
    const own = (x: number, y: number) => x >= 155 && x < 183 && (x - 155) % 10 < 5 && y >= 100 && y < 198;
    const glyph = (x: number, y: number) => y % 10 < 5 && (own(x, y) || (x >= 228 && x < 236 && y >= 130 && y < 170));
    const data = new Uint8ClampedArray(400 * 400 * 4);
    for (let y = 0; y < 400; y++)
      for (let x = 0; x < 400; x++) {
        const e = inBubble(x, y);
        const v = e > 1.15 ? 128 : e > 1 || glyph(x, y) ? 0 : 255;
        data.set([v, v, v, 255], (y * 400 + x) * 4);
      }
    return data;
  }
  const ownBox = [155, 100, 183, 198] as const;
  const otherBox = [226, 128, 238, 172] as const;
  const ownGlyphsUnder = (shape: readonly (readonly [number, number])[]) => {
    const under = new Set(covered(shape, 400).map(([x, y]) => y * 400 + x));
    for (let y = 100; y < 198; y++) for (let x = 155; x < 183; x++) if (y % 10 < 5 && (x - 155) % 10 < 5) expect(under.has(y * 400 + x)).toBe(true);
  };
  /** そうか beside そう見えるか: two bubbles joined at a neck about x 207. */
  const joined = (x: number, y: number) => Math.min(((x - 170) / 40) ** 2 + ((y - 150) / 65) ** 2, ((x - 236) / 28) ** 2 + ((y - 150) / 50) ** 2);

  it("covers only its own half of two bubbles joined into one, whose other half another region holds", () => {
    // The user's report, 2026-12-09: そうか beside そう見えるか, both translations in one half.
    const cover = coverFor(twoTexts(joined), { width: 400, height: 400 }, ownBox, white, "bubble", [otherBox]);
    expect(cover.bubble).toBe(true);
    expect(cover.unclaimed).toEqual([]);
    expect(covered(cover.shape, 400).filter(([x]) => x >= 210)).toEqual([]);
    ownGlyphsUnder(cover.shape);
  });

  it("covers both halves when no region holds the other half's text, and says so", () => {
    // The user's report, 2026-12-09: それでは and お先に as one region boxed on the upper half; お先に was left.
    const cover = coverFor(twoTexts(joined), { width: 400, height: 400 }, ownBox, white, "bubble");
    expect(cover.unclaimed.map((b) => b.box)).toEqual([[228, 130, 236, 165]]);
    expect(Math.max(...cover.shape.map(([x]) => x))).toBeGreaterThanOrEqual(236);
  });

  it("lays two regions out apart in one round bubble that holds both", () => {
    // The user's report, 2026-12-09: 聖都による事が… and 私の墓に… as two regions, laid out over each other.
    const round = (x: number, y: number) => ((x - 195) / 60) ** 2 + ((y - 150) / 70) ** 2;
    const data = twoTexts(round);
    const size = { width: 400, height: 400 };
    const a = coverFor(data, size, ownBox, white, "bubble", [otherBox]);
    const b = coverFor(data, size, otherBox, white, "bubble", [ownBox]);
    expect(a.text[2]).toBeLessThanOrEqual(b.text[0]);
    ownGlyphsUnder(a.shape);
  });

  describe("regionPlacer", () => {
    const size = { width: 400, height: 400 };

    it("draws a region at once when its bubble holds no other text", () => {
      const placer = regionPlacer<string>(bubbleOnHatching(false), size);
      expect(placer.add("a", [180, 145, 208, 255], "bubble").map((p) => p.region)).toEqual(["a"]);
      expect(placer.end()).toEqual([]);
    });

    it("holds a region whose bubble holds other text until the region holding that text comes, then splits the bubble", () => {
      const placer = regionPlacer<string>(twoTexts(joined), size);
      expect(placer.add("a", ownBox, "bubble")).toEqual([]);
      const ready = placer.add("b", otherBox, "bubble");
      expect(ready.map((p) => p.region).sort()).toEqual(["a", "b"]);
      const a = ready.find((p) => p.region === "a")!;
      expect(covered(a.cover.shape, 400).filter(([x]) => x >= 210)).toEqual([]);
      expect(placer.end()).toEqual([]);
    });

    it("at the end, draws a held region over text no region came for, as its own", () => {
      const placer = regionPlacer<string>(twoTexts(joined), size);
      expect(placer.add("a", ownBox, "bubble")).toEqual([]);
      const [a] = placer.end();
      expect(a!.region).toBe("a");
      expect(Math.max(...a!.cover.shape.map(([x]) => x))).toBeGreaterThanOrEqual(236);
      // Past the neck: the box does not grow round it (a face beyond a gap in the outline would be covered).
      expect(a!.box).toEqual(ownBox);
    });

    it("covers each bubble of a region boxed over two bubbles and the artwork between, instead of blurring it all", () => {
      // The user's report, 2026-12-09: それにハイターには… and 死なれる前に… as one region, a face between them, blurred whole.
      const a = (x: number, y: number) => x >= 75 && x < 105 && (x - 75) % 10 < 5 && y >= 160 && y < 240 && y % 10 < 5;
      const b = (x: number, y: number) => x >= 280 && x < 320 && (x - 280) % 10 < 5 && y >= 140 && y < 260 && y % 10 < 5;
      const data = new Uint8ClampedArray(400 * 400 * 4);
      for (let y = 0; y < 400; y++)
        for (let x = 0; x < 400; x++) {
          const ea = ((x - 90) / 40) ** 2 + ((y - 200) / 60) ** 2;
          const eb = ((x - 300) / 50) ** 2 + ((y - 200) / 80) ** 2;
          const inA = ea <= 1, inB = eb <= 1;
          const outline = (!inA && ea <= 1.15) || (!inB && eb <= 1.15);
          // An eye in the face between them: a white patch round a few dark blobs, which is no bubble.
          const ee = ((x - 150) / 22) ** 2 + ((y - 232) / 16) ** 2;
          const pupil = (Math.abs(x - 142) < 4 || Math.abs(x - 158) < 4) && (Math.abs(y - 227) < 3 || Math.abs(y - 237) < 3);
          const v = inA ? (a(x, y) ? 0 : 255) : inB ? (b(x, y) ? 0 : 255) : outline ? 0 : ee <= 1 ? (pupil ? 0 : 255) : ee <= 1.15 || x % 7 === 0 ? 0 : 140;
          data.set([v, v, v, 255], (y * 400 + x) * 4);
        }
      const placer = regionPlacer<string>(data, size);
      const [p] = [...placer.add("ab", [70, 150, 270, 250], "bubble"), ...placer.end()];
      expect(p!.cover.bubble).toBe(true);
      expect(p!.more).toHaveLength(1);
      const under = (shape: readonly (readonly [number, number])[]) => new Set(covered(shape, 400).map(([x, y]) => y * 400 + x));
      const [main, other] = [under(p!.cover.shape), under(p!.more[0]!.cover.shape)];
      // The translation goes in the bubble with more text; the other is covered too; the artwork is not.
      for (let y = 140; y < 260; y++) for (let x = 280; x < 320; x++) if (b(x, y)) expect(main.has(y * 400 + x)).toBe(true);
      for (let y = 160; y < 240; y++) for (let x = 75; x < 105; x++) if (a(x, y)) expect(other.has(y * 400 + x)).toBe(true);
      for (const k of [232 * 400 + 150, 200 * 400 + 190, 170 * 400 + 220]) expect(main.has(k) || other.has(k)).toBe(false);
    });

    it("at the end, grows the box round its own text beside it in the bubble, which is then covered", () => {
      // The user's report, 2026-12-09: ではひとつ頼みごとを beside 弟子を取りませんか, one region boxed on the
      // second; the top of the first stayed uncovered.
      const beside = (x: number, y: number) => x >= 210 && x < 230 && (x - 210) % 10 < 5 && y >= 105 && y < 140 && y % 10 < 5;
      const own = (x: number, y: number) => x >= 155 && x < 203 && (x - 155) % 10 < 5 && y >= 160 && y < 260 && y % 10 < 5;
      const data = new Uint8ClampedArray(400 * 400 * 4);
      for (let y = 0; y < 400; y++)
        for (let x = 0; x < 400; x++) {
          const e = ((x - 195) / 90) ** 2 + ((y - 180) / 125) ** 2;
          const v = e > 1.15 ? 128 : e > 1 || own(x, y) || beside(x, y) ? 0 : 255;
          data.set([v, v, v, 255], (y * 400 + x) * 4);
        }
      const placer = regionPlacer<string>(data, size);
      expect(placer.add("a", [155, 160, 203, 260], "bubble")).toEqual([]);
      const [a] = placer.end();
      const under = new Set(covered(a!.cover.shape, 400).map(([x, y]) => y * 400 + x));
      for (let y = 105; y < 140; y++) for (let x = 210; x < 230; x++) if (beside(x, y)) expect(under.has(y * 400 + x)).toBe(true);
    });
  });

  describe("snapToText", () => {
    const big = { width: 400, height: 400 };
    /** The glyphs' bounds in bubbleOnHatching(). */
    const glyphs = [180, 145, 208, 255] as const;

    it("moves a box the model put beside its bubble onto the text, which is then covered", () => {
      // sunday-webry, 2026-12-09: a box 20 px beside its text, on hatching, blurred the hatching and left the text.
      const data = bubbleOnHatching(false);
      const beside = [250, 150, 300, 250] as const;
      expect(coverFor(data, big, beside, white, "bubble").bubble).toBe(false);
      const box = snapToText(data, big, beside, white, "bubble");
      expect(box).toEqual(glyphs);
      const cover = coverFor(data, big, box, white, "bubble");
      expect(cover.bubble).toBe(true);
      const under = new Set(covered(cover.shape, 400).map(([x, y]) => y * 400 + x));
      for (let y = 145; y < 255; y++) for (let x = 180; x < 208; x++) if (glyphAt(x, y)) expect(under.has(y * 400 + x)).toBe(true);
    });

    it("grows a box that cuts off the end of its text to take it in", () => {
      expect(snapToText(bubbleOnHatching(), big, [178, 140, 212, 230], white, "bubble")).toEqual([178, 140, 212, 255]);
    });

    it("keeps a box that holds its text", () => {
      expect(snapToText(bubbleOnHatching(), big, [176, 140, 212, 258], white, "bubble")).toEqual([176, 140, 212, 258]);
    });

    it("keeps the box of text on artwork, where artwork reads as glyphs", () => {
      expect(snapToText(bubbleOnHatching(false), big, [250, 150, 300, 250], white, "art")).toEqual([250, 150, 300, 250]);
      expect(snapToText(bubbleOnHatching(false), big, [250, 150, 300, 250], white, null)).toEqual([250, 150, 300, 250]);
    });

    /** bubbleOnHatching() with `n` dark 8x8 scraps of artwork in the box beside the bubble. */
    function withScraps(n: number): Uint8ClampedArray {
      const data = bubbleOnHatching(false);
      for (let k = 0; k < n; k++)
        for (let y = 160 + (k >> 1) * 20; y < 168 + (k >> 1) * 20; y++) for (let x = 260 + (k & 1) * 20; x < 268 + (k & 1) * 20; x++) data.set([0, 0, 0, 255], (y * 400 + x) * 4);
      return data;
    }

    it("moves a box off scraps of artwork onto the text in the bubble beside it", () => {
      // The user's report, 2026-12-09: a box on a priest's face, whose lines held it there, blurred.
      expect(snapToText(withScraps(2), big, [250, 150, 300, 250], white, "bubble")).toEqual(glyphs);
    });

    it("keeps a box that holds about as much ink as the text beside it", () => {
      expect(snapToText(withScraps(8), big, [250, 150, 300, 250], white, "bubble")).toEqual([250, 150, 300, 250]);
    });

    it("does not move a box onto text another region already holds", () => {
      // The user's report, 2026-12-09: two translations in one bubble, the other bubble left as it was.
      const other = [176, 140, 212, 258] as const;
      expect(snapToText(bubbleOnHatching(false), big, [250, 150, 300, 250], white, "bubble", [other])).toEqual([250, 150, 300, 250]);
    });

    it("does not move a box onto text whose bubble the pixels do not show (one open onto the hatching)", () => {
      expect(snapToText(bubbleOnHatching(), big, [250, 150, 300, 250], white, "bubble")).toEqual([250, 150, 300, 250]);
    });

    it("keeps a box when the block it would take is far larger (artwork read as glyphs)", () => {
      // A box on one glyph of the block: moved, it would be over 2.5 times its size.
      expect(snapToText(bubbleOnHatching(), big, [180, 145, 190, 165], white, "bubble")).toEqual([180, 145, 190, 165]);
    });
  });
});
