import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import type { ChatMessage } from "../../hooks/useChat";
import PicksBlock from "./PicksBlock";
import A2uiBlock from "./a2ui/A2uiBlock";
import { CheckIcon, CopyIcon } from "./icons";

const MARKER_RE = /\s*\[\[product:\d+\]\]/g;
const WHY_BLOCK_RE = /\n*\[\[why:[\s\S]*$/;
const OUTFIT_LINE_RE = /^[ \t]*\[\[outfit:[^\]]*\]\].*$/gm;
const REPLY_LINE_RE = /^[ \t]*\[\[reply:[^\]]*\]\][ \t]*$/gm;
const COMPARE_LINE_RE = /^[ \t]*\[\[compare:[^\]]*\]\][ \t]*$/gm;
const ASK_LINE_RE = /^[ \t]*\[\[ask:[^\]]*\]\][ \t]*$/gm;
const STRIP_PATTERNS = [MARKER_RE, OUTFIT_LINE_RE, COMPARE_LINE_RE, REPLY_LINE_RE, ASK_LINE_RE, WHY_BLOCK_RE];
function countPendingProducts(content: string): number {
  const ids = new Set<string>();
  for (const match of content.matchAll(/\[\[product:(\d+)\]\]/g)) {
    ids.add(match[1]);
  }
  return ids.size;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <button
      onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}
      aria-label={copied ? "Copied" : "Copy message"}
      title={copied ? "Copied" : "Copy"}
      className="w-8 h-8 flex items-center justify-center rounded-lg text-[#777] hover:bg-[#F1F1F2] hover:text-[#1A1A1A] transition-colors"
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </button>
  );
}

export default function ChatBubble({
  role,
  content,
  ui,
  stopped,
  isStreaming,
  interactive = false,
  onReply,
}: ChatMessage & { isStreaming?: boolean; interactive?: boolean; onReply?: (text: string) => void }) {
  const isUser = role === "user";
  const displayContent = isUser
    ? content
    : STRIP_PATTERNS.reduce((text, pattern) => text.replace(pattern, ""), content).trimEnd();
  const pendingCount =
    !isUser && isStreaming && !ui ? countPendingProducts(content) : 0;
  // Actions stay visible on the latest message and on touch screens; elsewhere they appear on hover.
  const actionsClass = `mt-1 flex gap-0.5 transition-opacity ${
    interactive ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100 max-md:opacity-100"
  }`;

  if (isUser) {
    return (
      <div className="group flex flex-col items-end">
        <div className="max-w-[85%] md:max-w-[75%] bg-[#F1F1F2] text-[#1A1A1A] px-4 py-2.5 rounded-[20px] whitespace-pre-wrap break-words">
          <p className="text-[15px] leading-relaxed">{content}</p>
        </div>
        <div className={actionsClass}>
          <CopyButton text={content} />
        </div>
      </div>
    );
  }

  return (
    <div className="group">
      <div className="text-[15px] leading-7 text-[#1A1A1A] [&_p]:mb-3 [&_p:last-child]:mb-0 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-5">
        <ReactMarkdown>{displayContent}</ReactMarkdown>
      </div>
      {stopped && <p className="mt-1 text-xs italic text-[#999]">Stopped</p>}
      {ui ? (
        <A2uiBlock
          messages={ui}
          interactive={interactive}
          onAction={(action) => {
            if (action.name === "quickReply") onReply?.(String(action.context.label));
          }}
        />
      ) : (
        <PicksBlock pendingCount={pendingCount} />
      )}
      {!isStreaming && displayContent && (
        <div className={actionsClass}>
          <CopyButton text={displayContent} />
        </div>
      )}
    </div>
  );
}
