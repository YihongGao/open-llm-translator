// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { TRANSLATION_TAG } from "../src/content/segmenter";
import { markTranslationsUnmanaged } from "../src/shared/tab-control";

describe("markTranslationsUnmanaged", () => {
  it("makes every translation node tell Lexical to leave it alone", () => {
    markTranslationsUnmanaged();
    markTranslationsUnmanaged(); // a second injection must not throw
    const node = document.createElement(TRANSLATION_TAG.toLowerCase()) as HTMLElement & { __lexicalUnmanaged?: boolean };
    expect(node.__lexicalUnmanaged).toBe(true);
  });
});
