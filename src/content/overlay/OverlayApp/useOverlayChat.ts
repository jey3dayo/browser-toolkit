import { Result } from "@praha/byethrow";
import { useLayoutEffect, useRef, useState } from "react";
import { nonEmpty, object, pipe, string } from "valibot";
import type { ChatMessage } from "@/background/runtime_types";
import { t } from "@/i18n";
import { isResultType } from "@/schemas/result";

const ChatReplySchema = object({ text: pipe(string(), nonEmpty()) });
const ChatErrorSchema = pipe(string(), nonEmpty());

type ChatStatus = "idle" | "pending" | { error: string };

export function useOverlayChat(primary: string) {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatStatus, setChatStatus] = useState<ChatStatus>("idle");
  const [draft, setDraft] = useState("");
  const chatRequestIdRef = useRef(0);
  const [prevPrimary, setPrevPrimary] = useState(primary);
  const isChatting = chatStatus === "pending";

  // Reset chat state when AI result changes to a new context. Adjusting
  // state during render (rather than in an effect) avoids an extra
  // render pass; see https://react.dev/learn/you-might-not-need-an-effect
  if (primary !== prevPrimary) {
    setPrevPrimary(primary);
    setChatMessages([]);
    setChatStatus("idle");
    setDraft("");
  }
  useLayoutEffect(() => {
    chatRequestIdRef.current += 1;
  }, [primary]);

  const handleChatSend = async (): Promise<void> => {
    const text = draft.trim();
    if (!text || isChatting) {
      return;
    }
    chatRequestIdRef.current += 1;
    const requestId = chatRequestIdRef.current;
    const userMessage: ChatMessage = { content: text, role: "user" };
    const nextMessages = [...chatMessages, userMessage];
    setChatMessages(nextMessages);
    setChatStatus("pending");

    const reply = await Result.pipe(
      Result.try({
        catch: () => t("content.overlay.chatFailed"),
        try: (): Promise<unknown> =>
          chrome.runtime.sendMessage({
            action: "chatFollowUp",
            context: primary,
            messages: nextMessages,
          }),
      }),
      Result.andThen((response) =>
        isResultType(response, ChatReplySchema, ChatErrorSchema)
          ? response
          : Result.fail(t("content.overlay.chatResponseFailed"))
      )
    );
    if (requestId !== chatRequestIdRef.current) {
      return;
    }
    if (Result.isFailure(reply)) {
      setChatMessages(chatMessages);
      setChatStatus({ error: reply.error });
      return;
    }
    setChatMessages([
      ...nextMessages,
      { content: reply.value.text, role: "assistant" },
    ]);
    setChatStatus("idle");
    setDraft("");
  };

  return {
    chatError: typeof chatStatus === "object" ? chatStatus.error : undefined,
    chatMessages,
    draft,
    handleChatSend,
    isChatting,
    setDraft,
  };
}
