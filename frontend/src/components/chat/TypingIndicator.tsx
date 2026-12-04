export default function TypingIndicator() {
  return (
    <div role="status" aria-label="StyleSense is typing" className="flex items-center gap-1.5 h-7">
      <span className="w-2 h-2 rounded-full bg-[#AAA] animate-bounce [animation-delay:0ms]" />
      <span className="w-2 h-2 rounded-full bg-[#AAA] animate-bounce [animation-delay:150ms]" />
      <span className="w-2 h-2 rounded-full bg-[#AAA] animate-bounce [animation-delay:300ms]" />
    </div>
  );
}
