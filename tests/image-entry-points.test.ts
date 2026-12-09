// The ways to start image translation that do not need the right-click menu
// (sites such as sunday-webry cancel `contextmenu`): a keyboard command, and a
// popup button that asks the background to do the same. Both toggle continuous
// mode in the tab; the page then asks for scans of the pictures that are new.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const translateImages = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}));
vi.mock("../src/background/image-translate", async (orig) => ({
  ...(await orig<typeof import("../src/background/image-translate")>()),
  translateImages,
}));
vi.mock("../src/shared/tab-control", async (orig) => ({
  ...(await orig<typeof import("../src/shared/tab-control")>()),
  getTabState: vi.fn(async () => ({ active: false, subtitles: null, images: false })),
}));
vi.mock("../src/shared/settings", async (orig) => ({
  ...(await orig<typeof import("../src/shared/settings")>()),
  loadSettings: vi.fn(async () => ({ uiLanguage: "ja" })),
}));

type CommandListener = (command: string, tab?: { id?: number }) => void;
type Sender = { url?: string; id?: string; tab?: { id?: number } };
type MessageListener = (msg: unknown, sender: Sender, respond: (r: unknown) => void) => boolean;

const POPUP_URL = "chrome-extension://abc/popup.html";
let onCommand: CommandListener;
let onMessage: MessageListener;
const tab = { id: 7, windowId: 1 };
const sendMessage = vi.fn(async (..._args: unknown[]) => ({ on: true }));
const toggled = { type: "llmt-image-auto", uiLanguage: "ja", shortcut: "Alt+I" };

beforeEach(async () => {
  translateImages.mockReset();
  translateImages.mockImplementation(async () => {});
  sendMessage.mockClear();
  const noop = { addListener: () => {} };
  const real = (globalThis as { chrome?: Record<string, unknown> }).chrome;
  vi.stubGlobal("__LLMT_DEBUG__", false);
  vi.stubGlobal("chrome", {
    ...real,
    runtime: {
      id: "abc",
      getURL: (p: string) => `chrome-extension://abc/${p}`,
      onConnect: noop,
      onInstalled: noop,
      onMessage: { addListener: (l: MessageListener) => (onMessage = l) },
    },
    commands: {
      onCommand: { addListener: (l: CommandListener) => (onCommand = l) },
      getAll: vi.fn(async () => [{ name: "toggle-translation", shortcut: "Alt+T" }, { name: "translate-images", shortcut: "Alt+I" }]),
    },
    contextMenus: { onClicked: noop },
    tabs: { get: vi.fn(async () => tab), sendMessage },
  });
  vi.resetModules();
  await import("../src/background/index");
});

describe("translate-images shortcut", () => {
  it("toggles continuous translation in the tab it was pressed in, telling the page the key", async () => {
    onCommand("translate-images", tab);
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith(7, toggled, { frameId: 0 }));
    expect(translateImages).not.toHaveBeenCalled();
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

  it("toggles continuous translation in the tab the popup names, and answers at once", async () => {
    const respond = vi.fn();
    onMessage(request, { url: POPUP_URL }, respond);
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith(7, toggled, { frameId: 0 }));
    expect(chrome.tabs.get).toHaveBeenCalledWith(7);
    expect(respond).toHaveBeenCalledWith({ ok: true });
  });

  it("ignores the same message from a web page's content script", async () => {
    onMessage(request, { url: "https://evil.test/" }, vi.fn());
    await new Promise((r) => setTimeout(r, 10));
    expect(sendMessage).not.toHaveBeenCalled();
  });
});

describe("continuous scan request", () => {
  const scan = { type: "llmt-image-auto-scan" };
  const fromPage = (tabId: number, respond = vi.fn()) => {
    onMessage(scan, { id: "abc", tab: { id: tabId } }, respond);
    return respond;
  };

  it("translates the new pictures in the tab that asked, and says it started", () => {
    const respond = fromPage(7);
    expect(translateImages).toHaveBeenCalledTimes(1);
    expect(translateImages.mock.calls[0]!.slice(0, 2)).toEqual([{ id: 7 }, { kind: "new" }]);
    expect(respond).toHaveBeenCalledWith({ started: true });
  });

  it("runs one scan per tab until it has captured, refusing the others", () => {
    const captured = new Map<number, () => void>();
    translateImages.mockImplementation(async (...args: unknown[]) => {
      captured.set((args[0] as { id: number }).id, args[3] as () => void);
      await new Promise(() => {}); // the model calls run on long after the capture
    });
    expect(fromPage(7)).toHaveBeenCalledWith({ started: true });
    expect(fromPage(7)).toHaveBeenCalledWith({ started: false });
    expect(fromPage(8)).toHaveBeenCalledWith({ started: true });
    expect(translateImages).toHaveBeenCalledTimes(2);
    captured.get(7)!();
    expect(fromPage(7)).toHaveBeenCalledWith({ started: true });
  });

  it("frees the tab when a scan ends without capturing", async () => {
    translateImages.mockImplementation(async () => {}); // e.g. no key: returns before any screenshot
    fromPage(7);
    await new Promise((r) => setTimeout(r, 0));
    expect(fromPage(7)).toHaveBeenCalledWith({ started: true });
  });

  it("ignores a message that is not from our own content script in a tab", () => {
    onMessage(scan, { id: "someone-else", tab: { id: 7 } }, vi.fn());
    onMessage(scan, { id: "abc", url: POPUP_URL }, vi.fn());
    expect(translateImages).not.toHaveBeenCalled();
  });
});
