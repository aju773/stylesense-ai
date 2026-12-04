import { useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ArrowUpIcon, StopIcon } from "./icons";

const MAX_HEIGHT_PX = 200;

interface ChatInputProps {
  onSend: (text: string) => void;
  onStop?: () => void;
  isStreaming: boolean;
  placeholder?: string;
  autoFocus?: boolean;
}

export default function ChatInput({
  onSend,
  onStop,
  isStreaming,
  placeholder = "Message StyleSense",
  autoFocus = false,
}: ChatInputProps) {
  const [text, setText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Grow with the content up to MAX_HEIGHT_PX, then scroll.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [text]);

  function handleSend() {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    onSend(trimmed);
    setText("");
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  }

  return (
    <div className="flex items-end gap-1.5 bg-white border border-[#E3E3E6] rounded-[28px] py-1.5 pr-1.5 pl-4 shadow-[0_2px_12px_rgba(0,0,0,0.05)] focus-within:border-[#C8C8CC] transition-colors">
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label="Message"
        autoFocus={autoFocus}
        rows={1}
        className="flex-1 bg-transparent border-none outline-none resize-none py-2 text-[15px] leading-6 text-[#1A1A1A] placeholder:text-[#999] overflow-y-auto"
      />
      {isStreaming ? (
        <button
          onClick={onStop}
          aria-label="Stop generating"
          title="Stop generating (Esc)"
          className="w-9 h-9 flex flex-shrink-0 items-center justify-center rounded-full bg-[#1A1A1A] text-white hover:bg-[#333] transition-colors"
        >
          <StopIcon />
        </button>
      ) : (
        <button
          onClick={handleSend}
          disabled={!text.trim()}
          aria-label="Send message"
          title="Send (Enter)"
          className="w-9 h-9 flex flex-shrink-0 items-center justify-center rounded-full bg-[#1A1A1A] text-white hover:bg-[#333] transition-colors disabled:bg-[#D9D9DC] disabled:cursor-not-allowed"
        >
          <ArrowUpIcon />
        </button>
      )}
    </div>
  );
}
