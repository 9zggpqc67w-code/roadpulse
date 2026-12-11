"""Road segments, surveys, incidents, maintenance work orders, repair verifications, and dataset/media uploads."""

from __future__ import annotations

import hashlib
import json
import uuid
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db_session
from ..schemas import (
    DatasetImportIn,
    IncidentCreateIn,
    IncidentPatchIn,
    MaintenanceCreateIn,
    MaintenancePatchIn,
    RoadSegmentCreateIn,
    SurveyCreateIn,
    SurveyStatusPatchIn,
)
from ..security import AuthenticatedUser, build_fastapi_security_dependencies
from ..services.realtime_hub import realtime_hub
from ..services.storage_service import StorageValidationError, upload_to_supabase_storage
from ..services.yolo_engine import extract_exif_gps

router = APIRouter(tags=["infrastructure"])
sec = build_fastapi_security_dependencies()
get_current_user = sec["get_current_user"]
require_roles = sec["require_roles"]
write_audit_log = sec["write_audit_log"]


def _format_road(row: dict) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "zone": row["zone"],
        "roadClass": row["road_class"],
        "condition": row["condition"],
        "surfaceMaterial": row["surface_material"] or "Bituminous Asphalt",
        "lanes": int(row["lanes"]),
        "lengthKm": float(row["length_km"]),
        "iriScore": float(row["iri_score"]) if row["iri_score"] is not None else None,
        "healthScore": int(row["health_score"]) if row["health_score"] is not None else None,
        "avgDailyTraffic": row["avg_daily_traffic"],
        "coordinates": row["coordinates_json"] or [],
        "lastSurveyDate": row["last_survey_date"].isoformat() if row["last_survey_date"] else None,
        "lastMaintenanceDate": row["last_maintenance_date"].isoformat() if row["last_maintenance_date"] else None,
        "isSimulated": bool(row["is_simulated"]),
    }


def _format_incident(row: dict) -> dict:
    return {
        "id": row["id"],
        "title": row["title"],
        "defectType": row["defect_type"],
        "category": row["category"],
        "corridorId": row["road_segment_id"] or "",
        "corridorName": row["road_segment_name"] or "",
        "locality": row["locality"] or "RNSIT & Channasandra",
        "severity": row["severity"],
        "coordinates": [float(row["longitude"]), float(row["latitude"])],
        "rawCoordinates": [float(row["raw_longitude"]), float(row["raw_latitude"])]
        if row["raw_longitude"] is not None and row["raw_latitude"] is not None
        else None,
        "gpsAccuracyM": float(row["gps_accuracy_m"]) if row["gps_accuracy_m"] is not None else None,
        "iriScore": float(row["iri_score"]) if row["iri_score"] is not None else None,
        "depthMm": float(row["depth_mm"]) if row["depth_mm"] is not None else None,
        "affectedAreaSqm": float(row["affected_area_sqm"]) if row["affected_area_sqm"] is not None else None,
        "yoloConfidencePct": round(float(row["yolo_confidence"]) * 100, 1)
        if row["yolo_confidence"] is not None
        else None,
        "yoloModelVersion": row["yolo_model_version"],
        "vehicleSpeedKmh": float(row["vehicle_speed_kmh"]) if row["vehicle_speed_kmh"] is not None else None,
        "accelerometerPeakG": float(row["accelerometer_peak_g"]) if row["accelerometer_peak_g"] is not None else None,
        "imageUrl": row["original_image_url"],
        "annotatedImageUrl": row["annotated_image_url"],
        "source": row["source"],
        "surveyId": str(row["survey_id"]) if row["survey_id"] else None,
        "deviceId": row["device_id"],
        "reviewStatus": row["review_status"],
        "maintenanceStatus": row["maintenance_status"],
        "mergedIntoId": row["merged_into_id"],
        "recommendedAction": row["recommended_action"] or "",
        "summary": row["summary"] or "",
        "detectedAt": row["detected_at"].isoformat(),
        "isSimulated": bool(row["is_simulated"]),
    }


@router.get("/api/road-segments")
async def list_road_segments(
    include_simulated: bool = Query(default=False),
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    rows = (
        await db.execute(
            text(
                """
                SELECT id, name, zone, road_class, condition::text AS condition, surface_material,
                       lanes, length_km, iri_score, health_score, avg_daily_traffic,
                       coordinates_json, last_survey_date, last_maintenance_date, is_simulated
                FROM public.road_segments
                WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
                ORDER BY name ASC
                """
            ),
            {"inc_sim": include_simulated},
        )
    ).mappings().all()
    return {"roadSegments": [_format_road(dict(r)) for r in rows]}


@router.post("/api/road-segments")
async def create_road_segment(
    payload: RoadSegmentCreateIn,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator")),
    db: AsyncSession = Depends(get_db_session),
):
    line_wkt = "LINESTRING(" + ", ".join(f"{pt[0]} {pt[1]}" for pt in payload.coordinates) + ")"
    await db.execute(
        text(
            """
            INSERT INTO public.road_segments
              (id, name, zone, road_class, condition, surface_material, lanes, length_km, geom, coordinates_json)
            VALUES
              (:id, :name, :zone, :rclass, CAST(:cond AS road_condition_enum), :mat, :lanes, :len_km,
               ST_GeogFromText(:wkt), CAST(:coords AS jsonb))
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name,
              zone = EXCLUDED.zone,
              condition = EXCLUDED.condition,
              coordinates_json = EXCLUDED.coordinates_json
            """
        ),
        {
            "id": payload.id,
            "name": payload.name,
            "zone": payload.zone,
            "rclass": payload.roadClass,
            "cond": payload.condition,
            "mat": payload.surfaceMaterial,
            "lanes": payload.lanes,
            "len_km": payload.lengthKm,
            "wkt": f"SRID=4326;{line_wkt}",
            "coords": json.dumps(payload.coordinates),
        },
    )
    return {"ok": True, "id": payload.id}


@router.get("/api/surveys")
async def list_surveys(
    include_simulated: bool = Query(default=False),
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    rows = (
        await db.execute(
            text(
                """
                SELECT id, code, title, area, road_segment_id, device_id, operator_name,
                       status::text AS status, start_location, end_location, distance_km,
                       readings_count, avg_iri, route_coordinates_json, started_at, completed_at,
                       notes, is_simulated, created_at
                FROM public.surveys
                WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
                ORDER BY created_at DESC
                """
            ),
            {"inc_sim": include_simulated},
        )
    ).mappings().all()
    return {
        "surveys": [
            {
                "id": str(r["id"]),
                "code": r["code"],
                "title": r["title"],
                "area": r["area"],
                "corridorId": r["road_segment_id"] or "",
                "deviceId": r["device_id"] or "",
                "operatorName": r["operator_name"],
                "status": r["status"],
                "startLocation": r["start_location"] or "",
                "endLocation": r["end_location"] or "",
                "distanceKm": float(r["distance_km"]),
                "readingsCount": int(r["readings_count"]),
                "avgIri": float(r["avg_iri"]) if r["avg_iri"] is not None else None,
                "startedAt": r["started_at"].isoformat() if r["started_at"] else r["created_at"].isoformat(),
                "completedAt": r["completed_at"].isoformat() if r["completed_at"] else None,
                "notes": r["notes"] or "",
                "isSimulated": bool(r["is_simulated"]),
            }
            for r in rows
        ]
    }


@router.post("/api/surveys")
async def create_survey(
    payload: SurveyCreateIn,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator")),
    db: AsyncSession = Depends(get_db_session),
):
    code = f"SRV-{uuid.uuid4().hex[:6].upper()}"
    row = (
        await db.execute(
            text(
                """
                INSERT INTO public.surveys
                  (code, title, area, road_segment_id, device_id, operator_id, operator_name,
                   status, start_location, end_location, notes, is_simulated, started_at)
                VALUES
                  (:code, :title, :area, :seg_id, :dev_id, :op_id, :op_name,
                   CAST(:status AS survey_status_enum), :start_loc, :end_loc, :notes, :sim,
                   CASE WHEN :status = 'active' THEN NOW() ELSE NULL END)
                RETURNING id, code
                """
            ),
            {
                "code": code,
                "title": payload.title.strip(),
                "area": payload.area.strip(),
                "seg_id": payload.roadSegmentId or None,
                "dev_id": payload.deviceId or None,
                "op_id": user.id,
                "op_name": payload.operatorName.strip(),
                "status": payload.status,
                "start_loc": payload.startLocation,
                "end_loc": payload.endLocation,
                "notes": payload.notes,
                "sim": payload.isSimulated,
            },
        )
    ).mappings().first()
    await realtime_hub.broadcast("survey_updated", {"surveyId": str(row["id"]), "status": payload.status})
    return {"id": str(row["id"]), "code": row["code"], "status": payload.status}


@router.patch("/api/surveys/{survey_id}")
async def patch_survey(
    survey_id: str,
    payload: SurveyStatusPatchIn,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator")),
    db: AsyncSession = Depends(get_db_session),
):
    await db.execute(
        text(
            """
            UPDATE public.surveys
            SET status = CAST(:status AS survey_status_enum),
                notes = COALESCE(:notes, notes),
                started_at = CASE WHEN :status = 'active' AND started_at IS NULL THEN NOW() ELSE started_at END,
                completed_at = CASE WHEN :status IN ('completed', 'reviewed') AND completed_at IS NULL THEN NOW() ELSE completed_at END
            WHERE id = CAST(:sid AS uuid)
            """
        ),
        {"sid": survey_id, "status": payload.status, "notes": payload.notes},
    )
    await realtime_hub.broadcast("survey_updated", {"surveyId": survey_id, "status": payload.status})
    return {"ok": True, "id": survey_id, "status": payload.status}


@router.get("/api/incidents")
async def list_incidents(
    severity: Optional[str] = Query(default=None),
    review_status: Optional[str] = Query(default=None),
    maintenance_status: Optional[str] = Query(default=None),
    include_simulated: bool = Query(default=False),
    limit: int = Query(default=250, ge=1, le=1000),
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    rows = (
        await db.execute(
            text(
                """
                SELECT id, title, defect_type, category::text AS category, road_segment_id,
                       road_segment_name, locality, severity::text AS severity, latitude, longitude,
                       raw_latitude, raw_longitude, gps_accuracy_m, iri_score, depth_mm,
                       affected_area_sqm, yolo_confidence, yolo_model_version, vehicle_speed_kmh,
                       accelerometer_peak_g, original_image_url, annotated_image_url, source,
                       survey_id, device_id, review_status::text AS review_status,
                       maintenance_status::text AS maintenance_status, merged_into_id,
                       recommended_action, summary, detected_at, is_simulated
                FROM public.incidents
                WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
                  AND (:sev IS NULL OR severity::text = :sev)
                  AND (:rstat IS NULL OR review_status::text = :rstat)
                  AND (:mstat IS NULL OR maintenance_status::text = :mstat)
                ORDER BY detected_at DESC
                LIMIT :lim
                """
            ),
            {
                "inc_sim": include_simulated,
                "sev": severity,
                "rstat": review_status,
                "mstat": maintenance_status,
                "lim": limit,
            },
        )
    ).mappings().all()
    return {"incidents": [_format_incident(dict(r)) for r in rows]}


@router.post("/api/incidents")
async def create_incident(
    payload: IncidentCreateIn,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    inc_id = payload.id or f"INC-{uuid.uuid4().hex[:8].upper()}"
    lng, lat = float(payload.coordinates[0]), float(payload.coordinates[1])
    raw_lng = float(payload.rawCoordinates[0]) if payload.rawCoordinates else None
    raw_lat = float(payload.rawCoordinates[1]) if payload.rawCoordinates else None
    conf_norm = round(payload.yoloConfidencePct / 100.0, 4) if payload.yoloConfidencePct is not None else None

    await db.execute(
        text(
            """
            INSERT INTO public.incidents
              (id, title, defect_type, category, road_segment_id, road_segment_name, locality,
               severity, location, latitude, longitude, raw_latitude, raw_longitude, gps_accuracy_m,
               iri_score, depth_mm, affected_area_sqm, yolo_confidence, yolo_model_version,
               vehicle_speed_kmh, accelerometer_x, accelerometer_y, accelerometer_z,
               original_image_url, annotated_image_url, source, survey_id, device_id,
               recommended_action, summary, is_simulated)
            VALUES
              (:id, :title, :dtype, CAST(:cat AS defect_category_enum), :seg_id, :seg_name, :loc,
               CAST(:sev AS incident_severity_enum), ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
               :lat, :lng, :rlat, :rlng, :acc, :iri, :depth, :area, :conf, :mver, :spd,
               :ax, :ay, :az, :img, :ann, :src, CAST(NULLIF(:sid, '') AS uuid), :dev_id,
               :action, :summary, :sim)
            """
        ),
        {
            "id": inc_id,
            "title": payload.title.strip(),
            "dtype": payload.defectType,
            "cat": payload.category,
            "seg_id": payload.corridorId or None,
            "seg_name": payload.corridorName,
            "loc": payload.locality,
            "sev": payload.severity,
            "lat": lat,
            "lng": lng,
            "rlat": raw_lat,
            "rlng": raw_lng,
            "acc": payload.gpsAccuracyM,
            "iri": payload.iriScore,
            "depth": payload.depthMm,
            "area": payload.affectedAreaSqm,
            "conf": conf_norm,
            "mver": payload.yoloModelVersion,
            "spd": payload.vehicleSpeedKmh,
            "ax": payload.accelerometerX,
            "ay": payload.accelerometerY,
            "az": payload.accelerometerZ,
            "img": payload.imageUrl,
            "ann": payload.annotatedImageUrl,
            "src": payload.source,
            "sid": payload.surveyId or "",
            "dev_id": payload.deviceId or None,
            "action": payload.recommendedAction,
            "summary": payload.summary,
            "sim": payload.isSimulated,
        },
    )

    await write_audit_log(
        db=db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        category="incident",
        action="INCIDENT_CREATED",
        entity_type="incident",
        entity_id=inc_id,
        detail=f"Created {payload.severity} {payload.category} incident '{payload.title}'",
        ip_address=request.client.host if request.client else None,
    )
    await realtime_hub.broadcast("incident_published", {"id": inc_id, "severity": payload.severity, "coordinates": [lng, lat]})
    return {"id": inc_id, "status": "created"}


@router.patch("/api/incidents/{incident_id}")
async def patch_incident(
    incident_id: str,
    payload: IncidentPatchIn,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    await db.execute(
        text(
            """
            UPDATE public.incidents
            SET severity = COALESCE(CAST(:sev AS incident_severity_enum), severity),
                category = COALESCE(CAST(:cat AS defect_category_enum), category),
                review_status = COALESCE(CAST(:rstat AS review_status_enum), review_status),
                maintenance_status = COALESCE(CAST(:mstat AS maintenance_status_enum), maintenance_status),
                road_segment_id = COALESCE(:seg_id, road_segment_id),
                summary = COALESCE(:summary, summary),
                recommended_action = COALESCE(:action, recommended_action),
                merged_into_id = COALESCE(:merged_into, merged_into_id),
                reviewed_by = CASE WHEN :rstat IS NOT NULL THEN CAST(:uid AS uuid) ELSE reviewed_by END,
                reviewed_at = CASE WHEN :rstat IS NOT NULL THEN NOW() ELSE reviewed_at END
            WHERE id = :id
            """
        ),
        {
            "id": incident_id,
            "sev": payload.severity,
            "cat": payload.category,
            "rstat": payload.reviewStatus,
            "mstat": payload.maintenanceStatus,
            "seg_id": payload.corridorId,
            "summary": payload.summary,
            "action": payload.recommendedAction,
            "merged_into": payload.mergedIntoId,
            "uid": user.id,
        },
    )
    await write_audit_log(
        db=db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        category="incident",
        action="INCIDENT_UPDATED",
        entity_type="incident",
        entity_id=incident_id,
        detail=f"Updated incident {incident_id}",
        ip_address=request.client.host if request.client else None,
    )
    return {"ok": True, "id": incident_id}


@router.get("/api/maintenance")
async def list_maintenance(
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    rows = (
        await db.execute(
            text(
                """
                SELECT id, incident_id, road_segment_id, priority, status, assigned_personnel,
                       scheduled_date, completed_date, estimated_cost_inr, actual_cost_inr,
                       before_image_url, after_image_url, notes, created_at
                FROM public.maintenance_work_orders
                ORDER BY created_at DESC
                """
            )
        )
    ).mappings().all()
    return {
        "workOrders": [
            {
                "id": r["id"],
                "incidentId": r["incident_id"],
                "corridorId": r["road_segment_id"] or "",
                "priority": r["priority"],
                "status": r["status"],
                "assignedPersonnel": r["assigned_personnel"] or "",
                "scheduledDate": r["scheduled_date"].isoformat() if r["scheduled_date"] else None,
                "completedDate": r["completed_date"].isoformat() if r["completed_date"] else None,
                "estimatedCostInr": float(r["estimated_cost_inr"]),
                "actualCostInr": float(r["actual_cost_inr"]) if r["actual_cost_inr"] is not None else None,
                "beforeImageUrl": r["before_image_url"],
                "afterImageUrl": r["after_image_url"],
                "notes": r["notes"] or "",
            }
            for r in rows
        ]
    }


@router.post("/api/maintenance")
async def create_maintenance_order(
    payload: MaintenanceCreateIn,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles("administrator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    wo_id = f"WO-{uuid.uuid4().hex[:8].upper()}"
    await db.execute(
        text(
            """
            INSERT INTO public.maintenance_work_orders
              (id, incident_id, road_segment_id, priority, status, assigned_personnel,
               scheduled_date, estimated_cost_inr, before_image_url, notes, created_by)
            VALUES
              (:id, :inc_id, :seg_id, :prio, :status, :crew, CAST(NULLIF(:sdate, '') AS date),
               :cost, :before_img, :notes, CAST(:uid AS uuid))
            """
        ),
        {
            "id": wo_id,
            "inc_id": payload.incidentId,
            "seg_id": payload.roadSegmentId or None,
            "prio": payload.priority,
            "status": payload.status,
            "crew": payload.assignedPersonnel,
            "sdate": payload.scheduledDate or "",
            "cost": payload.estimatedCostInr,
            "before_img": payload.beforeImageUrl,
            "notes": payload.notes,
            "uid": user.id,
        },
    )
    await db.execute(
        text(
            """
            UPDATE public.incidents
            SET maintenance_status = CASE WHEN :status = 'requested' THEN 'scheduled' ELSE CAST(:status AS maintenance_status_enum) END
            WHERE id = :inc_id
            """
        ),
        {"status": payload.status, "inc_id": payload.incidentId},
    )
    await write_audit_log(
        db=db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        category="maintenance",
        action="WORK_ORDER_CREATED",
        entity_type="maintenance_work_order",
        entity_id=wo_id,
        detail=f"Created work order {wo_id} for incident {payload.incidentId}",
        ip_address=request.client.host if request.client else None,
    )
    return {"id": wo_id, "status": payload.status}


@router.patch("/api/maintenance/{work_order_id}")
async def patch_maintenance_order(
    work_order_id: str,
    payload: MaintenancePatchIn,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles("administrator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    wo = (
        await db.execute(
            text("SELECT id, incident_id FROM public.maintenance_work_orders WHERE id = :id"),
            {"id": work_order_id},
        )
    ).mappings().first()
    if not wo:
        raise HTTPException(status_code=404, detail="Maintenance work order not found.")

    await db.execute(
        text(
            """
            UPDATE public.maintenance_work_orders
            SET priority = COALESCE(:prio, priority),
                status = COALESCE(:status, status),
                assigned_personnel = COALESCE(:crew, assigned_personnel),
                scheduled_date = COALESCE(CAST(NULLIF(:sdate, '') AS date), scheduled_date),
                completed_date = COALESCE(CAST(NULLIF(:cdate, '') AS date), completed_date),
                actual_cost_inr = COALESCE(:acost, actual_cost_inr),
                after_image_url = COALESCE(:after_img, after_image_url),
                notes = COALESCE(:notes, notes)
            WHERE id = :id
            """
        ),
        {
            "id": work_order_id,
            "prio": payload.priority,
            "status": payload.status,
            "crew": payload.assignedPersonnel,
            "sdate": payload.scheduledDate or "",
            "cdate": payload.completedDate or "",
            "acost": payload.actualCostInr,
            "after_img": payload.afterImageUrl,
            "notes": payload.notes,
        },
    )

    if payload.status:
        inc_status = "scheduled" if payload.status == "requested" else payload.status
        await db.execute(
            text("UPDATE public.incidents SET maintenance_status = CAST(:ms AS maintenance_status_enum) WHERE id = :iid"),
            {"ms": inc_status, "iid": wo["incident_id"]},
        )

    if payload.status == "verified":
        # Record verification audit without fabricating improved road health scores
        await db.execute(
            text(
                """
                INSERT INTO public.repair_verifications
                  (work_order_id, incident_id, verified_by, verified_by_name, passed, field_notes)
                VALUES (:wo_id, :inc_id, CAST(:uid AS uuid), :uname, TRUE, :notes)
                """
            ),
            {
                "wo_id": work_order_id,
                "inc_id": wo["incident_id"],
                "uid": user.id,
                "uname": user.full_name,
                "notes": payload.notes or "Field repair verified.",
            },
        )
        await realtime_hub.broadcast(
            "maintenance_verified",
            {"workOrderId": work_order_id, "incidentId": wo["incident_id"]},
        )

    await write_audit_log(
        db=db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        category="maintenance",
        action="WORK_ORDER_UPDATED",
        entity_type="maintenance_work_order",
        entity_id=work_order_id,
        detail=f"Updated work order {work_order_id} status={payload.status or 'unchanged'}",
        ip_address=request.client.host if request.client else None,
    )
    return {"ok": True, "id": work_order_id}


@router.post("/api/uploads/import")
async def import_dataset(
    payload: DatasetImportIn,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator")),
    db: AsyncSession = Depends(get_db_session),
):
    upload_row = (
        await db.execute(
            text(
                """
                INSERT INTO public.data_uploads
                  (filename, format, uploaded_by, uploaded_by_name, total_records, valid_records,
                   warning_records, duplicate_records, imported_incidents_count, imported_readings_count,
                   status, notes, is_simulated)
                VALUES
                  (:fname, :fmt, CAST(:uid AS uuid), :uname, :tot, :val, :warn, :dup, :inc_cnt, :read_cnt,
                   'completed', :notes, :sim)
                RETURNING id
                """
            ),
            {
                "fname": payload.filename,
                "fmt": payload.format,
                "uid": user.id,
                "uname": user.full_name,
                "tot": payload.totalRecords,
                "val": payload.validRecords,
                "warn": payload.warningRecords,
                "dup": payload.duplicateRecords,
                "inc_cnt": len(payload.incidents),
                "read_cnt": len(payload.readings),
                "notes": payload.notes,
                "sim": payload.isSimulated,
            },
        )
    ).mappings().first()
    upload_id = str(upload_row["id"])

    inserted_incidents = 0
    row_errors: list[dict] = []
    for idx, inc in enumerate(payload.incidents):
        try:
            inc_id = inc.id or f"INC-{uuid.uuid4().hex[:8].upper()}"
            lng, lat = float(inc.coordinates[0]), float(inc.coordinates[1])
            await db.execute(
                text(
                    """
                    INSERT INTO public.incidents
                      (id, title, defect_type, category, road_segment_id, road_segment_name, locality,
                       severity, location, latitude, longitude, iri_score, depth_mm, affected_area_sqm,
                       source, upload_id, recommended_action, summary, is_simulated)
                    VALUES
                      (:id, :title, :dtype, CAST(:cat AS defect_category_enum), :seg_id, :seg_name, :loc,
                       CAST(:sev AS incident_severity_enum), ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
                       :lat, :lng, :iri, :depth, :area, :src, CAST(:upid AS uuid), :act, :sum, :sim)
                    ON CONFLICT (id) DO NOTHING
                    """
                ),
                {
                    "id": inc_id,
                    "title": inc.title,
                    "dtype": inc.defectType,
                    "cat": inc.category,
                    "seg_id": inc.corridorId or None,
                    "seg_name": inc.corridorName,
                    "loc": inc.locality,
                    "sev": inc.severity,
                    "lat": lat,
                    "lng": lng,
                    "iri": inc.iriScore,
                    "depth": inc.depthMm,
                    "area": inc.affectedAreaSqm,
                    "src": inc.source,
                    "upid": upload_id,
                    "act": inc.recommendedAction,
                    "sum": inc.summary,
                    "sim": payload.isSimulated or inc.isSimulated,
                },
            )
            inserted_incidents += 1
        except Exception as exc:
            row_errors.append({"row": idx + 1, "error": str(exc)[:180]})

    await write_audit_log(
        db=db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        category="import",
        action="DATASET_IMPORTED",
        entity_type="data_upload",
        entity_id=upload_id,
        detail=f"Imported {inserted_incidents} incidents from {payload.filename}",
        ip_address=request.client.host if request.client else None,
    )
    return {
        "uploadId": upload_id,
        "importedIncidents": inserted_incidents,
        "rowErrors": row_errors,
    }


@router.post("/api/uploads/evidence")
async def upload_evidence_media(
    file: UploadFile = File(...),
    bucket: str = Form(default="evidence-media"),
    category: str = Form(default="image"),
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    content = await file.read()
    try:
        stored = await upload_to_supabase_storage(
            bucket=bucket,
            content=content,
            content_type=file.content_type or "application/octet-stream",
            prefix=category,
            category=category,
        )
    except StorageValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    exif_gps = extract_exif_gps(content) if category == "image" else None
    sha256_hex = hashlib.sha256(content).hexdigest()

    row = (
        await db.execute(
            text(
                """
                INSERT INTO public.evidence_assets
                  (bucket_name, storage_path, mime_type, byte_size, sha256,
                   exif_latitude, exif_longitude, uploaded_by)
                VALUES
                  (:bucket, :path, :mime, :bsize, :sha, :lat, :lng, CAST(:uid AS uuid))
                RETURNING id
                """
            ),
            {
                "bucket": stored["bucket"],
                "path": stored["object_path"],
                "mime": stored["mime_type"],
                "bsize": len(content),
                "sha": sha256_hex,
                "lat": exif_gps[0] if exif_gps else None,
                "lng": exif_gps[1] if exif_gps else None,
                "uid": user.id,
            },
        )
    ).mappings().first()

    return {
        "assetId": str(row["id"]),
        "bucket": stored["bucket"],
        "storagePath": stored["object_path"],
        "signedUrl": stored["signed_url"],
        "storageStatus": stored["status"],
        "exifGps": {"latitude": exif_gps[0], "longitude": exif_gps[1]} if exif_gps else None,
    }
