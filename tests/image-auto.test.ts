// @vitest-environment happy-dom
// Continuous image translation in the page: the toggle, the settle-then-scan watcher, the indicator,
// and what ends the mode. Time is faked; happy-dom has no layout, so each picture's box is stubbed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImageAutoReply, ImageLocateResult, ImageMessage, ImageTarget } from "../src/shared/messages";

type Overlay = typeof import("../src/content/image-overlay");
let overlay: Overlay;
let sendMessage: ReturnType<typeof vi.fn>;

const rects = new Map<Element, { left: number; top: number; width: number; height: number }>();

function addCanvas(left: number, top = 0, width = 300, height = 425): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  rects.set(canvas, { left, top, width, height });
  canvas.getBoundingClientRect = () => {
    const r = rects.get(canvas)!;
    return { ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height, toJSON() {} } as DOMRect;
  };
  document.body.append(canvas);
  return canvas;
}
const moveTo = (el: Element, left: number) => rects.set(el, { ...rects.get(el)!, left });

const layer = () => document.querySelector("llmt-image-layer")?.shadowRoot ?? null;
const pill = () => layer()?.querySelector<HTMLElement>(".pill") ?? null;
const scans = () => sendMessage.mock.calls.filter(([m]) => (m as { type: string }).type === "llmt-image-auto-scan");

function send<T>(msg: ImageMessage): Promise<T> {
  return new Promise((resolve) => overlay.handleImageMessage(msg, (r) => resolve(r as T)));
}
const toggle = (shortcut = "Alt+I") => send<ImageAutoReply>({ type: "llmt-image-auto", uiLanguage: "auto", shortcut });
/** The locate answers after two animation frames or 250 ms, whichever first; fake timers need pushing. */
async function locate(target: ImageTarget): Promise<ImageLocateResult> {
  const answer = send<ImageLocateResult>({ type: "llmt-image-locate", target, uiLanguage: "auto" });
  await vi.advanceTimersByTimeAsync(300);
  return answer;
}
const end = (jobId: string, error?: { message: string; settings: boolean }) =>
  overlay.handleImageMessage({ type: "llmt-image-end", jobId, count: 0, partial: false, error, uiLanguage: "auto" }, () => {});

/** Lets time pass in poll-sized steps so every poll runs, and its message promises settle. */
async function elapse(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 100) await vi.advanceTimersByTimeAsync(Math.min(100, left));
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(1000);
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
  sendMessage = vi.fn(async () => ({ started: true }));
  vi.stubGlobal("chrome", { ...(globalThis as { chrome?: object }).chrome, runtime: { sendMessage } });
  vi.resetModules();
  overlay = await import("../src/content/image-overlay");
});

afterEach(async () => {
  if (pill()) await toggle(); // ends the mode and its timer
  document.body.innerHTML = "";
  document.querySelector("llmt-toast")?.remove();
  rects.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("toggle", () => {
  it("turns on and answers on, then off and answers off", async () => {
    expect(await toggle()).toEqual({ on: true });
    expect(pill()).not.toBeNull();
    expect(await toggle()).toEqual({ on: false });
    expect(layer()).toBeNull();
  });

  it("turning off removes every overlay and the indicator, and stops the watcher", async () => {
    addCanvas(0);
    await toggle();
    await locate({ kind: "new" });
    expect(layer()?.querySelectorAll(".image")).toHaveLength(1);
    await toggle();
    expect(document.querySelector("llmt-image-layer")).toBeNull();
    sendMessage.mockClear();
    addCanvas(310);
    await elapse(2000);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("says how to stop, with the shortcut when there is one", async () => {
    await toggle("Alt+I");
    expect(pill()?.textContent).toContain("Alt+I");
    await toggle();
    await toggle("");
    expect(pill()?.textContent).not.toContain("Alt");
  });

  it("keeps the layer for the indicator when the last overlay is removed", async () => {
    addCanvas(0);
    await toggle();
    await locate({ kind: "new" });
    layer()?.querySelector<HTMLButtonElement>(".chip button:last-of-type")?.click();
    expect(layer()?.querySelectorAll(".image")).toHaveLength(0);
    expect(pill()).not.toBeNull();
  });

  it("the indicator's ✕ turns the mode off", async () => {
    await toggle();
    pill()?.querySelector("button")?.click();
    expect(document.querySelector("llmt-image-layer")).toBeNull();
    expect(await toggle()).toEqual({ on: true });
  });

  it("the indicator's clicks do not reach the page", async () => {
    await toggle();
    const onPage = vi.fn();
    document.addEventListener("click", onPage);
    pill()?.click();
    expect(onPage).not.toHaveBeenCalled();
    document.removeEventListener("click", onPage);
  });
});

describe("watcher", () => {
  it("asks for a scan right away when a picture is already on screen", async () => {
    addCanvas(0);
    await toggle();
    await elapse(100);
    expect(scans()).toHaveLength(1);
  });

  it("sends exactly one scan once the pictures have settled for 400 ms", async () => {
    await toggle();
    const page = addCanvas(0);
    await elapse(200);
    moveTo(page, 100); // the page starts sliding: not settled
    await elapse(200);
    expect(scans()).toHaveLength(0);
    await elapse(600);
    expect(scans()).toHaveLength(1);
    await elapse(3000);
    expect(scans()).toHaveLength(1);
  });

  it("keeps waiting while the pictures keep moving", async () => {
    await toggle();
    const page = addCanvas(0);
    for (let x = 0; x < 20; x++) {
      moveTo(page, x * 10);
      await elapse(200);
    }
    expect(scans()).toHaveLength(0);
    await elapse(600);
    expect(scans()).toHaveLength(1);
  });

  it("scans again for the next page, but not for one that already has an overlay", async () => {
    const first = addCanvas(0);
    await toggle();
    await locate({ kind: "new" }); // what the background's scan does
    sendMessage.mockClear();
    await elapse(1000);
    expect(scans()).toHaveLength(0); // the first page has its job
    const second = addCanvas(400);
    await elapse(1000);
    expect(scans()).toHaveLength(1);
    await locate({ kind: "new" });
    moveTo(first, -300); // turn back: the first page leaves the screen...
    moveTo(second, 0);
    await elapse(1000);
    moveTo(first, 0); // ...and returns
    moveTo(second, 400);
    await elapse(1000);
    expect(scans()).toHaveLength(1);
  });

  it("scans a page that appears in the old page's exact box with no slide in between (sunday-webry's second turn)", async () => {
    const first = addCanvas(0);
    await toggle();
    await locate({ kind: "new" });
    sendMessage.mockClear();
    await elapse(1000);
    moveTo(first, -2000); // turned at once: the old page leaves and the next takes its place between two looks
    addCanvas(0);
    await elapse(1000);
    expect(scans()).toHaveLength(1);
  });

  it("does not ask for a picture that is not mostly on screen", async () => {
    await toggle();
    addCanvas(0, 100, 300, 800); // 700 of 800 px visible
    await elapse(2000);
    expect(scans()).toHaveLength(0);
  });

  it("does not ask again for a picture whose overlay the user removed, until the page changes", async () => {
    addCanvas(0);
    await toggle();
    await locate({ kind: "new" });
    await elapse(1000);
    layer()?.querySelector<HTMLButtonElement>(".chip button:last-of-type")?.click();
    sendMessage.mockClear();
    await elapse(2000);
    expect(scans()).toHaveLength(0);
  });

  it("asks again after another settle when the background was busy", async () => {
    sendMessage.mockResolvedValueOnce({ started: false });
    addCanvas(0);
    await toggle();
    await elapse(100);
    expect(scans()).toHaveLength(1);
    await elapse(200);
    expect(scans()).toHaveLength(1); // not before another settle
    await elapse(600);
    expect(scans()).toHaveLength(2);
  });

  it("does not look while the tab is in the background", async () => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    addCanvas(0);
    await toggle();
    await elapse(2000);
    expect(scans()).toHaveLength(0);
  });

  it("survives the extension having gone away", async () => {
    sendMessage.mockRejectedValue(new Error("Extension context invalidated."));
    addCanvas(0);
    await toggle();
    await elapse(1000);
    expect(pill()).not.toBeNull();
  });
});

describe("indicator", () => {
  it("is shown while on, hidden while a picture waits for its screenshot, shown again after", async () => {
    addCanvas(0);
    await toggle();
    expect(pill()?.hidden).toBe(false);
    const found = await locate({ kind: "new" });
    // happy-dom answers after the frames; the job stays "waiting" until the background says it captured.
    expect(pill()?.hidden).toBe(true);
    if (!found.ok) throw new Error("nothing located");
    overlay.handleImageMessage({ type: "llmt-image-captured", jobId: found.images[0]!.jobId }, () => {});
    expect(pill()?.hidden).toBe(false);
  });
});

describe("errors", () => {
  it("a failure that needs settings turns the mode off and shows the notice once", async () => {
    addCanvas(0);
    await toggle();
    end("", { message: "no key", settings: true });
    expect(document.querySelector("llmt-image-layer")).toBeNull();
    expect(document.querySelectorAll("llmt-toast")).toHaveLength(1);
    sendMessage.mockClear();
    await elapse(2000);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("a rejected key on one picture also turns it off", async () => {
    addCanvas(0);
    await toggle();
    const found = await locate({ kind: "new" });
    if (!found.ok) throw new Error("nothing located");
    end(found.images[0]!.jobId, { message: "401", settings: true });
    expect(pill()).toBeNull();
  });

  it("another failure only marks its picture and the mode stays on", async () => {
    addCanvas(0);
    await toggle();
    const found = await locate({ kind: "new" });
    if (!found.ok) throw new Error("nothing located");
    end(found.images[0]!.jobId, { message: "overloaded", settings: false });
    expect(pill()).not.toBeNull();
    expect(layer()?.querySelector(".chip.error")).not.toBeNull();
  });
});
