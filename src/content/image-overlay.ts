// Draws translated text over speech bubbles. One Shadow DOM layer covers the
// viewport (page CSS cannot restyle it, ours cannot leak); each translated
// picture gets a container that follows its element's box, holding one box per
// region and a small status chip. A picture is an <img>, a <canvas> or any
// element with a CSS background image (viewers draw pages in all three). The
// page's own DOM is never touched, and the boxes ignore pointer events so
// manga viewers still turn pages on click.
//
// Continuous mode (one shortcut press per tab, not per page): while it is on, a poll watches the
// pictures' boxes; once they stop moving and a picture that is nearly all on screen has no translation,
// it asks the background to scan. Translated pictures keep their overlay when they leave the screen.
//
// Known limits: a picture taller than the screen is never translated in continuous mode (it is never 90%
// visible; the shortcut-per-page request still takes its visible part); a canvas redrawn in place (same size, new page) cannot be told
// from the old one, so its overlay stays until the user presses the chip's ✕
// or translates again.

import { parseUiLanguage, setUiLanguage, t } from "../shared/i18n";
import type { ImageAutoReply, ImageAutoScanMessage, ImageAutoScanReply, ImageLocateResult, ImageMessage, ImageRegion, ImageTarget, LocatedImage, ViewRect } from "../shared/messages";
import {
  MAX_SCREEN_IMAGES,
  MIN_SCREEN_IMAGE_PX,
  captureOriginal,
  mostlyVisible,
  pickScreenImages,
  pictureKind,
  pictureSource,
  rectsSignature,
  type PictureKind,
} from "./image-source";
import { hideToast, showToast } from "./toast";

export const IMAGE_LAYER_TAG = "llmt-image-layer";

/** Smaller than this (CSS px, the visible part) there is nothing worth reading. */
const MIN_VISIBLE_PX = 64;
const MIN_FONT_PX = 9;
const MAX_FONT_PX = 40;
const BOX_PADDING_PX = 3;
/** Blur and tint of the cover over text on open artwork: enough to drown the original glyphs. */
const OPEN_BLUR_PX = 6;
const OPEN_TINT = 0.45;
/** How often continuous mode looks at the pictures, and how long they must sit still before a scan. */
const POLL_MS = 200;
const SETTLE_MS = 400;
/** Gives up waiting for animation frames in a background tab, where none are delivered. */
const FRAME_WAIT_MS = 250;

const CSS = `
:host { all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; }
/* overflow, not clip-path: a clip-path would make it a backdrop root and stop the blur of open covers. */
.image { position: absolute; pointer-events: none; overflow: clip; }
.region {
  position: absolute; box-sizing: border-box; overflow: hidden; display: flex; align-items: center; justify-content: center;
  padding: ${BOX_PADDING_PX}px; text-align: center; line-height: 1.2;
  font-family: system-ui, -apple-system, "PingFang TC", "Noto Sans TC", "Hiragino Sans", sans-serif; font-weight: 600;
}
.t { flex: none; width: 100%; word-break: keep-all; text-wrap: balance; }
.region.vertical .t { width: auto; height: 100%; writing-mode: vertical-rl; text-orientation: upright; }
.tcy { text-combine-upright: all; }
.patch { position: absolute; }
.patch.open { backdrop-filter: blur(${OPEN_BLUR_PX}px); }
.region.open .t { text-shadow: 0 0 3px var(--halo), 0 0 3px var(--halo), 0 0 1px var(--halo); }
.image.original .region, .image.original .patch { display: none; }
.chip {
  position: absolute; display: flex; align-items: center; gap: 2px; pointer-events: auto; white-space: nowrap;
  padding: 2px 4px 2px 10px; border-radius: 999px; background: rgba(24, 24, 27, .88); color: #fff;
  font: 12px/1.4 system-ui, -apple-system, "PingFang TC", "Noto Sans TC", sans-serif; box-shadow: 0 2px 8px rgba(0, 0, 0, .35);
}
.chip[hidden], .chip button[hidden], .pill[hidden] { display: none; }
.status { margin-right: 4px; }
.pill {
  position: absolute; right: 12px; bottom: 12px; display: flex; align-items: center; gap: 6px; pointer-events: auto;
  padding: 4px 6px 4px 12px; border-radius: 999px; background: rgba(24, 24, 27, .88); color: #fff;
  font: 12px/1.4 system-ui, -apple-system, "PingFang TC", "Noto Sans TC", sans-serif; box-shadow: 0 2px 8px rgba(0, 0, 0, .35);
}
.chip button, .pill button {
  all: unset; cursor: pointer; padding: 1px 8px; border-radius: 999px; font-size: 12px;
}
.chip button:hover, .chip button:focus-visible, .pill button:hover, .pill button:focus-visible { background: rgba(255, 255, 255, .22); }
.chip.error .status { color: #ffb4a9; }
`;

interface RegionEntry {
  el: HTMLElement;
  inner: HTMLElement;
  vertical: boolean;
  /** Largest font size (px) at which this region's text fits its box; set by fit(). */
  fitPx: number;
}

interface Job {
  id: string;
  el: Element;
  /** What the element showed when the job started; a different value means a different picture. */
  source: string | null;
  box: HTMLElement;
  chip: HTMLElement;
  status: HTMLElement;
  toggle: HTMLButtonElement;
  regions: RegionEntry[];
  /** "waiting": the screenshot is not taken yet, so nothing of ours may be visible. */
  state: "waiting" | "translating" | "done" | "error";
  partial: boolean;
  showingOriginal: boolean;
  /** Size the regions were last fitted at, to refit only when the image box changes. */
  fittedAt: { width: number; height: number } | null;
  /** The element's box and the viewport at the last frame; nothing is written while they stay the same. */
  placedAt: string;
  attrs: MutationObserver;
}

const jobs = new Map<Element, Job>();
const byId = new Map<string, Job>();
let layer: { host: HTMLElement; root: ShadowRoot } | null = null;
let nextJob = 0;
let frame = 0;

export function isImageMessage(msg: unknown): msg is ImageMessage {
  return typeof (msg as { type?: unknown } | null)?.type === "string" && (msg as { type: string }).type.startsWith("llmt-image-");
}

/** Returns true when it will answer asynchronously (only "locate" is). */
export function handleImageMessage(msg: ImageMessage, sendResponse: (r: ImageLocateResult | ImageAutoReply) => void): boolean {
  // Content scripts cannot read storage: the chip and toasts follow the language the job was started in.
  if (msg.type === "llmt-image-locate" || msg.type === "llmt-image-end") setUiLanguage(parseUiLanguage(msg.uiLanguage));
  if (msg.type === "llmt-image-auto") setUiLanguage(parseUiLanguage(msg.uiLanguage));
  switch (msg.type) {
    case "llmt-image-auto":
      sendResponse({ on: toggleAuto(msg.shortcut) });
      return false;
    case "llmt-image-locate":
      void locateImages(msg.target).then(sendResponse);
      return true;
    case "llmt-image-captured": {
      const job = byId.get(msg.jobId);
      if (job) setState(job, "translating");
      return false;
    }
    case "llmt-image-region": {
      const job = byId.get(msg.jobId);
      if (job) addRegion(job, msg.region);
      return false;
    }
    case "llmt-image-end":
      endJob(msg);
      return false;
  }
}

// --- locating -------------------------------------------------------------------

function viewport(): { width: number; height: number } {
  return { width: window.innerWidth, height: window.innerHeight };
}

function visibleRect(r: DOMRect, vp: { width: number; height: number }): ViewRect {
  const x = Math.max(0, r.left);
  const y = Math.max(0, r.top);
  return { x, y, width: Math.max(0, Math.min(r.right, vp.width) - x), height: Math.max(0, Math.min(r.bottom, vp.height) - y) };
}

const rectOf = (r: DOMRect): ViewRect => ({ x: r.left, y: r.top, width: r.width, height: r.height });

interface Found {
  img: Element;
  kind: PictureKind;
  rect: DOMRect;
  visible: ViewRect;
}

/**
 * Finds the images to translate, replaces their overlays, and answers once our
 * own pixels are gone from the screen so the screenshot shows the bare images.
 * Images are found by their boxes, never by hit testing: manga viewers cover them
 * with transparent elements and cancel right-clicks on the <img>.
 */
async function locateImages(target: ImageTarget): Promise<ImageLocateResult> {
  // A continuous-mode scan runs unasked: it must not wipe a notice the user is reading.
  if (target.kind !== "new") hideToast();
  const vp = viewport();
  const found = target.kind === "src" ? findBySrc(target.srcUrl, vp) : target.kind === "new" ? findNew(vp) : findOnScreen(vp);
  if (!Array.isArray(found)) return found;

  for (const { img } of found) {
    const old = jobs.get(img);
    if (old) removeJob(old);
  }
  const created = found.map(({ img }) => ({ img, job: createJob(img) }));
  await twoFrames();
  // The page may have moved while we waited; measure again.
  const images = await Promise.all(
    created.map(async ({ img, job }): Promise<LocatedImage> => {
      const rect = img.getBoundingClientRect();
      const visible = visibleRect(rect, vp);
      // Only an <img> has pixels of its own to read; canvas and background pictures are cropped from the screenshot.
      const original = img instanceof HTMLImageElement ? await captureOriginal(img, rect, visible) : undefined;
      return { jobId: job.id, image: rectOf(rect), visible, original };
    }),
  );
  return { ok: true, viewport: vp, images };
}

function findBySrc(srcUrl: string, vp: { width: number; height: number }): Found[] | Extract<ImageLocateResult, { ok: false }> {
  let best: Found | null = null;
  for (const img of document.querySelectorAll("img")) {
    if (!srcUrl || (img.currentSrc !== srcUrl && img.src !== srcUrl)) continue;
    const rect = img.getBoundingClientRect();
    const visible = visibleRect(rect, vp);
    // The same picture can appear several times (thumbnails, repeated panels): take the one most on screen.
    if (!best || visible.width * visible.height > best.visible.width * best.visible.height) best = { img, kind: "img", rect, visible };
  }
  if (!best) return { ok: false, reason: "not-found" };
  if (best.visible.width < MIN_VISIBLE_PX || best.visible.height < MIN_VISIBLE_PX) return { ok: false, reason: "not-visible" };
  return [best];
}

/** Every picture on screen that is big enough, one per place (see pickScreenImages), not yet capped. */
function candidatesOnScreen(vp: { width: number; height: number }, max: number): Found[] {
  const all: Found[] = [];
  for (const img of document.body.querySelectorAll("*")) {
    const rect = img.getBoundingClientRect();
    const visible = visibleRect(rect, vp);
    // Cheap test first: most elements are small, and a computed style per element is not free.
    if (visible.width < MIN_SCREEN_IMAGE_PX || visible.height < MIN_SCREEN_IMAGE_PX) continue;
    if (getComputedStyle(img).visibility === "hidden" || pictureSource(img) === null) continue;
    all.push({ img, kind: pictureKind(img), rect, visible });
  }
  return pickScreenImages(all, MIN_SCREEN_IMAGE_PX, max);
}

function findOnScreen(vp: { width: number; height: number }): Found[] | Extract<ImageLocateResult, { ok: false }> {
  const picked = candidatesOnScreen(vp, MAX_SCREEN_IMAGES);
  return picked.length ? picked : { ok: false, reason: "no-images" };
}

/** Pictures with no job that are nearly all on screen. Deduped against the translated ones first, so a wrapper around one is not "new". */
function findNew(vp: { width: number; height: number }): Found[] | Extract<ImageLocateResult, { ok: false }> {
  const fresh = candidatesOnScreen(vp, Infinity)
    .filter((c) => !jobs.has(c.img) && mostlyVisible(c.visible, rectOf(c.rect)))
    .slice(0, MAX_SCREEN_IMAGES);
  return fresh.length ? fresh : { ok: false, reason: "no-images" };
}

function twoFrames(): Promise<void> {
  const frames = new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  return Promise.race([frames, new Promise<void>((resolve) => setTimeout(resolve, FRAME_WAIT_MS))]);
}

// --- jobs -----------------------------------------------------------------------

function ensureLayer(): ShadowRoot {
  if (layer?.host.isConnected) return layer.root;
  const host = document.createElement(IMAGE_LAYER_TAG);
  host.setAttribute("translate", "no");
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = CSS;
  root.append(style);
  document.documentElement.append(host);
  layer = { host, root };
  return root;
}

function createJob(img: Element): Job {
  const root = ensureLayer();
  const box = el("div", "image");
  const chip = el("div", "chip");
  const status = el("span", "status");
  const toggle = el("button") as HTMLButtonElement;
  toggle.type = "button";
  const remove = el("button") as HTMLButtonElement;
  remove.type = "button";
  remove.textContent = "✕";
  remove.setAttribute("aria-label", t("imageRemove"));
  remove.title = t("imageRemove");
  chip.append(status, toggle, remove);
  // The chip sits over the page: its clicks are ours, not the page's (viewers turn pages on click).
  for (const type of ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "dblclick"])
    chip.addEventListener(type, (e) => e.stopPropagation());
  box.append(chip);
  root.append(box);

  const job: Job = {
    id: `img-${++nextJob}`,
    el: img,
    source: pictureSource(img),
    box,
    chip,
    status,
    toggle,
    regions: [],
    state: "waiting",
    partial: false,
    showingOriginal: false,
    fittedAt: null,
    placedAt: "",
    attrs: new MutationObserver(() => {
      // Class and style churn is routine in viewers; only a different picture makes the translation wrong.
      if (pictureSource(img) !== job.source) removeJob(job);
    }),
  };
  toggle.addEventListener("click", () => {
    job.showingOriginal = !job.showingOriginal;
    box.classList.toggle("original", job.showingOriginal);
    render(job);
  });
  remove.addEventListener("click", () => removeJob(job));
  job.attrs.observe(img, { attributes: true, attributeFilter: ["src", "srcset", "style", "class", "width", "height"] });
  jobs.set(img, job);
  byId.set(job.id, job);
  render(job);
  position(job);
  frame ||= requestAnimationFrame(tick);
  return job;
}

function el(tag: string, className?: string): HTMLElement {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}

function removeJob(job: Job): void {
  job.attrs.disconnect();
  job.box.remove();
  jobs.delete(job.el);
  byId.delete(job.id);
  updatePill();
  if (jobs.size) return;
  cancelAnimationFrame(frame);
  frame = 0;
  // Last one: leave nothing behind, unless continuous mode still shows its indicator.
  if (!auto) dropLayer();
}

function dropLayer(): void {
  layer?.host.remove();
  layer = null;
}

function setState(job: Job, state: Job["state"]): void {
  job.state = state;
  render(job);
}

function render(job: Job): void {
  const n = job.regions.length;
  job.chip.hidden = job.state === "waiting";
  job.chip.classList.toggle("error", job.state === "error");
  job.toggle.hidden = job.state !== "done" || n === 0;
  job.toggle.textContent = job.showingOriginal ? t("imageShowTranslation") : t("imageShowOriginal");
  job.status.textContent =
    job.state === "error"
      ? t("imageStatusFailed")
      : job.state !== "done"
        ? t("imageStatusTranslating")
        : n === 0
          ? t("imageStatusNone")
          : t(job.partial ? "imageStatusPartial" : "imageStatusDone", String(n));
  updatePill();
}

function addRegion(job: Job, region: ImageRegion): void {
  const [x0, y0, x1, y1] = region.box;
  const box = el("div", `region${region.vertical ? " vertical" : ""}${region.bubble ? "" : " open"}`);
  const inner = el("div", "t");
  // Text nodes only: the text came from a model reading untrusted pixels.
  inner.append(...textNodes(region.text, region.lang, region.vertical));
  if (region.lang) box.lang = region.lang;
  box.style.cssText = `${placeAt(region.box)};color:${region.ink};--halo:${region.fill}`;
  box.append(inner);
  // Before the chip, so the chip stays on top.
  job.box.insertBefore(box, job.chip);
  // Under every region's text, so a bubble's cover never hides a neighbour's translation.
  job.box.prepend(coverPatch(region), ...region.more.map((m) => coverPatch({ ...region, ...m, bubble: true })));
  const entry: RegionEntry = { el: box, inner, vertical: region.vertical, fitPx: MIN_FONT_PX };
  job.regions.push(entry);
  fit(entry);
  applyJobFont(job);
  render(job);
}

const placeAt = ([x0, y0, x1, y1]: readonly number[]) =>
  `left:${x0! * 100}%;top:${y0! * 100}%;width:${(x1! - x0!) * 100}%;height:${(y1! - y0!) * 100}%`;

/**
 * The region's fill, clipped to its cover polygon: solid inside a bubble. On open artwork a solid card
 * hid the picture around the text (sunday-webry cover, 2026-12-08), so there it is a tint over a blur
 * of the page: the original text is unreadable, the artwork's colours stay.
 */
function coverPatch(region: ImageRegion): HTMLElement {
  const xs = region.cover.map(([x]) => x);
  const ys = region.cover.map(([, y]) => y);
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const rel = (v: number, lo: number, hi: number) => (hi > lo ? Math.round(((v - lo) / (hi - lo)) * 10000) / 100 : 0);
  const points = region.cover.map(([x, y]) => `${rel(x, x0, x1)}% ${rel(y, y0, y1)}%`).join(",");
  const patch = el("div", region.bubble ? "patch" : "patch open");
  const background = region.bubble ? region.fill : region.fill.replace(/^rgb\((.*)\)$/, `rgba($1, ${OPEN_TINT})`);
  patch.style.cssText = `${placeAt([x0, y0, x1, y1])};background:${background};clip-path:polygon(${points})`;
  return patch;
}

/** Runs of one or two half-width letters or digits ("50", "L2"), set side by side in one vertical cell. */
const TATE_CHU_YOKO = /(?<![0-9A-Za-z])([0-9A-Za-z]{1,2})(?![0-9A-Za-z])/;

/** Opening brackets stay with the word after them; any other punctuation stays with the word before. */
const OPENING = /^[「『（(〔【《〈“‘\[]+$/u;

/** The text cut into words that lines may break between; null when this browser cannot tell. */
function wordChunks(text: string, lang: string): string[] | null {
  if (!lang || typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") return null;
  try {
    const chunks: string[] = [];
    let glueNext = false;
    for (const { segment, isWordLike } of new Intl.Segmenter(lang, { granularity: "word" }).segment(text)) {
      const attach = chunks.length > 0 && (glueNext || (!isWordLike && segment.trim() !== "" && !OPENING.test(segment)));
      if (attach) chunks[chunks.length - 1] += segment;
      else chunks.push(segment);
      glueNext = !isWordLike && OPENING.test(segment);
    }
    return chunks;
  } catch {
    return null; // a language tag the browser rejects
  }
}

/**
 * The region's text as nodes: a <wbr> between words, which (with word-break: keep-all)
 * are the only places a line may break in CJK text. Without a Segmenter, the plain text.
 */
export function textNodes(text: string, lang: string, vertical: boolean): Node[] {
  const chunks = wordChunks(text, lang) ?? [text];
  const run = (chunk: string) => (vertical ? verticalRuns(chunk) : [document.createTextNode(chunk)]);
  return chunks.flatMap((chunk, i) => (i === 0 ? run(chunk) : [document.createElement("wbr"), ...run(chunk)]));
}

/** Text nodes for vertical text, with short Latin runs wrapped for tate-chu-yoko. */
export function verticalRuns(text: string): Node[] {
  return text.split(TATE_CHU_YOKO).map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const span = document.createElement("span");
    span.className = "tcy";
    span.textContent = part;
    return span;
  });
}

/**
 * One font size for the whole image, like the lettering of a printed page: the
 * median of what each region could fit, and no larger than what a region fits.
 * Sizing each box on its own gave 40px in one bubble and 12px next to it.
 */
function applyJobFont(job: Job): void {
  const fits = job.regions.map((r) => r.fitPx).sort((a, b) => a - b);
  const median = fits[Math.floor(fits.length / 2)] ?? MIN_FONT_PX;
  for (const r of job.regions) r.el.style.fontSize = `${Math.min(r.fitPx, median)}px`;
}

function endJob(msg: Extract<ImageMessage, { type: "llmt-image-end" }>): void {
  const job = byId.get(msg.jobId);
  if (msg.error) {
    if (job) {
      setState(job, "error");
      job.status.title = msg.error.message;
    }
    // A job that never started (iframe, image not found) has only the toast to say so.
    if (job || msg.jobId === "") showImageError(msg.error.message, msg.error.settings);
    // No key or a rejected key: every later scan would fail the same way and pay for nothing.
    if (msg.error.settings) stopAuto();
    return;
  }
  if (!job) return;
  job.partial = msg.partial;
  setState(job, "done");
}

function showImageError(message: string, settings: boolean): void {
  showToast({
    message: t("toastImageFailed", message),
    action: settings
      ? { label: t("openSettings"), onClick: () => void chrome.runtime.sendMessage({ type: "llmt-open-options" }) }
      : undefined,
    autoHideMs: settings ? undefined : 10000,
  });
}

// --- continuous mode ------------------------------------------------------------

interface Auto {
  pill: HTMLElement;
  timer: ReturnType<typeof setInterval>;
  /** Boxes of the candidate pictures at the last poll; null before the first. */
  signature: string | null;
  /** When `signature` last changed. */
  since: number;
  /** This settle is done: a scan was asked for, or there was nothing new. The next change of `signature` re-arms it. */
  handled: boolean;
  /** A scan request has not been answered yet. */
  asking: boolean;
}

let auto: Auto | null = null;

const elementIds = new WeakMap<Element, number>();
let nextElementId = 0;
function elementId(e: Element): number {
  let id = elementIds.get(e);
  if (id === undefined) elementIds.set(e, (id = ++nextElementId));
  return id;
}

export const imageAutoOn = (): boolean => auto !== null;

/** Turns continuous mode on or off; returns whether it is on now. */
function toggleAuto(shortcut: string): boolean {
  if (auto) {
    stopAuto();
    return false;
  }
  const pill = el("div", "pill");
  const text = el("span");
  text.textContent = shortcut ? t("imageAutoOnWithShortcut", shortcut) : t("imageAutoOn");
  const stop = el("button") as HTMLButtonElement;
  stop.type = "button";
  stop.textContent = "✕";
  stop.setAttribute("aria-label", t("imageAutoStop"));
  stop.title = t("imageAutoStop");
  stop.addEventListener("click", stopAuto);
  pill.append(text, stop);
  // Over the page, like the chip: its clicks are ours.
  for (const type of ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "dblclick"])
    pill.addEventListener(type, (e) => e.stopPropagation());
  ensureLayer().append(pill);
  auto = { pill, timer: setInterval(poll, POLL_MS), signature: null, since: 0, handled: false, asking: false };
  poll();
  return true;
}

/** Ends continuous mode: the indicator and every translation go, as if the page were fresh. */
function stopAuto(): void {
  const a = auto;
  if (!a) return;
  auto = null;
  clearInterval(a.timer);
  a.pill.remove();
  for (const job of [...jobs.values()]) removeJob(job);
  dropLayer();
}

/** The indicator stays out of screenshots: hidden while any picture waits for its capture. */
function updatePill(): void {
  if (auto) auto.pill.hidden = [...jobs.values()].some((j) => j.state === "waiting");
}

function poll(): void {
  const a = auto;
  // A background tab has no frames to look at and its screenshot would be of another tab.
  if (!a || a.asking || document.hidden) return;
  if (!a.pill.isConnected) ensureLayer().append(a.pill);
  const vp = viewport();
  const candidates = candidatesOnScreen(vp, Infinity);
  const now = Date.now();
  // Which elements, not only where: a viewer may swap in the next pages at the old pages' exact boxes with no slide.
  const signature = `${rectsSignature(candidates.map((c) => rectOf(c.rect)), vp)}#${candidates.map((c) => elementId(c.img)).join(",")}`;
  if (signature !== a.signature) {
    // The first look counts as settled: the user asked for it just now.
    a.since = a.signature === null ? now - SETTLE_MS : now;
    a.signature = signature;
    a.handled = false;
  }
  if (a.handled || now - a.since < SETTLE_MS) return;
  a.handled = true;
  if (!candidates.some((c) => !jobs.has(c.img) && mostlyVisible(c.visible, rectOf(c.rect)))) return;
  a.asking = true;
  const request: ImageAutoScanMessage = { type: "llmt-image-auto-scan" };
  void Promise.resolve()
    .then(() => chrome.runtime.sendMessage(request) as Promise<ImageAutoScanReply | undefined>)
    .then(
      (reply) => {
        // The background was still busy with an earlier scan: look again after another settle.
        if (auto === a && reply?.started === false) {
          a.handled = false;
          a.since = Date.now();
        }
      },
      () => {}, // the extension was reloaded or the worker is gone; the next page turn tries again
    )
    .finally(() => {
      a.asking = false;
    });
}

// --- layout ---------------------------------------------------------------------

/**
 * Follows the pictures every frame while any job exists. Viewers move pages with
 * CSS transforms on ancestors, which fire no scroll, resize or mutation event;
 * the only way to see them is to look. position() writes nothing when nothing moved.
 */
function tick(): void {
  frame = 0;
  for (const job of [...jobs.values()]) position(job);
  if (jobs.size) frame = requestAnimationFrame(tick);
}

/** Puts the job's container on the image's current box, clipped to the viewport. */
function position(job: Job): void {
  if (!job.el.isConnected) return removeJob(job);
  const r = job.el.getBoundingClientRect();
  const vp = viewport();
  const placedAt = `${r.left},${r.top},${r.width},${r.height},${vp.width},${vp.height}`;
  if (placedAt === job.placedAt) return;
  job.placedAt = placedAt;
  const s = job.box.style;
  // Off screen (a page the viewer slid away): hidden, or its chip would squeeze in at the edge.
  const onScreen = r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < vp.width && r.top < vp.height;
  s.display = onScreen ? "" : "none";
  s.left = `${r.left}px`;
  s.top = `${r.top}px`;
  s.width = `${r.width}px`;
  s.height = `${r.height}px`;
  const cut = { top: Math.max(0, -r.top), right: Math.max(0, r.right - vp.width) };
  // Keep the chip on screen while the image's corner is scrolled out of view.
  job.chip.style.top = `${cut.top + 6}px`;
  job.chip.style.right = `${cut.right + 6}px`;
  if (job.fittedAt?.width !== r.width || job.fittedAt?.height !== r.height) {
    job.fittedAt = { width: r.width, height: r.height };
    for (const entry of job.regions) fit(entry);
    applyJobFont(job);
  }
}

/**
 * Largest font size at which the text fits its box (binary search over
 * integers; each probe is one layout). Text that does not fit even at the
 * minimum is clipped by the box rather than spilling over the artwork.
 */
function fit(entry: RegionEntry): void {
  const { el: box, inner, vertical } = entry;
  const availW = box.clientWidth - 2 * BOX_PADDING_PX;
  const availH = box.clientHeight - 2 * BOX_PADDING_PX;
  if (availW <= 0 || availH <= 0) return; // no layout yet (hidden or detached); position() fits again later
  // A word that cannot break (word-break: keep-all) overflows its line along the inline axis, so shrink until it fits.
  const fits = () =>
    (vertical ? inner.offsetWidth <= availW : inner.offsetHeight <= availH) &&
    inner.scrollWidth <= inner.clientWidth + 1 &&
    inner.scrollHeight <= inner.clientHeight + 1;
  let lo = MIN_FONT_PX;
  let hi = Math.max(MIN_FONT_PX, Math.min(MAX_FONT_PX, Math.floor(vertical ? availW : availH)));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    box.style.fontSize = `${mid}px`;
    if (fits()) lo = mid;
    else hi = mid - 1;
  }
  box.style.fontSize = `${lo}px`;
  entry.fitPx = lo;
}
