import json
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

import jsonschema
from channels.testing import WebsocketCommunicator
from django.test import SimpleTestCase, TestCase

from apps.chat.consumers import ChatConsumer
from apps.chat.services.ui_builder import CATALOG_ID, build_product_carousel, validate_messages
from apps.products.models import Category, Product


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
