# Generative UI prompt check (release gate)

Spec: `generative-ui.md` (Tests, Open risks, D4). Generative UI does not ship until every row below passes on both providers.

## How to run

Needs `GEMINI_API_KEY` and `GROQ_API_KEY` in `backend/.env`, seeded products with embeddings (`seed_products`, then `seed_embeddings`). The Gemini key is also used for retrieval embeddings, so a Groq-only run still needs it.

```
cd backend
uv run python manage.py prompt_check                    # both providers
uv run python manage.py prompt_check --provider groq    # one provider
uv run python manage.py prompt_check -v 2               # also print each raw reply
```

Each provider is called directly, not through the orchestrator, so Groq runs as if Gemini had failed (forced fallback). Each prompt gets the real system prompt (empty shopper profile) and the real 15-product context from `ContextBuilder`. The reply goes through the real `select_components` and `build_messages`.

A row passes when the expected component is in the built tree, the tree validates against the catalog, and no malformed marker (`[[` text the parser did not recognise) is left in the prose. The command prints one PASS/FAIL line per prompt and provider and exits non-zero if any row fails.

On a failure: rerun with `-v 2`, fix the marker rules in `SYSTEM_PROMPT` (`backend/apps/chat/services/chat_service.py`), rerun both providers, and update the table.

## Prompt set and results

| Expected component | Prompt | Gemini | Groq |
|---|---|---|---|
| ProductCarousel | Show me a few casual shirts for summer. | not run (no API keys) | not run (no API keys) |
| ProductCarousel | What jeans do you have under 3000 rupees? | not run (no API keys) | not run (no API keys) |
| ProductCarousel | Recommend some comfortable sneakers. | not run (no API keys) | not run (no API keys) |
| OutfitBoard | Put together a complete outfit for a weekend brunch. | not run (no API keys) | not run (no API keys) |
| OutfitBoard | Build me a full look for a job interview. | not run (no API keys) | not run (no API keys) |
| OutfitBoard | I need a head-to-toe outfit for a beach holiday. | not run (no API keys) | not run (no API keys) |
| ComparisonTable | Compare two of your best jackets for me. | not run (no API keys) | not run (no API keys) |
| ComparisonTable | Which is better for the office, a shirt or a polo? Compare a couple. | not run (no API keys) | not run (no API keys) |
| ComparisonTable | Compare your top three sneakers side by side. | not run (no API keys) | not run (no API keys) |
| QuickReplies | I want to refresh my wardrobe. Where should I start? | not run (no API keys) | not run (no API keys) |
| QuickReplies | Give me some style ideas for a wedding, and suggest what I could ask next. | not run (no API keys) | not run (no API keys) |
| QuickReplies | Help me pick something for date night. | not run (no API keys) | not run (no API keys) |
| PreferenceForm | Find me a pair of trousers that will fit me well. | not run (no API keys) | not run (no API keys) |
| PreferenceForm | Suggest a dress in my size and price range. | not run (no API keys) | not run (no API keys) |
| PreferenceForm | What should I buy for a winter trip? I want it to fit and stay affordable. | not run (no API keys) | not run (no API keys) |

QuickReplies prompts are the softest: the prompt says the model "may" add replies, so a miss there is a judgement call, not necessarily drift.

## System prompt review

Changes made before the first live run, all in the marker rules:

- All five markers now sit in one "Marker rules" block with shared format rules (exact spelling, ids comma-separated with no spaces). `[[ask:preferences]]` was in the general behavior list before.
- Every line marker is stated to start its own line, and never inside a list bullet, bold, quotes or code. The parser only matches line markers at the start of a line, and a model that formats replies as Markdown lists (likely on `gpt-oss-120b`) would otherwise break them.
- Rationale lines are required for products in an outfit or comparison too, not only inline citations.
- One rule says at most one of outfit, compare or ask per reply (before, only compare and outfit were mutually exclusive).
- A short example reply shows inline citation, outfit, why lines and a reply chip together.

The system prompt without profile and catalog grew from 2,664 to 3,418 characters (about +190 tokens).

## Prompt length from the larger candidate pool

Measured offline with `ContextBuilder._format_products` over `docs/products.json` (every window of consecutive products, 50 products). Tokens are approximated as characters / 4.

| Pool | Context block chars (mean, min to max) | Approx tokens |
|---|---|---|
| 5 products | 1,371 (1,307 to 1,432) | ~340 |
| 15 products | 4,022 (3,973 to 4,109) | ~1,000 |

Going from 5 to 15 candidates adds about 2,650 characters, roughly 660 input tokens per turn. With the 3,418-character base prompt, a first turn's system prompt is about 7,400 characters (~1,860 tokens) against about 4,800 (~1,200) with 5 candidates. Conversation history (up to 20 messages) comes on top.
