// Continuous image translation, background side: the shortcut and the popup button toggle the mode in the
// tab's content script, which watches the page and asks for a scan whenever a new picture settles on screen.

import type { ImageAutoReply, ImageMessage } from "../shared/messages";
import { loadSettings } from "../shared/settings";
import { ensureReady, tell, translateImages } from "./image-translate";

const COMMAND = "translate-images";

/** Turns continuous translation on or off in the tab, loading the content script first. The key press or popup click granted activeTab. */
export async function toggleImageAuto(tab: chrome.tabs.Tab): Promise<ImageAutoReply | null> {
  const tabId = tab.id;
  if (tabId === undefined) return null;
  const { uiLanguage } = await loadSettings();
  if (!(await ensureReady(tabId))) {
    console.info("[llmt] this tab cannot be scripted");
    return null;
  }
  // The indicator tells the user which key stops it; this is what they configured, not our default.
  const shortcut = (await chrome.commands.getAll()).find((c) => c.name === COMMAND)?.shortcut ?? "";
  const msg: ImageMessage = { type: "llmt-image-auto", uiLanguage, shortcut };
  return ((await tell(tabId, msg))?.reply as ImageAutoReply | undefined) ?? null;
}

/** Tabs whose scan is still locating pictures and taking its screenshot. */
const scanning = new Set<number>();

/**
 * Translates the pictures that are new on screen in the tab. One scan locates and captures at a time per tab;
 * a request that arrives meanwhile is refused (false) and the page asks again after its next settle. The
 * model calls run on after the capture, so a page turn during them is not kept waiting.
 */
export function startAutoScan(tab: chrome.tabs.Tab): boolean {
  const tabId = tab.id;
  if (tabId === undefined || scanning.has(tabId)) return false;
  scanning.add(tabId);
  const captured = () => void scanning.delete(tabId);
  void translateImages(tab, { kind: "new" }, 0, captured).finally(captured);
  return true;
}
