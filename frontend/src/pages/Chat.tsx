import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchConversationMessages } from "../api/chat";
import type { StylePreferences } from "../api/auth";
import { useAuth } from "../context/AuthContext";
import { useChat } from "../hooks/useChat";
import { useConversations } from "../hooks/useConversations";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import ConversationSidebar from "../components/chat/ConversationSidebar";
import ChatBubble from "../components/chat/ChatBubble";
import TypingIndicator from "../components/chat/TypingIndicator";
import ChatInput from "../components/chat/ChatInput";
import { ArrowDownIcon, MenuIcon, NewChatIcon } from "../components/chat/icons";

const STATIC_SUGGESTIONS = [
  "Outfit for a wedding function",
  "Smart-casual office looks",
  "Looking for kurtas",
  "Show me casual tops",
];
const BOTTOM_THRESHOLD_PX = 80;

/** Up to 4 starter prompts, personalised from saved style preferences first. */
function buildSuggestions(prefs?: StylePreferences): string[] {
  const personal: string[] = [];
  if (prefs?.vibes?.length) personal.push(`Show me ${prefs.vibes[0].toLowerCase()} looks`);
  if (prefs?.budget?.max) {
    personal.push(`Outfit ideas under ₹${prefs.budget.max.toLocaleString("en-IN")}`);
  }
  return [...personal, ...STATIC_SUGGESTIONS].slice(0, 4);
}

export default function Chat() {
  useDocumentTitle("AI Stylist");
  const { user } = useAuth();
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [historyConversationId, setHistoryConversationId] = useState<number | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const { messages, isStreaming, sendMessage, stopGeneration, clearMessages, conversationId } =
    useChat();
  const { data: conversations } = useConversations();
  const queryClient = useQueryClient();
  const scrollRef = useRef<HTMLDivElement>(null);

  const { data: history, isLoading: historyLoading } = useQuery({
    queryKey: ["conversation-messages", historyConversationId],
    queryFn: () => fetchConversationMessages(historyConversationId!),
    enabled: historyConversationId !== null,
  });

  const handleSelectConversation = useCallback(
    (id: number | null) => {
      clearMessages();
      setActiveConversationId(id);
      setHistoryConversationId(id);
      setAtBottom(true);
    },
    [clearMessages]
  );

  useEffect(() => {
    if (conversationId && Number(conversationId) !== activeConversationId) {
      setActiveConversationId(Number(conversationId));
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    }
  }, [conversationId, activeConversationId, queryClient]);

  // Ctrl/Cmd+Shift+O: new chat. Esc: stop generating.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        handleSelectConversation(null);
      } else if (e.key === "Escape" && isStreaming) {
        stopGeneration();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [handleSelectConversation, isStreaming, stopGeneration]);

  const historyMessages = (history ?? [])
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
      ui: m.ui,
      stopped: m.stopped,
    }));

  const lastLive = messages[messages.length - 1];
  const showTyping = isStreaming && lastLive?.role === "assistant" && lastLive.content === "";
  const liveToRender = showTyping ? messages.slice(0, -1) : messages;
  const allMessages = [...historyMessages, ...liveToRender];
  const isWelcome =
    allMessages.length === 0 && !showTyping && (historyConversationId === null || !historyLoading);

  // Follow new content only while the reader is already at the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [messages, history, showTyping, atBottom]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_THRESHOLD_PX);
  }

  function scrollToBottom() {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }

  function send(text: string) {
    setAtBottom(true);
    sendMessage(text, activeConversationId ?? undefined);
  }

  const activeTitle =
    conversations?.find((c) => c.id === activeConversationId)?.title || "StyleSense AI";
  const suggestions = buildSuggestions(user?.style_preferences);

  return (
    <div className="flex w-full h-full min-h-0">
      <ConversationSidebar
        activeConversationId={activeConversationId}
        onSelectConversation={handleSelectConversation}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />
      <section className="relative flex-1 flex flex-col h-full min-h-0 min-w-0 bg-white">
        <header className="flex items-center gap-1 h-13 px-3 flex-shrink-0">
          <button
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open sidebar"
            className="md:hidden w-9 h-9 flex items-center justify-center text-[#1A1A1A] hover:bg-[#F1F1F2] rounded-lg transition-colors"
          >
            <MenuIcon />
          </button>
          <h1 className="px-1 text-[15px] font-medium text-[#1A1A1A] truncate">
            {isWelcome ? "StyleSense AI" : activeTitle}
          </h1>
          <button
            onClick={() => handleSelectConversation(null)}
            aria-label="New chat"
            className="md:hidden ml-auto w-9 h-9 flex items-center justify-center text-[#1A1A1A] hover:bg-[#F1F1F2] rounded-lg transition-colors"
          >
            <NewChatIcon />
          </button>
        </header>

        {isWelcome ? (
          <div className="flex-1 flex flex-col items-center justify-center px-4 pb-16">
            <h2 className="mb-6 text-center text-2xl md:text-[28px] font-medium text-[#1A1A1A]">
              {user?.first_name ? `What are we styling today, ${user.first_name}?` : "What are we styling today?"}
            </h2>
            <div className="w-full max-w-[680px]">
              <ChatInput
                key={activeConversationId ?? "new"}
                onSend={send}
                onStop={stopGeneration}
                isStreaming={isStreaming}
                placeholder="Ask your stylist anything"
                autoFocus
              />
            </div>
            <div className="mt-4 flex max-w-[680px] flex-wrap justify-center gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="rounded-full border border-[#E3E3E6] px-3.5 py-2 text-[13px] text-[#333] hover:bg-[#F7F7F8] transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div ref={scrollRef} onScroll={handleScroll} className="flex-1 min-h-0 overflow-y-auto">
              <div className="mx-auto max-w-[760px] px-4 md:px-6 pt-4 pb-8 space-y-7">
                {allMessages.map((m, i) => (
                  <ChatBubble
                    key={i}
                    {...m}
                    isStreaming={isStreaming && i === allMessages.length - 1}
                    interactive={!isStreaming && i === allMessages.length - 1}
                    onReply={send}
                  />
                ))}
                {showTyping && <TypingIndicator />}
              </div>
            </div>
            {!atBottom && (
              <button
                onClick={scrollToBottom}
                aria-label="Scroll to latest message"
                className="absolute left-1/2 -translate-x-1/2 bottom-28 z-10 w-9 h-9 flex items-center justify-center rounded-full bg-white border border-[#E0E0E0] text-[#1A1A1A] shadow-[0_4px_14px_rgba(0,0,0,0.12)] hover:bg-[#F7F7F8]"
              >
                <ArrowDownIcon />
              </button>
            )}
            <div className="px-3 md:px-5 pb-3">
              <div className="mx-auto max-w-[760px]">
                <ChatInput onSend={send} onStop={stopGeneration} isStreaming={isStreaming} />
                <p className="mt-2 text-center text-[11px] text-[#999]">
                  StyleSense can make mistakes. Check sizes before you buy.
                </p>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
