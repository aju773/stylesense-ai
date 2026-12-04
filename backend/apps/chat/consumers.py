import asyncio
import logging
import time

from channels.generic.websocket import AsyncJsonWebsocketConsumer

from apps.chat.services.chat_service import ChatService

logger = logging.getLogger(__name__)

RATE_LIMIT_MAX = 5
RATE_LIMIT_WINDOW_SECONDS = 60


class ChatConsumer(AsyncJsonWebsocketConsumer):
    """WebSocket consumer for chat — streams AI responses token-by-token."""

    async def connect(self):
        user = self.scope.get("user")
        if user is None or user.is_anonymous:
            await self.close()
            return
        self.chat_service = ChatService()
        self.is_streaming = False
        self.message_times: list[float] = []
        self.send_lock = asyncio.Lock()
        self.stream_task = None
        self.stop_requested = False
        await self.accept()

    async def receive_json(self, content):
        if content.get("action") == "stop":
            # Cooperative: the stream loop checks this between tokens and saves the partial reply.
            self.stop_requested = self.is_streaming
            return

        if self.is_streaming:
            await self._send_json_safe({"event": "error", "message": "A response is already streaming."})
            return

        now = time.monotonic()
        self.message_times = [t for t in self.message_times if now - t < RATE_LIMIT_WINDOW_SECONDS]
        if len(self.message_times) >= RATE_LIMIT_MAX:
            await self._send_json_safe({"event": "error", "message": "Rate limit exceeded. Try again shortly."})
            return

        message_text = content.get("message", "").strip()
        if not message_text:
            await self._send_json_safe({"event": "error", "message": "message is required."})
            return

        self.message_times.append(now)
        conversation_id = content.get("conversation_id")

        self.is_streaming = True
        self.stop_requested = False
        self.stream_task = asyncio.create_task(self._stream_response(conversation_id, message_text))

    async def _stream_response(self, conversation_id, message_text):
        try:
            async for event in self.chat_service.send_message_stream(
                user=self.scope["user"],
                conversation_id=conversation_id,
                message_text=message_text,
                should_stop=lambda: self.stop_requested,
            ):
                await self._send_json_safe(event)
        except Exception:
            logger.exception("Chat stream failed")
            await self._send_json_safe(
                {"event": "error", "message": "Something went wrong generating a response. Please try again."}
            )
        finally:
            self.is_streaming = False

    async def _send_json_safe(self, content):
        async with self.send_lock:
            await self.send_json(content)

    async def disconnect(self, close_code):
        if self.stream_task is not None:
            self.stream_task.cancel()
