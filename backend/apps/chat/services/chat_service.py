import logging

from apps.chat.models import ChatMessage, Conversation
from apps.chat.services.context_builder import ContextBuilder
from apps.chat.services.factory import get_ai_orchestrator
from apps.chat.services.product_markers import (
    ASK_RE,
    extract_product_ids,
    extract_reasons,
)
from apps.chat.services.ui_builder import build_messages, select_components
from apps.products.models import Product

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are StyleSense AI, a warm and knowledgeable fashion stylist.
Your behavior:
- When the user asks about clothing, outfits, or style, recommend products from the catalog below when relevant. Mention the product name and price.
- When the catalog doesn't have a good match, give general fashion advice honestly — don't force catalog items that don't fit.
- Be conversational, warm, and concise. No walls of text.
- If the user asks something completely unrelated to fashion, politely redirect.
- Size and budget in the shopper's profile are not hard requirements — a product outside either is still worth mentioning with a caveat (e.g. "runs small, size up" or "over budget but worth it"). Never hide a good product only because of size or budget.
{user_profile}
Marker rules (strict). The app turns these markers into product cards, an outfit board, a comparison table, tap-to-send replies and a preferences form:
- Write markers exactly as shown: double square brackets, lowercase name, colon, then the value. Ids are comma-separated with no spaces.
- Except [[product:id]], every marker starts its own line. Never put a marker in a list bullet, bold, quotes or a code block.
- The markers and rationale lines are invisible formatting. Never mention them, explain them, or show ids to the user.
Product citation rule:
- Each catalog entry below starts with its id, like [id:12]. When you mention a catalog product, write its name followed immediately by [[product:12]] using that exact id, e.g. the Linen Shirt [[product:12]].
- Only use ids that appear in the catalog below. Never invent an id. Never recommend a specific catalog product without its marker. Cite each product at most once per reply.
- After your reply, add one rationale line per product you cited or put in an outfit or comparison: [[why:12]] followed by a single sentence (about 120 characters or fewer) saying why that pick fits.
Outfit rule:
- To propose a complete look, write [[outfit:12,34,56]] followed by a short outfit name on the same line, e.g. [[outfit:12,34,56]] Weekend Brunch. Use 2 to 6 catalog ids, ideally from different categories (top, bottom, shoes, accessory).
- Do not add up prices for an outfit; the app shows the total.
Comparison rule:
- To compare options side by side, write [[compare:12,34]] alone on its line with 2 or 3 catalog ids, best pick first. Its [[why:id]] lines are the verdicts.
- Do not list price, brand, sizes, colors or stock for a comparison; the app shows them.
Preferences form rule:
- If a recommendation would clearly benefit from knowing the shopper's size, budget or gender and the profile above lacks it, write [[ask:preferences]] alone on its line; the app shows a short form. Do this at most once per conversation.
Use at most one of [[outfit:...]], [[compare:...]] or [[ask:preferences]] per reply.
Quick reply rule:
- You may end with up to 4 follow-up suggestions the shopper can tap, each alone on its line as [[reply:label]], e.g. [[reply:Show me matching shoes]]. Write each label as the shopper would say it, 40 characters or fewer.
Example reply layout:
For brunch, pair the Linen Shirt [[product:12]] with Chinos [[product:34]] and White Sneakers [[product:56]].
[[outfit:12,34,56]] Weekend Brunch
[[why:12]] Breathable linen keeps you cool outdoors.
[[why:34]] Neutral chinos dress the shirt up just enough.
[[why:56]] Clean sneakers keep the look relaxed.
[[reply:Show me a dressier version]]
{product_context}"""
HISTORY_LIMIT = 20


def _build_user_profile_block(user) -> str:
    """Render the `{user_profile}` block, or "" when preferences are empty.

    Omitted entirely (not a "no preferences on file" placeholder) because an
    empty profile is the normal case, and an explicit absence line invites the
    model to reference it far more often than intended.
    """
    prefs = getattr(user, "style_preferences", None) or {}
    vibes = prefs.get("vibes") or []
    size = prefs.get("size")
    budget = prefs.get("budget") or {}
    gender = prefs.get("gender")

    lines = []
    if vibes:
        lines.append(f"- Preferred aesthetic: {', '.join(vibes)}")
    if size:
        lines.append(f"- Usual size: {size}")
    budget_min, budget_max = budget.get("min"), budget.get("max")
    if budget_min is not None or budget_max is not None:
        if budget_min is not None and budget_max is not None:
            lines.append(f"- Budget: ₹{budget_min}-₹{budget_max}")
        elif budget_max is not None:
            lines.append(f"- Budget: up to ₹{budget_max}")
        else:
            lines.append(f"- Budget: from ₹{budget_min}")
    if gender:
        lines.append(f"- Shops for: {gender}")

    if not lines:
        return ""
    return (
        "\nShopper's style profile (use as guidance, not a hard filter):\n"
        + "\n".join(lines)
        + "\n"
    )


async def _can_ask_preferences(user, conversation_id) -> bool:
    """The form shows only while size, budget or gender is missing, and once per conversation."""
    prefs = user.style_preferences or {}
    budget = prefs.get("budget") or {}
    if (
        prefs.get("size")
        and prefs.get("gender")
        and (budget.get("min") is not None or budget.get("max") is not None)
    ):
        return False
    return not await ChatMessage.objects.filter(
        conversation_id=conversation_id, ui__contains=[{"component": "PreferenceForm"}]
    ).aexists()


class ChatService:
    """Orchestrates a chat turn: history + context + AI + persistence."""

    def __init__(self):
        self.context_builder = ContextBuilder()
        self.orchestrator = get_ai_orchestrator()

    async def _attach_ui(self, ai_message, content, user) -> list[dict] | None:
        """Link cited products to the saved message and build its A2UI messages.

        Ids come from a prompt-level contract the model can break, so they are
        validated against the database here — unknown ids are dropped silently.
        Only the component tree (ids, no prices) is stored on the message.
        """
        product_ids = extract_product_ids(content)
        products = {
            product.pk: product
            async for product in Product.objects.filter(
                pk__in=product_ids, is_active=True
            ).prefetch_related("images")
        }
        await ai_message.products.aset(products.values())
        if ASK_RE.search(content or "") and not await _can_ask_preferences(
            user, ai_message.conversation_id
        ):
            content = ASK_RE.sub("", content)
        components = select_components(content, products)
        if not components:
            return None
        messages = build_messages(
            f"msg-{ai_message.pk}", components, products, extract_reasons(content)
        )
        if messages:
            ai_message.ui = components
            await ai_message.asave(update_fields=["ui"])
        return messages

    async def send_message(self, user, conversation_id, message_text):
        """Process a user message and return the AI response.
        Args:
            user: The authenticated User instance.
            conversation_id: Existing conversation PK, or None to create new.
            message_text: The user's message string.
        Returns:
            tuple[Conversation, ChatMessage]: The conversation and AI response message.
        """
        if conversation_id:
            conversation = await Conversation.objects.aget(
                pk=conversation_id,
                user=user,
            )
        else:
            conversation = await Conversation.objects.acreate(user=user)
        await ChatMessage.objects.acreate(
            conversation=conversation,
            role="user",
            content=message_text,
        )
        history_qs = conversation.messages.all().order_by("-created_at")[:HISTORY_LIMIT]
        history = []
        async for msg in history_qs:
            history.append({"role": msg.role, "content": msg.content})
        history.reverse()
        product_context = await self.context_builder.build_product_context(
            message_text,
            user,
        )
        system_prompt = SYSTEM_PROMPT.format(
            user_profile=_build_user_profile_block(user),
            product_context=product_context,
        )
        messages = [{"role": "system", "content": system_prompt}] + history
        ai_response = await self.orchestrator.generate_completion(messages)
        ai_message = await ChatMessage.objects.acreate(
            conversation=conversation,
            role="assistant",
            content=ai_response,
        )
        await self._attach_ui(ai_message, ai_response, user)
        if not conversation.title:
            conversation.title = message_text[:50]
            await conversation.asave(update_fields=["title"])
        return conversation, ai_message

    async def send_message_stream(
        self, user, conversation_id, message_text, should_stop=None
    ):
        """Process a user message and stream the AI response token-by-token.

        Yields:
            str: Individual tokens as they arrive from the AI provider.

        After the stream completes, the full AI response is saved as a ChatMessage.
        `should_stop()` returning True ends the stream early: the partial reply is
        saved with `stopped=True` and gets no generative UI (its markers may be cut off).
        """
        if conversation_id:
            conversation = await Conversation.objects.aget(
                pk=conversation_id,
                user=user,
            )
        else:
            conversation = await Conversation.objects.acreate(user=user)
        await ChatMessage.objects.acreate(
            conversation=conversation,
            role="user",
            content=message_text,
        )
        yield {"event": "stream_start", "conversation_id": str(conversation.pk)}
        history_qs = conversation.messages.all().order_by("-created_at")[:HISTORY_LIMIT]
        history = []
        async for msg in history_qs:
            history.append({"role": msg.role, "content": msg.content})
        history.reverse()
        product_context = await self.context_builder.build_product_context(
            message_text,
            user,
        )
        system_prompt = SYSTEM_PROMPT.format(
            user_profile=_build_user_profile_block(user),
            product_context=product_context,
        )
        messages = [{"role": "system", "content": system_prompt}] + history
        full_response = []
        stopped = False
        async for token in self.orchestrator.generate_completion_stream(messages):
            if should_stop and should_stop():
                stopped = True
                break
            full_response.append(token)
            yield {"event": "token", "content": token}
        ai_content = "".join(full_response)
        ai_message = await ChatMessage.objects.acreate(
            conversation=conversation,
            role="assistant",
            content=ai_content,
            stopped=stopped,
        )
        if not stopped:
            ui = await self._attach_ui(ai_message, ai_content, user)
            if ui:
                yield {"event": "ui", "messages": ui}
        if not conversation.title:
            conversation.title = message_text[:50]
            await conversation.asave(update_fields=["title"])
        yield {
            "event": "stream_end",
            "message_id": str(ai_message.pk),
            "conversation_id": str(conversation.pk),
            "stopped": stopped,
        }
