# Generative UI libraries for the StyleSense chat

Researched 2026-12-04. Sources are primary only: official docs, GitHub READMEs, the npm and PyPI registries, and specs. Version numbers and dates come from `registry.npmjs.org` / `pypi.org` JSON, queried on 2026-12-04.

## Question

Which generative UI approach should StyleSense use, so the LLM can pick and fill in React components (product carousels, outfit boards, size pickers, comparison tables) instead of only returning text? This doc recommends one.

## Constraints (checked in the code)

- **Frontend:** Vite 8 + React 19.2 + TypeScript 6 + Tailwind 4 (`frontend/package.json`). It is not Next.js and has no RSC.
- **Transport:** a custom WebSocket protocol. The client sends `{type: "chat.message", message, conversation_id}`. The server sends `stream_start`, `token`, `products`, `stream_end` and `error` (`backend/apps/chat/consumers.py`, `backend/apps/chat/services/chat_service.py`, `frontend/src/hooks/useChat.ts`). The consumer also does auth, rate limiting and single-stream locking.
- **Providers are text-only.** `BaseAIProvider.generate_completion_stream(messages, temperature) -> AsyncGenerator[str]` (`providers/base.py`). Neither `GeminiProvider` nor `GroqProvider` passes tools or a response schema. The orchestrator falls back only when no token has been sent yet (`services/orchestrator.py`). **No tool calling exists anywhere in the backend today.**
- **Product cards** use a plain-text marker contract (`[[product:<id>]]`, `[[why:<id>]] reason`). The server parses it after the stream (`services/product_markers.py`), checks the ids against the DB, and emits one `products` event. The client also matches `[[product:\d+]]` while streaming, to hide markers and show pending placeholders (`components/chat/ChatBubble.tsx`).
- **Implication:** any library whose generative UI is driven by tool calls means adding tool calling to both providers. It must also behave the same across the Gemini to Groq fallback. That is the biggest hidden cost, and it applies to every tool-based option below.

## Comparison

| Option | Vite / plain React OK | Python backend over our WS OK | Model-agnostic | Maturity / license | Lock-in | Effort |
|---|---|---|---|---|---|---|
| **No library: typed WS events + local components** | Yes (already) | Yes (already) | Yes. Text markers work with every provider | n/a, own code | None | **Low** |
| Vercel AI SDK UI (`useChat` + custom `ChatTransport`) | Yes | Partly. SSE protocol is documented for Python; the WS transport protocol is TS-centric | Yes. `data-*` parts need no model tool calls | `ai` 7.1.0 / `@ai-sdk/react` 4.0.195, 2026-12-03, Apache-2.0 | Low | Medium |
| Vercel AI SDK RSC (`streamUI`) | **No.** Needs an RSC framework | No | n/a | `@ai-sdk/rsc` 3.0.190, marked "experimental" | n/a | Not viable |
| assistant-ui (`ExternalStoreRuntime`) | Yes | Yes. Wraps our own store and transport | Yes. `makeAssistantDataUI` for backend-chosen UI | `@assistant-ui/react` 0.15.38, 2026-11-22, MIT, pre-1.0 | Low | Medium (replaces the chat UI shell) |
| CopilotKit (+ AG-UI) | Yes (React GA) | Possible via `selfManagedAgents` + AG-UI, but AG-UI's normative transports are HTTP SSE/protobuf, not our WS | Yes, but "controlled" gen UI is tool-call based | `@copilotkit/react-core` 1.91.0, 2026-12-01, MIT; `ag-ui-protocol` (PyPI) 1.0.0 | Medium (runtime + Intelligence cloud upsell) | High |
| Thesys C1 → now "OpenUI Cloud" / OpenUI Lang | React yes | OpenUI Lang is model/backend-agnostic; the C1 hosted API is renamed | Claimed yes | `@thesysai/genui-sdk` 0.10.3 (2026-07-01, custom license); `@openuidev/react-lang` 1.2.0 (2026-11-24, MIT) | High if hosted; product is mid-rebrand | Medium-High |
| Tambo | Unclear (Next-style examples) | **No.** Needs Tambo backend (Cloud shutting down 2026-10-31, or self-host) | Gemini yes, Groq not named | `@tambo-ai/react` 1.4.0, 2026-10-08, MIT | High | High |
| LangGraph generative UI | Not documented (Next.js examples) | **No.** Needs a LangGraph graph + Agent Server | Yes via LangChain | `@langchain/langgraph-sdk` 1.17.0, `langgraph` 1.2.25, MIT | High (LangGraph/LangSmith) | Very high |
| Google A2UI | Yes (`@a2ui/react`) | Yes. Spec is transport-agnostic, WS allowed | Yes. LLM emits JSON | Spec v1.0 "Current"; `@a2ui/react` 0.17.0, 2026-12-01, Apache-2.0, pre-1.0 renderer | Low | Medium-High (JSON spec in LLM output breaks the streaming-text contract) |
| MCP-UI / MCP Apps / OpenAI Apps SDK | Renderer is React | Needs an MCP host model; UI runs in sandboxed iframes | n/a | `@mcp-ui/client` 7.1.1, `@modelcontextprotocol/ext-apps` 2.0.4 | n/a | Wrong fit (third-party UI in someone else's host) |

## Per-option notes

### 1. No library: extend the marker / event protocol (recommended)

- This is the pattern already in production for product cards. Text markers survive streaming and do not depend on provider tool-calling support (`product_markers.py` docstring, `chat_service.SYSTEM_PROMPT`).
- Adding component kinds means: new marker grammar in the system prompt, a server-side parser and validator per kind, one new WS event, and a component registry on the client. There is no new dependency, transport change or provider change.
- The fallback stays safe. The orchestrator streams plain text from either provider, so a mid-turn switch from Gemini to Groq needs no tool-schema translation.
- Limit: the model's choices are bounded by what can be said reliably in markers. Rich free-form props (for example arbitrary table columns) are weaker than a JSON-schema'd tool call. For a fashion catalog this is acceptable, because nearly every component is "this set of product ids, arranged as X". The server fills in the real props from the DB, which also stops the model from hallucinating prices or images.

### 2. Vercel AI SDK UI (runner-up)

- Generative UI in `useChat` renders typed message parts. Tool parts are `tool-<name>` with states such as `input-available`, `output-available` and `output-error`. "Generative UI in `useChat` depends on the model calling a tool" for that tool-part path ([generative UIs](https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces)).
- **However**, custom `data-*` parts can be written by the server with no tool call. Parts with the same `id` update in place, and `transient: true` parts skip history ([streaming data](https://ai-sdk.dev/docs/ai-sdk-ui/streaming-data)). So our server-side marker parsing could emit `data-outfit` parts instead of our own `products` event.
- The UI message stream protocol is documented for custom backends "implemented in a different language such as Python". It is SSE, needs the header `x-vercel-ai-ui-message-stream: v1`, and uses part types `start`, `text-start/delta/end`, `tool-*`, `data-*`, `finish` and `[DONE]` ([stream protocol](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol)).
- `useChat` accepts a custom `transport`. The `ai` package ships a `WebSocketChatTransport` ([transport](https://ai-sdk.dev/docs/ai-sdk-ui/transport)). Its frames are `{type, requestId}` with `start`/`chunk` (monotonic `sequence`)/`end`/`error`/`no-active`, and resume requires replay from sequence 0 ([WebSocketChatTransport](https://ai-sdk.dev/docs/reference/ai-sdk-ui/websocket-chat-transport)). Only TS server examples are given. A Django port must reproduce the sequencing and replay rules. Alternatively we write our own `ChatTransport` that maps our existing events to UI message chunks. The interface is in the source `chat-transport.ts`. I did not read its exact signature; see the open questions.
- Maturity: `ai` 7.1.0 and `@ai-sdk/react` 4.0.195 were both published 2026-12-03, Apache-2.0. v7.0.0 shipped 2026-06-25 (npm registry). React peer range `^18 || ~19.0.1 || ~19.1.2 || ^19.2.1` covers our 19.2.7.
- What we'd replace: `useChat.ts` (state + WS), the `ChatMessage` type (`content`/`products` becomes `parts[]`), and rendering in `ChatBubble`. The Python side either emits UIMessage chunks over our WS or moves to SSE. The marker contract can stay.
- Why not first: it delivers roughly what option 1 does (server-chosen typed parts). The cost is a message-model migration and either a TS-shaped WS protocol or an SSE endpoint, which Channels does not give us for free. The main extra value is AI SDK's `tool-*` path, and we can't use that without adding tool calling to both providers.

### 3. Vercel AI SDK RSC / `streamUI`

- The docs say "AI SDK RSC is currently experimental" and recommend "AI SDK UI for production". The package "is compatible with frameworks that support React Server Components" ([RSC overview](https://ai-sdk.dev/docs/ai-sdk-rsc/overview)). We use Vite without RSC, so it is not viable. The package is still published: `@ai-sdk/rsc` 3.0.190, 2026-12-03 (npm).

### 4. assistant-ui

- `ExternalStoreRuntime`: "You own the state, and the adapter translates between your format and assistant-ui's". `onNew` is the only required handler. `data-*` content parts are auto-converted to `DataMessagePart` ([external store](https://www.assistant-ui.com/docs/runtimes/custom/external-store)). It can sit on top of our existing `useChat` WS hook.
- Tool UIs are registered via a toolkit (`Tools({ toolkit })`). Backend-chosen UI uses `makeAssistantDataUI` "when your backend or orchestrator decides what to render, as opposed to the model calling a tool" ([tool UI guide](https://www.assistant-ui.com/docs/guides/tool-ui)).
- `@assistant-ui/react` 0.15.38, 2026-11-22, MIT, React `^18 || ^19` (npm). It is pre-1.0.
- Cost: it is a whole chat UI framework (thread, composer, primitives). Adopting it means re-skinning the existing responsive chat and sidebar work. For component rendering alone, `makeAssistantDataUI` is a registry we can write in about 20 lines.

### 5. CopilotKit (+ AG-UI)

- The README lists three generative UI types. Controlled ("picks from components you registered", built on AG-UI tool calls). Declarative (A2UI). Open-ended (MCP Apps). React/Next.js is GA. MIT. Hosted "CopilotKit Intelligence" is "cloud-hosted or self-hosted" ([README](https://raw.githubusercontent.com/CopilotKit/CopilotKit/main/README.md)). The documented setup routes through a Node `CopilotRuntime` (`createCopilotRuntimeHandler`, `runtimeUrl`). `@copilotkit/runtime` peer-depends on express, openai and langchain (npm).
- A direct connection is possible. `selfManagedAgents`: "Use this when you connect to agents without routing through a Copilot Runtime" ([CopilotKit provider reference](https://docs.copilotkit.ai/reference/v2/components/CopilotKit)).
- The AG-UI wire protocol has a Python package: `ag-ui-protocol` 1.0.0, PyPI, 2026-09-17. The 1.0 spec makes HTTP+SSE mandatory for HTTP implementations. "Implementations MAY carry AG-UI over other channels — WebSockets..." but a custom transport "MUST preserve the event model" ([AG-UI transports](https://docs.ag-ui.com/spec/1.0/basic/transports/index.md)). Event types include `TextMessage*`, `ToolCall*`, `StateSnapshot/Delta`, `Custom` and more ([AG-UI events](https://docs.ag-ui.com/concepts/events)).
- Cost: we would re-model our backend as an AG-UI agent (run lifecycle, RunAgentInput, events) and very likely add an SSE endpoint. CopilotKit's flagship controlled gen UI also needs tool calling. That is the most rework of any viable option.

### 6. Thesys C1 / crayon, now OpenUI

- docs.thesys.dev now redirects (307) to openui.com. thesys.dev lists "OpenUI Cloud" as "Formerly C1 API" and calls OpenUI the framework "powering every Thesys product" ([thesys.dev](https://www.thesys.dev/)).
- OpenUI Lang "works with any model, agent framework, or chat UI". It is a compact non-JSON language that renders progressively while streaming. It can be added to assistant-ui, CopilotKit or "your own chat UI". The recommended path goes through "OpenUI Gateway" ([OpenUI docs](https://www.openui.com/docs?from=c1)).
- Packages: `@thesysai/genui-sdk` 0.10.3 (last published 2026-07-01, license "see LICENSE.md", pins `@crayonai/*`), `@crayonai/react-core` 0.7.7 (2026-01-16, MIT, stale), `@openuidev/react-lang` 1.2.0 (2026-11-24, MIT) (npm).
- Concerns: the product is mid-rebrand, and the docs push a hosted gateway. Having the LLM emit a new UI language also breaks our "plain prose + markers" stream unless the renderer separates the two. I could not verify the open-source license of the OpenUI Lang spec or the parser, or the pricing.

### 7. Tambo

- "Tambo Cloud is shutting down", new signups are closed, and the hosted API stops after 2026-10-31. Self-hosting runs "the same backend" via Docker. It lists Gemini and "any OpenAI-compatible provider" ([README](https://raw.githubusercontent.com/tambo-ai/tambo/main/README.md)).
- The React SDK talks to the Tambo backend. No documented way exists for a Python backend to drive it. `@tambo-ai/react` 1.4.0, last published 2026-10-08, MIT (npm). That is about 2 months without a release after the cloud shutdown.
- Verdict: no. We would have to run a second backend, and the project's hosted future is uncertain.

### 8. LangChain / LangGraph generative UI

- The server uses `push_ui_message` into a graph `ui` channel. The client uses `useStream` and `LoadExternalComponent`, which "fetch[es] the JS and CSS for the UI components from LangSmith and render[s] them in a shadow DOM". "Agent Server" is a prerequisite, and components are configured in `langgraph.json` ([LangGraph gen UI](https://docs.langchain.com/langsmith/generative-ui-react)). Examples are Next.js only.
- Verdict: no. It requires rewriting the orchestrator as a LangGraph graph and running Agent Server.

### 9. Google A2UI

- An "open-source generative UI framework". Agents emit "declarative JSON data with two-way bindings" that is "never executable code". "Agents place only components you registered". Renderers exist for React, Lit, Angular, Flutter and others. Apache 2.0 ([a2ui.org](https://a2ui.org/)). The page does not itself state Google authorship; I did not confirm it from a primary source.
- Spec v1.0 is "Current", created 2025-11-20 and updated 2026-06-08. Messages are `createSurface`, `updateComponents`, `updateDataModel`, `deleteSurface` (plus `callRendererFunction` and `agentFunctionResponse`). It "does not mandate a specific transport layer", and WebSockets are listed. Custom catalogs restrict the agent to your components ([spec v1.0](https://a2ui.org/specification/v1.0-a2ui/)).
- `@a2ui/react` 0.17.0, 2026-12-01, Apache-2.0, peer `zod ^3.25.76` (npm). The renderer is pre-1.0. Its zod 3 peer may clash with libraries that want zod 4.
- Fit: architecturally the closest to us (transport-agnostic, Python can emit it, model-agnostic). But it needs the LLM to emit valid JSON surfaces, either interleaved with prose or as a separate structured call. That loses the robustness of the marker contract on streaming and fallback. It is a good candidate to revisit if UI needs outgrow "arrangements of catalog products".

### 10. MCP-UI / MCP Apps / OpenAI Apps SDK

- MCP-UI renders `ui://` resources from MCP servers in sandboxed iframes. `@mcp-ui/client` is "the recommended SDK for MCP Apps Hosts". A Python `mcp-ui-server` exists ([README](https://raw.githubusercontent.com/MCP-UI-Org/mcp-ui/main/README.md)). OpenAI's developer docs frame the pattern as plugins with "optional UI in ChatGPT" ([OpenAI developers](https://developers.openai.com/apps-sdk)).
- Verdict: wrong shape. These patterns ship third-party UI into someone else's chat host. We own both the host and the components, so iframes and MCP add cost with no benefit.

### Tool calling, if we ever need it

Both providers support it: "All models hosted on Groq support tool use", and gpt-oss-120b has no parallel tool use ([Groq tool use](https://console.groq.com/docs/tool-use)). Gemini 3 function calling requires returning model steps "exactly as received", including thought `signature` fields, or the next request fails with a 400 ([Gemini function calling](https://aistudio.google.com/docs/function-calling)). Turning tool calls into one cross-provider abstraction inside our orchestrator is real work. It is the main reason to stay with markers.

## Recommendation: no library. Extend the marker + typed WS event protocol.

Reasoning:

1. Every library whose core generative UI path is model-driven (AI SDK `tool-*`, CopilotKit controlled, Tambo, LangGraph) needs tool calling. Our providers are text-only, and the fallback needs identical behavior across Gemini and Groq. Markers already solve this.
2. Libraries that render *server-chosen* UI (AI SDK `data-*`, assistant-ui `makeAssistantDataUI`, A2UI) give us a renderer and a message model. They do not give us the hard part: deciding and validating which products go in which component. That stays in our Python code either way. Their renderer is a `Record<kind, Component>` map we can write ourselves.
3. Every library option means replacing `useChat.ts` and the WS protocol (AI SDK and AG-UI both standardize on SSE) or re-implementing a TS-centric protocol in Django. That is the largest effort for the smallest gain.

The runner-up is the Vercel AI SDK UI with a custom `ChatTransport` and server-emitted `data-*` parts. If we adopt it later, shape our new events like UIMessage `data-*` parts now (`{type: "data-<kind>", id, data}`). Migration then becomes a transport adapter rather than a rewrite.

### Integration sketch

Backend:

1. `product_markers.py`: add marker grammars next to `MARKER_RE`, for example:
   - `[[outfit:12,34,56]]` → outfit board
   - `[[compare:12,34]]` → comparison table
   - `[[size:12]]` → size picker for one product
   - Keep `[[product:<id>]]` as is (carousel / picks).
   One `extract_blocks(text) -> list[{"kind", "ids"}]` in first-appearance order. Unknown kinds are dropped.
2. `chat_service.py`: in `send_message_stream`, after the token loop, validate the ids against `Product` (same as `_attach_cited_products`). Build props server-side from serializers, never from model text. Yield one event per block:
   `{"event": "ui", "id": "<msg>-<n>", "type": "data-outfit", "data": {"products": [...], "title": ...}}`.
   Extend `SYSTEM_PROMPT` with the new marker rules.
3. Persist blocks so history reloads render them. Store a `ui_blocks` JSONField on `ChatMessage`, or re-derive from `content` on read, the way products are re-linked today. This needs a migration if stored.
4. `consumers.py`: no change. It forwards whatever the service yields.

Frontend:

1. `useChat.ts`: add a `case "ui"` that appends `data` to `message.blocks[]` (new optional field on `ChatMessage`).
2. `components/chat/blocks/` holds `OutfitBoard.tsx`, `CompareTable.tsx`, `SizePicker.tsx`, plus a `registry: Record<string, Component>`. `ChatBubble` maps `blocks` through the registry and ignores unknown types.
3. `ChatBubble.tsx`: widen the marker-hiding regex from `[[product:\d+]]` to `\[\[(product|outfit|compare|size):[\d,]+\]\]`. Show pending placeholders per kind while streaming.
4. Interactive components (size picker) send a normal chat message via `sendMessage`, or a new `{type: "ui.action"}` client message, if needed later.

## Open questions / not verified

- Exact `ChatTransport` TypeScript signature in `ai` 7.x. The transport page links to `chat-transport.ts` but does not inline it; I did not read the source.
- Whether CopilotKit's `selfManagedAgents` accepts a custom (WebSocket) AG-UI agent in practice. The docs confirm the prop exists, not a WS example.
- OpenUI / Thesys: pricing, the license of the OpenUI Lang spec and parser, and whether the old C1 endpoints still work. thesys.dev gives only "Formerly C1 API".
- A2UI authorship (Google) is not stated on a2ui.org. I did not read the final ~17k characters of the v1.0 spec.
- Gemini docs examples use `gemini-3.6-flash` / `gemini-4-hydrogen`. I did not confirm that function-calling streaming specifics apply to our configured `gemini-3.5-flash`.
- Product decision: are "arrangements of catalog products" enough, or do we need free-form components (charts, arbitrary tables)? The latter would tip the choice toward A2UI or AI SDK tool parts plus provider tool calling.
- Everything above reflects sources as of 2026-12-04. This space releases weekly (`ai`, `@ai-sdk/react` and `@ai-sdk/rsc` all published 2026-12-03).

## Follow-up (2026-12-04): can we add A2UI 1.0 or OpenUI?

Both can technically be added to this stack. Neither changes the recommendation for v1. A2UI is the strongest library option if we later want one.

| | A2UI 1.0 | OpenUI |
|---|---|---|
| Maker / license | A2UI project (Google A2UI team byline), Apache-2.0 ([blog](https://developers.googleblog.com/a2ui-10-build-delightful-fast-reliable-agentic-experiences/), [repo](https://github.com/a2ui-project/a2ui)) | Thesys Inc., MIT framework; paid Gateway optional ([openui.com](https://www.openui.com/), [pricing](https://www.openui.com/pricing)) |
| Model output | Text: JSON inside `<a2ui>` / `<a2ui-json>` tags next to prose; no tool calling needed ([inference formats](https://a2ui.org/concepts/inference-formats/)) | Text: line-based OpenUI Lang DSL, e.g. `root = Stack(...)`; no tool calling needed ([openui.com](https://www.openui.com/)) |
| Python backend | Official PyPI packages `a2ui-core`, `a2ui-agent-sdk`; ADK optional ([repo](https://github.com/a2ui-project/a2ui)) | Core is TypeScript (`generateSystemPrompt` in `@openuidev/lang-core`). Python only via an official FastAPI example and a community `genui-py` ([integrations](https://www.openui.com/docs/integrations), [getting started](https://www.openui.com/docs/getting-started)) |
| Our WebSocket | "Transport-agnostic", WebSockets listed; no WebSocket example found ([client integration](https://a2ui.org/guides/client-integration/)) | Renderer takes accumulated text, so any transport should work; not documented |
| React / Vite | `@a2ui/react` + `@a2ui/web_core` + `@a2ui/markdown-it`, peer React `^17 \|\| ^18 \|\| ^19`; no Next.js requirement stated; Vite unverified | `@openuidev/react-lang` 1.2.0, peer React `^18.3.1 \|\| ^19` (checked on 0.2.10); `"use client"` in examples, Next.js not stated as required; Vite unverified |
| Custom components | JSON Schema catalog + `createComponentImplementation` with Zod ([defining a catalog](https://a2ui.org/guides/defining-a-catalog/)) | `defineComponent` + `createLibrary` with Zod; plain JSX so Tailwind should work ([defining components](https://www.openui.com/docs/openui-lang/defining-components)) |
| Actions back | `action` messages with resolved context ([messages](https://a2ui.org/concepts/messages/)) | `@ToAssistant`, `@OpenUrl`, custom actions via `onAction`; `@ToAssistant` maps well to our chips ([actions](https://www.openui.com/docs/openui-lang/actions)) |
| Validation | Python SDK validates messages and can return errors to the model; self-reported 98.1% pass@1 on gemini-3.8-flash | Parsing and validation live in the TS client; streaming repair is a Gateway (paid) feature |
| Maturity | 1.0 "first stable version" (2026-11-11); `@a2ui/react` 0.17.0 pre-1.0; quickstart "not meant for production use" | Frequent releases (2026-12-03); most packages pre-1.0 (`react-ui` 0.20.x, `server` 0.6.x) |

### Fit against the settled design decisions

- **Django-only backend.** A2UI fits: it has an official Python SDK. OpenUI fits poorly: prompt generation and validation are TypeScript, so we would port them or depend on a community package.
- **Provider fallback.** Both emit text, so the Gemini to Groq fallback still works. Neither is tested on `gpt-oss-120b`. A2UI's JSON is harder for a weaker fallback model to keep valid than our one-line markers.
- **Facts from the DB, not the LLM.** Both work if our custom components take product ids only and the server fills the data. With A2UI the server can send `updateDataModel` itself. With OpenUI the client parses the model's text, so server-side filling needs a parser in Python.
- **Drop bad specs server-side.** A2UI: yes, via the Python SDK. OpenUI: not without a Python parser.
- **Fixed component set.** Both use a registry or catalog, which matches.

### Verdict

- **A2UI: yes, it can be added**, and it is the best library fit. It gives a standard wire format, a React renderer, validation and an action protocol. The costs: three npm packages plus a Python SDK, all young; the model must write JSON instead of short markers; no WebSocket example.
- **OpenUI: possible, but a weak fit.** Its backend story is TypeScript, and server-side validation (our Q7 rule) would need a Python port or the paid Gateway.
- **v1 stays no-library.** Five fixed components that take product ids is a small grammar. If the components outgrow that, move to A2UI. Keeping the `ui` event a plain `{component, props}` object keeps a move to either AI SDK `data-*` parts or A2UI cheap.

Not verified: npm versions for `@a2ui/react` (npm page returned 403 on this pass), OpenUI's `specification` page and FastAPI example (not read), Vite and Tailwind compatibility for both.
