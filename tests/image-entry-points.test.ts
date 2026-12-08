// The ways to start image translation that do not need the right-click menu
// (sites such as sunday-webry cancel `contextmenu`): a keyboard command, and a
// popup button that asks the background to do the same.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const translateImages = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../src/background/image-translate", async (orig) => ({
  ...(await orig<typeof import("../src/background/image-translate")>()),
  translateImages,
}));

type CommandListener = (command: string, tab?: { id?: number }) => void;
type MessageListener = (msg: unknown, sender: { url?: string }, respond: (r: unknown) => void) => boolean;

const POPUP_URL = "chrome-extension://abc/popup.html";
let onCommand: CommandListener;
let onMessage: MessageListener;
const tab = { id: 7, windowId: 1 };

beforeEach(async () => {
  translateImages.mockClear();
  const noop = { addListener: () => {} };
  const real = (globalThis as { chrome?: Record<string, unknown> }).chrome;
  vi.stubGlobal("__LLMT_DEBUG__", false);
  vi.stubGlobal("chrome", {
    ...real,
    runtime: {
      getURL: (p: string) => `chrome-extension://abc/${p}`,
      onConnect: noop,
      onInstalled: noop,
      onMessage: { addListener: (l: MessageListener) => (onMessage = l) },
    },
    commands: { onCommand: { addListener: (l: CommandListener) => (onCommand = l) } },
    contextMenus: { onClicked: noop },
    tabs: { get: vi.fn(async () => tab) },
  });
  vi.resetModules();
  await import("../src/background/index");
});

describe("translate-images shortcut", () => {
  it("translates the images on screen in the tab it was pressed in", () => {
    onCommand("translate-images", tab);
    expect(translateImages).toHaveBeenCalledWith(tab, { kind: "visible" });
  });

  it("is declared in the manifest with a description every locale has", () => {
    const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8"));
    expect(manifest.commands["translate-images"].description).toBe("__MSG_cmdTranslateImages__");
    for (const locale of ["en", "ja", "zh_CN", "zh_TW"]) {
      const messages = JSON.parse(readFileSync(`public/_locales/${locale}/messages.json`, "utf8"));
      expect(messages.cmdTranslateImages?.message, locale).toBeTruthy();
      expect(messages.popupTranslateImages?.message, locale).toBeTruthy();
    }
  });
});

describe("popup button", () => {
  const request = { type: "llmt-translate-screen-images", tabId: 7 };

  it("translates the images on screen in the tab the popup names, and answers at once", async () => {
    const respond = vi.fn();
    onMessage(request, { url: POPUP_URL }, respond);
    await vi.waitFor(() => expect(translateImages).toHaveBeenCalledWith(tab, { kind: "visible" }));
    expect(chrome.tabs.get).toHaveBeenCalledWith(7);
    expect(respond).toHaveBeenCalledWith({ ok: true });
  });

  it("ignores the same message from a web page's content script", async () => {
    onMessage(request, { url: "https://evil.test/" }, vi.fn());
    await new Promise((r) => setTimeout(r, 10));
    expect(translateImages).not.toHaveBeenCalled();
  });
});
