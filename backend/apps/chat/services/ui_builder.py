"""Builds A2UI v1.0 messages for the chat's generative UI as plain dicts.

The component tree carries product ids only; product data goes in the data
model so it can be rebuilt from the DB when history is served.
"""

import json
import logging
import re
from decimal import Decimal
from pathlib import Path

import jsonschema

from apps.chat.services.product_markers import (
    ASK_RE,
    COMPARE_RE,
    MARKER_RE,
    OUTFIT_RE,
    REPLY_RE,
    parse_ids,
)
from apps.products.serializers import ProductCardSerializer

logger = logging.getLogger(__name__)

VERSION = "1.0"
CATALOG = json.loads(
    (Path(__file__).resolve().parent.parent / "a2ui" / "catalog.json").read_text()
)
CATALOG_ID = CATALOG["catalogId"]
PRODUCT_PATH_RE = re.compile(r'"/products/(\d+)"')


def product_ref(product_id: int) -> dict:
    return {"@path": f"/products/{product_id}"}


def select_product_action(product_id: int) -> dict:
    return {"event": {"name": "selectProduct", "context": {"productId": product_id}}}


def id_window(ids, products: dict, cap: int | None, minimum: int) -> list[int] | None:
    """Dedupe ids, keep those loaded, cap; None if fewer than `minimum` remain."""
    kept = [pk for pk in dict.fromkeys(ids) if pk in products][:cap]
    return kept if len(kept) >= minimum else None


def product_items(ids: list[int]) -> list[dict]:
    return [
        {"product": product_ref(pk), "onSelect": select_product_action(pk)}
        for pk in ids
    ]


def carousel(content: str, products: dict) -> tuple[int, dict] | None:
    ids = id_window(map(int, MARKER_RE.findall(content)), products, None, 1)
    if not ids:
        return None
    # Inline citations rank last, so any explicit big-component marker wins (D16).
    return len(content), {
        "id": "root",
        "component": "ProductCarousel",
        "products": product_items(ids),
    }


OUTFIT_MIN, OUTFIT_MAX, OUTFIT_NAME_MAX = 2, 6, 80


def outfit(content: str, products: dict) -> tuple[int, dict] | None:
    match = OUTFIT_RE.search(content)
    if not match:
        return None
    ids = id_window(parse_ids(match.group(1)), products, OUTFIT_MAX, OUTFIT_MIN)
    if not ids:
        return None
    return match.start(), {
        "id": "root",
        "component": "OutfitBoard",
        "name": match.group(2).strip()[:OUTFIT_NAME_MAX] or "Your outfit",
        "items": product_items(ids),
        "total": {"@path": "/outfitTotal"},
    }


COMPARE_MIN, COMPARE_MAX = 2, 3


def comparison(content: str, products: dict) -> tuple[int, dict] | None:
    match = COMPARE_RE.search(content)
    if not match:
        return None
    ids = id_window(parse_ids(match.group(1)), products, COMPARE_MAX, COMPARE_MIN)
    if not ids:
        return None
    return match.start(), {
        "id": "root",
        "component": "ComparisonTable",
        "products": product_items(ids),
    }


def preference_form(content: str, products: dict) -> tuple[int, dict] | None:
    match = ASK_RE.search(content)
    return (
        (match.start(), {"id": "root", "component": "PreferenceForm"})
        if match
        else None
    )


# Each finder returns (marker position, root component) or None. The earliest wins.
BIG_COMPONENTS = [outfit, comparison, preference_form, carousel]


REPLIES_MAX, REPLY_LABEL_MAX = 4, 40


def quick_replies(content: str) -> list[str]:
    labels = (
        match.strip()[:REPLY_LABEL_MAX].rstrip() for match in REPLY_RE.findall(content)
    )
    return list(dict.fromkeys(label for label in labels if label))[:REPLIES_MAX]


def select_components(content: str, products: dict) -> list[dict] | None:
    """Pick the one big component for a reply, plus optional quick replies. `products` maps id to active Product."""
    found = [hit for find in BIG_COMPONENTS if (hit := find(content or "", products))]
    components = [min(found, key=lambda hit: hit[0])[1]] if found else []
    labels = quick_replies(content or "")
    if labels:
        # QuickReplies becomes the root and wraps the big component, since a surface renders one root.
        replies = {
            "id": "root",
            "component": "QuickReplies",
            "replies": [
                {
                    "label": label,
                    "onSelect": {
                        "event": {"name": "quickReply", "context": {"label": label}}
                    },
                }
                for label in labels
            ],
        }
        if components:
            components = [{**replies, "child": "main"}, {**components[0], "id": "main"}]
        else:
            components = [replies]
    return components or None


def build_messages(
    surface_id: str, components: list[dict], products: dict, reasons: dict[int, str]
) -> list[dict] | None:
    """Wrap a stored tree into A2UI messages with fresh product data, or None if it fails the catalog."""
    ids = {int(pk) for pk in PRODUCT_PATH_RE.findall(json.dumps(components))}
    cards = ProductCardSerializer(
        [products[pk] for pk in ids if pk in products], many=True
    ).data
    data = {
        str(card["id"]): {**card, "reason": reasons.get(card["id"])} for card in cards
    }
    value = {"products": data}
    for component in components:
        if component.get("component") == "OutfitBoard":
            items = [
                products.get(int(item["product"]["@path"].rsplit("/", 1)[1]))
                for item in component["items"]
            ]
            value["outfitTotal"] = str(
                sum((p.discount_price or p.price for p in items if p), Decimal("0.00"))
            )
    messages = [
        {
            "version": VERSION,
            "createSurface": {"surfaceId": surface_id, "catalogId": CATALOG_ID},
        },
        {
            "version": VERSION,
            "updateComponents": {"surfaceId": surface_id, "components": components},
        },
        {
            "version": VERSION,
            "updateDataModel": {"surfaceId": surface_id, "path": "/", "value": value},
        },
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
        if (
            "createSurface" in message
            and message["createSurface"]["catalogId"] != CATALOG_ID
        ):
            raise jsonschema.ValidationError(
                f"unknown catalog {message['createSurface']['catalogId']!r}"
            )
        for component in message.get("updateComponents", {}).get("components", []):
            schema = CATALOG["components"].get(component.get("component"))
            if schema is None:
                raise jsonschema.ValidationError(
                    f"unknown component {component.get('component')!r}"
                )
            jsonschema.validate(component, schema)
