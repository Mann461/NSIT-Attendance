import time
import threading
from collections import defaultdict, deque
from typing import Tuple, Optional


class SlidingWindowRateLimiter:
    """
    Thread-safe sliding window rate limiter with optional Redis backend support.
    Falls back to local in-memory deque tracking when Redis is not configured.
    """

    def __init__(self):
        self._lock = threading.Lock()
        self._history = defaultdict(deque)
        self._redis = None

    def attach_redis(self, redis_client):
        self._redis = redis_client

    def is_allowed(self, key: str, max_requests: int, window_seconds: float) -> Tuple[bool, float]:
        if self._redis is not None:
            try:
                now = time.time()
                rkey = f"rl:{key}"
                cutoff = now - window_seconds
                pipe = self._redis.pipeline()
                pipe.zremrangebyscore(rkey, 0, cutoff)
                pipe.zcard(rkey)
                pipe.zadd(rkey, {f"{now}:{time.monotonic_ns()}": now})
                pipe.expire(rkey, int(window_seconds) + 5)
                _, current_count, _, _ = pipe.execute()
                if current_count >= max_requests:
                    oldest = self._redis.zrange(rkey, 0, 0, withscores=True)
                    retry_after = 1.0
                    if oldest:
                        retry_after = max(0.1, round(window_seconds - (now - oldest[0][1]), 1))
                    return False, retry_after
                return True, 0.0
            except Exception:
                # Fail open to in-memory limiter if Redis temporarily unreachable
                pass

        now = time.monotonic()
        with self._lock:
            queue = self._history[key]
            cutoff = now - window_seconds

            while queue and queue[0] <= cutoff:
                queue.popleft()

            if len(queue) >= max_requests:
                oldest = queue[0]
                retry_after = max(0.1, round(window_seconds - (now - oldest), 1))
                return False, retry_after

            queue.append(now)
            return True, 0.0

    def reset(self, key: Optional[str] = None):
        with self._lock:
            if key:
                self._history.pop(key, None)
            else:
                self._history.clear()
        if self._redis is not None and key:
            try:
                self._redis.delete(f"rl:{key}")
            except Exception:
                pass


# Global rate limiter instances
attendance_rate_limiter = SlidingWindowRateLimiter()
auth_rate_limiter = SlidingWindowRateLimiter()
invite_rate_limiter = SlidingWindowRateLimiter()

# Attendance burst thresholds
USER_MAX_REQUESTS = 10
USER_WINDOW_SECONDS = 30.0
IP_MAX_REQUESTS = 180
IP_WINDOW_SECONDS = 60.0

# Login / Auth thresholds
LOGIN_ACCOUNT_MAX_REQUESTS = 10
LOGIN_ACCOUNT_WINDOW_SECONDS = 60.0
LOGIN_IP_MAX_REQUESTS = 120
LOGIN_IP_WINDOW_SECONDS = 60.0

# Invitation abuse protection
INVITE_MAX_REQUESTS = 30
INVITE_WINDOW_SECONDS = 60.0
