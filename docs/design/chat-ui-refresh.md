# Chat UI refresh — decisions

Goal: make the chat page (sidebar + chat window) feel as interactive and friendly as ChatGPT / Claude / Gemini, while keeping the StyleSense brand.

Decided 2026-12-04 in a design grilling session. Prototype: `.scratch/chat-ui-prototype/index.html`.

## Scope

- Mostly frontend.
- Two small backend additions:
  - **Delete conversation** — soft delete (`Conversation.is_active = False`); list endpoint hides inactive chats.
  - **Stop generating** — client sends a stop event over the WebSocket; the partial reply is kept, saved to history and marked "Stopped".
- Out of scope for now: pin chat, regenerate, edit-and-resend, thumbs up/down.

## Message layout

- Centered column, ~760px max width.
- User message: small right-aligned bubble.
- Assistant message: plain full-width text, no bubble, small sparkle mark on the left. Product cards get the full column width.

## New chat / welcome screen

- Greeting with the user's name.
- Big centered input; it moves to the bottom after the first message.
- 4 suggestion cards built from the user's saved style preferences and budget; static fallback when none are set.

## Sidebar

- Top: sidebar toggle, "New chat" row with icon, search box (client-side filter).
- Conversations grouped by date: Today, Yesterday, Previous 7 days, Older.
- Row hover shows a `⋯` menu: Rename, Delete.
- Delete shows an undo toast ("Chat deleted · Undo", 5s).
- Collapsed state is a slim 56px icon rail, not width 0.

## Message actions

- Copy on user and assistant messages (on hover).
- Stop button replaces Send while streaming.
- Scroll-to-bottom button when scrolled up.
- Input auto-grows.

## Keyboard shortcuts

- `Ctrl+K` — search chats
- `Ctrl+Shift+O` — new chat
- `Esc` — stop generating

## Mobile

Desktop first. Mobile: drawer sidebar, sticky input, same features.

## Visual direction

**Chosen: variant B, "Minimal" (ChatGPT-like)**, picked 2026-12-04 over A Editorial and C Gemini-like.

- Sidebar `#F7F7F8`: icon toolbar at the top (toggle, search, new chat), "StyleSense AI" row, search box, date-grouped list, profile footer.
- New chat: centered heading "What are we styling today?", centered input, suggestion chips under it.
- Messages: grey pill for the user, plain text for the assistant (no avatar), so generative-UI blocks lose their `ml-11` offset.
- Input: white rounded pill with a border; the send button becomes Stop while streaming.

## API

- `DELETE /api/chat/conversations/<id>/` sets `is_active=False` (204). The list endpoint only returns active chats, newest `updated_at` first.
- `PATCH /api/chat/conversations/<id>/` takes `title` and/or `is_active` (`{"is_active": true}` is delete undo).
- WebSocket `{"action": "stop"}` ends the current stream between tokens. The partial reply is saved with `ChatMessage.stopped=True`, gets no generative UI, and `stream_end` carries `"stopped": true`.
