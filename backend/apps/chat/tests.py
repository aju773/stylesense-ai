import json
import re
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import jsonschema
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import SimpleTestCase, TestCase

from apps.chat.consumers import ChatConsumer
from apps.chat.services.context_builder import ContextBuilder
from apps.chat.services.ui_builder import CATALOG_ID, build_product_carousel, validate_messages
from apps.products.models import Category, Product

QUERY = [1.0] + [0.0] * 767


def vec(rank):
    return [1.0, rank * 0.1] + [0.0] * 766


class ContextBuilderTests(TestCase):
    def setUp(self):
        patcher = patch(
            "apps.chat.services.context_builder.GeminiEmbeddingService"
        )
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
            ["a0", "a1", "a2", "b0", "b1", "b2", "c0", "c1", "c2",
             "d0", "d1", "d2", "e0", "e1", "e2"],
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
            name="Linen Shirt", price=Decimal("1499.00"), brand="Acme", gender="Men", stock=3, category=category
        )
        self.tee = Product.objects.create(
            name="Basic Tee", price=Decimal("499.00"), brand="Acme", gender="Men", stock=0, category=category
        )

    def test_carousel_messages_validate_and_keep_prices_out_of_the_tree(self):
        messages = build_product_carousel("msg-1", [self.shirt, self.tee], {self.shirt.pk: "Breathable for summer"})

        validate_messages(messages)
        self.assertEqual(json.loads(json.dumps(messages)), messages)
        self.assertEqual([next(k for k in m if k != "version") for m in messages],
                         ["createSurface", "updateComponents", "updateDataModel"])
        self.assertEqual(messages[0]["createSurface"], {"surfaceId": "msg-1", "catalogId": CATALOG_ID})

        tree = json.dumps(messages[1])
        self.assertNotIn("1499", tree)
        root = messages[1]["updateComponents"]["components"][0]
        self.assertEqual(root["component"], "ProductCarousel")
        self.assertEqual(root["products"][0]["product"], {"@path": f"/products/{self.shirt.pk}"})
        self.assertEqual(root["products"][1]["onSelect"]["event"]["context"], {"productId": self.tee.pk})

        data = messages[2]["updateDataModel"]["value"]["products"]
        self.assertEqual(data[str(self.shirt.pk)]["price"], "1499.00")
        self.assertEqual(data[str(self.shirt.pk)]["reason"], "Breathable for summer")
        self.assertIsNone(data[str(self.tee.pk)]["reason"])

    def test_validator_rejects_components_outside_the_catalog(self):
        messages = build_product_carousel("msg-1", [self.shirt], {})
        messages[1]["updateComponents"]["components"][0]["component"] = "Card"

        with self.assertRaises(jsonschema.ValidationError):
            validate_messages(messages)


class ChatConsumerUiEventTests(SimpleTestCase):
    async def test_consumer_sends_ui_event_over_the_websocket(self):
        ui_event = {"event": "ui", "messages": [{"version": "1.0", "createSurface": {"surfaceId": "msg-1", "catalogId": CATALOG_ID}}]}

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
