import { useCallback, useEffect, useRef, useState } from "react";
import {
  useConversations,
  useDeleteConversation,
  useRenameConversation,
  useRestoreConversation,
} from "../../hooks/useConversations";
import { useAuth } from "../../context/AuthContext";
import type { Conversation } from "../../api/chat";
import Toast from "../common/Toast";
import { groupConversations } from "../../lib/groupConversations";
import {
  DotsIcon,
  NewChatIcon,
  PencilIcon,
  SearchIcon,
  SidebarIcon,
  TrashIcon,
} from "./icons";

const COLLAPSE_STORAGE_KEY = "chat.sidebarCollapsed";
const TITLE_MAX_LENGTH = 50;
const UNDO_MS = 5000;

interface ConversationSidebarProps {
  activeConversationId: number | null;
  onSelectConversation: (id: number | null) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const titleOf = (c: Conversation) => c.title || "New conversation";

interface ConversationRowProps {
  conversation: Conversation;
  isActive: boolean;
  onSelect: () => void;
  onDelete: () => void;
}

function ConversationRow({ conversation, isActive, onSelect, onDelete }: ConversationRowProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [draft, setDraft] = useState(conversation.title ?? "");
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const rename = useRenameConversation();

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  function startEditing() {
    setMenuOpen(false);
    setDraft(conversation.title ?? "");
    setIsEditing(true);
  }

  function commit() {
    setIsEditing(false);
    if (draft.trim() !== (conversation.title ?? "")) {
      rename.mutate({ id: conversation.id, title: draft });
    }
  }

  if (isEditing) {
    return (
      <div className="px-2.5 py-2 rounded-lg bg-[#E8E8EA]">
        <input
          ref={inputRef}
          value={draft}
          maxLength={TITLE_MAX_LENGTH}
          aria-label="Conversation title"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setDraft(conversation.title ?? "");
              setIsEditing(false);
            }
          }}
          className="w-full text-[13.5px] text-[#1A1A1A] bg-transparent outline-none border-b border-[#1A1A1A]"
        />
      </div>
    );
  }

  return (
    <div
      ref={menuRef}
      className={`group relative flex items-center rounded-lg transition-colors ${
        isActive ? "bg-[#E8E8EA]" : "hover:bg-[#EFEFF1]"
      }`}
    >
      <button
        onClick={onSelect}
        aria-current={isActive ? "page" : undefined}
        title={titleOf(conversation)}
        className="flex-1 min-w-0 text-left px-2.5 py-2 text-[13.5px] text-[#1A1A1A] truncate"
      >
        {titleOf(conversation)}
      </button>
      <button
        onClick={() => setMenuOpen((open) => !open)}
        aria-label={`Options for ${titleOf(conversation)}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className={`mr-1 w-7 h-7 flex flex-shrink-0 items-center justify-center rounded-md text-[#777] hover:text-[#1A1A1A] focus:opacity-100 transition-opacity ${
          menuOpen || isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100 max-md:opacity-100"
        }`}
      >
        <DotsIcon />
      </button>
      {menuOpen && (
        <div
          role="menu"
          className="absolute right-1 top-9 z-30 w-40 rounded-xl bg-white p-1 shadow-[0_8px_30px_rgba(0,0,0,0.16)]"
        >
          <button
            role="menuitem"
            onClick={startEditing}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-[#F3F3F3]"
          >
            <PencilIcon /> Rename
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onDelete();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-[#D64045] hover:bg-[#F3F3F3]"
          >
            <TrashIcon /> Delete
          </button>
        </div>
      )}
    </div>
  );
}

function IconButton({
  label,
  onClick,
  children,
  shortcut,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  shortcut?: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      className="w-9 h-9 flex items-center justify-center rounded-lg text-[#555] hover:bg-[#E8E8EA] hover:text-[#1A1A1A] transition-colors"
    >
      {children}
    </button>
  );
}

function SidebarContent({
  activeConversationId,
  onSelectConversation,
  collapsed,
  onToggle,
  toggleLabel,
  searchRef,
}: {
  activeConversationId: number | null;
  onSelectConversation: (id: number | null) => void;
  collapsed: boolean;
  onToggle: () => void;
  toggleLabel: string;
  searchRef: React.RefObject<HTMLInputElement | null>;
}) {
  const { data: conversations, isLoading } = useConversations();
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [deleted, setDeleted] = useState<{ id: number; wasActive: boolean } | null>(null);
  const deleteConversation = useDeleteConversation();
  const restoreConversation = useRestoreConversation();
  const closeToast = useCallback(() => setDeleted(null), []);

  function handleDelete(conversation: Conversation) {
    const wasActive = conversation.id === activeConversationId;
    deleteConversation.mutate(conversation.id);
    if (wasActive) onSelectConversation(null);
    setDeleted({ id: conversation.id, wasActive });
  }

  function undoDelete() {
    if (!deleted) return;
    restoreConversation.mutate(deleted.id);
    if (deleted.wasActive) onSelectConversation(deleted.id);
    setDeleted(null);
  }

  const filtered = (conversations ?? []).filter((c) =>
    titleOf(c).toLowerCase().includes(query.trim().toLowerCase())
  );
  const groups = groupConversations(filtered);
  const name = user?.first_name || user?.email.split("@")[0] || "";

  return (
    <div className={`h-full flex flex-col ${collapsed ? "w-14 items-center" : "w-[260px]"}`}>
      <div
        className={`flex p-2.5 ${
          collapsed ? "flex-col items-center gap-1" : "items-center justify-between"
        }`}
      >
        <IconButton label={toggleLabel} onClick={onToggle}>
          <SidebarIcon />
        </IconButton>
        <div className={`flex gap-0.5 ${collapsed ? "flex-col" : ""}`}>
          <IconButton
            label="Search chats"
            shortcut="Ctrl+K"
            onClick={() => {
              if (collapsed) onToggle();
              setTimeout(() => searchRef.current?.focus());
            }}
          >
            <SearchIcon />
          </IconButton>
          <IconButton label="New chat" shortcut="Ctrl+Shift+O" onClick={() => onSelectConversation(null)}>
            <NewChatIcon />
          </IconButton>
        </div>
      </div>

      {!collapsed && (
        <>
          <button
            onClick={() => onSelectConversation(null)}
            className="mx-2 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium text-[#1A1A1A] hover:bg-[#EFEFF1]"
          >
            <span className="w-6 h-6 rounded-full bg-[#6366F1]/10 text-[#6366F1] text-xs flex items-center justify-center">
              ✦
            </span>
            StyleSense AI
          </button>
          <label className="mx-2 mt-1 mb-1 flex items-center gap-2 rounded-lg bg-[#EBEBED] px-2.5 py-2 text-[#777] focus-within:ring-1 focus-within:ring-[#1A1A1A]/20">
            <SearchIcon size={15} />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search chats"
              aria-label="Search chats"
              className="flex-1 min-w-0 bg-transparent text-[13px] text-[#1A1A1A] outline-none placeholder:text-[#999]"
            />
            <kbd className="hidden md:inline text-[10px] text-[#999] border border-[#DDD] rounded px-1">Ctrl K</kbd>
          </label>

          <nav aria-label="Conversation history" className="flex-1 overflow-y-auto px-2 pb-3">
            {isLoading && <p className="px-2.5 py-3 text-[13px] text-[#999]">Loading…</p>}
            {!isLoading && filtered.length === 0 && (
              <p className="px-2.5 py-3 text-[13px] text-[#999]">
                {query ? `No chats match “${query}”` : "No chats yet. Start one above."}
              </p>
            )}
            {groups.map((group) => (
              <div key={group.label}>
                <h3 className="px-2.5 pt-4 pb-1.5 text-[11px] font-medium text-[#999]">{group.label}</h3>
                {group.items.map((conversation) => (
                  <ConversationRow
                    key={conversation.id}
                    conversation={conversation}
                    isActive={conversation.id === activeConversationId}
                    onSelect={() => onSelectConversation(conversation.id)}
                    onDelete={() => handleDelete(conversation)}
                  />
                ))}
              </div>
            ))}
          </nav>
        </>
      )}

      <div
        className={`mt-auto border-t border-[#EBEBED] p-2.5 flex items-center gap-2.5 ${
          collapsed ? "justify-center w-full" : ""
        }`}
      >
        <span
          title={name}
          className="w-8 h-8 rounded-full bg-[#1A1A1A] text-white text-xs font-semibold flex flex-shrink-0 items-center justify-center uppercase"
        >
          {name.slice(0, 1)}
        </span>
        {!collapsed && <span className="text-[13.5px] text-[#1A1A1A] truncate">{name}</span>}
      </div>

      {deleted && (
        <Toast onClose={closeToast} duration={UNDO_MS}>
          <span>Chat deleted</span>
          <button onClick={undoDelete} className="font-semibold text-[#C9A96E] hover:underline">
            Undo
          </button>
        </Toast>
      )}
    </div>
  );
}

export default function ConversationSidebar({
  activeConversationId,
  onSelectConversation,
  mobileOpen,
  onCloseMobile,
}: ConversationSidebarProps) {
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(COLLAPSE_STORAGE_KEY) === "true"
  );
  const desktopSearchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    localStorage.setItem(COLLAPSE_STORAGE_KEY, String(collapsed));
  }, [collapsed]);

  // Ctrl/Cmd+K: focus chat search, expanding the rail first if needed.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (mobileOpen) {
          mobileSearchRef.current?.focus();
          return;
        }
        setCollapsed(false);
        setTimeout(() => desktopSearchRef.current?.focus());
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseMobile();
    };
    document.addEventListener("keydown", onKeyDown);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen, onCloseMobile]);

  function selectAndCloseMobile(id: number | null) {
    onSelectConversation(id);
    onCloseMobile();
  }

  return (
    <>
      <aside
        className={`hidden md:block flex-shrink-0 h-full bg-[#F7F7F8] overflow-hidden transition-[width] duration-200 ease-out ${
          collapsed ? "w-14" : "w-[260px]"
        }`}
      >
        <SidebarContent
          activeConversationId={activeConversationId}
          onSelectConversation={onSelectConversation}
          collapsed={collapsed}
          onToggle={() => setCollapsed((c) => !c)}
          toggleLabel={collapsed ? "Open sidebar" : "Close sidebar"}
          searchRef={desktopSearchRef}
        />
      </aside>

      <div
        onClick={onCloseMobile}
        aria-hidden="true"
        className={`md:hidden fixed inset-0 z-40 bg-black/30 transition-opacity duration-300 ${
          mobileOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Conversation history"
        aria-hidden={!mobileOpen}
        inert={!mobileOpen}
        className={`md:hidden fixed inset-y-0 left-0 z-50 w-[280px] bg-[#F7F7F8] shadow-2xl transition-transform duration-300 ease-out ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <SidebarContent
          activeConversationId={activeConversationId}
          onSelectConversation={selectAndCloseMobile}
          collapsed={false}
          onToggle={onCloseMobile}
          toggleLabel="Close sidebar"
          searchRef={mobileSearchRef}
        />
      </aside>
    </>
  );
}
