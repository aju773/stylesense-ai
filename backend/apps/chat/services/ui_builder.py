"""Builds A2UI v1.0 messages for the chat's generative UI as plain dicts.

The component tree carries product ids only; product data goes in the data
model so it can be rebuilt from the DB when history is served.
"""

import json
from pathlib import Path

import jsonschema

from apps.products.serializers import ProductCardSerializer

VERSION = "1.0"
CATALOG = json.loads((Path(__file__).resolve().parent.parent / "a2ui" / "catalog.json").read_text())
CATALOG_ID = CATALOG["catalogId"]


def build_product_carousel(surface_id: str, products, reasons: dict[int, str]) -> list[dict]:
    cards = ProductCardSerializer(products, many=True).data
    carousel = {
        "id": "root",
        "component": "ProductCarousel",
        "products": [
            {
                "product": {"@path": f"/products/{card['id']}"},
                "onSelect": {"event": {"name": "selectProduct", "context": {"productId": card["id"]}}},
            }
            for card in cards
        ],
    }
    data = {str(card["id"]): {**card, "reason": reasons.get(card["id"])} for card in cards}
    return [
        {"version": VERSION, "createSurface": {"surfaceId": surface_id, "catalogId": CATALOG_ID}},
        {"version": VERSION, "updateComponents": {"surfaceId": surface_id, "components": [carousel]}},
        {"version": VERSION, "updateDataModel": {"surfaceId": surface_id, "path": "/", "value": {"products": data}}},
    ]


def validate_messages(messages: list[dict]) -> None:
    """Raise jsonschema.ValidationError if a message uses a component or prop outside our catalog."""
    for message in messages:
        if "createSurface" in message and message["createSurface"]["catalogId"] != CATALOG_ID:
            raise jsonschema.ValidationError(f"unknown catalog {message['createSurface']['catalogId']!r}")
        for component in message.get("updateComponents", {}).get("components", []):
            schema = CATALOG["components"].get(component.get("component"))
            if schema is None:
                raise jsonschema.ValidationError(f"unknown component {component.get('component')!r}")
            jsonschema.validate(component, schema)
