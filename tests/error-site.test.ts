import { describe, expect, it } from "vitest";
import { describeAnthropicError } from "../src/background/providers/anthropic";
import { ProviderHttpError, describeHttpError } from "../src/background/providers/http";

describe("error wording by site", () => {
  const unauthorized = new ProviderHttpError("OpenAI", 401, "bad key");
  const missing = new ProviderHttpError("OpenAI", 404, "no model");

  it("sends in-page toasts to the settings page", () => {
    expect(describeHttpError("OpenAI", unauthorized).message).toContain("設定頁");
    expect(describeHttpError("OpenAI", missing).message).toContain("設定頁");
  });

  it("points the options page at its own fields", () => {
    const key = describeHttpError("OpenAI", unauthorized, "options").message;
    const model = describeHttpError("OpenAI", missing, "options").message;
    expect(key).toContain("上方");
    expect(model).toContain("上方");
    expect(key + model).not.toContain("設定頁");
  });

  it("leaves errors that are not about the key or model unchanged", () => {
    const rate = new ProviderHttpError("OpenAI", 429, "slow");
    expect(describeHttpError("OpenAI", rate, "options")).toEqual(describeHttpError("OpenAI", rate));
    expect(describeAnthropicError(new Error("x"), "options")).toEqual(describeAnthropicError(new Error("x")));
  });
});
