import re
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from asgiref.sync import sync_to_async
from django.test import TestCase

from apps.chat.services.context_builder import ContextBuilder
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
