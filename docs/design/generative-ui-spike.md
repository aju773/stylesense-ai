# Generative UI spike: A2UI go/no-go

Date: 2026-12-04. Spec: [generative-ui.md](generative-ui.md), decision D8. Ticket 01.

## Verdict: GO

A2UI 1.0 works in our stack. D8 stands.

## What was proven

| Check | Result | Evidence |
|---|---|---|
| Python builds A2UI messages | `createSurface`, `updateComponents`, `updateDataModel` as plain dicts from real `Product` rows | `backend/apps/chat/services/ui_builder.py`, `ProductCarouselBuilderTests` |
| Messages checked against our catalog | `jsonschema` against `backend/apps/chat/a2ui/catalog.json`. Unknown components fail | `test_validator_rejects_components_outside_the_catalog` |
| Sent over our WebSocket | `ChatConsumer` forwards a `{"event": "ui", "messages": [...]}` event unchanged. Builder output survives `json.dumps` (prices are strings) | `ChatConsumerUiEventTests` |
| Rendered by `@a2ui/react` | `MessageProcessor` + `A2uiSurface` render the server's message shape with our Tailwind `ProductCarousel` | `frontend/src/components/chat/a2ui/A2uiBlock.test.tsx` |
| Own component, no default theme | The catalog holds only `ProductCarousel`. The basic catalog and its `--a2ui-*` styles are never imported | `frontend/src/components/chat/a2ui/catalog.ts` |
| Action callback | Clicking a product calls the `MessageProcessor` action listener with `{name: "selectProduct", surfaceId, context: {productId}}` | same test |
| Install | `@a2ui/react` 0.17.0, `@a2ui/web_core` 0.17.0, `zod` 3.25.76 install with no peer warnings next to React 19.2, TypeScript 6.0, Vite 8.1, Tailwind 4.3. `tsc -b` passes | `frontend/package.json` |

## zod

`@a2ui/react` and `@a2ui/web_core` need `zod ^3.25.76`. We add `zod@^3.25.76` as a direct dependency, because component schemas are written with it. `eslint-plugin-react-hooks` pulls `zod@4` for itself; pnpm keeps the two apart. No clash.

## a2ui-core: not used

Decision: plain dicts + `jsonschema`. `a2ui-core` (PyPI 0.8.0) is a full Python mirror of the client engine: reactive signals, data model, binder, message processor, pydantic envelopes. It also pulls `pydantic`, `babel` and `regex`. We only build a fixed set of messages from our own code; the LLM never writes A2UI JSON (D9). A per-component JSON Schema check catches what matters: unknown components and bad props. Revisit if the LLM ever writes A2UI itself.

## Message shape (for ticket 03 onward)

- Catalog id: `stylesense/v1`, the same in `catalog.json` and `catalog.ts`.
- One surface per assistant message. The root component has id `root`.
- Tree holds product ids only (D14): each carousel item is `{"product": {"@path": "/products/<id>"}, "onSelect": {"event": {"name": "selectProduct", "context": {"productId": <id>}}}}`.
- Data model: `{"products": {"<id>": ProductCardSerializer data + "reason"}}`. Rebuild this part from the DB when serving history.
- In React, an `Action` inside a list item resolves to a `() => void` per item, and a `DynamicValue` `@path` resolves to the product object. This nested resolution is what makes per-product actions work with one catalog component.

## Notes and limits

- `A2uiBlock` builds its `MessageProcessor` once from the messages it gets. Fine for D6 (one `ui` event after the stream). It does not follow later updates to the same surface.
- `ProductCarousel` is a spike-level card. Ticket 03 should swap in `ProductCard` (or merge with `PicksBlock`) and ticket 05 adds the shared product actions.
- `@a2ui/react` exports also include `v0_8` and `v0_9`. Import from the package root and `@a2ui/web_core/v1_0` only.
- Not checked: `vite build` bundle size, and a real browser run. Vitest runs the same Vite 8 transform, and `tsc -b` passes.
- `@a2ui/markdown-it` is not installed: none of our catalog components render markdown (the reply text renders through `react-markdown` in `ChatBubble`).
