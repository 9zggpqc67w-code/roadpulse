"""Async PostgreSQL + PostGIS database pool and transaction helpers."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import AsyncGenerator, Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from .config import get_settings

logger = logging.getLogger("roadpulse.database")

_engine: Optional[AsyncEngine] = None
_session_factory: Optional[async_sessionmaker[AsyncSession]] = None


def normalize_async_database_url(raw_url: str) -> str:
    """Ensure SQLAlchemy uses asyncpg driver cleanly for postgres:// or postgresql:// URLs."""
    url = raw_url.strip()
    if not url:
        return ""
    if url.startswith("postgres://"):
        return "postgresql+asyncpg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+asyncpg" not in url:
        return "postgresql+asyncpg://" + url[len("postgresql://") :]
    return url


def get_engine() -> Optional[AsyncEngine]:
    global _engine, _session_factory
    if _engine is not None:
        return _engine

    settings = get_settings()
    async_url = normalize_async_database_url(settings.database_url)
    if not async_url:
        return None

    _engine = create_async_engine(
        async_url,
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=10,
        pool_recycle=300,
    )
    _session_factory = async_sessionmaker(
        bind=_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    return _engine


async def get_db_session() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding a transactional AsyncSession."""
    engine = get_engine()
    if engine is None or _session_factory is None:
        from fastapi import HTTPException

        raise HTTPException(
            status_code=503,
            detail={
                "code": "DATABASE_NOT_CONFIGURED",
                "message": "PostgreSQL DATABASE_URL is not configured on this backend instance.",
            },
        )

    async with _session_factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def check_database_health() -> dict:
    """Run lightweight SELECT 1 + PostGIS version check."""
    engine = get_engine()
    if engine is None:
        return {"connected": False, "status": "DATABASE_NOT_CONFIGURED"}
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
            res = await conn.execute(text("SELECT PostGIS_Version()"))
            postgis_ver = res.scalar()
        return {"connected": True, "status": "ok", "postgis": str(postgis_ver)}
    except Exception as exc:
        logger.warning("Database health check failed: %s", exc)
        return {"connected": False, "status": "unreachable"}


async def close_database() -> None:
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
        _engine = None
        _session_factory = None
