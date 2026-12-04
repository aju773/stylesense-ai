"""Builds A2UI v1.0 messages for the chat's generative UI as plain dicts.

The component tree carries product ids only; product data goes in the data
model so it can be rebuilt from the DB when history is served.
"""

import json
import logging
import re
from pathlib import Path

import jsonschema

from apps.chat.services.product_markers import extract_product_ids
from apps.products.serializers import ProductCardSerializer

logger = logging.getLogger(__name__)

VERSION = "1.0"
CATALOG = json.loads((Path(__file__).resolve().parent.parent / "a2ui" / "catalog.json").read_text())
CATALOG_ID = CATALOG["catalogId"]
PRODUCT_PATH_RE = re.compile(r'"/products/(\d+)"')


def product_ref(product_id: int) -> dict:
    return {"@path": f"/products/{product_id}"}


def select_product_action(product_id: int) -> dict:
    return {"event": {"name": "selectProduct", "context": {"productId": product_id}}}


def carousel(content: str, products: dict) -> tuple[int, dict] | None:
    ids = [pk for pk in extract_product_ids(content) if pk in products]
    if not ids:
        return None
    # Inline citations rank last, so any explicit big-component marker wins (D16).
    return len(content), {
        "id": "root",
        "component": "ProductCarousel",
        "products": [{"product": product_ref(pk), "onSelect": select_product_action(pk)} for pk in ids],
    }


# Each finder returns (marker position, root component) or None. The earliest wins.
BIG_COMPONENTS = [carousel]


def select_components(content: str, products: dict) -> list[dict] | None:
    """Pick the one big component for a reply. `products` maps id to active Product."""
    found = [hit for find in BIG_COMPONENTS if (hit := find(content or "", products))]
    if not found:
        return None
    return [min(found, key=lambda hit: hit[0])[1]]


def build_messages(surface_id: str, components: list[dict], products: dict, reasons: dict[int, str]) -> list[dict] | None:
    """Wrap a stored tree into A2UI messages with fresh product data, or None if it fails the catalog."""
    ids = {int(pk) for pk in PRODUCT_PATH_RE.findall(json.dumps(components))}
    cards = ProductCardSerializer([products[pk] for pk in ids if pk in products], many=True).data
    data = {str(card["id"]): {**card, "reason": reasons.get(card["id"])} for card in cards}
    messages = [
        {"version": VERSION, "createSurface": {"surfaceId": surface_id, "catalogId": CATALOG_ID}},
        {"version": VERSION, "updateComponents": {"surfaceId": surface_id, "components": components}},
        {"version": VERSION, "updateDataModel": {"surfaceId": surface_id, "path": "/", "value": {"products": data}}},
    ]
    try:
        validate_messages(messages)
    except jsonschema.ValidationError as error:
        logger.warning("Dropping generative UI for %s: %s", surface_id, error.message)
        return None
    return messages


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
