import type { Name } from "../../shared/glossary";
import type { PageContext } from "../../shared/messages";
import { t, type MessageKey } from "../../shared/i18n";

export interface ProviderRequest {
  /** Source texts; results refer to them by 0-based index. */
  texts: readonly string[];
  targetLang: string;
  page: PageContext;
  /** Null for a page in no work; else the work's names that occur in `texts` (see buildUserMessage). */
  names: readonly Name[] | null;
  /** Called once when the API response starts streaming. */
  onResponseStart?: () => void;
}

export type ProviderEvent =
  | { kind: "segment"; index: number; text: string }
  /** Always the last event. `reason` explains why some segments may be missing. */
  | {
      kind: "end";
      reason: "complete" | "max_tokens" | "refusal";
      usage?: TokenUsage;
      /** Model that actually produced the output, as reported by the API. */
      servedModel?: string;
      /** A fallback model took over after the requested one declined. */
      fallback?: boolean;
      /** Names the model reported translating (only asked for when `names` is not null). */
      learned: Name[];
    };

export interface TokenUsage {
  /** Uncached input (after the last cache breakpoint). */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/**
 * One implementation per backend (Anthropic, OpenAI, Gemini). Implementations
 * throw on transport/API errors; partial results already yielded stay valid.
 */
export interface TranslationProvider {
  translate(req: ProviderRequest, signal: AbortSignal): AsyncGenerator<ProviderEvent>;
}

/** Where an error is shown: in-page toasts send the user to the settings page, the options page points at its own fields. */
export type ErrorSite = "page" | "options";

const OPTIONS_VARIANT: Partial<Record<MessageKey, MessageKey>> = {
  errKeyInvalid: "errKeyInvalidOptions",
  errModelNotFound: "errModelNotFoundOptions",
  errAnthropicModelNotFound: "errAnthropicModelNotFoundOptions",
};

export function errorText(site: ErrorSite, key: MessageKey, ...subs: string[]): string {
  return t(site === "options" ? (OPTIONS_VARIANT[key] ?? key) : key, ...subs);
}

export interface ErrorInfo {
  message: string;
  /** Fixable in the options page (key or model). */
  settings: boolean;
}
