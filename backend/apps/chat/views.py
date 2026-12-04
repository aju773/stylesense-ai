from adrf.views import APIView
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import ChatMessage, Conversation
from .serializers import (
    ChatMessageSerializer,
    ConversationSerializer,
    SendMessageSerializer,
    UpdateConversationSerializer,
)
from .services.chat_service import ChatService


class ConversationListView(APIView):
    permission_classes = [IsAuthenticated]

    async def get(self, request):
        """List user's active conversations (most recently used first)."""
        conversations = []
        async for convo in request.user.conversations.filter(is_active=True).order_by(
            "-updated_at"
        ):
            conversations.append(convo)
        serializer = ConversationSerializer(conversations, many=True)
        return Response(serializer.data)


class ConversationDetailView(APIView):
    permission_classes = [IsAuthenticated]

    async def _get_owned(self, request, conversation_id):
        """Scoped to the caller's own conversations the same way
        `get_owned_item` scopes cart/wishlist rows: someone else's id is
        indistinguishable from a nonexistent one.
        """
        try:
            return await Conversation.objects.aget(
                pk=conversation_id,
                user=request.user,
            )
        except Conversation.DoesNotExist:
            return None

    async def patch(self, request, conversation_id):
        """Rename a conversation (blank title clears it back to auto-generated),
        or restore a soft-deleted one with `is_active: true` (delete undo)."""
        conversation = await self._get_owned(request, conversation_id)
        if conversation is None:
            return Response(status=status.HTTP_404_NOT_FOUND)

        serializer = UpdateConversationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        update_fields = []
        if "title" in data:
            conversation.title = data["title"] or None
            update_fields.append("title")
        if "is_active" in data:
            conversation.is_active = data["is_active"]
            update_fields.append("is_active")
        if update_fields:
            await conversation.asave(update_fields=update_fields)

        return Response(ConversationSerializer(conversation).data)

    async def delete(self, request, conversation_id):
        """Soft delete: hide from the list, keep the rows so undo can restore it."""
        conversation = await self._get_owned(request, conversation_id)
        if conversation is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        conversation.is_active = False
        await conversation.asave(update_fields=["is_active"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class ConversationMessagesView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "chat"

    async def get(self, request, conversation_id):
        """List messages in a conversation (chronological)."""
        try:
            conversation = await Conversation.objects.aget(
                pk=conversation_id,
                user=request.user,
            )
        except Conversation.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        messages = []
        async for msg in conversation.messages.prefetch_related("products__images"):
            messages.append(msg)
        serializer = ChatMessageSerializer(messages, many=True)
        return Response(serializer.data)

    async def post(self, request, conversation_id=None):
        """Send a message — triggers AI response."""
        input_serializer = SendMessageSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)
        message_text = input_serializer.validated_data["message"]
        convo_id = conversation_id or input_serializer.validated_data.get(
            "conversation_id"
        )
        service = ChatService()
        try:
            conversation, ai_message = await service.send_message(
                user=request.user,
                conversation_id=convo_id,
                message_text=message_text,
            )
        except Conversation.DoesNotExist:
            return Response(
                {"error": "Conversation not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        ai_message = await ChatMessage.objects.prefetch_related(
            "products__images",
        ).aget(pk=ai_message.pk)
        return Response(
            {
                "conversation": ConversationSerializer(conversation).data,
                "message": ChatMessageSerializer(ai_message).data,
            },
            status=status.HTTP_201_CREATED,
        )
