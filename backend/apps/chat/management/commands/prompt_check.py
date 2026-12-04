from asgiref.sync import async_to_sync
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils.module_loading import import_string

from apps.chat.services.chat_service import SYSTEM_PROMPT
from apps.chat.services.context_builder import ContextBuilder
from apps.chat.services.product_markers import (
    WHY_RE,
    extract_product_ids,
    extract_reasons,
    strip_markers,
)
from apps.chat.services.ui_builder import build_messages, select_components
from apps.products.models import Product

PROMPTS = [
    ("ProductCarousel", "Show me a few casual shirts for summer."),
    ("ProductCarousel", "What jeans do you have under 3000 rupees?"),
    ("ProductCarousel", "Recommend some comfortable sneakers."),
    ("OutfitBoard", "Put together a complete outfit for a weekend brunch."),
    ("OutfitBoard", "Build me a full look for a job interview."),
    ("OutfitBoard", "I need a head-to-toe outfit for a beach holiday."),
    ("ComparisonTable", "Compare two of your best jackets for me."),
    (
        "ComparisonTable",
        "Which is better for the office, a shirt or a polo? Compare a couple.",
    ),
    ("ComparisonTable", "Compare your top three sneakers side by side."),
    ("QuickReplies", "I want to refresh my wardrobe. Where should I start?"),
    (
        "QuickReplies",
        "Give me some style ideas for a wedding, and suggest what I could ask next.",
    ),
    ("QuickReplies", "Help me pick something for date night."),
    ("PreferenceForm", "Find me a pair of trousers that will fit me well."),
    ("PreferenceForm", "Suggest a dress in my size and price range."),
    (
        "PreferenceForm",
        "What should I buy for a winter trip? I want it to fit and stay affordable.",
    ),
]


def check(content: str, products: dict, expected: str) -> str | None:
    """Return why a reply fails to render `expected` through the real pipeline, or None if it passes."""
    components = select_components(content, products)
    if not components:
        return "no component"
    if build_messages("check", components, products, extract_reasons(content)) is None:
        return "failed catalog validation"
    names = sorted(component["component"] for component in components)
    if expected not in names:
        return f"got {names}"
    if "[[" in WHY_RE.sub("", strip_markers(content)):
        return "malformed marker left in text"
    return None


def load_providers(names: list[str]) -> dict:
    """Build the providers named, keyed by short name, so each runs alone with no fallback."""
    providers = {}
    for conf in settings.AI_PROVIDERS:
        cls = import_string(conf["class"])
        name = cls.__name__.removesuffix("Provider").lower()
        if name in names:
            providers[name] = cls(api_key=getattr(settings, conf["api_key_setting"]))
    return providers


class Command(BaseCommand):
    help = "Release gate: check each provider follows the generative UI marker grammar"

    def add_arguments(self, parser):
        parser.add_argument(
            "--provider",
            nargs="+",
            default=["gemini", "groq"],
            choices=["gemini", "groq"],
        )

    def handle(self, *args, **options):
        failures = async_to_sync(self._run)(
            load_providers(options["provider"]), options["verbosity"]
        )
        if failures:
            raise CommandError(f"{failures} prompt(s) failed")
        self.stdout.write(self.style.SUCCESS("All prompts passed"))

    async def _run(self, providers: dict, verbosity: int) -> int:
        failures = 0
        builder = ContextBuilder()
        for expected, prompt in PROMPTS:
            context = await builder.build_product_context(prompt)
            messages = [
                {
                    "role": "system",
                    "content": SYSTEM_PROMPT.format(
                        user_profile="", product_context=context
                    ),
                },
                {"role": "user", "content": prompt},
            ]
            for name, provider in providers.items():
                try:
                    content = await provider.generate_completion(messages)
                    products = {
                        p.pk: p
                        async for p in Product.objects.filter(
                            pk__in=extract_product_ids(content), is_active=True
                        ).prefetch_related("images")
                    }
                    reason = check(content, products, expected)
                except Exception as error:
                    content, reason = "", f"error: {error}"
                failures += reason is not None
                status = (
                    self.style.SUCCESS("PASS")
                    if reason is None
                    else self.style.ERROR("FAIL")
                )
                self.stdout.write(
                    f"{status} {name:6} {expected:15} {prompt}"
                    + (f"  ({reason})" if reason else "")
                )
                if verbosity > 1:
                    self.stdout.write(f"{content}\n")
        return failures
