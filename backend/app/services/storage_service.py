"""Supabase Storage adapter with strict MIME validation, byte limits, and UUID object keys."""

from __future__ import annotations

import uuid
from typing import Dict, Optional, Set, Tuple

from ..config import get_settings

ALLOWED_IMAGE_MIME: Dict[str, str] = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}

ALLOWED_VIDEO_MIME: Dict[str, str] = {
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/quicktime": ".mov",
}

ALLOWED_DATASET_MIME: Dict[str, str] = {
    "text/csv": ".csv",
    "application/csv": ".csv",
    "application/json": ".json",
    "text/plain": ".csv",
}

VALID_BUCKETS: Set[str] = {
    "evidence-media",
    "ai-annotations",
    "maintenance-photos",
    "survey-uploads",
}


class StorageValidationError(ValueError):
    """Raised when an uploaded file fails MIME, bucket, or size checks."""


def validate_upload_file(
    content: bytes,
    content_type: str,
    category: str = "image",
    max_bytes: Optional[int] = None,
) -> Tuple[str, str]:
    """Validate uploaded byte payload and return (normalized_mime, safe_extension)."""
    settings = get_settings()
    mime = (content_type or "").split(";")[0].strip().lower()

    if category == "image":
        allowed = ALLOWED_IMAGE_MIME
        limit = max_bytes or settings.max_image_bytes
    elif category == "video":
        allowed = ALLOWED_VIDEO_MIME
        limit = max_bytes or settings.max_video_bytes
    elif category == "dataset":
        allowed = ALLOWED_DATASET_MIME
        limit = max_bytes or settings.max_dataset_bytes
    else:
        raise StorageValidationError(f"Unsupported upload category '{category}'.")

    if mime not in allowed:
        raise StorageValidationError(
            f"Unsupported MIME type '{mime or 'unknown'}' for {category} upload."
        )
    if not content:
        raise StorageValidationError("Uploaded file is empty.")
    if len(content) > limit:
        raise StorageValidationError(
            f"File size ({len(content)} bytes) exceeds maximum limit of {limit} bytes."
        )
    return mime, allowed[mime]


def build_safe_object_key(prefix: str, extension: str) -> str:
    """Generate a non-guessable UUID storage key preventing path traversal."""
    clean_prefix = "".join(ch for ch in prefix.lower() if ch.isalnum() or ch in ("-", "_")) or "asset"
    clean_ext = extension if extension.startswith(".") else f".{extension}"
    return f"{clean_prefix}/{uuid.uuid4().hex}{clean_ext}"


async def upload_to_supabase_storage(
    bucket: str,
    content: bytes,
    content_type: str,
    prefix: str = "evidence",
    category: str = "image",
) -> Dict[str, Optional[str]]:
    """Upload validated bytes to a private Supabase Storage bucket and return storage path + signed URL."""
    if bucket not in VALID_BUCKETS:
        raise StorageValidationError(f"Invalid storage bucket '{bucket}'.")

    mime, ext = validate_upload_file(content, content_type, category=category)
    object_path = build_safe_object_key(prefix, ext)
    settings = get_settings()

    if not settings.supabase_url or not settings.supabase_service_role_key:
        return {
            "bucket": bucket,
            "object_path": object_path,
            "signed_url": None,
            "mime_type": mime,
            "status": "STORAGE_NOT_CONFIGURED",
        }

    import httpx

    headers = {
        "Authorization": f"Bearer {settings.supabase_service_role_key}",
        "apikey": settings.supabase_service_role_key,
        "Content-Type": mime,
        "x-upsert": "false",
    }
    upload_url = f"{settings.supabase_url}/storage/v1/object/{bucket}/{object_path}"

    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(upload_url, headers=headers, content=content)
        if resp.status_code >= 400:
            raise RuntimeError(f"Supabase Storage upload failed ({resp.status_code}): {resp.text[:200]}")

        signed_url = await create_signed_url(bucket, object_path, expires_in=3600, client=client)

    return {
        "bucket": bucket,
        "object_path": object_path,
        "signed_url": signed_url,
        "mime_type": mime,
        "status": "uploaded",
    }


async def create_signed_url(
    bucket: str,
    object_path: str,
    expires_in: int = 3600,
    client: Optional[object] = None,
) -> Optional[str]:
    """Request a short-lived signed download URL from private Supabase Storage."""
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_service_role_key:
        return None
    if bucket not in VALID_BUCKETS or ".." in object_path:
        return None

    import httpx

    headers = {
        "Authorization": f"Bearer {settings.supabase_service_role_key}",
        "apikey": settings.supabase_service_role_key,
        "Content-Type": "application/json",
    }
    sign_url = f"{settings.supabase_url}/storage/v1/object/sign/{bucket}/{object_path}"

    if client is not None:
        resp = await client.post(sign_url, headers=headers, json={"expiresIn": expires_in})
    else:
        async with httpx.AsyncClient(timeout=15.0) as own_client:
            resp = await own_client.post(sign_url, headers=headers, json={"expiresIn": expires_in})

    if resp.status_code >= 400:
        return None
    data = resp.json()
    signed_path = data.get("signedURL") or data.get("signedUrl")
    if not signed_path:
        return None
    if signed_path.startswith("http"):
        return signed_path
    return f"{settings.supabase_url}/storage/v1{signed_path}"
