import asyncio
import json
from typing import Optional, Any, Dict
from app.config import settings

try:
    import redis as sync_redis
    import redis.asyncio as aioredis
except ImportError:
    sync_redis = None
    aioredis = None


class RedisCoordinator:
    """
    Coordinates distributed rate limiting, presence-window caching,
    and multi-instance WebSocket pub/sub when REDIS_URL is configured.
    """

    CHANNEL_PREFIX = "smartattend:ws:session:"

    def __init__(self):
        self.sync_client = None
        self.async_client = None
        self._sub_task: Optional[asyncio.Task] = None

    def connect_sync(self):
        if not settings.REDIS_URL or sync_redis is None:
            return None
        if self.sync_client is not None:
            return self.sync_client
        try:
            client = sync_redis.Redis.from_url(
                settings.REDIS_URL,
                decode_responses=True,
                socket_connect_timeout=2,
                socket_timeout=2,
                retry_on_timeout=True,
                health_check_interval=30,
            )
            client.ping()
            self.sync_client = client
            return client
        except Exception:
            self.sync_client = None
            return None

    def ping_sync(self) -> Optional[bool]:
        """Returns None if REDIS_URL is unconfigured, True if Redis responds to PING, False otherwise."""
        if not settings.REDIS_URL or sync_redis is None:
            return None
        client = self.sync_client or self.connect_sync()
        if client is None:
            return False
        try:
            return bool(client.ping())
        except Exception:
            self.sync_client = None
            reconnected = self.connect_sync()
            if reconnected is None:
                return False
            try:
                return bool(reconnected.ping())
            except Exception:
                self.sync_client = None
                return False

    async def start_pubsub_listener(self, ws_manager):
        if not settings.REDIS_URL or aioredis is None:
            return
        try:
            self.async_client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
            await self.async_client.ping()
            pubsub = self.async_client.pubsub()
            await pubsub.psubscribe(f"{self.CHANNEL_PREFIX}*")

            async def _listen():
                try:
                    async for msg in pubsub.listen():
                        if msg.get("type") != "pmessage":
                            continue
                        raw = msg.get("data")
                        if not raw:
                            continue
                        try:
                            envelope = json.loads(raw)
                            session_id = int(envelope["session_id"])
                            institution_id = envelope.get("institution_id")
                            payload = envelope["payload"]
                            await ws_manager._deliver_local(session_id, payload, institution_id=institution_id)
                        except Exception:
                            continue
                except asyncio.CancelledError:
                    await pubsub.punsubscribe(f"{self.CHANNEL_PREFIX}*")
                    await pubsub.close()

            self._sub_task = asyncio.create_task(_listen())
        except Exception:
            self.async_client = None

    async def stop_pubsub_listener(self):
        if self._sub_task is not None:
            self._sub_task.cancel()
            try:
                await self._sub_task
            except Exception:
                pass
            self._sub_task = None
        if self.async_client is not None:
            try:
                await self.async_client.close()
            except Exception:
                pass
            self.async_client = None

    async def publish_ws_event(
        self,
        session_id: int,
        payload: Dict[str, Any],
        institution_id: Optional[int] = None,
    ) -> bool:
        if self.async_client is None:
            return False
        try:
            envelope = json.dumps({
                "session_id": session_id,
                "institution_id": institution_id,
                "payload": payload,
            })
            await self.async_client.publish(f"{self.CHANNEL_PREFIX}{session_id}", envelope)
            return True
        except Exception:
            return False


redis_coordinator = RedisCoordinator()
