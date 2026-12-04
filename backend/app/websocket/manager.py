from typing import Dict, List, Optional
from fastapi import WebSocket
import json

from app.services.redis_service import redis_coordinator


class ConnectionManager:
    def __init__(self):
        # Maps session_id -> List[(WebSocket, Optional[int])]
        self.active_connections: Dict[int, List[tuple[WebSocket, Optional[int]]]] = {}

    async def connect(self, websocket: WebSocket, session_id: int, institution_id: Optional[int] = None):
        await websocket.accept()
        if session_id not in self.active_connections:
            self.active_connections[session_id] = []
        self.active_connections[session_id].append((websocket, institution_id))

    def disconnect(self, websocket: WebSocket, session_id: int):
        if session_id in self.active_connections:
            self.active_connections[session_id] = [
                (ws, iid) for (ws, iid) in self.active_connections[session_id] if ws != websocket
            ]
            if not self.active_connections[session_id]:
                del self.active_connections[session_id]

    async def _deliver_local(
        self,
        session_id: int,
        data: dict,
        institution_id: Optional[int] = None,
    ):
        if session_id in self.active_connections:
            message = json.dumps(data)
            to_remove = []
            for connection, conn_inst_id in list(self.active_connections[session_id]):
                if institution_id is not None and conn_inst_id is not None and conn_inst_id != institution_id:
                    continue
                try:
                    await connection.send_text(message)
                except Exception:
                    to_remove.append(connection)
            for conn in to_remove:
                self.disconnect(conn, session_id)

    async def broadcast_attendance_update(
        self,
        session_id: int,
        data: dict,
        institution_id: Optional[int] = None,
    ):
        published = await redis_coordinator.publish_ws_event(
            session_id=session_id,
            payload=data,
            institution_id=institution_id,
        )
        if not published:
            await self._deliver_local(session_id, data, institution_id=institution_id)


ws_manager = ConnectionManager()
