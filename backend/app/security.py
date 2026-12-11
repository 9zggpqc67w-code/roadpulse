"""Authentication, RBAC, per-device API key hashing, rate limiting, and audit logging."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Callable, Deque, Dict, Iterable, Optional, Tuple

VALID_ROLES = ("administrator", "field-operator", "maintenance-engineer", "viewer")


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str
    email: str
    full_name: str
    role: str
    organization_id: Optional[str] = None
    department: str = ""
    avatar_initials: str = "RP"
    email_verified: bool = False


def generate_device_api_key(prefix: str = "rp_dev") -> Tuple[str, str]:
    """Generate a high-entropy device API key and its non-sensitive display prefix."""
    token = secrets.token_urlsafe(32)
    full_key = f"{prefix}_{token}"
    display_prefix = full_key[:14]
    return full_key, display_prefix


def hash_device_api_key(raw_key: str, pepper: str = "") -> str:
    """Compute keyed SHA-256 hash for storing device API credentials safely in PostgreSQL."""
    if pepper:
        return hmac.new(pepper.encode("utf-8"), raw_key.encode("utf-8"), hashlib.sha256).hexdigest()
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def verify_device_api_key(raw_key: str, stored_hash: str, pepper: str = "") -> bool:
    """Constant-time verification of a hardware device API key against its stored hash."""
    if not raw_key or not stored_hash:
        return False
    candidate = hash_device_api_key(raw_key, pepper)
    return hmac.compare_digest(candidate, stored_hash)


def check_role_allowed(user_role: str, allowed_roles: Iterable[str]) -> bool:
    """Server-side RBAC check verifying user_role is strictly within allowed_roles."""
    if user_role not in VALID_ROLES:
        return False
    return user_role in set(allowed_roles)


class SlidingWindowRateLimiter:
    """Lightweight in-memory sliding-window rate limiter keyed by IP or device credential."""

    def __init__(self, max_requests: int = 120, window_seconds: int = 60) -> None:
        self.max_requests = max(1, max_requests)
        self.window_seconds = max(1, window_seconds)
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)

    def allow(self, key: str, now: Optional[float] = None) -> Tuple[bool, int]:
        ts = time.monotonic() if now is None else now
        bucket = self._buckets[key]
        cutoff = ts - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            retry_after = max(1, int(bucket[0] + self.window_seconds - ts) + 1)
            return False, retry_after
        bucket.append(ts)
        return True, 0


# FastAPI dependencies (imported lazily so pure-Python unit tests run without FastAPI installed)
def build_fastapi_security_dependencies():
    import jwt
    from fastapi import Depends, Header, HTTPException, Request
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import AsyncSession

    from .config import get_settings
    from .database import get_db_session

    settings = get_settings()
    api_limiter = SlidingWindowRateLimiter(settings.rate_limit_requests_per_min, 60)
    telemetry_limiter = SlidingWindowRateLimiter(settings.telemetry_rate_limit_per_min, 60)

    def enforce_rate_limit(request: Request) -> None:
        client_ip = request.client.host if request.client else "unknown"
        ok, retry_after = api_limiter.allow(f"ip:{client_ip}")
        if not ok:
            raise HTTPException(
                status_code=429,
                detail="Rate limit exceeded. Retry later.",
                headers={"Retry-After": str(retry_after)},
            )

    async def get_current_user(
        authorization: Optional[str] = Header(default=None),
        db: AsyncSession = Depends(get_db_session),
    ) -> AuthenticatedUser:
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="Missing Bearer authentication token.")

        token = authorization[len("Bearer ") :].strip()
        if not settings.supabase_jwt_secret:
            raise HTTPException(
                status_code=503,
                detail="SUPABASE_JWT_SECRET is not configured on the backend server.",
            )

        try:
            payload = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
                options={"verify_aud": False},
            )
        except Exception:
            raise HTTPException(status_code=401, detail="Invalid or expired authentication token.")

        user_id = str(payload.get("sub", ""))
        email = str(payload.get("email", "")).lower()
        if not user_id:
            raise HTTPException(status_code=401, detail="Malformed authentication token.")

        # Always load role from PostgreSQL public.users (never trust client-supplied role claims)
        row = (
            await db.execute(
                text(
                    """
                    SELECT id, email, full_name, role::text AS role,
                           organization_id, department, avatar_initials,
                           email_verified, is_active
                    FROM public.users
                    WHERE id = :uid
                    """
                ),
                {"uid": user_id},
            )
        ).mappings().first()

        if not row:
            # First-time sync fallback (defaults strictly to viewer role)
            initials = (email[:2] or "RP").upper()
            full_name = str(payload.get("user_metadata", {}).get("full_name") or email.split("@")[0])
            await db.execute(
                text(
                    """
                    INSERT INTO public.users (id, email, full_name, role, avatar_initials, email_verified)
                    VALUES (:uid, :email, :full_name, 'viewer', :initials, :verified)
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {
                    "uid": user_id,
                    "email": email,
                    "full_name": full_name,
                    "initials": initials,
                    "verified": bool(payload.get("email_confirmed_at")),
                },
            )
            return AuthenticatedUser(
                id=user_id,
                email=email,
                full_name=full_name,
                role="viewer",
                avatar_initials=initials,
                email_verified=bool(payload.get("email_confirmed_at")),
            )

        if not row["is_active"]:
            raise HTTPException(status_code=403, detail="Account is deactivated.")

        return AuthenticatedUser(
            id=str(row["id"]),
            email=row["email"],
            full_name=row["full_name"],
            role=row["role"],
            organization_id=str(row["organization_id"]) if row["organization_id"] else None,
            department=row["department"] or "",
            avatar_initials=row["avatar_initials"] or "RP",
            email_verified=bool(row["email_verified"]),
        )

    def require_roles(*allowed_roles: str) -> Callable:
        async def _checker(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
            if not check_role_allowed(user.role, allowed_roles):
                raise HTTPException(
                    status_code=403,
                    detail=f"Role '{user.role}' is not authorized for this operation.",
                )
            return user

        return _checker

    async def authenticate_device_key(
        x_device_api_key: Optional[str] = Header(default=None, alias="X-Device-API-Key"),
        db: AsyncSession = Depends(get_db_session),
    ) -> dict:
        if not x_device_api_key:
            raise HTTPException(status_code=401, detail="Missing X-Device-API-Key header.")

        key_hash = hash_device_api_key(x_device_api_key.strip(), settings.device_key_pepper)
        ok, retry_after = telemetry_limiter.allow(f"devkey:{key_hash[:16]}")
        if not ok:
            raise HTTPException(
                status_code=429,
                detail="Device telemetry rate limit exceeded.",
                headers={"Retry-After": str(retry_after)},
            )

        row = (
            await db.execute(
                text(
                    """
                    SELECT k.id AS key_id, k.device_id, k.key_hash, d.name, d.is_simulated
                    FROM public.device_api_keys k
                    JOIN public.devices d ON d.id = k.device_id
                    WHERE k.key_hash = :key_hash AND k.is_active = TRUE AND k.revoked_at IS NULL
                    """
                ),
                {"key_hash": key_hash},
            )
        ).mappings().first()

        if not row or not verify_device_api_key(
            x_device_api_key.strip(), row["key_hash"], settings.device_key_pepper
        ):
            raise HTTPException(status_code=401, detail="Invalid or revoked device API key.")

        await db.execute(
            text("UPDATE public.device_api_keys SET last_used_at = NOW() WHERE id = :kid"),
            {"kid": row["key_id"]},
        )
        return dict(row)

    async def write_audit_log(
        db: AsyncSession,
        actor_id: Optional[str],
        actor_name: str,
        actor_role: str,
        category: str,
        action: str,
        entity_type: Optional[str] = None,
        entity_id: Optional[str] = None,
        detail: str = "",
        ip_address: Optional[str] = None,
    ) -> None:
        await db.execute(
            text(
                """
                INSERT INTO public.audit_logs
                  (actor_id, actor_name, actor_role, category, action, entity_type, entity_id, detail, ip_address)
                VALUES
                  (:actor_id, :actor_name, CAST(:actor_role AS user_role_enum), :category, :action, :entity_type, :entity_id, :detail, :ip_address)
                """
            ),
            {
                "actor_id": actor_id,
                "actor_name": actor_name,
                "actor_role": actor_role if actor_role in VALID_ROLES else "viewer",
                "category": category,
                "action": action,
                "entity_type": entity_type,
                "entity_id": entity_id,
                "detail": detail,
                "ip_address": ip_address,
            },
        )

    return {
        "enforce_rate_limit": enforce_rate_limit,
        "get_current_user": get_current_user,
        "require_roles": require_roles,
        "authenticate_device_key": authenticate_device_key,
        "write_audit_log": write_audit_log,
    }
