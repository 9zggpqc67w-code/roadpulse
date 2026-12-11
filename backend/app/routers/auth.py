"""Authentication, user profile, admin RBAC role management, and audit log endpoints."""

from __future__ import annotations

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..database import get_db_session
from ..schemas import (
    AdminRoleUpdateIn,
    AuthLoginIn,
    AuthRegisterIn,
    PasswordResetIn,
    ProfileUpdateIn,
    UserProfileOut,
)
from ..security import AuthenticatedUser, build_fastapi_security_dependencies

router = APIRouter(tags=["auth"])
sec = build_fastapi_security_dependencies()
get_current_user = sec["get_current_user"]
require_roles = sec["require_roles"]
write_audit_log = sec["write_audit_log"]
enforce_rate_limit = sec["enforce_rate_limit"]


def _format_user(row: dict) -> UserProfileOut:
    return UserProfileOut(
        id=str(row["id"]),
        email=row["email"],
        name=row["full_name"],
        role=row["role"],
        organization=row.get("organization_name") or "RNSIT Smart Infrastructure Lab",
        department=row.get("department") or "",
        avatarInitials=row.get("avatar_initials") or "RP",
        emailVerified=bool(row.get("email_verified")),
        lastLoginAt=row["last_login_at"].isoformat() if row.get("last_login_at") else None,
    )


@router.post("/api/auth/login", dependencies=[Depends(enforce_rate_limit)])
async def login(payload: AuthLoginIn, db: AsyncSession = Depends(get_db_session)):
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "AUTH_NOT_CONFIGURED",
                "message": "Supabase Auth credentials are not configured on this server.",
            },
        )

    import httpx

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{settings.supabase_url}/auth/v1/token?grant_type=password",
            headers={
                "apikey": settings.supabase_anon_key,
                "Content-Type": "application/json",
            },
            json={"email": payload.email.strip().lower(), "password": payload.password},
        )

    if resp.status_code >= 400:
        err = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
        raise HTTPException(
            status_code=401,
            detail=err.get("error_description") or err.get("msg") or "Invalid email or password.",
        )

    data = resp.json()
    supa_user = data.get("user") or {}
    user_id = str(supa_user.get("id", ""))
    if not user_id:
        raise HTTPException(status_code=401, detail="Authentication provider returned an invalid user.")

    await db.execute(
        text("UPDATE public.users SET last_login_at = NOW(), email_verified = :verified WHERE id = :uid"),
        {"uid": user_id, "verified": bool(supa_user.get("email_confirmed_at"))},
    )

    row = (
        await db.execute(
            text(
                """
                SELECT u.id, u.email, u.full_name, u.role::text AS role, u.department,
                       u.avatar_initials, u.email_verified, u.last_login_at,
                       o.name AS organization_name
                FROM public.users u
                LEFT JOIN public.organizations o ON o.id = u.organization_id
                WHERE u.id = :uid
                """
            ),
            {"uid": user_id},
        )
    ).mappings().first()

    if not row:
        initials = (payload.email[:2] or "RP").upper()
        full_name = str((supa_user.get("user_metadata") or {}).get("full_name") or payload.email.split("@")[0])
        await db.execute(
            text(
                """
                INSERT INTO public.users (id, email, full_name, role, avatar_initials, email_verified, last_login_at)
                VALUES (:uid, :email, :full_name, 'viewer', :initials, :verified, NOW())
                ON CONFLICT (id) DO NOTHING
                """
            ),
            {
                "uid": user_id,
                "email": payload.email.strip().lower(),
                "full_name": full_name,
                "initials": initials,
                "verified": bool(supa_user.get("email_confirmed_at")),
            },
        )
        profile = UserProfileOut(
            id=user_id,
            email=payload.email.strip().lower(),
            name=full_name,
            role="viewer",
            organization="RNSIT Smart Infrastructure Lab",
            department="",
            avatarInitials=initials,
            emailVerified=bool(supa_user.get("email_confirmed_at")),
        )
    else:
        profile = _format_user(dict(row))

    return {
        "accessToken": data.get("access_token"),
        "refreshToken": data.get("refresh_token"),
        "expiresIn": data.get("expires_in", 3600),
        "user": profile.model_dump(),
    }


@router.post("/api/auth/register", dependencies=[Depends(enforce_rate_limit)])
async def register(payload: AuthRegisterIn):
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "AUTH_NOT_CONFIGURED",
                "message": "Supabase Auth credentials are not configured on this server.",
            },
        )

    import httpx

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{settings.supabase_url}/auth/v1/signup",
            headers={
                "apikey": settings.supabase_anon_key,
                "Content-Type": "application/json",
            },
            json={
                "email": payload.email.strip().lower(),
                "password": payload.password,
                "data": {
                    "full_name": payload.name.strip(),
                    "organization": (payload.organization or "").strip(),
                },
            },
        )

    if resp.status_code >= 400:
        err = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
        raise HTTPException(
            status_code=400,
            detail=err.get("msg") or err.get("error_description") or "Registration failed.",
        )

    # New registrations default strictly to 'viewer' role via DB trigger; admin upgrades roles.
    return {
        "ok": True,
        "requiresEmailVerification": True,
        "assignedRole": "viewer",
        "message": (
            "Account created with Viewer access. Verify your email address using the link sent by Supabase, "
            "then sign in. An Administrator can promote your role afterward."
        ),
    }


@router.post("/api/auth/reset-password", dependencies=[Depends(enforce_rate_limit)])
async def reset_password(payload: PasswordResetIn):
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise HTTPException(status_code=503, detail="Supabase Auth is not configured.")

    import httpx

    async with httpx.AsyncClient(timeout=15.0) as client:
        await client.post(
            f"{settings.supabase_url}/auth/v1/recover",
            headers={
                "apikey": settings.supabase_anon_key,
                "Content-Type": "application/json",
            },
            json={"email": payload.email.strip().lower()},
        )

    # Always return generic message to prevent email enumeration
    return {
        "ok": True,
        "message": "If an account exists for that email, password recovery instructions have been sent.",
    }


@router.get("/api/auth/me", response_model=UserProfileOut)
async def get_me(
    user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    row = (
        await db.execute(
            text(
                """
                SELECT u.id, u.email, u.full_name, u.role::text AS role, u.department,
                       u.avatar_initials, u.email_verified, u.last_login_at,
                       o.name AS organization_name
                FROM public.users u
                LEFT JOIN public.organizations o ON o.id = u.organization_id
                WHERE u.id = :uid
                """
            ),
            {"uid": user.id},
        )
    ).mappings().first()

    if not row:
        raise HTTPException(status_code=404, detail="User profile not found.")
    return _format_user(dict(row))


@router.patch("/api/auth/me", response_model=UserProfileOut)
async def update_me(
    payload: ProfileUpdateIn,
    user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    new_name = payload.name.strip() if payload.name else user.full_name
    new_dept = payload.department.strip() if payload.department is not None else user.department
    parts = [p for p in new_name.split() if p]
    initials = ((parts[0][0] + (parts[1][0] if len(parts) > 1 else parts[0][1:2])) or "RP").upper()

    await db.execute(
        text(
            """
            UPDATE public.users
            SET full_name = :name, department = :dept, avatar_initials = :initials
            WHERE id = :uid
            """
        ),
        {"uid": user.id, "name": new_name, "dept": new_dept, "initials": initials},
    )
    return await get_me(user=user, db=db)


@router.get("/api/admin/users")
async def list_users_admin(
    _admin: AuthenticatedUser = Depends(require_roles("administrator")),
    db: AsyncSession = Depends(get_db_session),
):
    rows = (
        await db.execute(
            text(
                """
                SELECT u.id, u.email, u.full_name, u.role::text AS role, u.department,
                       u.avatar_initials, u.email_verified, u.last_login_at,
                       o.name AS organization_name
                FROM public.users u
                LEFT JOIN public.organizations o ON o.id = u.organization_id
                ORDER BY u.created_at DESC
                """
            )
        )
    ).mappings().all()
    return {"users": [_format_user(dict(r)).model_dump() for r in rows]}


@router.patch("/api/admin/users/{user_id}/role")
async def update_user_role_admin(
    user_id: str,
    payload: AdminRoleUpdateIn,
    request: Request,
    admin: AuthenticatedUser = Depends(require_roles("administrator")),
    db: AsyncSession = Depends(get_db_session),
):
    target = (
        await db.execute(
            text("SELECT id, email, full_name, role::text AS role FROM public.users WHERE id = :uid"),
            {"uid": user_id},
        )
    ).mappings().first()
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    await db.execute(
        text("UPDATE public.users SET role = CAST(:role AS user_role_enum) WHERE id = :uid"),
        {"role": payload.role, "uid": user_id},
    )

    await write_audit_log(
        db=db,
        actor_id=admin.id,
        actor_name=admin.full_name,
        actor_role=admin.role,
        category="auth",
        action="USER_ROLE_UPDATED",
        entity_type="user",
        entity_id=user_id,
        detail=f"Changed {target['email']} role from {target['role']} to {payload.role}",
        ip_address=request.client.host if request.client else None,
    )
    return {"ok": True, "userId": user_id, "role": payload.role}


@router.get("/api/audit-logs")
async def list_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    category: Optional[str] = Query(default=None),
    _admin: AuthenticatedUser = Depends(require_roles("administrator")),
    db: AsyncSession = Depends(get_db_session),
):
    if category:
        rows = (
            await db.execute(
                text(
                    """
                    SELECT id, actor_name, actor_role::text AS actor_role, category, action,
                           entity_type, entity_id, detail, created_at
                    FROM public.audit_logs
                    WHERE category = :cat
                    ORDER BY created_at DESC
                    LIMIT :lim
                    """
                ),
                {"cat": category, "lim": limit},
            )
        ).mappings().all()
    else:
        rows = (
            await db.execute(
                text(
                    """
                    SELECT id, actor_name, actor_role::text AS actor_role, category, action,
                           entity_type, entity_id, detail, created_at
                    FROM public.audit_logs
                    ORDER BY created_at DESC
                    LIMIT :lim
                    """
                ),
                {"lim": limit},
            )
        ).mappings().all()

    return {
        "logs": [
            {
                "id": str(r["id"]),
                "timestamp": r["created_at"].isoformat(),
                "actor": r["actor_name"],
                "role": r["actor_role"],
                "category": r["category"],
                "action": r["action"],
                "detail": r["detail"] or "",
            }
            for r in rows
        ]
    }
