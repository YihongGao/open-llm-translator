import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "../src/shared/settings";

const created = vi.hoisted(() => ({ settings: [] as Settings[] }));

vi.mock("../src/background/providers/registry", async (orig) => ({
  ...(await orig<typeof import("../src/background/providers/registry")>()),
  createProvider: (settings: Settings) => {
    created.settings.push(settings);
    return {
      explicitPromptCache: false,
      describeError: () => ({ message: "boom", settings: true }),
      provider: {
        async *translate() {
          yield { kind: "segment", index: 0, text: "translated" };
        },
      },
    };
  },
}));

type Listener = (msg: unknown, sender: { url?: string }, respond: (r: unknown) => void) => boolean;

const OPTIONS_URL = "chrome-extension://abc/options.html";
const store: Record<string, unknown> = {};
let onMessage: Listener;

async function send(msg: unknown, url: string | undefined): Promise<{ handled: boolean; response?: unknown }> {
  let response: unknown;
  const done = new Promise<void>((resolve) => {
    const handled = onMessage(msg, { url }, (r) => {
      response = r;
      resolve();
    });
    if (!handled) resolve();
  });
  const handled = await Promise.race([done.then(() => response !== undefined), new Promise<boolean>((r) => setTimeout(() => r(false), 50))]);
  return { handled, response };
}

beforeEach(async () => {
  created.settings.length = 0;
  for (const k of Object.keys(store)) delete store[k];
  Object.assign(store, { model: "claude-haiku-5-5", anthropicApiKey: "stored-key", targetLang: "ja" });
  const noop = { addListener: () => {} };
  const real = (globalThis as { chrome?: Record<string, unknown> }).chrome;
  vi.stubGlobal("__LLMT_DEBUG__", false);
  vi.stubGlobal("chrome", {
    ...real,
    runtime: {
      getURL: (p: string) => `chrome-extension://abc/${p}`,
      onConnect: noop,
      onInstalled: noop,
      onMessage: { addListener: (l: Listener) => (onMessage = l) },
    },
    commands: { onCommand: noop },
    contextMenus: { onClicked: noop },
    storage: {
      local: {
        get: async () => ({ ...store }),
        set: vi.fn(async (patch: Record<string, unknown>) => void Object.assign(store, patch)),
      },
    },
  });
  vi.resetModules();
  await import("../src/background/index");
});

describe("test connection", () => {
  it("uses the typed key for the selected provider without writing it to storage", async () => {
    const { response } = await send({ type: "llmt-test-connection", key: "  typed-key  " }, OPTIONS_URL);
    expect(response).toEqual({ ok: true, sample: "translated" });
    expect(created.settings[0]!.anthropicApiKey).toBe("typed-key");
    expect(created.settings[0]!.targetLang).toBe("ja");
    expect(store.anthropicApiKey).toBe("stored-key");
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it("falls back to the stored key when no key is typed", async () => {
    await send({ type: "llmt-test-connection" }, OPTIONS_URL);
    expect(created.settings[0]!.anthropicApiKey).toBe("stored-key");
  });

  it("ignores a key that is not a string", async () => {
    await send({ type: "llmt-test-connection", key: { toString: () => "evil" } }, OPTIONS_URL);
    expect(created.settings[0]!.anthropicApiKey).toBe("stored-key");
  });

  it("rejects a message that does not come from the options page", async () => {
    const page = await send({ type: "llmt-test-connection", key: "k" }, "https://example.com/options.html");
    const noUrl = await send({ type: "llmt-test-connection", key: "k" }, undefined);
    expect(page.handled).toBe(false);
    expect(noUrl.handled).toBe(false);
    expect(created.settings).toHaveLength(0);
  });
});
