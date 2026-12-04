# Generative UI in chat: spec

Status: agreed, not started (2026-12-04)
Research: [../research/generative-ui-libraries.md](../research/generative-ui-libraries.md)

## Goal

Let the stylist reply with interactive UI, not only text and a list of product cards. The LLM picks from a fixed set of components. The server builds them from catalog data. The frontend renders them with [A2UI](https://a2ui.org/) and our own Tailwind components.

## Decisions

| # | Decision |
|---|---|
| D1 | Five components: ProductCarousel, OutfitBoard, ComparisonTable, QuickReplies, PreferenceForm. |
| D2 | Components are interactive (see Actions). |
| D3 | The LLM is called only from the Django backend. No Node service, and no hosted generative UI vendor in the request path. |
| D4 | The UI contract is provider-neutral. It must work the same when Gemini fails and Groq takes over. |
| D5 | Generated UI is persisted and re-renders when an old conversation is reopened. |
| D6 | Components are sent as one event after the text stream ends, not as partial props mid-stream. |
| D7 | The agent can only use registered components. Props are checked server-side. Model-written HTML is never rendered. |
| D8 | Library: A2UI 1.0 (Apache-2.0) as wire format, renderer and action model. |
| D9 | The LLM writes one-line text markers, never A2UI JSON. The server turns markers into A2UI messages. |
| D10 | The A2UI catalog holds only our five components. A2UI's basic catalog (Card, Text, Button…) is not exposed. |
| D11 | Every catalog component is our own Tailwind React component. The default `--a2ui-*` theme is not used. |
| D12 | A2UI messages travel inside the existing WebSocket as a new `ui` event. `stream_start`, `token`, `stream_end` and `error` stay as they are. The `products` event is removed (see Backend). |
| D13 | Actions are handled in the frontend (REST calls, normal chat messages). Nothing goes back to the agent over the WebSocket. |
| D14 | `ChatMessage` stores the component tree with product ids only. The data model is rebuilt from the DB each time it is served, so price and stock are current. |
| D15 | The LLM supplies only product ids and its own words (outfit name, verdicts, reasons, chip labels). Price, brand, sizes, colors, stock, outfit total and comparison cells come from the DB. |
| D16 | At most one "big" component per reply (carousel, outfit board, comparison table or form), plus optional quick replies. |
| D17 | A broken spec (unknown marker, bad props, all ids invalid) is dropped with a logged warning. The text reply is always kept. |
| D18 | The AI is not told about user actions in v1. History stays chat text only. |

## Marker grammar

The LLM writes prose plus these markers. Each marker is plain text, so it survives token streaming and works with every provider. The system prompt in `backend/apps/chat/services/chat_service.py` documents them.

| Marker | Component | Rules |
|---|---|---|
| `[[product:12]]` inline + `[[why:12]] <reason>` line | ProductCarousel | Unchanged from today. Cited products render as a carousel. |
| `[[outfit:12,34,56,78]] <outfit name>` | OutfitBoard | 2 to 6 ids, ideally different categories. The server works out the total. |
| `[[compare:12,34,56]]` | ComparisonTable | 2 or 3 ids. The first id is the "best pick". `[[why:id]]` lines become per-product verdicts. |
| `[[reply:<label>]]` | QuickReplies | One line per chip, at most 4. Label at most ~40 characters. |
| `[[ask:preferences]]` | PreferenceForm | Only when the profile is missing size, budget or gender, at most once per conversation. |

Parsing rules (extend `backend/apps/chat/services/product_markers.py`):

- Every id is checked against `Product` (`is_active=True`). Unknown ids are dropped. A component left with too few valid ids is dropped (D17).
- When more than one big component is present, keep the first and drop the rest (D16). Product citations then do not also make a carousel.
- `[[ask:preferences]]` is dropped if the profile is already complete or the form was already shown in this conversation.
- All markers are removed from the text shown to the user, the same as today.

## Retrieval change

`ContextBuilder` (`backend/apps/chat/services/context_builder.py`) returns the top 5 by one similarity query. That often gives no shoes or bottoms, so outfits can't be built.

- Raise the candidate pool to about 15 products.
- Spread them across categories: at most 3 per category, by similarity order.
- Keep the existing filters: `stock > 0`, gender when set. Size and budget still do not filter.

## Backend

New module `backend/apps/chat/services/ui_builder.py`:

- Input: parsed markers + the products loaded from the DB.
- Output: a list of A2UI messages as plain Python dicts: `createSurface`, then `updateComponents` (the tree), then `updateDataModel` (product data from the existing serializers).
- Checks: each message is validated against `backend/apps/chat/a2ui/catalog.json` with `jsonschema`. `a2ui-core` is used only if the spike shows it adds real value.

`ChatService.send_message_stream`:

- After the text stream ends, parse markers, build the A2UI messages, and send `{"event": "ui", "messages": [...]}` before `stream_end`.
- This replaces the current `products` event. Cited products now come as a ProductCarousel inside `ui`.
- `send_message` (non-streaming) returns the same `ui` messages in its response.

Storage (`backend/apps/chat/models.py`):

- Add `ChatMessage.ui = JSONField(null=True, blank=True)`. It holds the component tree with product ids only, never prices.
- Keep the `products` M2M, filled the same as today.
- When history is served (`ConversationMessagesView`), rebuild `updateDataModel` from the DB.
- Old messages that have no `ui` but have cited `products` get a ProductCarousel built at read time. No data migration is needed.

## Frontend

New dependencies: `@a2ui/react`, `@a2ui/web_core`, `@a2ui/markdown-it`, `zod` (check the peer version in the spike).

- `frontend/src/components/chat/a2ui/`: catalog registration plus one component per catalog entry, in our Tailwind style. `PicksBlock.tsx` becomes or is replaced by ProductCarousel.
- `frontend/src/hooks/useChat.ts`: handle the `ui` event. Remove the `products` case. Store the A2UI messages on the assistant message.
- `ChatBubble.tsx`: render the text as today, then the A2UI surface under it.

## Actions

Handled in the frontend through the A2UI action callback (D13).

| Action | Behaviour |
|---|---|
| Shared `ProductActions` | Every product in every component gets: wishlist heart, add to cart, open product page. It reuses `useAddToCart` (`frontend/src/hooks/useCart.ts`) and `useToggleWishlist` (`frontend/src/hooks/useWishlist.ts`, with `source: "ai"`). |
| Size and color | The cart needs `size` and `color` (`backend/apps/cart/serializers.py`). Add to cart opens an inline select and pre-selects the profile size when the product has it. It stays disabled until the choice is valid. A product with only one size or color skips the select. |
| Add to cart | Happens at once. A toast shows "Added · View cart · Undo". A stock or variant error shows inline on that product. There is no confirm dialog. The toast component is new; none exists today. |
| Add whole outfit | OutfitBoard button. Adds each item with its chosen size. Partial success: adds what it can and lists per-item failures. No rollback. |
| Quick reply | Sends the chip label as a normal user message. |
| Preference form | `PATCH /api/auth/me/` with `style_preferences`, then sends a summary message, e.g. "My size is M, budget up to ₹2000", so retrieval runs again. |
| Old messages | Product actions stay live. QuickReplies and PreferenceForm are active only on the latest assistant message and greyed out after that. |

## Tests

- Backend unit tests (`backend/apps/chat/tests.py`): marker parsing (bad ids, unknown markers, limits, more than one big component, ask when the profile is complete), the UI builder output validated against `catalog.json`, and history rebuild with current prices.
- Frontend: render each catalog component from a sample `ui` message.
- Manual prompt check on Gemini and Groq: each marker type comes out right in a handful of prompts. This is the main risk, so it is a release gate.

## Delivery

Separate PRs, each able to ship and be reverted on its own:

1. **Spike (go/no-go).** Render one ProductCarousel through `@a2ui/react` in Vite + React 19 + Tailwind 4, sent from Python over the WebSocket. Check the zod peer dependency, Python message building, and the action callback. Stop and revisit D8 if it fails.
2. **A2UI pipeline + ProductCarousel.** `ui` event, `ChatMessage.ui`, history rebuild, old messages, remove the `products` event.
3. **OutfitBoard + ComparisonTable + retrieval change.**
4. **QuickReplies + PreferenceForm.**
5. **Shared product actions.** Cart with size and color, wishlist, undo toast, add whole outfit.

## Out of scope (v1)

- The LLM writing A2UI JSON itself (`<a2ui>` tags). Revisit if markers can't express a needed layout.
- Telling the AI about user actions (D18).
- Streaming components while text is still arriving (D6).
- Free-form components (charts, arbitrary tables).

## Open risks

- `@a2ui/react` is pre-1.0. There is no official WebSocket example. Vite and Tailwind compatibility are unverified. The spike covers these.
- The fallback model (`openai/gpt-oss-120b`) may follow the marker grammar less well than Gemini. The prompt check covers this.
- The candidate pool going from 5 to 15 products makes the prompt longer and adds cost per turn.
