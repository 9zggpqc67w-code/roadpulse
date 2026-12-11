"""Hardware-independent device registration, hashed API key lifecycle, heartbeat, and telemetry ingestion."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..database import get_db_session
from ..schemas import DeviceHeartbeatIn, DeviceRegisterIn, TelemetryBatchIn, TelemetryReadingIn
from ..security import (
    AuthenticatedUser,
    build_fastapi_security_dependencies,
    generate_device_api_key,
    hash_device_api_key,
)
from ..services.realtime_hub import realtime_hub

router = APIRouter(tags=["devices"])
sec = build_fastapi_security_dependencies()
get_current_user = sec["get_current_user"]
require_roles = sec["require_roles"]
authenticate_device_key = sec["authenticate_device_key"]
write_audit_log = sec["write_audit_log"]


def _format_device(row: dict) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "uniqueIdentifier": row["unique_identifier"],
        "model": row["model"],
        "status": row["status"],
        "firmwareVersion": row["firmware_version"],
        "assignedRouteId": row["assigned_route_id"] or "",
        "samplingHz": int(row["sampling_hz"]),
        "sensors": row["sensors_json"] or {"camera": True, "gps": True, "accelerometer": True, "gyroscope": True},
        "batteryPct": row["battery_pct"],
        "vehicleSpeedKmh": float(row["vehicle_speed_kmh"]) if row["vehicle_speed_kmh"] is not None else 0,
        "storageUsedPct": row["storage_used_pct"] or 0,
        "temperatureC": float(row["temperature_c"]) if row["temperature_c"] is not None else None,
        "lastLocation": [row["last_longitude"], row["last_latitude"]]
        if row["last_longitude"] is not None and row["last_latitude"] is not None
        else [77.51838, 12.90179],
        "lastSync": row["last_heartbeat_at"].isoformat() if row["last_heartbeat_at"] else None,
        "isSimulated": bool(row["is_simulated"]),
    }


@router.get("/api/devices")
async def list_devices(
    include_simulated: bool = Query(default=False),
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    query = """
        SELECT id, name, unique_identifier, model, status::text AS status, firmware_version,
               assigned_route_id, sampling_hz, sensors_json, battery_pct, vehicle_speed_kmh,
               storage_used_pct, temperature_c, last_latitude, last_longitude, last_heartbeat_at,
               is_simulated
        FROM public.devices
        WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
        ORDER BY updated_at DESC
    """
    rows = (await db.execute(text(query), {"inc_sim": include_simulated})).mappings().all()
    return {"devices": [_format_device(dict(r)) for r in rows]}


@router.post("/api/devices/register")
async def register_device(
    payload: DeviceRegisterIn,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator")),
    db: AsyncSession = Depends(get_db_session),
):
    settings = get_settings()
    device_id = f"DEV-{uuid.uuid4().hex[:8].upper()}"

    existing = (
        await db.execute(
            text("SELECT id FROM public.devices WHERE unique_identifier = :uid"),
            {"uid": payload.uniqueIdentifier.strip()},
        )
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail="A device with this unique identifier is already registered.")

    await db.execute(
        text(
            """
            INSERT INTO public.devices
              (id, name, unique_identifier, model, status, firmware_version, assigned_route_id,
               sampling_hz, sensors_json, is_simulated, registered_by)
            VALUES
              (:id, :name, :uid, :model, 'offline', :fw, :route_id, :hz, CAST(:sensors AS jsonb), :sim, :reg_by)
            """
        ),
        {
            "id": device_id,
            "name": payload.name.strip(),
            "uid": payload.uniqueIdentifier.strip(),
            "model": payload.model.strip(),
            "fw": payload.firmwareVersion.strip(),
            "route_id": payload.assignedRouteId or None,
            "hz": payload.samplingHz,
            "sensors": json.dumps(payload.sensors),
            "sim": payload.isSimulated,
            "reg_by": user.id,
        },
    )

    raw_key, key_prefix = generate_device_api_key()
    key_hash = hash_device_api_key(raw_key, settings.device_key_pepper)

    await db.execute(
        text(
            """
            INSERT INTO public.device_api_keys (device_id, key_prefix, key_hash, label, created_by)
            VALUES (:dev_id, :prefix, :khash, 'Primary Ingestion Key', :by)
            """
        ),
        {"dev_id": device_id, "prefix": key_prefix, "khash": key_hash, "by": user.id},
    )

    await write_audit_log(
        db=db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        category="device",
        action="DEVICE_REGISTERED",
        entity_type="device",
        entity_id=device_id,
        detail=f"Registered hardware unit {payload.name} ({payload.uniqueIdentifier})",
        ip_address=request.client.host if request.client else None,
    )

    return {
        "deviceId": device_id,
        "status": "registered",
        "keyPrefix": key_prefix,
        "apiKey": raw_key,
        "warning": "Store this X-Device-API-Key securely now. Only its cryptographic hash is saved on the server.",
    }


@router.post("/api/devices/{device_id}/rotate-key")
async def rotate_device_key(
    device_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator")),
    db: AsyncSession = Depends(get_db_session),
):
    settings = get_settings()
    exists = (await db.execute(text("SELECT id FROM public.devices WHERE id = :id"), {"id": device_id})).first()
    if not exists:
        raise HTTPException(status_code=404, detail="Device not found.")

    await db.execute(
        text("UPDATE public.device_api_keys SET is_active = FALSE, revoked_at = NOW() WHERE device_id = :id AND is_active = TRUE"),
        {"id": device_id},
    )
    raw_key, key_prefix = generate_device_api_key()
    key_hash = hash_device_api_key(raw_key, settings.device_key_pepper)
    await db.execute(
        text(
            """
            INSERT INTO public.device_api_keys (device_id, key_prefix, key_hash, label, created_by)
            VALUES (:dev_id, :prefix, :khash, 'Rotated Ingestion Key', :by)
            """
        ),
        {"dev_id": device_id, "prefix": key_prefix, "khash": key_hash, "by": user.id},
    )
    await write_audit_log(
        db=db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        category="device",
        action="DEVICE_KEY_ROTATED",
        entity_type="device",
        entity_id=device_id,
        detail=f"Rotated device API key (new prefix {key_prefix})",
        ip_address=request.client.host if request.client else None,
    )
    return {"deviceId": device_id, "keyPrefix": key_prefix, "apiKey": raw_key}


@router.delete("/api/devices/{device_id}/keys/{key_id}")
async def revoke_device_key(
    device_id: str,
    key_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles("administrator")),
    db: AsyncSession = Depends(get_db_session),
):
    await db.execute(
        text(
            """
            UPDATE public.device_api_keys
            SET is_active = FALSE, revoked_at = NOW()
            WHERE id = :kid AND device_id = :dev_id
            """
        ),
        {"kid": key_id, "dev_id": device_id},
    )
    await write_audit_log(
        db=db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        category="device",
        action="DEVICE_KEY_REVOKED",
        entity_type="device_api_key",
        entity_id=key_id,
        detail=f"Revoked API key {key_id} for device {device_id}",
        ip_address=request.client.host if request.client else None,
    )
    return {"ok": True, "revokedKeyId": key_id}


@router.post("/api/devices/heartbeat")
async def device_heartbeat(
    payload: DeviceHeartbeatIn,
    device_auth: dict = Depends(authenticate_device_key),
    db: AsyncSession = Depends(get_db_session),
):
    if payload.deviceId != device_auth["device_id"]:
        raise HTTPException(status_code=403, detail="Device API key does not match payload deviceId.")

    await db.execute(
        text(
            """
            UPDATE public.devices
            SET status = 'online',
                battery_pct = COALESCE(:bat, battery_pct),
                firmware_version = COALESCE(:fw, firmware_version),
                storage_used_pct = COALESCE(:stor, storage_used_pct),
                temperature_c = COALESCE(:temp, temperature_c),
                last_latitude = COALESCE(:lat, last_latitude),
                last_longitude = COALESCE(:lng, last_longitude),
                last_location = CASE
                  WHEN :lat IS NOT NULL AND :lng IS NOT NULL
                  THEN ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                  ELSE last_location
                END,
                last_heartbeat_at = NOW()
            WHERE id = :dev_id
            """
        ),
        {
            "dev_id": device_auth["device_id"],
            "bat": payload.batteryPct,
            "fw": payload.firmwareVersion,
            "stor": payload.storageUsedPct,
            "temp": payload.temperatureC,
            "lat": payload.latitude,
            "lng": payload.longitude,
        },
    )
    return {"ok": True, "deviceId": device_auth["device_id"], "serverTime": datetime.now(timezone.utc).isoformat()}


async def _resolve_telemetry_actor(
    authorization: Optional[str] = Header(default=None),
    x_device_api_key: Optional[str] = Header(default=None, alias="X-Device-API-Key"),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    """Allow either a hardware X-Device-API-Key OR an authenticated operator/admin Bearer JWT (smartphone test mode)."""
    if x_device_api_key:
        dev = await authenticate_device_key(x_device_api_key=x_device_api_key, db=db)
        return {"mode": "device", "device_id": dev["device_id"], "is_simulated": bool(dev["is_simulated"])}
    if authorization:
        user = await get_current_user(authorization=authorization, db=db)
        if user.role not in ("administrator", "field-operator"):
            raise HTTPException(status_code=403, detail="Only Administrators or Field Operators can submit telemetry.")
        return {"mode": "operator", "user": user, "device_id": None, "is_simulated": False}
    raise HTTPException(status_code=401, detail="Provide X-Device-API-Key or Bearer authentication token.")


async def _insert_readings(
    db: AsyncSession,
    readings: list[TelemetryReadingIn],
    enforced_device_id: Optional[str],
    force_simulated: bool,
) -> dict:
    accepted = 0
    duplicates = 0
    latest_by_device: dict[str, TelemetryReadingIn] = {}

    for r in readings:
        dev_id = enforced_device_id or r.deviceId
        if enforced_device_id and r.deviceId != enforced_device_id:
            raise HTTPException(status_code=403, detail=f"Reading deviceId '{r.deviceId}' mismatches authenticated device.")

        is_sim = force_simulated or r.isSimulated
        res = await db.execute(
            text(
                """
                INSERT INTO public.telemetry_readings
                  (reading_id, device_id, survey_id, recorded_at, latitude, longitude, location,
                   gps_accuracy_m, speed_kmh, acceleration_x, acceleration_y, acceleration_z,
                   gyroscope_x, gyroscope_y, gyroscope_z, battery_pct, firmware_version,
                   evidence_url, edge_detections_json, is_simulated)
                VALUES
                  (:rid, :dev_id, CAST(NULLIF(:sid, '') AS uuid), CAST(:ts AS timestamptz),
                   :lat, :lng, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
                   :acc, :spd, :ax, :ay, :az, :gx, :gy, :gz, :bat, :fw, :img,
                   CAST(:edge AS jsonb), :sim)
                ON CONFLICT (device_id, reading_id) DO NOTHING
                RETURNING id
                """
            ),
            {
                "rid": r.id,
                "dev_id": dev_id,
                "sid": r.surveyId or "",
                "ts": r.timestamp,
                "lat": r.latitude,
                "lng": r.longitude,
                "acc": r.gpsAccuracyM,
                "spd": r.speed,
                "ax": r.accelerationX,
                "ay": r.accelerationY,
                "az": r.accelerationZ,
                "gx": r.gyroscopeX,
                "gy": r.gyroscopeY,
                "gz": r.gyroscopeZ,
                "bat": r.batteryPct,
                "fw": r.firmwareVersion,
                "img": r.imageUrl,
                "edge": json.dumps(r.edgeDetections) if r.edgeDetections is not None else None,
                "sim": is_sim,
            },
        )
        if res.first():
            accepted += 1
            latest_by_device[dev_id] = r
        else:
            duplicates += 1

    for dev_id, last_r in latest_by_device.items():
        await db.execute(
            text(
                """
                UPDATE public.devices
                SET status = 'online',
                    vehicle_speed_kmh = :spd,
                    battery_pct = COALESCE(:bat, battery_pct),
                    last_latitude = :lat,
                    last_longitude = :lng,
                    last_location = ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
                    last_heartbeat_at = NOW()
                WHERE id = :dev_id
                """
            ),
            {
                "dev_id": dev_id,
                "spd": last_r.speed,
                "bat": last_r.batteryPct,
                "lat": last_r.latitude,
                "lng": last_r.longitude,
            },
        )

    if accepted > 0:
        await realtime_hub.broadcast(
            "telemetry_ingested",
            {"accepted": accepted, "duplicates": duplicates, "devices": list(latest_by_device.keys())},
        )

    return {"accepted": accepted, "duplicates": duplicates, "total": len(readings)}


@router.post("/api/telemetry")
async def ingest_single_telemetry(
    payload: TelemetryReadingIn,
    actor: dict = Depends(_resolve_telemetry_actor),
    db: AsyncSession = Depends(get_db_session),
):
    return await _insert_readings(
        db=db,
        readings=[payload],
        enforced_device_id=actor.get("device_id"),
        force_simulated=bool(actor.get("is_simulated")),
    )


@router.post("/api/telemetry/batch")
async def ingest_telemetry_batch(
    payload: TelemetryBatchIn,
    actor: dict = Depends(_resolve_telemetry_actor),
    db: AsyncSession = Depends(get_db_session),
):
    return await _insert_readings(
        db=db,
        readings=payload.readings,
        enforced_device_id=actor.get("device_id"),
        force_simulated=bool(actor.get("is_simulated")) or payload.isSimulated,
    )
