import { useEffect, type ReactNode } from "react";

export default function Toast({
  children,
  onClose,
  duration = 6000,
}: {
  children: ReactNode;
  onClose: () => void;
  duration?: number;
}) {
  useEffect(() => {
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [onClose, duration]);

  return (
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 bg-[#1A1A1A] px-5 py-3 text-[11px] uppercase tracking-[0.12em] text-white shadow-lg"
    >
      {children}
    </div>
  );
}
