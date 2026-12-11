"""In-process WebSocket connection hub for real-time RoadPulse dashboard and Digital Twin events."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from typing import Any, Dict, Set


class RealtimeEventHub:
    """Manages active WebSocket clients and broadcasts structured JSON domain events."""

    def __init__(self) -> None:
        self._connections: Set[Any] = set()
        self._lock = asyncio.Lock()

    async def connect(self, websocket: Any) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections.add(websocket)

    async def disconnect(self, websocket: Any) -> None:
        async with self._lock:
            self._connections.discard(websocket)

    @property
    def active_count(self) -> int:
        return len(self._connections)

    async def broadcast(self, event_type: str, payload: Dict[str, Any]) -> int:
        message = json.dumps(
            {
                "type": event_type,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "payload": payload,
            }
        )
        async with self._lock:
            targets = list(self._connections)

        delivered = 0
        dead: list[Any] = []
        for ws in targets:
            try:
                await ws.send_text(message)
                delivered += 1
            except Exception:
                dead.append(ws)

        if dead:
            async with self._lock:
                for ws in dead:
                    self._connections.discard(ws)
        return delivered


realtime_hub = RealtimeEventHub()
