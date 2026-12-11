"""RoadPulse FastAPI application entrypoint."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .database import check_database_health, close_database
from .routers import analytics_reports, auth, devices, infrastructure, vision
from .services.realtime_hub import realtime_hub
from .services.yolo_engine import yolo_service

logging.basicConfig(
    level=logging.INFO,
    format='{"time":"%(asctime)s","level":"%(levelname)s","logger":"%(name)s","message":"%(message)s"}',
)
logger = logging.getLogger("roadpulse.api")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    logger.info(
        "Starting RoadPulse API (env=%s, origins=%s, weights_configured=%s)",
        settings.app_env,
        settings.allowed_origins,
        bool(settings.yolo_weights_path),
    )
    yield
    await close_database()
    logger.info("RoadPulse API shutdown complete.")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="RoadPulse Infrastructure & YOLOv8 Vision API",
        version="2.0.0",
        description=(
            "Hardware-independent road surface monitoring, PostGIS geospatial incident management, "
            "and custom YOLOv8 pothole detection backend."
        ),
        lifespan=lifespan,
    )

    # Strict origin allowlist — never wildcard '*' on authenticated endpoints
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Device-API-Key"],
    )

    app.include_router(auth.router)
    app.include_router(devices.router)
    app.include_router(infrastructure.router)
    app.include_router(vision.router)
    app.include_router(analytics_reports.router)

    @app.get("/health", tags=["system"])
    async def health():
        db_health = await check_database_health()
        ai_health = yolo_service.get_status()
        return {
            "service": "roadpulse-api",
            "version": "2.0.0",
            "environment": settings.app_env,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "database": db_health,
            "ai": ai_health,
            "realtimeClients": realtime_hub.active_count,
        }

    return app


app = create_app()
