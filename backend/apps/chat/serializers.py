from rest_framework import serializers

from apps.chat.services.product_markers import extract_reasons
from apps.chat.services.ui_builder import build_messages, carousel

from .models import ChatMessage, Conversation


class ConversationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Conversation
        fields = ["id", "title", "is_active", "created_at", "updated_at"]
        read_only_fields = fields


class ChatMessageSerializer(serializers.ModelSerializer):
    ui = serializers.SerializerMethodField()

    class Meta:
        model = ChatMessage
        fields = [
            "id",
            "role",
            "content",
            "ai_provider_used",
            "created_at",
            "ui",
            "stopped",
        ]
        read_only_fields = fields

    def get_ui(self, obj) -> list[dict] | None:
        """A2UI messages with product data from the DB, so price and stock are current.

        Messages with no stored `ui` get only a carousel, so components dropped at send time stay dropped.
        """
        if obj.role != "assistant":
            return None
        products = {
            product.pk: product for product in obj.products.all() if product.is_active
        }
        components = obj.ui
        if not components:
            found = carousel(obj.content, products)
            if not found:
                return None
            components = [found[1]]
        return build_messages(
            f"msg-{obj.pk}", components, products, extract_reasons(obj.content)
        )


class SendMessageSerializer(serializers.Serializer):
    message = serializers.CharField(max_length=2000)
    conversation_id = serializers.IntegerField(required=False, default=None)


class UpdateConversationSerializer(serializers.Serializer):
    """Rename (`title`) and/or restore a deleted conversation (`is_active: true`)."""

    title = serializers.CharField(
        max_length=50, allow_blank=True, trim_whitespace=True, required=False
    )
    is_active = serializers.BooleanField(required=False)
