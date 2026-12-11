"""Application configuration loaded strictly from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import List


def _parse_origins(raw: str) -> List[str]:
    items = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    # Never allow wildcard origins on authenticated endpoints
    return [o for o in items if o != "*"] or ["http://localhost:3000"]


@dataclass(frozen=True)
class Settings:
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    api_host: str = field(default_factory=lambda: os.getenv("API_HOST", "0.0.0.0"))
    api_port: int = field(default_factory=lambda: int(os.getenv("PORT", os.getenv("API_PORT", "8000"))))

    # PostgreSQL + PostGIS (Supabase Pooler / Direct URI)
    database_url: str = field(default_factory=lambda: os.getenv("DATABASE_URL", ""))

    # Supabase Auth & Storage (service role key stays server-side ONLY)
    supabase_url: str = field(default_factory=lambda: os.getenv("SUPABASE_URL", "").rstrip("/"))
    supabase_anon_key: str = field(default_factory=lambda: os.getenv("SUPABASE_ANON_KEY", ""))
    supabase_service_role_key: str = field(default_factory=lambda: os.getenv("SUPABASE_SERVICE_ROLE_KEY", ""))
    supabase_jwt_secret: str = field(default_factory=lambda: os.getenv("SUPABASE_JWT_SECRET", ""))

    # Security: per-device API key server pepper & CORS allowlist
    device_key_pepper: str = field(default_factory=lambda: os.getenv("DEVICE_KEY_PEPPER", ""))
    allowed_origins: List[str] = field(
        default_factory=lambda: _parse_origins(
            os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:5173")
        )
    )

    # YOLOv8 model weights configuration (optional until custom weights are trained)
    yolo_weights_path: str = field(default_factory=lambda: os.getenv("YOLO_WEIGHTS_PATH", "").strip())
    yolo_metrics_path: str = field(default_factory=lambda: os.getenv("YOLO_METRICS_PATH", "").strip())
    yolo_default_conf: float = field(default_factory=lambda: float(os.getenv("YOLO_DEFAULT_CONF", "0.50")))
    yolo_default_iou: float = field(default_factory=lambda: float(os.getenv("YOLO_DEFAULT_IOU", "0.45")))
    yolo_default_imgsz: int = field(default_factory=lambda: int(os.getenv("YOLO_DEFAULT_IMGSZ", "640")))

    # Upload limits & rate limits
    max_image_bytes: int = field(default_factory=lambda: int(os.getenv("MAX_IMAGE_BYTES", str(15 * 1024 * 1024))))
    max_video_bytes: int = field(default_factory=lambda: int(os.getenv("MAX_VIDEO_BYTES", str(150 * 1024 * 1024))))
    max_dataset_bytes: int = field(default_factory=lambda: int(os.getenv("MAX_DATASET_BYTES", str(25 * 1024 * 1024))))
    rate_limit_requests_per_min: int = field(
        default_factory=lambda: int(os.getenv("RATE_LIMIT_RPM", "120"))
    )
    telemetry_rate_limit_per_min: int = field(
        default_factory=lambda: int(os.getenv("TELEMETRY_RATE_LIMIT_RPM", "240"))
    )

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "production"


def get_settings() -> Settings:
    return Settings()
