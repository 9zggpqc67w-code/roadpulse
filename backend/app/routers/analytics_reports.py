"""Database-backed analytics, experimental rule-based predictions, 6 report exports, and WebSocket stream."""

from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, Response, WebSocket, WebSocketDisconnect
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db_session
from ..security import AuthenticatedUser, build_fastapi_security_dependencies
from ..services.analytics_service import compute_rule_based_projections, serialize_rows_to_csv
from ..services.realtime_hub import realtime_hub

router = APIRouter(tags=["analytics-reports"])
sec = build_fastapi_security_dependencies()
get_current_user = sec["get_current_user"]


@router.get("/api/analytics")
async def get_analytics(
    include_simulated: bool = Query(default=False),
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    road_stats = (
        await db.execute(
            text(
                """
                SELECT
                  COUNT(*) AS total_segments,
                  COALESCE(SUM(length_km), 0) AS total_length_km,
                  COUNT(*) FILTER (WHERE condition != 'unmonitored') AS monitored_segments,
                  AVG(iri_score) FILTER (WHERE iri_score IS NOT NULL) AS avg_iri,
                  AVG(health_score) FILTER (WHERE health_score IS NOT NULL) AS avg_health
                FROM public.road_segments
                WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
                """
            ),
            {"inc_sim": include_simulated},
        )
    ).mappings().first()

    incident_stats = (
        await db.execute(
            text(
                """
                SELECT
                  COUNT(*) AS total_incidents,
                  COUNT(*) FILTER (WHERE severity = 'critical') AS critical_count,
                  COUNT(*) FILTER (WHERE severity = 'severe') AS severe_count,
                  COUNT(*) FILTER (WHERE severity = 'moderate') AS moderate_count,
                  COUNT(*) FILTER (WHERE review_status = 'verified') AS verified_count,
                  COUNT(*) FILTER (WHERE maintenance_status = 'verified') AS repaired_verified_count
                FROM public.incidents
                WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
                """
            ),
            {"inc_sim": include_simulated},
        )
    ).mappings().first()

    device_stats = (
        await db.execute(
            text(
                """
                SELECT
                  COUNT(*) AS total_devices,
                  COUNT(*) FILTER (WHERE status = 'online') AS online_devices
                FROM public.devices
                WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
                """
            ),
            {"inc_sim": include_simulated},
        )
    ).mappings().first()

    detection_stats = (
        await db.execute(
            text(
                """
                SELECT
                  COUNT(*) AS total_detections,
                  COUNT(*) FILTER (WHERE review_status = 'pending') AS pending_review,
                  COUNT(*) FILTER (WHERE review_status = 'published') AS published_count,
                  COUNT(*) FILTER (WHERE gps_source = 'unlocated') AS unlocated_count,
                  AVG(confidence) AS avg_confidence
                FROM public.ai_detections
                WHERE is_demo_output = FALSE
                """
            )
        )
    ).mappings().first()

    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "includeSimulated": include_simulated,
        "roads": {
            "totalSegments": int(road_stats["total_segments"]),
            "monitoredSegments": int(road_stats["monitored_segments"]),
            "totalLengthKm": round(float(road_stats["total_length_km"]), 2),
            "avgMeasuredIri": round(float(road_stats["avg_iri"]), 2) if road_stats["avg_iri"] is not None else None,
            "avgHealthScore": round(float(road_stats["avg_health"]), 1) if road_stats["avg_health"] is not None else None,
        },
        "incidents": {
            "total": int(incident_stats["total_incidents"]),
            "critical": int(incident_stats["critical_count"]),
            "severe": int(incident_stats["severe_count"]),
            "moderate": int(incident_stats["moderate_count"]),
            "verified": int(incident_stats["verified_count"]),
            "repairedVerified": int(incident_stats["repaired_verified_count"]),
        },
        "devices": {
            "total": int(device_stats["total_devices"]),
            "online": int(device_stats["online_devices"]),
        },
        "aiVision": {
            "totalDetections": int(detection_stats["total_detections"]),
            "pendingReview": int(detection_stats["pending_review"]),
            "publishedCount": int(detection_stats["published_count"]),
            "unlocatedCount": int(detection_stats["unlocated_count"]),
            "avgConfidencePct": round(float(detection_stats["avg_confidence"]) * 100, 1)
            if detection_stats["avg_confidence"] is not None
            else None,
        },
    }


@router.get("/api/predictions")
async def get_predictions(
    include_simulated: bool = Query(default=False),
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    segments = (
        await db.execute(
            text(
                """
                SELECT id, name, zone, iri_score AS latest_measured_iri
                FROM public.road_segments
                WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
                ORDER BY name ASC
                """
            ),
            {"inc_sim": include_simulated},
        )
    ).mappings().all()

    counts_rows = (
        await db.execute(
            text(
                """
                SELECT road_segment_id,
                       COUNT(*) AS total,
                       COUNT(*) FILTER (WHERE severity = 'critical') AS critical,
                       COUNT(*) FILTER (WHERE severity = 'severe') AS severe
                FROM public.incidents
                WHERE road_segment_id IS NOT NULL
                  AND maintenance_status != 'verified'
                  AND (:inc_sim = TRUE OR is_simulated = FALSE)
                GROUP BY road_segment_id
                """
            ),
            {"inc_sim": include_simulated},
        )
    ).mappings().all()

    counts_map = {
        str(r["road_segment_id"]): {
            "total": int(r["total"]),
            "critical": int(r["critical"]),
            "severe": int(r["severe"]),
        }
        for r in counts_rows
    }

    projections = compute_rule_based_projections([dict(s) for s in segments], counts_map)
    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "isCalibrated": False,
        "disclaimer": (
            "Projections are experimental rule-based estimates derived from recorded incident density. "
            "Calibrated pavement life forecasts require longitudinal profilometer/IRI surveys."
        ),
        "projections": projections,
    }


REPORT_QUERIES = {
    "road-condition": """
        SELECT id, name, zone, road_class, condition::text AS condition, length_km,
               iri_score, health_score, last_survey_date, is_simulated
        FROM public.road_segments
        WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
        ORDER BY name ASC
    """,
    "survey": """
        SELECT code, title, area, road_segment_id, device_id, operator_name,
               status::text AS status, distance_km, readings_count, avg_iri,
               started_at, completed_at, is_simulated
        FROM public.surveys
        WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
        ORDER BY created_at DESC
    """,
    "incidents": """
        SELECT id, title, category::text AS category, severity::text AS severity,
               road_segment_id, locality, latitude, longitude, iri_score,
               yolo_confidence, source, review_status::text AS review_status,
               maintenance_status::text AS maintenance_status, detected_at, is_simulated
        FROM public.incidents
        WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
        ORDER BY detected_at DESC
    """,
    "devices": """
        SELECT id, name, unique_identifier, model, status::text AS status,
               firmware_version, sampling_hz, battery_pct, last_latitude, last_longitude,
               last_heartbeat_at, is_simulated
        FROM public.devices
        WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
        ORDER BY name ASC
    """,
    "maintenance": """
        SELECT id, incident_id, road_segment_id, priority, status, assigned_personnel,
               scheduled_date, completed_date, estimated_cost_inr, actual_cost_inr, notes
        FROM public.maintenance_work_orders
        ORDER BY created_at DESC
    """,
    "area": """
        SELECT locality, COUNT(*) AS incident_count,
               COUNT(*) FILTER (WHERE severity = 'critical') AS critical_count,
               COUNT(*) FILTER (WHERE maintenance_status = 'verified') AS verified_repairs
        FROM public.incidents
        WHERE (:inc_sim = TRUE OR is_simulated = FALSE)
        GROUP BY locality
        ORDER BY incident_count DESC
    """,
}


@router.get("/api/reports/{report_type}")
async def generate_report(
    report_type: str,
    format: str = Query(default="json", pattern="^(json|csv)$"),
    include_simulated: bool = Query(default=False),
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    sql = REPORT_QUERIES.get(report_type)
    if not sql:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown report type '{report_type}'. Valid types: {', '.join(REPORT_QUERIES.keys())}",
        )

    params = {"inc_sim": include_simulated} if ":inc_sim" in sql else {}
    raw_rows = (await db.execute(text(sql), params)).mappings().all()
    rows = []
    for r in raw_rows:
        item = {}
        for k, v in dict(r).items():
            item[k] = v.isoformat() if hasattr(v, "isoformat") else (float(v) if str(type(v)).endswith("Decimal'>") else v)
        rows.append(item)

    meta = {
        "reportType": report_type,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "includeSimulated": include_simulated,
        "recordCount": len(rows),
    }

    if format == "csv":
        csv_text = serialize_rows_to_csv(rows, meta)
        return Response(
            content=csv_text,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="roadpulse-{report_type}-report.csv"'},
        )
    return {"metadata": meta, "records": rows}


@router.websocket("/ws/live")
async def live_updates_ws(websocket: WebSocket):
    await realtime_hub.connect(websocket)
    try:
        while True:
            # Keepalive ping loop; clients can send "ping"
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        await realtime_hub.disconnect(websocket)
    except Exception:
        await realtime_hub.disconnect(websocket)
