// Coordinate maths for image translation, kept free of canvas and chrome APIs.
//
// Three spaces are involved:
//   - CSS px of the viewport (what getBoundingClientRect reports),
//   - device px of the screenshot (CSS px x devicePixelRatio x page zoom),
//   - px of the image that is sent to the model (the crop, downscaled).
// The screenshot's size relative to the viewport gives the first scale, so DPR
// and zoom need no separate handling.

import type { ViewRect } from "../shared/messages";
import type { Surface } from "./image-protocol";

export interface Size {
  width: number;
  height: number;
}

/** A ViewRect in device px of the screenshot. */
export type Crop = ViewRect;

/** Part of the screenshot that shows `visible`, in device px, clamped to the screenshot. */
export function cropFor(visible: ViewRect, viewport: Size, bitmap: Size): Crop {
  const sx = bitmap.width / viewport.width;
  const sy = bitmap.height / viewport.height;
  const x0 = Math.max(0, Math.floor(visible.x * sx));
  const y0 = Math.max(0, Math.floor(visible.y * sy));
  const x1 = Math.min(bitmap.width, Math.ceil((visible.x + visible.width) * sx));
  const y1 = Math.min(bitmap.height, Math.ceil((visible.y + visible.height) * sy));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

/**
 * Long edge of the image sent to the model. Measured on a manga episode (16 pages,
 * Sonnet 5.5): at 1024 px the boxes land on their bubbles; at the full ~1500 px or at
 * 768 px many land beside them, on the artwork. A 766 px page scaled up to 1024 did as
 * well as a sharp one, so the pixel size counts, not the detail. ~1.4k input tokens.
 */
export const SENT_LONG_EDGE = 1024;

/** Size of the image sent to the model: the crop scaled, up or down, to a long edge of `SENT_LONG_EDGE`. */
export function sentSize(crop: Size): Size {
  const scale = SENT_LONG_EDGE / Math.max(crop.width, crop.height);
  return { width: Math.max(1, Math.round(crop.width * scale)), height: Math.max(1, Math.round(crop.height * scale)) };
}

/** Per side, as a share of the box's own width/height. Measured boxes are slightly tight (spike, 2026-11). */
export const BOX_PAD = 0.15;

/**
 * Horizontal padding for boxes taller than wide (vertical source text). On
 * vertical Japanese the model's boxes often leave the first or last column
 * outside (Sonnet 5.5, mangaz, 2026-11-27); 15% was not enough to cover it.
 */
export const TALL_BOX_PAD_X = 0.3;

export interface Pad {
  x: number;
  y: number;
}

/** Padding per side for a box in px: wider for tall boxes, whose columns the model tends to cut off. */
export function padFor(pxBox: readonly [number, number, number, number]): Pad {
  const [x0, y0, x1, y1] = pxBox;
  return { x: y1 - y0 >= 1.1 * (x1 - x0) ? TALL_BOX_PAD_X : BOX_PAD, y: BOX_PAD };
}

/** Padding of the outline the fill colour is sampled on. */
export const SAMPLE_PAD = 0.08;

const asPad = (pad: number | Pad): Pad => (typeof pad === "number" ? { x: pad, y: pad } : pad);

/**
 * A box in the sent image (px) as a padded box in fractions (0-1) of the image
 * element's box. The sent image shows `visible`; `image` is the whole element.
 */
export function toImageFractions(
  pxBox: readonly [number, number, number, number],
  sent: Size,
  visible: ViewRect,
  image: ViewRect,
  pad: number | Pad = padFor(pxBox),
): [number, number, number, number] {
  const [x0, y0, x1, y1] = pxBox;
  const p = asPad(pad);
  const dx = (x1 - x0) * p.x;
  const dy = (y1 - y0) * p.y;
  const fx = (px: number) => clamp01((visible.x + (px / sent.width) * visible.width - image.x) / image.width);
  const fy = (py: number) => clamp01((visible.y + (py / sent.height) * visible.height - image.y) / image.height);
  return [fx(x0 - dx), fy(y0 - dy), fx(x1 + dx), fy(y1 + dy)];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Target languages whose comics read top-to-bottom. */
const VERTICAL_LANGS = new Set(["zh-TW", "zh-CN", "ja"]);

/**
 * Vertical text when the target language allows it and the box is taller than
 * wide. Bubbles of vertical Japanese are mostly only a little taller than wide;
 * a stricter ratio (1.6 was tried) set them horizontally, mixed with vertical
 * neighbours on the same page (mangaz, 2026-11-27).
 */
export function isVertical(pxBox: readonly [number, number, number, number], targetLang: string): boolean {
  if (!VERTICAL_LANGS.has(targetLang)) return false;
  const [x0, y0, x1, y1] = pxBox;
  return y1 - y0 >= 1.1 * (x1 - x0);
}

export type Rgb = readonly [number, number, number];

/** Grey levels are counted in this many bands to find the colour most of the box shows. */
const LUMA_BANDS = 8;

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * The bubble's own colour: the colour most of the middle half of the text box shows (the same part
 * coverFor seeds from). Inside a bubble the background outweighs the strokes of the glyphs on it.
 * Sampling around the box instead read the artwork whenever the model's box reached past the
 * bubble, and painted white bubbles black or grey (sunday-webry, 2026-12-08).
 */
export function bubbleBackground(rgba: Uint8ClampedArray, size: Size, [x0, y0, x1, y1]: PxBox): Rgb {
  const [qx, qy] = [(x1 - x0) / 4, (y1 - y0) / 4];
  const bands: Rgb[][] = Array.from({ length: LUMA_BANDS }, () => []);
  for (let y = Math.max(0, Math.round(y0 + qy)); y <= Math.min(size.height - 1, y1 - qy); y += 2)
    for (let x = Math.max(0, Math.round(x0 + qx)); x <= Math.min(size.width - 1, x1 - qx); x += 2) {
      const i = (y * size.width + x) * 4;
      const px: Rgb = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!];
      bands[Math.min(LUMA_BANDS - 1, Math.floor((luminance(px) / 256) * LUMA_BANDS))]!.push(px);
    }
  const most = bands.reduce((a, band) => (band.length > a.length ? band : a));
  if (!most.length) return [255, 255, 255];
  // Per-channel median within that band: anti-aliased glyph edges in it do not tint it.
  const median = (c: number) => most.map((px) => px[c]!).sort((a, b) => a - b)[Math.floor(most.length / 2)]!;
  return [median(0), median(1), median(2)];
}

/** The fill for a region on `background`, and the text colour that reads on it. */
export function pickFill(background: Rgb): { fill: string; ink: string } {
  const [r, g, b] = background;
  // Rec. 709 relative luminance on the gamma-encoded values: enough to pick black or white.
  return { fill: `rgb(${r}, ${g}, ${b})`, ink: luminance(background) / 255 > 0.5 ? "#111111" : "#ffffff" };
}

const clampInt = (v: number, size: number) => Math.min(size - 1, Math.max(0, Math.round(v)));

export type PxBox = readonly [x0: number, y0: number, x1: number, y1: number];
export type Point = readonly [x: number, y: number];

/**
 * How far past the text box the bubble is searched for, per side: the box's long side. A one-column
 * box can miss a column wider than itself, so a share of its own width is not enough; and a big
 * bubble boxed tightly round its text needs the room to close (sunday-webry, 2026-12-09).
 */
function searchPad([x0, y0, x1, y1]: PxBox): Pad {
  const reach = Math.max(x1 - x0, y1 - y0);
  return { x: reach / Math.max(1, x1 - x0), y: reach / Math.max(1, y1 - y0) };
}
/** Largest per-channel difference from the sampled background that still counts as bubble background. */
const BACKGROUND_TOLERANCE = 48;
/** Share of a side of the search area the flood may reach before it counts as having leaked out there. */
const LEAK_SHARE = 0.03;
/**
 * A bubble's inside is at least this share of the text box's area. On colour artwork the flood of
 * one colour can stay inside the search area in scraps; it is no bubble (sunday-webry cover, a cover
 * one row tall across the page).
 */
const MIN_BUBBLE_SHARE = 0.5;
/**
 * A bubble's inside is flat: the flooded pixels are on average this close to the background (largest
 * channel difference). Measured on sunday-webry pages, 2026-12-08: bubbles 1.6 to 5, paper texture
 * and tone up to 14; a tree trunk and grass on the colour cover, closed in by darker leaves, 27 to 30.
 */
const MAX_BUBBLE_ROUGHNESS = 12;
/**
 * The same, for the flooded pixels the cover paints over. Measured on sunday-webry pages, 2026-12-09:
 * bubbles up to 6.2; a bubble on the colour cover whose flood ran on into a face's skin, 9.8.
 */
const MAX_COVERED_ROUGHNESS = 8;
/**
 * The same where the flood leaked: cut straight at the padded box, the cover reaches past the outline
 * onto the page there, so the page must be plain paper. Measured on sunday-webry pages, 2026-12-09:
 * bubbles open onto the page 1.3 to 3.4; text on artwork 10.6 and up; the journey's light hatching, 6.0.
 */
const MAX_OPEN_COVERED_ROUGHNESS = 4;
/**
 * A patch the flood went round inside the bubble is artwork, not a glyph, when it reaches out of the
 * text box (by more than BOX_SLACK px) and is larger than MAX_GLYPH_AREA px or longer than
 * MAX_GLYPH_SIDE px on a side (px of the sent image, SENT_LONG_EDGE long). Measured on sunday-webry
 * pages, 2026-12-08: glyphs up to 392 px, a large title glyph 744; helmet horns poking into a bubble
 * 1555. The side catches a bubble's own outline, thin but long, where the flood ran out round it.
 */
const MAX_GLYPH_AREA = 800;
const MAX_GLYPH_SIDE = 60;
const BOX_SLACK = 2;
/**
 * Where only the model sees a bubble, the flood is cut where it runs through a gap narrower than
 * twice NECK px (an opening in the outline). On sunday-webry pages, 2026-12-09, 2 px left more
 * covers out over the artwork beside the bubble.
 */
const NECK = 4;
/**
 * Where only the model sees a bubble, the part covered borders at least this many glyph pixels per px
 * of the text box. Measured on sunday-webry pages, 2026-12-09: text 0.006 to 0.019 (typically 0.012);
 * a text box the model put on the sky or on trees beside the text, 0 to 0.004.
 */
const MIN_TEXT_INK = 0.005;
/** The cover outline has at most this many bands of rows. */
const MAX_BANDS = 64;
/** Px the cover stays inside the flood: its edge pixels are often the anti-aliased inner rim of the outline. */
const INSET = 1;

/** Glyph patches no more than this many px apart belong to the same block of text. */
const TEXT_GAP = 16;
/** Glyph patches smaller than this are left out: screen-tone dots are glyph-shaped too. */
const MIN_GLYPH_PART = 8;
/** The model's box stands when it holds at least this share of its text block's ink. */
const BOX_HOLDS_TEXT = 0.9;
/**
 * A box moved or grown to more than this many times its area stands as it is: the block is artwork
 * read as glyphs (grass strokes on a path round a caption, sunday-webry, 2026-12-09).
 */
const MAX_SNAP_GROWTH = 2.5;
/**
 * Glyph patches a block needs to be taken for a bubble's text on the pixels alone. An eye in a face
 * enclosed by hair reads as a bubble with 4 (p05, 2026-12-09); lines of text there had 15 to 60.
 */
const MIN_BLOCK_GLYPHS = 6;
/** A block in a bubble with this many times the ink in the box draws the box to it, if the box's own block is no bubble. */
const OUTWEIGHS = 4;

/** Glyphs no more than TEXT_GAP px apart on one background: bounds, ink (px), and the ink in the model's box. */
interface TextBlock {
  box: [number, number, number, number];
  ink: number;
  inBox: number;
  /** Glyph patches in it. */
  glyphs: number;
}

/**
 * The model's box for text in a bubble, moved onto that text. The model places boxes loosely: on
 * sunday-webry, 2026-12-09, one sat 10 px below its bubble on a face, one 20 px beside its text on
 * hatching, one cut off a column. If the box holds at least half of a block's ink, it grows to take in
 * the rest; if it holds little of any block's, it moves onto the largest block within half its long
 * side. Only onto text in a bubble the pixels show (`coverFor` finds one without the model's word):
 * the lines of a face or a robe make blocks too, larger than a short line of text (sunday-webry, the
 * user's report of 2026-12-09). And not onto a block a region already `placed` holds: two
 * translations would share its bubble. Text on artwork (`sitsOn` other than "bubble") keeps its box.
 */
export function snapToText(
  rgba: Uint8ClampedArray,
  size: Size,
  box: PxBox,
  background: Rgb,
  sitsOn: Surface | null,
  placed: readonly PxBox[] = [],
): PxBox {
  if (sitsOn !== "bubble") return box;
  const [bx0, by0, bx1, by1] = box;
  const reach = Math.max(bx1 - bx0, by1 - by0);
  const blocks = textBlocks(rgba, size, box, background, reach).filter((b) => b.ink >= MIN_TEXT_INK * area(box));
  const share = (b: TextBlock) => b.inBox / b.ink;
  const inBubble = (b: TextBlock) => inABubble(rgba, size, b.box, box);
  const free = (b: TextBlock) => !placed.some((p) => overlap(p, b.box) >= area(b.box) / 2);
  const by = (key: (b: TextBlock) => number) => (a: TextBlock, b: TextBlock) => key(b) - key(a);
  // The block the box is mostly on, and the largest free block in a bubble near it. The box stays on
  // its block unless that is no bubble and the other outweighs all the ink in the box: then the box
  // holds scraps of artwork beside the text.
  const on = blocks.filter((b) => share(b) >= 0.5).sort(by(share))[0] ?? null;
  const near = blocks.filter((b) => gap(b.box, box) <= reach / 2 && free(b)).sort(by((b) => b.ink)).find(inBubble) ?? null;
  const held = blocks.reduce((n, b) => n + b.inBox, 0);
  const stays = on && (!near || near.ink < OUTWEIGHS * held || inBubble(on));
  const text = stays ? on : near;
  if (!text || share(text) >= BOX_HOLDS_TEXT) return box;
  const out: PxBox = text === on ? [Math.min(bx0, text.box[0]), Math.min(by0, text.box[1]), Math.max(bx1, text.box[2]), Math.max(by1, text.box[3])] : text.box;
  return area(out) > MAX_SNAP_GROWTH * area(box) ? box : out;
}

/**
 * A region ready to draw: its box moved onto its text, the bubble's colour, and the cover. `more`:
 * other bubbles its text also fills, covered without text (one region over two bubbles).
 */
export interface Placed<T> {
  region: T;
  box: PxBox;
  background: Rgb;
  cover: Cover;
  more: { background: Rgb; cover: Cover }[];
}

/**
 * Places the regions of one reply as they stream in. Each box is moved onto its text (snapToText,
 * not onto text an earlier region holds), and a region is handed back once no later region can
 * change its cover: at once, unless its bubble holds text no region holds yet. Then it waits for the
 * region that holds that text, or for `end`, when that text is taken to be its own.
 */
export function regionPlacer<T>(rgba: Uint8ClampedArray, size: Size) {
  const boxes: PxBox[] = [];
  let waiting: { region: T; box: PxBox; sitsOn: Surface | null }[] = [];
  const place = (w: (typeof waiting)[number], last: boolean): Placed<T> | null => {
    const others = boxes.filter((b) => b !== w.box);
    let [box, background] = [w.box, bubbleBackground(rgba, size, w.box)];
    let cover = coverFor(rgba, size, box, background, w.sitsOn, others);
    // A bubble the pixels do not show, though the model saw one: its box may run over artwork from one
    // bubble to the next (それにハイターには… and 死なれる前に… as one region, a face between them, the
    // user's report of 2026-12-09). Cover each bubble's text instead of blurring the face.
    let more: Placed<T>["more"] = [];
    if (!cover.bubble && w.sitsOn === "bubble") {
      const parts = bubblesUnder(rgba, size, box, background, others).map((b) => {
        const bg = bubbleBackground(rgba, size, b.box);
        // On the pixels alone: the model's word was for its box, not for each of these.
        return { box: b.box, ink: b.ink, background: bg, cover: coverFor(rgba, size, b.box, bg, null, others) };
      });
      const solid = parts
        .filter((p) => p.cover.bubble)
        .sort((a, b) => b.ink - a.ink)
        .filter((p, i, all) => !all.slice(0, i).some((q) => overlap(q.box, p.box) >= area(p.box) / 2));
      if (solid.length) {
        [{ box, background, cover }, ...more] = [solid[0]!, ...solid.slice(1)];
        boxes[boxes.indexOf(w.box)] = box;
      }
    }
    // Lines of a face the flood runs along make blocks too: only text in a bubble counts.
    const unclaimed = cover.unclaimed.filter((b) => inABubble(rgba, size, b.box, box));
    if (unclaimed.length && !last) return null;
    // No region came for it: this region's own text. The box grows round what is in its bubble, or
    // rows beside the box's middle (ではひとつ beside 弟子を, one translation) stay uncovered. Text the
    // model left out lies outside its box: what straddles the box's edge is artwork the box runs onto
    // (hair under a bubble's wide tail, sunday-webry p29).
    const own = unclaimed.filter((b) => b.sameBubble && gap(b.box, box) > 0).map((b) => b.box);
    if (cover.bubble && own.length) {
      const grown = own.reduce<PxBox>((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], box);
      if (area(grown) <= MAX_SNAP_GROWTH * area(box)) {
        [box, background] = [grown, bubbleBackground(rgba, size, grown)];
        cover = coverFor(rgba, size, box, background, w.sitsOn, others);
        boxes[boxes.indexOf(w.box)] = box;
      }
    }
    return { region: w.region, box, background, cover, more };
  };
  const flush = (last: boolean): Placed<T>[] => {
    const ready: Placed<T>[] = [];
    waiting = waiting.filter((w) => {
      const p = place(w, last);
      if (p) ready.push(p);
      return !p;
    });
    return ready;
  };
  return {
    add(region: T, box: PxBox, sitsOn: Surface | null): Placed<T>[] {
      const snapped = snapToText(rgba, size, box, bubbleBackground(rgba, size, box), sitsOn, boxes);
      boxes.push(snapped);
      waiting.push({ region, box: snapped, sitsOn });
      return flush(false);
    },
    end: (): Placed<T>[] => flush(true),
  };
}

/**
 * Whether the pixels show a bubble round a block of text, without the model's word. Tested with a box
 * the size of the model's (`like`) round the block: round a block of two glyphs, a bubble's flood runs
 * out of the small search area and does not read as one.
 */
function inABubble(rgba: Uint8ClampedArray, size: Size, block: PxBox, like: PxBox): boolean {
  const [cx, cy] = [(block[0] + block[2]) / 2, (block[1] + block[3]) / 2];
  const [w, h] = [Math.max(like[2] - like[0], block[2] - block[0]), Math.max(like[3] - like[1], block[3] - block[1])];
  const test: PxBox = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
  return coverFor(rgba, size, test, bubbleBackground(rgba, size, test)).bubble;
}

/**
 * The text blocks a box over artwork holds or touches that sit in bubbles no box in `others` holds:
 * the bubbles a region's text fills when the model boxed them together, artwork and all.
 */
function bubblesUnder(rgba: Uint8ClampedArray, size: Size, box: PxBox, background: Rgb, others: readonly PxBox[]): TextBlock[] {
  const reach = Math.max(box[2] - box[0], box[3] - box[1]);
  // The colour in the middle of the box is the artwork's; bubbles are mostly paper white.
  const white: Rgb = [255, 255, 255];
  const backgrounds = background.every((c) => c > 255 - BACKGROUND_TOLERANCE) ? [background] : [background, white];
  return backgrounds.flatMap((bg) => textBlocks(rgba, size, box, bg, reach)).filter(
    (b) =>
      b.ink >= MIN_TEXT_INK * area(box) &&
      b.glyphs >= MIN_BLOCK_GLYPHS &&
      (b.inBox >= b.ink / 2 || gap(b.box, box) <= 2 * TEXT_GAP) &&
      !others.some((o) => overlap(o, b.box) >= area(b.box) / 2) &&
      inABubble(rgba, size, b.box, b.box),
  );
}

const area = ([x0, y0, x1, y1]: PxBox) => (x1 - x0) * (y1 - y0);
/** Px² two boxes share. */
const overlap = (a: PxBox, b: PxBox) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
/** Px between two boxes, 0 where they overlap. */
const gap = (a: PxBox, b: PxBox) => Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3], 0);

/**
 * The blocks of text within `reach` px of the box. A glyph is a patch off the background of glyph
 * size (MIN_GLYPH_PART to MAX_GLYPH_AREA px, under MAX_GLYPH_SIDE a side) that sits on a patch of
 * background larger than a glyph (a bubble's inside or plain paper; its own counters, the inside of 口,
 * do not count), and is not cut off by the edge of the area, where it may be part of artwork.
 */
function textBlocks(rgba: Uint8ClampedArray, size: Size, box: PxBox, background: Rgb, reach: number): TextBlock[] {
  const [ax0, ay0] = [Math.max(0, Math.floor(box[0] - reach)), Math.max(0, Math.floor(box[1] - reach))];
  const w = Math.min(size.width - 1, Math.ceil(box[2] + reach)) - ax0 + 1;
  const h = Math.min(size.height - 1, Math.ceil(box[3] + reach)) - ay0 + 1;
  const isBackground = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) {
    const i = ((ay0 + Math.floor(k / w)) * size.width + ax0 + (k % w)) * 4;
    const d = Math.max(Math.abs(rgba[i]! - background[0]), Math.abs(rgba[i + 1]! - background[1]), Math.abs(rgba[i + 2]! - background[2]));
    isBackground[k] = d <= BACKGROUND_TOLERANCE ? 1 : 0;
  }
  const neighbours = (k: number) => {
    const x = k % w;
    return [x + 1 < w ? k + 1 : -1, x > 0 ? k - 1 : -1, k + w < w * h ? k + w : -1, k - w];
  };
  // Every pixel's 4-connected patch, of background or not.
  const patchOf = new Int32Array(w * h).fill(-1);
  const patches: number[][] = [];
  for (let k = 0; k < w * h; k++) {
    if (patchOf[k]! >= 0) continue;
    const pixels = [k];
    patchOf[k] = patches.length;
    for (let q = 0; q < pixels.length; q++)
      for (const j of neighbours(pixels[q]!))
        if (j >= 0 && patchOf[j]! < 0 && isBackground[j] === isBackground[k]) [patchOf[j], pixels[pixels.length]] = [patches.length, j];
    patches.push(pixels);
  }

  const glyphs: (TextBlock & { on: number })[] = [];
  for (const pixels of patches) {
    if (isBackground[pixels[0]!] || pixels.length < MIN_GLYPH_PART || pixels.length > MAX_GLYPH_AREA) continue;
    let [gx0, gy0, gx1, gy1] = [w, h, -1, -1];
    let [on, inBox] = [-1, 0];
    let cut = false;
    for (const k of pixels) {
      const [x, y] = [k % w, Math.floor(k / w)];
      [gx0, gy0, gx1, gy1] = [Math.min(gx0, x), Math.min(gy0, y), Math.max(gx1, x), Math.max(gy1, y)];
      if (x + ax0 >= box[0] && x + ax0 < box[2] && y + ay0 >= box[1] && y + ay0 < box[3]) inBox++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) cut = true;
      for (const j of neighbours(k)) if (on < 0 && j >= 0 && patches[patchOf[j]!]!.length > MAX_GLYPH_AREA) on = patchOf[j]!;
    }
    if (!cut && on >= 0 && Math.max(gx1 - gx0, gy1 - gy0) < MAX_GLYPH_SIDE)
      glyphs.push({ box: [gx0 + ax0, gy0 + ay0, gx1 + ax0 + 1, gy1 + ay0 + 1], ink: pixels.length, inBox, glyphs: 1, on });
  }

  // Blocks: glyphs on the same background, chained by gaps of at most TEXT_GAP px.
  const parent = glyphs.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  for (let i = 0; i < glyphs.length; i++)
    for (let j = i + 1; j < glyphs.length; j++)
      if (glyphs[i]!.on === glyphs[j]!.on && gap(glyphs[i]!.box, glyphs[j]!.box) <= TEXT_GAP) parent[root(i)] = root(j);
  const blocks = new Map<number, TextBlock>();
  glyphs.forEach((g, i) => {
    const b = blocks.get(root(i));
    if (!b) blocks.set(root(i), { box: [...g.box], ink: g.ink, inBox: g.inBox, glyphs: 1 });
    else {
      b.box = [Math.min(b.box[0], g.box[0]), Math.min(b.box[1], g.box[1]), Math.max(b.box[2], g.box[2]), Math.max(b.box[3], g.box[3])];
      [b.ink, b.inBox, b.glyphs] = [b.ink + g.ink, b.inBox + g.inBox, b.glyphs + 1];
    }
  });
  return [...blocks.values()];
}

export interface Cover {
  /** Polygon to paint over the original text, px of the sent image. */
  shape: Point[];
  /** Where the translation is laid out, inside `shape`. */
  text: PxBox;
  /** A closed bubble, painted over solid. Otherwise text on open artwork, which the overlay blurs. */
  bubble: boolean;
  /**
   * Text in the flood, outside the box, that no box in `others` holds, and whether it is in the same
   * bubble as the box's text (not past a neck). A region still to come may hold it, and then this
   * cover changes; if none does, it is this region's text the model boxed only part of.
   */
  unclaimed: { box: PxBox; sameBubble: boolean }[];
}

/**
 * Where to paint over the original text (`shape`, a polygon) and where to lay the
 * translation out (`text`, a box inside it), both in px of the sent image.
 *
 * A padded rectangle around the text reaches past round bubbles into the artwork
 * (mangaz, 2026-11-27). Instead the bubble's background is flooded from the text
 * box (pixels within BACKGROUND_TOLERANCE of `background`) and the cover follows
 * it row by row, inside the outline, which stays. Artwork the flood went round is
 * cut out of the cover; where it lies in the middle of the text, or the flood is
 * no flat bubble, the cover is the padded rectangle, rounded, and blurs. Unless the
 * model saw a bubble there (`sitsOn`): then the flood is cut at narrow gaps and the
 * part round the glyphs is covered, as long as it holds enough of them.
 */
export function coverFor(
  rgba: Uint8ClampedArray,
  size: Size,
  box: PxBox,
  background: Rgb,
  sitsOn: Surface | null = null,
  others: readonly PxBox[] = [],
): Cover {
  const [bx0, by0, bx1, by1] = box.map(Math.round) as [number, number, number, number];
  const padded = paddedBox(box, padFor(box), size);
  const search = paddedBox(box, searchPad(box), size);
  const [sx0, sy0, sx1, sy1] = search;
  const w = sx1 - sx0 + 1;
  const h = sy1 - sy0 + 1;
  // How far a pixel is from the background: its largest channel difference.
  const distance = (x: number, y: number) => {
    const i = (y * size.width + x) * 4;
    return Math.max(Math.abs(rgba[i]! - background[0]), Math.abs(rgba[i + 1]! - background[1]), Math.abs(rgba[i + 2]! - background[2]));
  };
  const isBackground = (x: number, y: number) => distance(x, y) <= BACKGROUND_TOLERANCE;

  // Flood fill from the background pixels in the middle half of the text box. The model's box can
  // stick out of the bubble (mangaz, a burst bubble boxed down into the white road below it);
  // its middle is inside.
  const reached = new Uint8Array(w * h);
  const queue: number[] = [];
  const [qx, qy] = [(bx1 - bx0) / 4, (by1 - by0) / 4];
  const [mx0, mx1, my0, my1] = [Math.round(bx0 + qx), Math.round(bx1 - qx), Math.round(by0 + qy), Math.round(by1 - qy)];
  for (let y = Math.max(my0, sy0); y <= Math.min(my1, sy1); y++)
    for (let x = Math.max(mx0, sx0); x <= Math.min(mx1, sx1); x++)
      if (isBackground(x, y)) {
        reached[(y - sy0) * w + (x - sx0)] = 1;
        queue.push(x, y);
      }
  let spread = 0;
  for (let q = 0; q < queue.length; q += 2) {
    const x = queue[q]!;
    const y = queue[q + 1]!;
    spread += distance(x, y);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
      if (nx < sx0 || nx > sx1 || ny < sy0 || ny > sy1) continue;
      const k = (ny - sy0) * w + (nx - sx0);
      if (reached[k] || !isBackground(nx, ny)) continue;
      reached[k] = 1;
      queue.push(nx, ny);
    }
  }
  const flooded = queue.length / 2;

  // A side leaked when the flood reached too much of it. A side on the image border does not count:
  // a bubble cut off by the page edge legitimately reaches it.
  const share = (n: number, at: (i: number) => number) => {
    let hit = 0;
    for (let i = 0; i < n; i++) hit += reached[at(i)]!;
    return hit / n;
  };
  const leaks = (onBorder: boolean, n: number, at: (i: number) => number) => !onBorder && share(n, at) > LEAK_SHARE;
  const open =
    leaks(sx0 === 0, h, (i) => i * w) ||
    leaks(sx1 === size.width - 1, h, (i) => i * w + w - 1) ||
    leaks(sy0 === 0, w, (i) => i) ||
    leaks(sy1 === size.height - 1, w, (i) => (h - 1) * w + i);

  // One bubble, or two joined into one, that holds this region's text and another region's flood as
  // one: keep the part nearer this box's text, so the two translations are laid out apart.
  const inside = (k: number, [x0, y0, x1, y1]: PxBox) => {
    const [x, y] = [sx0 + (k % w), sy0 + Math.floor(k / w)];
    return x >= x0 - BOX_SLACK && x < x1 + BOX_SLACK && y >= y0 - BOX_SLACK && y < y1 + BOX_SLACK;
  };
  const flood = reached.slice();
  const loose = withoutOtherText(reached, w, (k) => inside(k, [bx0, by0, bx1, by1]), (k) => others.some((o) => inside(k, o)), MIN_TEXT_INK * (bx1 - bx0) * (by1 - by0));
  // Whether text no region holds is in this text's bubble, not past a neck: the flood also runs out
  // through a gap in the outline, onto a face whose features make blocks too.
  let unclaimed: Cover["unclaimed"] = [];
  if (loose.length) {
    const bubble = bubbleOf(flood, w, NECK, (k) => inside(k, [bx0, by0, bx1, by1]));
    unclaimed = loose.map(({ pixels, box: [x0, y0, x1, y1] }) => ({ box: [x0 + sx0, y0 + sy0, x1 + sx0, y1 + sy0], sameBubble: pixels.some((k) => bubble[k]) }));
  }

  // Row spans of the flood (the bubble's inside, glyphs included), pulled in by INSET. A span is the
  // run of flooded pixels over the middle of the text box, across gaps no wider than a glyph (the
  // box's short side), and never across a wall. Not the flood's whole width: on a page margin the
  // flood runs round a panel, which would be covered with it (sunday-webry page 2, 2026-12-08).
  // Where the flood leaked, the spans stop at the padded box: the cover follows the outline where
  // there is one and is cut straight where the bubble opens onto the page.
  const glyph = Math.min(bx1 - bx0, by1 - by0);
  const walls = new Uint8Array(w * h);
  const spansOf = ([lx0, ly0, lx1, ly1]: PxBox) => {
    const out: ([number, number] | null)[] = [];
    for (let y = sy0; y <= sy1; y++) {
      let lo = Infinity;
      let hi = -Infinity;
      let runLo = -1;
      let last = -Infinity;
      const close = () => {
        if (runLo >= 0 && runLo <= mx1 && last >= mx0) [lo, hi] = [Math.min(lo, runLo), Math.max(hi, last + 1)];
      };
      for (let x = Math.max(sx0, lx0); y >= ly0 && y <= ly1 && x <= Math.min(sx1, lx1); x++) {
        const k = (y - sy0) * w + (x - sx0);
        if (walls[k]) {
          close();
          [runLo, last] = [-1, -Infinity];
        } else if (reached[k]) {
          if (x - last - 1 > glyph) {
            close();
            runLo = x;
          }
          last = x;
        }
      }
      close();
      out.push(lo + INSET < hi - INSET ? [lo + INSET, hi - INSET] : null);
    }
    return out;
  };
  // Walls are found on the unclipped spans: clipped, an outline falls apart into short pieces.
  let spans = spansOf(search);
  const rowOf = (y: number) => spans[y - sy0] ?? null;
  const outsideBox = (x: number, y: number) => x < bx0 - BOX_SLACK || x >= bx1 + BOX_SLACK || y < by0 - BOX_SLACK || y >= by1 + BOX_SLACK;
  const inMiddle = (x: number, y: number) => x >= mx0 && x < mx1 && y >= my0 && y < my1;
  // Artwork in the middle of the text box: the text is not in a bubble at all.
  const artInText = markWalls(reached, walls, search, rowOf, outsideBox, inMiddle);
  if (!artInText && (open || walls.includes(1))) spans = spansOf(open ? padded : search);

  let rows = spans.flatMap((s, i) => (s ? [sy0 + i] : []));
  let [coveredSpread, covered] = [0, 0];
  spans.forEach((s, i) => {
    if (!s) return;
    for (let x = Math.ceil(s[0]); x < s[1]; x++)
      if (reached[i * w + (x - sx0)]) [coveredSpread, covered] = [coveredSpread + distance(x, sy0 + i), covered + 1];
  });

  // Not a bubble (no flood to follow, a scrap, rough colour, artwork where the text is): a shape that
  // follows the colours there comes out ragged, so blur the padded rectangle, with round corners.
  const bubble =
    !artInText &&
    rows.length > 0 &&
    flooded >= MIN_BUBBLE_SHARE * (bx1 - bx0) * (by1 - by0) &&
    spread <= MAX_BUBBLE_ROUGHNESS * flooded &&
    coveredSpread <= (open ? MAX_OPEN_COVERED_ROUGHNESS : MAX_COVERED_ROUGHNESS) * covered;
  const blur: Cover = { shape: roundedCorners(padded), text: padded, bubble: false, unclaimed };
  if (!bubble && sitsOn !== "bubble") return blur;
  if (!bubble) {
    // The model saw a bubble the flood does not show: its outline opens onto a page of the same
    // tone, or the text box runs onto a face. Blurred, a bubble reads worse than covered (user
    // report, sunday-webry, 2026-12-09), so cover the bubble's part of the flood.
    const at = (k: number) => [sx0 + (k % w), sy0 + Math.floor(k / w)] as const;
    const { part, ink } = withoutNecks(reached, w, NECK, (k) => inMiddle(...at(k)), (k) => !outsideBox(...at(k)));
    if (ink < MIN_TEXT_INK * (bx1 - bx0) * (by1 - by0)) return blur;
    reached.set(part);
    spans = spansOf(padded);
    rows = spans.flatMap((s, i) => (s ? [sy0 + i] : []));
    if (!rows.length) return blur;
  }

  // The cover is the bubble's inside and nothing else, even where the model's box sticks out of it,
  // so the outline and the artwork around it stay. Each band of rows takes its narrowest row: its
  // widest would step out over the outline wherever the bubble curves.
  const top = rows[0]! + INSET;
  const bottom = rows.at(-1)! + 1 - INSET;
  const band = Math.max(1, Math.ceil((bottom - top) / MAX_BANDS));
  const left: Point[] = [];
  const right: Point[] = [];
  for (let y = top; y < bottom; y += band) {
    const end = Math.min(bottom, y + band);
    let lo = -Infinity;
    let hi = Infinity;
    for (let r = y; r < end; r++) {
      const s = rowOf(r);
      if (s) {
        lo = Math.max(lo, s[0]);
        hi = Math.min(hi, s[1]);
      }
    }
    if (!(lo < hi) || lo === -Infinity) continue;
    left.push([lo, y], [lo, end]);
    right.push([hi, y], [hi, end]);
  }
  const shape = [...left, ...right.reverse()];

  return { shape, text: largestRectIn(rowOf, top, bottom), bubble: true, unclaimed };
}

/**
 * Marks in `walls` every patch of pixels inside the row spans that the flood went round and that is
 * artwork, not a glyph: it reaches a pixel `outsideBox` accepts, and is larger than MAX_GLYPH_AREA or
 * longer than MAX_GLYPH_SIDE on a side. Answers whether a wall reaches a pixel `inMiddle` accepts.
 */
function markWalls(
  reached: Uint8Array,
  walls: Uint8Array,
  [sx0, sy0, sx1]: PxBox,
  rowOf: (y: number) => readonly [number, number] | null,
  outsideBox: (x: number, y: number) => boolean,
  inMiddle: (x: number, y: number) => boolean,
): boolean {
  const w = sx1 - sx0 + 1;
  const h = reached.length / w;
  const inHole = (x: number, y: number) => {
    const s = rowOf(sy0 + y);
    return !!s && sx0 + x >= s[0] && sx0 + x < s[1] && !reached[y * w + x];
  };
  const seen = new Uint8Array(reached.length);
  let inText = false;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (seen[y * w + x] || !inHole(x, y)) continue;
      seen[y * w + x] = 1;
      const patch = [x, y];
      let [ex0, ey0, ex1, ey1] = [x, y, x, y];
      let out = false;
      for (let q = 0; q < patch.length; q += 2) {
        const [cx, cy] = [patch[q]!, patch[q + 1]!];
        [ex0, ey0, ex1, ey1] = [Math.min(ex0, cx), Math.min(ey0, cy), Math.max(ex1, cx), Math.max(ey1, cy)];
        out ||= outsideBox(sx0 + cx, sy0 + cy);
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]] as const) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[ny * w + nx] || !inHole(nx, ny)) continue;
          seen[ny * w + nx] = 1;
          patch.push(nx, ny);
        }
      }
      const glyphSized = patch.length / 2 <= MAX_GLYPH_AREA && Math.max(ex1 - ex0, ey1 - ey0) < MAX_GLYPH_SIDE;
      if (!out || glyphSized) continue;
      for (let q = 0; q < patch.length; q += 2) {
        walls[patch[q + 1]! * w + patch[q]!] = 1;
        inText ||= inMiddle(sx0 + patch[q]!, sy0 + patch[q + 1]!);
      }
    }
  return inText;
}

/**
 * The flood with its necks cut (a morphological opening): eroded by `r` px, split into parts, and of
 * those that reach a `seed` pixel the one that borders the most glyph ink inside the text box
 * (`inBox`), grown back by `r` px inside the flood. That part holds the text: the bubble, not the page
 * beside it, a face the text box runs onto, or hatching (whose lines join into patches larger than a
 * glyph). `ink` counts the glyph pixels it borders. The edges of the search area do not erode: a
 * bubble may run on past them. Known limit: where a column of glyphs comes within 2 * r px of the
 * outline, the strip of bubble beside it is cut off and left uncovered.
 */
function withoutNecks(
  reached: Uint8Array,
  w: number,
  r: number,
  seed: (k: number) => boolean,
  inBox: (k: number) => boolean,
): { part: Uint8Array; ink: number } {
  const glyphs = glyphInk(reached, w, inBox);
  const neighbours = (k: number) => {
    const x = k % w;
    return [x + 1 < w ? k + 1 : -1, x > 0 ? k - 1 : -1, k + w < reached.length ? k + w : -1, k - w];
  };
  let core = reached;
  for (let i = 0; i < r; i++) {
    const next = core.slice();
    for (let k = 0; k < core.length; k++) if (core[k] && neighbours(k).some((j) => j >= 0 && !core[j])) next[k] = 0;
    core = next;
  }
  const seen = new Uint8Array(reached.length);
  let best: number[] = [];
  let bestInk = 0;
  for (let k = 0; k < core.length; k++) {
    if (!core[k] || seen[k] || !seed(k)) continue;
    // The part, grown back by r px inside the flood: BFS over the core, then r rings outward.
    const part = [k];
    seen[k] = 1;
    for (let q = 0; q < part.length; q++)
      for (const j of neighbours(part[q]!)) if (j >= 0 && core[j] && !seen[j]) [seen[j], part[part.length]] = [1, j];
    const mine = new Set(part);
    let ring = part;
    for (let i = 0; i < r; i++) {
      const next: number[] = [];
      for (const q of ring) for (const j of neighbours(q)) if (j >= 0 && reached[j] && !mine.has(j)) [mine.add(j), next.push(j)];
      ring = next;
    }
    const ink = new Set<number>();
    for (const q of mine) for (const j of neighbours(q)) if (j >= 0 && glyphs[j]) ink.add(j);
    if (ink.size > bestInk) [best, bestInk] = [[...mine], ink.size];
  }
  const out = new Uint8Array(reached.length);
  for (const k of best) out[k] = 1;
  return { part: out, ink: bestInk };
}

/**
 * The bubble round the text in `inBox`: the flood and the glyphs in it (so a column of glyphs is no
 * wall), opened by `r` px (eroded, then grown back) and of that the parts that reach into the box.
 * A gap in the outline narrower than 2 * r px, onto a face or the page, is cut.
 */
function bubbleOf(flood: Uint8Array, w: number, r: number, inBox: (k: number) => boolean): Uint8Array {
  const glyphs = glyphInk(flood, w, () => true);
  const n = flood.length;
  const neighbours = (k: number) => {
    const x = k % w;
    return [x + 1 < w ? k + 1 : -1, x > 0 ? k - 1 : -1, k + w < n ? k + w : -1, k - w];
  };
  const inside = flood.map((v, k) => v | glyphs[k]!);
  let core = inside;
  for (let i = 0; i < r; i++) {
    const next = core.slice();
    for (let k = 0; k < n; k++) if (core[k] && neighbours(k).some((j) => j >= 0 && !core[j])) next[k] = 0;
    core = next;
  }
  const out = new Uint8Array(n);
  let ring: number[] = [];
  for (let k = 0; k < n; k++)
    if (core[k] && inBox(k) && !out[k]) {
      out[k] = 1;
      ring.push(k);
      for (let q = ring.length - 1; q < ring.length; q++)
        for (const j of neighbours(ring[q]!))
          if (j >= 0 && core[j] && !out[j]) {
            out[j] = 1;
            ring.push(j);
          }
    }
  for (let i = 0; i < r + 1; i++) {
    const next: number[] = [];
    for (const k of ring)
      for (const j of neighbours(k))
        if (j >= 0 && inside[j] && !out[j]) {
          out[j] = 1;
          next.push(j);
        }
    ring = next;
  }
  return out;
}

/**
 * Takes out of the flood the part nearer to other regions' text than to this box's. Glyphs are the
 * glyph-sized patches the flood touches, chained into blocks by gaps of at most TEXT_GAP px; the
 * box's text is the blocks with at least half their ink `inBox`, other regions' text the rest with at
 * least `minInk` px and half their ink `inOthers`. Each flood pixel goes to the nearer of the two, by
 * steps through the flood. Returns the blocks of at least `minInk` px that are neither, in px of the
 * flood's area.
 */
function withoutOtherText(
  reached: Uint8Array,
  w: number,
  inBox: (k: number) => boolean,
  inOthers: (k: number) => boolean,
  minInk: number,
): { pixels: number[]; box: PxBox }[] {
  const glyph = glyphInk(reached, w, () => true);
  const n = reached.length;
  const neighbours = (k: number) => {
    const x = k % w;
    return [x + 1 < w ? k + 1 : -1, x > 0 ? k - 1 : -1, k + w < n ? k + w : -1, k - w];
  };
  const seen = new Uint8Array(n);
  const patches: { pixels: number[]; box: PxBox; inBox: number; inOthers: number }[] = [];
  for (let k = 0; k < n; k++) {
    if (!glyph[k] || seen[k]) continue;
    const pixels = [k];
    seen[k] = 1;
    let touches = false;
    for (let q = 0; q < pixels.length; q++)
      for (const j of neighbours(pixels[q]!)) {
        if (j < 0) continue;
        if (reached[j]) touches = true;
        else if (glyph[j] && !seen[j]) {
          seen[j] = 1;
          pixels.push(j);
        }
      }
    if (!touches) continue;
    const xs = pixels.map((i) => i % w);
    const ys = pixels.map((i) => Math.floor(i / w));
    const box: PxBox = [Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys) + 1];
    patches.push({ pixels, box, inBox: pixels.filter(inBox).length, inOthers: pixels.filter(inOthers).length });
  }
  const parent = patches.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  for (let i = 0; i < patches.length; i++)
    for (let j = i + 1; j < patches.length; j++) if (gap(patches[i]!.box, patches[j]!.box) <= TEXT_GAP) parent[root(i)] = root(j);
  const blocks = new Map<number, { pixels: number[]; box: PxBox; inBox: number; inOthers: number }>();
  patches.forEach((p, i) => {
    const b = blocks.get(root(i));
    if (!b) return blocks.set(root(i), { ...p, pixels: [...p.pixels] });
    b.pixels.push(...p.pixels);
    b.box = [Math.min(b.box[0], p.box[0]), Math.min(b.box[1], p.box[1]), Math.max(b.box[2], p.box[2]), Math.max(b.box[3], p.box[3])];
    b.inBox += p.inBox;
    b.inOthers += p.inOthers;
  });
  const own = [...blocks.values()].filter((b) => b.inBox >= b.pixels.length / 2);
  const rest = [...blocks.values()].filter((b) => b.inBox < b.pixels.length / 2 && b.pixels.length >= minInk);
  const other = rest.filter((b) => b.inOthers >= b.pixels.length / 2);
  const unclaimed = rest.filter((b) => !other.includes(b));
  if (!own.length || !other.length) return unclaimed;
  // Both grow at once through the flood (and the glyphs in it); a pixel keeps whichever reached it first.
  const side = new Uint8Array(n);
  let front: number[] = [];
  for (const [mark, bs] of [[1, own], [2, other]] as const)
    for (const b of bs)
      for (const k of b.pixels) {
        side[k] = mark;
        front.push(k);
      }
  while (front.length) {
    const next: number[] = [];
    for (const k of front)
      for (const j of neighbours(k))
        if (j >= 0 && !side[j] && (reached[j] || glyph[j])) {
          side[j] = side[k]!;
          next.push(j);
        }
    front = next;
  }
  for (let k = 0; k < n; k++) if (side[k] === 2) reached[k] = 0;
  return unclaimed;
}

/** Pixels outside the flood in glyph-sized patches (see MAX_GLYPH_AREA) that lie inside `inBox`. */
function glyphInk(reached: Uint8Array, w: number, inBox: (k: number) => boolean): Uint8Array {
  const out = new Uint8Array(reached.length);
  const seen = new Uint8Array(reached.length);
  for (let k = 0; k < reached.length; k++) {
    if (reached[k] || seen[k] || !inBox(k)) continue;
    seen[k] = 1;
    const patch = [k];
    let [ex0, ey0, ex1, ey1] = [k % w, Math.floor(k / w), k % w, Math.floor(k / w)];
    for (let q = 0; q < patch.length; q++) {
      const i = patch[q]!;
      const [x, y] = [i % w, Math.floor(i / w)];
      [ex0, ey0, ex1, ey1] = [Math.min(ex0, x), Math.min(ey0, y), Math.max(ex1, x), Math.max(ey1, y)];
      for (const j of [x + 1 < w ? i + 1 : -1, x > 0 ? i - 1 : -1, i + w < reached.length ? i + w : -1, i - w])
        if (j >= 0 && !reached[j] && !seen[j] && inBox(j)) [seen[j], patch[patch.length]] = [1, j];
    }
    if (patch.length <= MAX_GLYPH_AREA && Math.max(ex1 - ex0, ey1 - ey0) < MAX_GLYPH_SIDE) for (const i of patch) out[i] = 1;
  }
  return out;
}

/** Share of the rectangle left free on each side, so the translation does not touch the outline. */
const TEXT_MARGIN = 0.06;

/**
 * The largest rectangle inside the bubble, less a margin. Not the model's box alone: where it
 * reaches a narrow end of a round bubble, the rows there would squeeze the translation into a sliver.
 */
function largestRectIn(rowOf: (y: number) => readonly [number, number] | null, top: number, bottom: number): PxBox {
  let best: [number, number, number, number] = [0, top, 0, bottom];
  let bestArea = -1;
  for (let y0 = top; y0 < bottom; y0++) {
    let lo = -Infinity;
    let hi = Infinity;
    for (let y1 = y0; y1 < bottom; y1++) {
      const s = rowOf(y1);
      if (!s) break;
      lo = Math.max(lo, s[0]);
      hi = Math.min(hi, s[1]);
      if (lo >= hi) break;
      const area = (hi - lo) * (y1 + 1 - y0);
      if (area > bestArea) {
        bestArea = area;
        best = [lo, y0, hi, y1 + 1];
      }
    }
  }
  const [x0, y0, x1, y1] = best;
  const [mx, my] = [(x1 - x0) * TEXT_MARGIN, (y1 - y0) * TEXT_MARGIN];
  return [x0 + mx, y0 + my, x1 - mx, y1 - my];
}

/** The rectangle as a polygon with its corners rounded off, by a quarter of its short side. */
function roundedCorners([x0, y0, x1, y1]: PxBox): Point[] {
  const r = Math.min(x1 - x0, y1 - y0) / 4;
  const arc = (cx: number, cy: number, from: number): Point[] =>
    [0, 1, 2, 3].map((k) => {
      const t = from + (k * Math.PI) / 6;
      return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    });
  return [
    ...arc(x1 - r, y0 + r, -Math.PI / 2),
    ...arc(x1 - r, y1 - r, 0),
    ...arc(x0 + r, y1 - r, Math.PI / 2),
    ...arc(x0 + r, y0 + r, Math.PI),
  ];
}

/** `box` padded by `pad`, in whole px inside the image (last pixel inclusive). */
function paddedBox(box: PxBox, pad: Pad, size: Size): [number, number, number, number] {
  const [x0, y0, x1, y1] = box;
  const dx = (x1 - x0) * pad.x;
  const dy = (y1 - y0) * pad.y;
  return [clampInt(x0 - dx, size.width), clampInt(y0 - dy, size.height), clampInt(x1 + dx, size.width), clampInt(y1 + dy, size.height)];
}


/** A point in px of the sent image as fractions (0-1) of the image element's box. */
export function toImagePoint([px, py]: Point, sent: Size, visible: ViewRect, image: ViewRect): [number, number] {
  return [
    clamp01((visible.x + (px / sent.width) * visible.width - image.x) / image.width),
    clamp01((visible.y + (py / sent.height) * visible.height - image.y) / image.height),
  ];
}
