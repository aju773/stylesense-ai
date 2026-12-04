import asyncio
import io
import json
import re
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import jsonschema
from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from django.core.management import CommandError, call_command
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from apps.chat.consumers import ChatConsumer
from apps.chat.management.commands import prompt_check
from apps.chat.management.commands.prompt_check import check
from apps.chat.models import ChatMessage, Conversation
from apps.chat.services.chat_service import SYSTEM_PROMPT, ChatService
from apps.chat.services.context_builder import ContextBuilder
from apps.chat.services.product_markers import extract_product_ids, strip_markers
from apps.chat.services.ui_builder import (
    CATALOG_ID,
    build_messages,
    select_components,
    validate_messages,
)
from apps.products.models import Category, Product
from apps.users.models import User

QUERY = [1.0] + [0.0] * 767


def vec(rank):
    return [1.0, rank * 0.1] + [0.0] * 766


class ContextBuilderTests(TestCase):
    def setUp(self):
        patcher = patch("apps.chat.services.context_builder.GeminiEmbeddingService")
        service = patcher.start().return_value
        service.generate_embedding_async = AsyncMock(return_value=QUERY)
        self.addCleanup(patcher.stop)
        self.categories = {}

    def make(self, name, category, rank, stock=5, gender="Women"):
        cat = self.categories.get(category) or Category.objects.create(
            name=category, slug=category
        )
        self.categories[category] = cat
        return Product.objects.create(
            name=name,
            slug=name,
            price=100,
            brand="B",
            gender=gender,
            stock=stock,
            category=cat,
            embedding=vec(rank),
        )

    async def context_names(self, user=None):
        text = await ContextBuilder().build_product_context("outfit", user)
        ids = [int(i) for i in re.findall(r"\[id:(\d+)\]", text)]
        names = {p.id: p.name async for p in Product.objects.filter(id__in=ids)}
        return [names[i] for i in ids]

    async def test_caps_three_per_category_in_similarity_order(self):
        for c, cat in enumerate("abcdef"):
            for i in range(5):
                await self.amake(f"{cat}{i}", cat, c * 5 + i)

        names = await self.context_names()

        self.assertEqual(
            names,
            [
                "a0",
                "a1",
                "a2",
                "b0",
                "b1",
                "b2",
                "c0",
                "c1",
                "c2",
                "d0",
                "d1",
                "d2",
                "e0",
                "e1",
                "e2",
            ],
        )

    async def test_excludes_out_of_stock_and_other_gender(self):
        await self.amake("sold_out", "tops", 0, stock=0)
        await self.amake("mens", "tops", 1, gender="Men")
        await self.amake("womens", "tops", 2)
        user = SimpleNamespace(style_preferences={"gender": "Women"})

        names = await self.context_names(user)

        self.assertEqual(names, ["womens"])

    async def amake(self, *args, **kwargs):
        return await sync_to_async(self.make)(*args, **kwargs)


class ProductCarouselBuilderTests(TestCase):
    def setUp(self):
        category = Category.objects.create(name="Tops", slug="tops")
        self.shirt = Product.objects.create(
            name="Linen Shirt",
            price=Decimal("1499.00"),
            brand="Acme",
            gender="Men",
            stock=3,
            category=category,
        )
        self.tee = Product.objects.create(
            name="Basic Tee",
            price=Decimal("499.00"),
            brand="Acme",
            gender="Men",
            stock=0,
            category=category,
        )
        self.products = {self.shirt.pk: self.shirt, self.tee.pk: self.tee}

    def build(self, content):
        components = select_components(content, self.products)
        return build_messages(
            "msg-1", components, self.products, {self.shirt.pk: "Breathable for summer"}
        )

    def test_cited_products_become_a_carousel_that_validates_without_prices_in_the_tree(
        self,
    ):
        messages = self.build(
            f"Try the shirt [[product:{self.shirt.pk}]] or tee [[product:{self.tee.pk}]]."
        )

        validate_messages(messages)
        self.assertEqual(json.loads(json.dumps(messages)), messages)
        self.assertEqual(
            [next(k for k in m if k != "version") for m in messages],
            ["createSurface", "updateComponents", "updateDataModel"],
        )
        self.assertEqual(
            messages[0]["createSurface"],
            {"surfaceId": "msg-1", "catalogId": CATALOG_ID},
        )

        self.assertNotIn("1499", json.dumps(messages[1]))
        root = messages[1]["updateComponents"]["components"][0]
        self.assertEqual(root["component"], "ProductCarousel")
        self.assertEqual(
            root["products"][0]["product"], {"@path": f"/products/{self.shirt.pk}"}
        )
        self.assertEqual(
            root["products"][1]["onSelect"]["event"]["context"],
            {"productId": self.tee.pk},
        )

        data = messages[2]["updateDataModel"]["value"]["products"]
        self.assertEqual(data[str(self.shirt.pk)]["price"], "1499.00")
        self.assertEqual(data[str(self.shirt.pk)]["reason"], "Breathable for summer")
        self.assertIsNone(data[str(self.tee.pk)]["reason"])

    def test_unknown_ids_are_dropped_and_no_valid_ids_means_no_ui(self):
        components = select_components(
            f"[[product:999]] [[product:{self.tee.pk}]]", self.products
        )
        self.assertEqual(
            [p["product"]["@path"] for p in components[0]["products"]],
            [f"/products/{self.tee.pk}"],
        )

        self.assertIsNone(
            select_components("[[product:999]] plain text", self.products)
        )

    def test_broken_spec_is_dropped_with_a_warning(self):
        components = [{"id": "root", "component": "Card", "products": []}]

        with self.assertLogs("apps.chat.services.ui_builder", "WARNING"):
            self.assertIsNone(build_messages("msg-1", components, self.products, {}))

    def test_validator_rejects_components_outside_the_catalog(self):
        messages = self.build(f"[[product:{self.shirt.pk}]]")
        messages[1]["updateComponents"]["components"][0]["component"] = "Card"

        with self.assertRaises(jsonschema.ValidationError):
            validate_messages(messages)


class OutfitBoardBuilderTests(TestCase):
    def setUp(self):
        tops = Category.objects.create(name="Tops", slug="tops")
        shoes = Category.objects.create(name="Shoes", slug="shoes")
        self.shirt = Product.objects.create(
            name="Linen Shirt",
            price=Decimal("1499.00"),
            brand="Acme",
            gender="Men",
            stock=3,
            category=tops,
        )
        self.loafer = Product.objects.create(
            name="Suede Loafer",
            price=Decimal("2999.00"),
            discount_price=Decimal("2499.00"),
            brand="Stride",
            gender="Men",
            stock=2,
            category=shoes,
        )
        self.products = {self.shirt.pk: self.shirt, self.loafer.pk: self.loafer}

    def build(self, content):
        components = select_components(content, self.products)
        return components and build_messages("msg-1", components, self.products, {})

    def test_outfit_marker_becomes_a_board_with_a_server_total(self):
        messages = self.build(
            f"Here's a look.\n[[outfit:{self.shirt.pk}, {self.loafer.pk}]] Weekend Brunch"
        )

        root = messages[1]["updateComponents"]["components"][0]
        self.assertEqual(root["component"], "OutfitBoard")
        self.assertEqual(root["name"], "Weekend Brunch")
        self.assertEqual(
            [i["product"]["@path"] for i in root["items"]],
            [f"/products/{self.shirt.pk}", f"/products/{self.loafer.pk}"],
        )
        self.assertEqual(root["total"], {"@path": "/outfitTotal"})
        self.assertNotIn("1499", json.dumps(messages[1]))
        value = messages[2]["updateDataModel"]["value"]
        self.assertEqual(value["outfitTotal"], "3998.00")
        self.assertEqual(value["products"][str(self.loafer.pk)]["brand"], "Stride")

    def test_unknown_ids_are_dropped_and_fewer_than_two_valid_drops_the_board(self):
        root = self.build(f"[[outfit:{self.shirt.pk},999,{self.loafer.pk}]] Look")[1][
            "updateComponents"
        ]["components"][0]
        self.assertEqual(len(root["items"]), 2)

        self.assertFalse(self.build(f"[[outfit:{self.shirt.pk},999]] Look"))

    def test_outfit_before_citations_wins_over_the_carousel(self):
        content = f"[[outfit:{self.shirt.pk},{self.loafer.pk}]] Look\nAlso the shirt [[product:{self.shirt.pk}]]."

        components = select_components(content, self.products)

        self.assertEqual([c["component"] for c in components], ["OutfitBoard"])

    def test_outfit_ids_are_extracted_and_marker_lines_stripped(self):
        content = "Nice.\n[[outfit:901, 902]] Look\n[[product:903]]"

        self.assertEqual(extract_product_ids(content), [901, 902, 903])
        self.assertEqual(strip_markers(content).strip(), "Nice.")


class QuickRepliesBuilderTests(TestCase):
    def setUp(self):
        category = Category.objects.create(name="Tops", slug="tops")
        self.shirt = Product.objects.create(
            name="Linen Shirt",
            price=Decimal("1499.00"),
            brand="Acme",
            gender="Men",
            stock=3,
            category=category,
        )
        self.products = {self.shirt.pk: self.shirt}

    def replies(self, components):
        root = next(c for c in components if c["id"] == "root")
        self.assertEqual(root["component"], "QuickReplies")
        return [r["label"] for r in root["replies"]]

    def test_reply_lines_become_chips_that_send_their_label(self):
        components = select_components(
            "Want more?\n[[reply:Show me shoes]]\n[[reply: Under 2000 ]]", {}
        )

        messages = build_messages("msg-1", components, {}, {})

        validate_messages(messages)
        self.assertEqual(self.replies(components), ["Show me shoes", "Under 2000"])
        root = components[0]
        self.assertEqual(
            root["replies"][0]["onSelect"],
            {"event": {"name": "quickReply", "context": {"label": "Show me shoes"}}},
        )

    def test_at_most_four_chips_and_long_labels_are_capped(self):
        content = (
            "\n".join(f"[[reply:Option {n}]]" for n in range(6))
            + "\n[[reply:"
            + "x" * 80
            + "]]"
        )

        labels = self.replies(select_components(content, {}))

        self.assertEqual(labels, ["Option 0", "Option 1", "Option 2", "Option 3"])
        self.assertTrue(
            all(
                len(label) <= 40
                for label in self.replies(
                    select_components("[[reply:" + "y" * 80 + "]]", {})
                )
            )
        )

    def test_chips_sit_next_to_one_big_component(self):
        components = select_components(
            f"Try this [[product:{self.shirt.pk}]].\n[[reply:More like this]]",
            self.products,
        )

        messages = build_messages("msg-1", components, self.products, {})

        validate_messages(messages)
        root = components[0]
        big = next(c for c in components if c["id"] == root["child"])
        self.assertEqual(big["component"], "ProductCarousel")
        self.assertEqual(len(components), 2)

    def test_reply_lines_are_stripped_from_text(self):
        self.assertEqual(
            strip_markers("Hi there\n[[reply:Show me shoes]]").strip(), "Hi there"
        )


class ComparisonTableBuilderTests(TestCase):
    def setUp(self):
        tops = Category.objects.create(name="Tops", slug="tops")
        self.shirt = Product.objects.create(
            name="Linen Shirt",
            price=Decimal("1499.00"),
            brand="Acme",
            gender="Men",
            stock=3,
            category=tops,
            sizes=["M", "L"],
            colors=["White"],
        )
        self.oxford = Product.objects.create(
            name="Oxford Shirt",
            price=Decimal("1999.00"),
            brand="Weave",
            gender="Men",
            stock=0,
            category=tops,
        )
        self.tee = Product.objects.create(
            name="Basic Tee",
            price=Decimal("499.00"),
            brand="Acme",
            gender="Men",
            category=tops,
        )
        self.products = {p.pk: p for p in (self.shirt, self.oxford, self.tee)}

    def build(self, content, reasons=None):
        components = select_components(content, self.products)
        return components and build_messages(
            "msg-1", components, self.products, reasons or {}
        )

    def test_compare_marker_becomes_a_table_with_db_cells_and_verdicts(self):
        content = f"Two good options.\n[[compare:{self.shirt.pk}, {self.oxford.pk}]]\n[[why:{self.shirt.pk}]] Lighter"
        messages = self.build(content, {self.shirt.pk: "Lighter"})

        root = messages[1]["updateComponents"]["components"][0]
        self.assertEqual(root["component"], "ComparisonTable")
        self.assertEqual(
            [i["product"]["@path"] for i in root["products"]],
            [f"/products/{self.shirt.pk}", f"/products/{self.oxford.pk}"],
        )
        self.assertNotIn("1499", json.dumps(messages[1]))
        data = messages[2]["updateDataModel"]["value"]["products"]
        self.assertEqual(data[str(self.shirt.pk)]["sizes"], ["M", "L"])
        self.assertEqual(data[str(self.oxford.pk)]["stock"], 0)
        self.assertEqual(data[str(self.shirt.pk)]["reason"], "Lighter")

    def test_unknown_ids_are_dropped_capped_at_three_and_fewer_than_two_drops_the_table(
        self,
    ):
        ids = f"{self.shirt.pk},999,{self.oxford.pk},{self.tee.pk},{self.shirt.pk}"
        root = self.build(f"[[compare:{ids}]]")[1]["updateComponents"]["components"][0]
        self.assertEqual(len(root["products"]), 3)

        self.assertFalse(self.build(f"[[compare:{self.shirt.pk},999]]"))

    def test_first_big_marker_wins(self):
        content = (
            f"[[compare:{self.shirt.pk},{self.oxford.pk}]]\n"
            f"[[outfit:{self.shirt.pk},{self.tee.pk}]] Look\nOr [[product:{self.tee.pk}]]."
        )

        self.assertEqual(
            [c["component"] for c in select_components(content, self.products)],
            ["ComparisonTable"],
        )
        later = f"[[outfit:{self.shirt.pk},{self.tee.pk}]] Look\n[[compare:{self.shirt.pk},{self.oxford.pk}]]"
        self.assertEqual(
            select_components(later, self.products)[0]["component"], "OutfitBoard"
        )

    def test_compare_ids_are_extracted_and_markers_stripped(self):
        content = "Pick one.\n[[compare:901, 902]]\n[[product:903]]"

        self.assertEqual(extract_product_ids(content), [901, 902, 903])
        self.assertEqual(strip_markers(content).strip(), "Pick one.")

    def test_system_prompt_documents_the_compare_marker(self):
        self.assertIn("[[compare:", SYSTEM_PROMPT)


class ChatConsumerUiEventTests(SimpleTestCase):
    async def test_consumer_sends_ui_event_over_the_websocket(self):
        ui_event = {
            "event": "ui",
            "messages": [
                {
                    "version": "1.0",
                    "createSurface": {"surfaceId": "msg-1", "catalogId": CATALOG_ID},
                }
            ],
        }

        class FakeChatService:
            async def send_message_stream(self, **kwargs):
                yield ui_event

        communicator = WebsocketCommunicator(ChatConsumer.as_asgi(), "/ws/chat/")
        communicator.scope["user"] = SimpleNamespace(is_anonymous=False)
        with patch("apps.chat.consumers.ChatService", FakeChatService):
            await communicator.connect()
            await communicator.send_json_to({"message": "show me shirts"})
            event = await communicator.receive_json_from()
        await communicator.disconnect()

        self.assertEqual(event, ui_event)


class GenerativeUiPipelineTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="a@example.com", password="x")
        category = Category.objects.create(name="Tops", slug="tops")
        self.shirt = Product.objects.create(
            name="Linen Shirt",
            price=Decimal("1499.00"),
            brand="Acme",
            gender="Men",
            stock=3,
            category=category,
        )
        self.reply = f"Try the Linen Shirt [[product:{self.shirt.pk}]] or [[product:999]].\n[[why:{self.shirt.pk}]] Cool fabric"
        patcher = patch("apps.chat.services.chat_service.get_ai_orchestrator")
        orchestrator = patcher.start().return_value
        self.addCleanup(patcher.stop)

        async def stream(messages):
            for token in (self.reply[:10], self.reply[10:]):
                yield token

        orchestrator.generate_completion_stream = stream
        orchestrator.generate_completion = AsyncMock(
            side_effect=lambda messages: self.reply
        )
        context = patch("apps.chat.services.chat_service.ContextBuilder")
        context.start().return_value.build_product_context = AsyncMock(return_value="")
        self.addCleanup(context.stop)
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    async def stream_events(self):
        return [
            e
            async for e in ChatService().send_message_stream(self.user, None, "shirts?")
        ]

    def history(self, conversation_id):
        return self.client.get(
            f"/api/chat/conversations/{conversation_id}/messages/"
        ).json()

    def carousel_data(self, ui):
        return ui[2]["updateDataModel"]["value"]["products"][str(self.shirt.pk)]

    def test_stream_sends_one_ui_event_before_stream_end_and_stores_ids_only(self):
        events = async_to_sync(self.stream_events)()

        names = [e["event"] for e in events]
        self.assertNotIn("products", names)
        self.assertEqual(names[-2:], ["ui", "stream_end"])
        ui = events[-2]["messages"]
        validate_messages(ui)
        self.assertEqual(self.carousel_data(ui)["reason"], "Cool fabric")

        message = ChatMessage.objects.get(role="assistant")
        self.assertEqual(ui[0]["createSurface"]["surfaceId"], f"msg-{message.pk}")
        self.assertEqual(message.ui, ui[1]["updateComponents"]["components"])
        self.assertNotIn("1499", json.dumps(message.ui))
        self.assertEqual(list(message.products.all()), [self.shirt])

    def test_outfit_reply_streams_an_outfit_board_from_db_products(self):
        jeans = Product.objects.create(
            name="Slim Jeans",
            price=Decimal("1999.00"),
            brand="Denim Co",
            gender="Men",
            stock=5,
            category=self.shirt.category,
        )
        self.reply = (
            f"A clean look.\n[[outfit:{self.shirt.pk},{jeans.pk},999]] Smart Casual"
        )

        ui = async_to_sync(self.stream_events)()[-2]["messages"]

        self.assertEqual(
            ui[1]["updateComponents"]["components"][0]["component"], "OutfitBoard"
        )
        self.assertEqual(ui[2]["updateDataModel"]["value"]["outfitTotal"], "3498.00")
        self.assertEqual(
            set(ChatMessage.objects.get(role="assistant").products.all()),
            {self.shirt, jeans},
        )

    def test_reply_without_products_sends_no_ui_event(self):
        self.reply = "Just wear what you love."

        names = [e["event"] for e in async_to_sync(self.stream_events)()]

        self.assertNotIn("ui", names)

    def test_reply_with_only_chips_streams_and_rebuilds_quick_replies(self):
        self.reply = "Anything else?\n[[reply:Show me shoes]]"

        events = async_to_sync(self.stream_events)()

        ui = events[-2]["messages"]
        self.assertEqual(
            ui[1]["updateComponents"]["components"][0]["component"], "QuickReplies"
        )
        history = self.history(events[0]["conversation_id"])[1]["ui"]
        self.assertEqual(
            history[1]["updateComponents"]["components"][0]["replies"][0]["label"],
            "Show me shoes",
        )

    def test_non_streaming_send_returns_the_same_ui(self):
        body = self.client.post(
            "/api/chat/messages/", {"message": "shirts?"}, format="json"
        ).json()

        ui = body["message"]["ui"]
        validate_messages(ui)
        self.assertEqual(self.carousel_data(ui)["price"], "1499.00")

    def test_history_rebuilds_product_data_with_current_prices(self):
        events = async_to_sync(self.stream_events)()
        Product.objects.filter(pk=self.shirt.pk).update(price=Decimal("999.00"))

        assistant = self.history(events[0]["conversation_id"])[1]

        self.assertEqual(self.carousel_data(assistant["ui"])["price"], "999.00")
        self.assertEqual(self.carousel_data(assistant["ui"])["reason"], "Cool fabric")

    def test_old_message_with_products_and_no_ui_gets_a_carousel_at_read_time(self):
        conversation = Conversation.objects.create(user=self.user)
        old = ChatMessage.objects.create(
            conversation=conversation, role="assistant", content=self.reply
        )
        old.products.set([self.shirt])

        ui = self.history(conversation.pk)[0]["ui"]

        validate_messages(ui)
        self.assertEqual(
            ui[1]["updateComponents"]["components"][0]["component"], "ProductCarousel"
        )
        self.assertEqual(self.carousel_data(ui)["price"], "1499.00")

    def test_history_drops_products_that_are_no_longer_active(self):
        events = async_to_sync(self.stream_events)()
        Product.objects.filter(pk=self.shirt.pk).update(is_active=False)

        ui = self.history(events[0]["conversation_id"])[1]["ui"]

        self.assertEqual(ui[2]["updateDataModel"]["value"]["products"], {})

    def test_stopped_stream_saves_partial_reply_without_ui(self):
        async def run():
            calls = iter([False, True])
            return [
                e
                async for e in ChatService().send_message_stream(
                    self.user, None, "shirts?", should_stop=lambda: next(calls)
                )
            ]

        events = async_to_sync(run)()

        self.assertEqual(
            [e["event"] for e in events], ["stream_start", "token", "stream_end"]
        )
        self.assertTrue(events[-1]["stopped"])
        assistant = self.history(events[0]["conversation_id"])[1]
        self.assertEqual(assistant["content"], self.reply[:10])
        self.assertTrue(assistant["stopped"])
        self.assertIsNone(assistant["ui"])


class ConversationDeleteTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="a@example.com", password="x")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.conversation = Conversation.objects.create(user=self.user, title="Wedding")
        self.url = f"/api/chat/conversations/{self.conversation.pk}/"

    def listed_ids(self):
        return [c["id"] for c in self.client.get("/api/chat/conversations/").json()]

    def test_delete_hides_conversation_and_restore_brings_it_back(self):
        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.assertEqual(self.listed_ids(), [])
        self.assertTrue(Conversation.objects.filter(pk=self.conversation.pk).exists())

        response = self.client.patch(self.url, {"is_active": True}, format="json")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.listed_ids(), [self.conversation.pk])
        self.assertEqual(response.json()["title"], "Wedding")

    def test_cannot_delete_someone_elses_conversation(self):
        other = User.objects.create_user(email="b@example.com", password="x")
        self.client.force_authenticate(other)

        self.assertEqual(self.client.delete(self.url).status_code, 404)
        self.conversation.refresh_from_db()
        self.assertTrue(self.conversation.is_active)

    def test_rename_still_works(self):
        response = self.client.patch(self.url, {"title": " Diwali "}, format="json")

        self.assertEqual(response.json()["title"], "Diwali")
        self.conversation.refresh_from_db()
        self.assertTrue(self.conversation.is_active)


class ChatConsumerStopTests(SimpleTestCase):
    async def test_stop_action_reaches_the_stream_and_is_not_an_error(self):
        seen = {}

        class FakeChatService:
            async def send_message_stream(self, should_stop, **kwargs):
                yield {"event": "stream_start", "conversation_id": "1"}
                for _ in range(200):
                    if should_stop():
                        seen["stopped"] = True
                        break
                    await asyncio.sleep(0.01)
                yield {"event": "stream_end", "stopped": seen.get("stopped", False)}

        communicator = WebsocketCommunicator(ChatConsumer.as_asgi(), "/ws/chat/")
        communicator.scope["user"] = SimpleNamespace(is_anonymous=False)
        with patch("apps.chat.consumers.ChatService", FakeChatService):
            await communicator.connect()
            await communicator.send_json_to({"message": "show me shirts"})
            await communicator.receive_json_from()
            await communicator.send_json_to({"action": "stop"})
            end = await communicator.receive_json_from(timeout=3)
        await communicator.disconnect()

        self.assertEqual(end, {"event": "stream_end", "stopped": True})


class PreferenceFormTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="p@example.com", password="x")
        self.reply = "What size do you wear?\n[[ask:preferences]]"
        patcher = patch("apps.chat.services.chat_service.get_ai_orchestrator")
        patcher.start().return_value.generate_completion = AsyncMock(
            side_effect=lambda messages: self.reply
        )
        self.addCleanup(patcher.stop)
        context = patch("apps.chat.services.chat_service.ContextBuilder")
        context.start().return_value.build_product_context = AsyncMock(return_value="")
        self.addCleanup(context.stop)

    def send(self, conversation_id=None):
        conversation, message = async_to_sync(ChatService().send_message)(
            self.user, conversation_id, "hi"
        )
        return conversation, message.ui

    def test_ask_marker_shows_a_preference_form_when_the_profile_is_incomplete(self):
        self.user.style_preferences = {"size": "M"}
        self.user.save()

        _, ui = self.send()

        self.assertEqual(ui, [{"id": "root", "component": "PreferenceForm"}])
        validate_messages(build_messages("msg-1", ui, {}, {}))
        self.assertEqual(strip_markers(self.reply).strip(), "What size do you wear?")

    def test_form_is_dropped_when_the_profile_is_complete(self):
        self.user.style_preferences = {
            "size": "M",
            "gender": "Men",
            "budget": {"max": 2000},
        }
        self.user.save()

        _, ui = self.send()

        self.assertIsNone(ui)

    def test_dropped_form_does_not_come_back_in_history(self):
        self.user.style_preferences = {
            "size": "M",
            "gender": "Men",
            "budget": {"max": 2000},
        }
        self.user.save()
        conversation, _ = self.send()
        client = APIClient()
        client.force_authenticate(self.user)

        history = client.get(
            f"/api/chat/conversations/{conversation.pk}/messages/"
        ).json()

        self.assertIsNone(history[1]["ui"])

    def test_form_is_dropped_when_already_shown_in_this_conversation(self):
        conversation, first = self.send()
        self.reply = "Still need it.\n[[ask:preferences]]\n[[reply:Skip]]"

        _, second = self.send(conversation.pk)

        self.assertEqual(first[0]["component"], "PreferenceForm")
        self.assertEqual([c["component"] for c in second], ["QuickReplies"])

    def test_system_prompt_documents_the_ask_marker(self):
        self.assertIn("[[ask:preferences]]", SYSTEM_PROMPT)


class PromptCheckTests(TestCase):
    def setUp(self):
        tops = Category.objects.create(name="Tops", slug="tops")
        self.shirt = Product.objects.create(
            name="Linen Shirt",
            price=Decimal("1499.00"),
            brand="Acme",
            gender="Men",
            stock=3,
            category=tops,
        )
        self.jeans = Product.objects.create(
            name="Slim Jeans",
            price=Decimal("1999.00"),
            brand="Acme",
            gender="Men",
            stock=3,
            category=tops,
        )
        self.products = {self.shirt.pk: self.shirt, self.jeans.pk: self.jeans}

    def test_check_passes_only_when_the_expected_component_renders(self):
        s, j = self.shirt.pk, self.jeans.pk
        self.assertIsNone(
            check(
                f"Try this.\n[[outfit:{s},{j}]] Brunch\n[[why:{s}]] Light.",
                self.products,
                "OutfitBoard",
            )
        )
        self.assertIsNone(
            check(
                f"[[compare:{s},{j}]]\n[[reply:Show shoes]]",
                self.products,
                "QuickReplies",
            )
        )
        self.assertIsNone(
            check("Tell me more.\n[[ask:preferences]]", self.products, "PreferenceForm")
        )
        self.assertEqual(
            check("Plain prose only.", self.products, "ProductCarousel"), "no component"
        )
        self.assertIn(
            "ProductCarousel",
            check(f"Shirt [[product:{s}]]", self.products, "ComparisonTable"),
        )
        self.assertEqual(
            check(
                f"[[outfit:{s}, {j}]]\n[[compare: {s}]] Pick",
                self.products,
                "OutfitBoard",
            ),
            "malformed marker left in text",
        )

    def test_command_runs_every_prompt_and_exits_non_zero_when_a_provider_drifts(self):
        provider = SimpleNamespace(
            generate_completion=AsyncMock(return_value="No markers here.")
        )
        with (
            patch.object(
                prompt_check, "load_providers", return_value={"groq": provider}
            ),
            patch.object(prompt_check, "ContextBuilder") as builder,
            self.assertRaises(CommandError),
        ):
            builder.return_value.build_product_context = AsyncMock(return_value="ctx")
            call_command("prompt_check", "--provider", "groq", stdout=io.StringIO())
        self.assertEqual(
            provider.generate_completion.await_count, len(prompt_check.PROMPTS)
        )
