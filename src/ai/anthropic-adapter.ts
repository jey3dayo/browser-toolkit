/**
 * Anthropicアダプター
 *
 * Anthropic APIの特徴:
 * - systemメッセージは別パラメータとして送信
 * - max_completion_tokens → max_tokens
 * - 構造化出力は output_config.format（OpenAI 互換の response_format は非対応）
 * - temperature / top_p / top_k は非対応（Claude 4.6 以降で削除。送ると 400）
 */

import { t } from "@/i18n";
import { PROVIDER_CONFIGS } from "@/schemas/provider";
import { isRecord } from "@/utils/guards";
import type { ChatCompletionAdapter, ChatRequestBody } from "./adapter";
import { extractApiErrorMessage } from "./adapter-helpers";

const DEFAULT_MAX_TOKENS = 16_000;

export const anthropicAdapter: ChatCompletionAdapter = {
  buildRequest(token: string, body: ChatRequestBody) {
    const url = `${PROVIDER_CONFIGS.anthropic.baseUrl}/messages`;

    const systemMessages = body.messages.filter((m) => m.role === "system");
    const otherMessages = body.messages.filter((m) => m.role !== "system");

    const anthropicBody: Record<string, unknown> = {
      max_tokens: body.max_completion_tokens ?? DEFAULT_MAX_TOKENS,
      messages: otherMessages,
      model: body.model,
    };

    if (body.output_config) {
      anthropicBody.output_config = body.output_config;
    }

    if (systemMessages.length > 0) {
      anthropicBody.system = systemMessages.map((m) => m.content).join("\n\n");
    }

    const init: RequestInit = {
      body: JSON.stringify(anthropicBody),
      headers: {
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
        "x-api-key": token,
      },
      method: "POST",
    };

    return { init, url };
  },

  extractError(json: unknown, status: number): string {
    return (
      extractApiErrorMessage(json) ??
      t("background.api.providerError", { provider: "Anthropic", status })
    );
  },

  extractText(json: unknown): string | null {
    if (!isRecord(json)) {
      return null;
    }
    const { content } = json;
    if (!Array.isArray(content)) {
      return null;
    }
    for (const block of content) {
      if (
        isRecord(block) &&
        (block.type === "text" || block.type === undefined) &&
        typeof block.text === "string"
      ) {
        return block.text.trim();
      }
    }
    return null;
  },
};
