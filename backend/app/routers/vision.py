"""YOLOv8 computer vision inference, video jobs, detection review workflow, and incident publication."""

from __future__ import annotations

import json
import uuid
from typing import List, Optional
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Request, UploadFile
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db_session
from ..schemas import DetectionReviewPatchIn
from ..security import AuthenticatedUser, build_fastapi_security_dependencies
from ..services.realtime_hub import realtime_hub
from ..services.storage_service import StorageValidationError, validate_upload_file
from ..services.yolo_engine import ModelNotConfiguredError, VideoIoUTracker, yolo_service

router = APIRouter(tags=["ai-vision"])
sec = build_fastapi_security_dependencies()
get_current_user = sec["get_current_user"]
require_roles = sec["require_roles"]
write_audit_log = sec["write_audit_log"]
enforce_rate_limit = sec["enforce_rate_limit"]


@router.get("/api/ai/health")
async def ai_health():
    return yolo_service.get_status()


@router.get("/api/ai/models")
async def list_ai_models(
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    rows = (
        await db.execute(
            text(
                """
                SELECT id, name, architecture, version, supported_classes, file_format,
                       input_resolution, is_active, trained_at, evaluated, evaluation_dataset,
                       evaluation_sample_count, precision_score, recall_score, map50_score,
                       map5095_score, avg_latency_ms, notes
                FROM public.ai_models
                ORDER BY is_active DESC, created_at DESC
                """
            )
        )
    ).mappings().all()

    engine_status = yolo_service.get_status()
    return {
        "engineStatus": engine_status,
        "models": [
            {
                "id": r["id"],
                "name": r["name"],
                "architecture": r["architecture"],
                "version": r["version"],
                "supportedClasses": r["supported_classes"] or ["pothole"],
                "fileFormat": r["file_format"],
                "inputResolution": int(r["input_resolution"]),
                "isActive": bool(r["is_active"]),
                "trainedAt": r["trained_at"].isoformat() if r["trained_at"] else None,
                "evaluated": bool(r["evaluated"]),
                "evaluationDataset": r["evaluation_dataset"],
                "evaluationSampleCount": r["evaluation_sample_count"],
                "metrics": {
                    "precision": float(r["precision_score"]),
                    "recall": float(r["recall_score"]),
                    "map50": float(r["map50_score"]),
                    "map5095": float(r["map5095_score"]),
                    "avgInferenceMs": float(r["avg_latency_ms"]) if r["avg_latency_ms"] is not None else None,
                }
                if r["evaluated"] and r["precision_score"] is not None
                else None,
                "notes": r["notes"] or "",
            }
            for r in rows
        ],
    }


async def _run_image_inference(
    file: UploadFile,
    confidence: float,
    iou: float,
    imgsz: int,
    latitude: Optional[float],
    longitude: Optional[float],
    survey_id: Optional[str],
    device_id: Optional[str],
    db: AsyncSession,
):
    content = await file.read()
    try:
        validate_upload_file(content, file.content_type or "image/jpeg", category="image")
    except StorageValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    try:
        result = yolo_service.infer_image_bytes(
            image_bytes=content,
            conf=confidence,
            iou=iou,
            imgsz=imgsz,
            render_annotated=True,
        )
    except ModelNotConfiguredError as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "code": exc.code,
                "message": str(exc),
                "ready": False,
            },
        )

    exif_gps = result.get("exifGps")
    final_lat = latitude if latitude is not None else (exif_gps["latitude"] if exif_gps else None)
    final_lng = longitude if longitude is not None else (exif_gps["longitude"] if exif_gps else None)
    gps_source = (
        "manual-map"
        if (latitude is not None and longitude is not None)
        else ("exif" if exif_gps else "unlocated")
    )

    for det in result["detections"]:
        b = det["bbox"]
        await db.execute(
            text(
                """
                INSERT INTO public.ai_detections
                  (id, model_version, source_type, source_filename, device_id, survey_id,
                   defect_class, class_label, confidence, bbox_x, bbox_y, bbox_width, bbox_height,
                   image_width, image_height, latitude, longitude, location, gps_source,
                   estimated_severity, review_status, inference_time_ms, is_demo_output)
                VALUES
                  (:id, :mver, 'image', :fname, :dev_id, CAST(NULLIF(:sid, '') AS uuid),
                   CAST(:dcls AS defect_category_enum), :clbl, :conf, :bx, :by, :bw, :bh,
                   :iw, :ih, :lat, :lng,
                   CASE WHEN :lat IS NOT NULL AND :lng IS NOT NULL
                        THEN ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                        ELSE NULL END,
                   :gsrc, CAST(:sev AS incident_severity_enum), 'pending', :ms, FALSE)
                """
            ),
            {
                "id": det["id"],
                "mver": result["modelVersion"],
                "fname": file.filename or "upload.jpg",
                "dev_id": device_id or None,
                "sid": survey_id or "",
                "dcls": det["defectClass"],
                "clbl": det["classLabel"],
                "conf": det["confidence"],
                "bx": b["x"],
                "by": b["y"],
                "bw": b["width"],
                "bh": b["height"],
                "iw": result["imageWidth"],
                "ih": result["imageHeight"],
                "lat": final_lat,
                "lng": final_lng,
                "gsrc": gps_source,
                "sev": det["estimatedSeverity"],
                "ms": result["inferenceTimeMs"],
            },
        )

    if result["detections"]:
        await realtime_hub.broadcast("detection_created", {"count": len(result["detections"]), "modelVersion": result["modelVersion"]})

    return result


@router.post("/api/ai/infer/image", dependencies=[Depends(enforce_rate_limit)])
@router.post("/api/ai/detect/image", dependencies=[Depends(enforce_rate_limit)])
async def infer_image(
    file: UploadFile = File(...),
    confidence: float = Form(default=0.50),
    iou: float = Form(default=0.45),
    imgsz: int = Form(default=640),
    latitude: Optional[float] = Form(default=None),
    longitude: Optional[float] = Form(default=None),
    survey_id: Optional[str] = Form(default=None),
    device_id: Optional[str] = Form(default=None),
    _user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    return await _run_image_inference(
        file=file,
        confidence=confidence,
        iou=iou,
        imgsz=imgsz,
        latitude=latitude,
        longitude=longitude,
        survey_id=survey_id,
        device_id=device_id,
        db=db,
    )


@router.post("/api/ai/infer/batch", dependencies=[Depends(enforce_rate_limit)])
@router.post("/api/ai/detect/batch", dependencies=[Depends(enforce_rate_limit)])
async def infer_batch(
    files: List[UploadFile] = File(...),
    confidence: float = Form(default=0.50),
    iou: float = Form(default=0.45),
    imgsz: int = Form(default=640),
    _user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    if len(files) > 50:
        raise HTTPException(status_code=400, detail="Batch size cannot exceed 50 images per request.")
    items = []
    for f in files:
        res = await _run_image_inference(
            file=f,
            confidence=confidence,
            iou=iou,
            imgsz=imgsz,
            latitude=None,
            longitude=None,
            survey_id=None,
            device_id=None,
            db=db,
        )
        items.append({"filename": f.filename, **res})
    return {"count": len(items), "results": items}


@router.post("/api/ai/infer/video", dependencies=[Depends(enforce_rate_limit)])
@router.post("/api/ai/detect/video", dependencies=[Depends(enforce_rate_limit)])
async def infer_video(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    sample_fps: float = Form(default=2.0),
    confidence: float = Form(default=0.50),
    iou: float = Form(default=0.45),
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    content = await file.read()
    try:
        validate_upload_file(content, file.content_type or "video/mp4", category="video")
    except StorageValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    status = yolo_service.get_status()
    if not status["ready"]:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "MODEL_NOT_CONFIGURED",
                "message": status["message"],
                "ready": False,
            },
        )

    job_row = (
        await db.execute(
            text(
                """
                INSERT INTO public.ai_inference_jobs
                  (job_type, status, source_filename, progress_pct, created_by)
                VALUES ('video', 'queued', :fname, 0, CAST(:uid AS uuid))
                RETURNING id
                """
            ),
            {"fname": file.filename or "survey_video.mp4", "uid": user.id},
        )
    ).mappings().first()
    job_id = str(job_row["id"])

    # Offload frame extraction + IoU tracking to background task using OpenCV when deployed
    background_tasks.add_task(_process_video_job, job_id, content, sample_fps, confidence, iou)
    return {"jobId": job_id, "status": "queued"}


async def _process_video_job(
    job_id: str,
    video_bytes: bytes,
    sample_fps: float,
    confidence: float,
    iou: float,
) -> None:
    """Frame-sampled YOLOv8 video processing with IoU multi-frame deduplication."""
    import tempfile
    from pathlib import Path
    from ..database import get_engine

    engine = get_engine()
    if engine is None:
        return

    tmp_path = None
    try:
        import cv2

        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
            tmp.write(video_bytes)
            tmp_path = Path(tmp.name)

        cap = cv2.VideoCapture(str(tmp_path))
        native_fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        stride = max(1, int(round(native_fps / max(0.5, min(10.0, sample_fps)))))

        tracker = VideoIoUTracker(iou_threshold=0.35, max_frame_gap=4)
        frame_idx = 0
        sampled_count = 0
        raw_count = 0
        latencies: list[float] = []

        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if frame_idx % stride == 0:
                ok_enc, buf = cv2.imencode(".jpg", frame)
                if ok_enc:
                    res = yolo_service.infer_image_bytes(
                        buf.tobytes(), conf=confidence, iou=iou, render_annotated=False
                    )
                    ts_sec = round(frame_idx / native_fps, 2)
                    tracker.update(sampled_count, ts_sec, res["detections"])
                    raw_count += len(res["detections"])
                    latencies.append(float(res["inferenceTimeMs"]))
                    sampled_count += 1
            frame_idx += 1

        cap.release()

        tracks_payload = [
            {
                "trackId": t.track_id,
                "classLabel": t.class_label,
                "defectClass": t.defect_class,
                "bestConfidence": t.best_confidence,
                "bestTimestampSec": t.best_timestamp_sec,
                "seenFrames": t.seen_frames,
            }
            for t in tracker.tracks
        ]
        avg_ms = round(sum(latencies) / len(latencies), 2) if latencies else 0.0

        async with engine.begin() as conn:
            await conn.execute(
                text(
                    """
                    UPDATE public.ai_inference_jobs
                    SET status = 'completed',
                        progress_pct = 100,
                        total_items = :tot,
                        processed_items = :proc,
                        raw_detections_count = :raw_c,
                        unique_tracks_count = :uniq_c,
                        avg_inference_ms = :avg_ms,
                        result_payload_json = CAST(:payload AS jsonb)
                    WHERE id = CAST(:jid AS uuid)
                    """
                ),
                {
                    "jid": job_id,
                    "tot": max(sampled_count, total_frames // stride),
                    "proc": sampled_count,
                    "raw_c": raw_count,
                    "uniq_c": len(tracks_payload),
                    "avg_ms": avg_ms,
                    "payload": json.dumps({"tracks": tracks_payload}),
                },
            )
    except Exception as exc:
        async with engine.begin() as conn:
            await conn.execute(
                text("UPDATE public.ai_inference_jobs SET status = 'failed', error_message = :err WHERE id = CAST(:jid AS uuid)"),
                {"jid": job_id, "err": str(exc)[:300]},
            )
    finally:
        if tmp_path and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)


@router.get("/api/ai/jobs/{job_id}")
@router.get("/api/ai/results/{job_id}")
async def get_ai_job(
    job_id: str,
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    row = (
        await db.execute(
            text(
                """
                SELECT id, job_type, status, source_filename, progress_pct, total_items,
                       processed_items, raw_detections_count, unique_tracks_count,
                       avg_inference_ms, result_payload_json, error_message, created_at
                FROM public.ai_inference_jobs
                WHERE id = CAST(:jid AS uuid)
                """
            ),
            {"jid": job_id},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Inference job not found.")
    return {
        "jobId": str(row["id"]),
        "jobType": row["job_type"],
        "status": row["status"],
        "sourceFilename": row["source_filename"],
        "progressPct": int(row["progress_pct"]),
        "totalItems": int(row["total_items"]),
        "processedItems": int(row["processed_items"]),
        "rawDetectionsCount": int(row["raw_detections_count"]),
        "uniqueTracksCount": int(row["unique_tracks_count"]),
        "avgInferenceMs": float(row["avg_inference_ms"]) if row["avg_inference_ms"] is not None else None,
        "result": row["result_payload_json"],
        "errorMessage": row["error_message"],
        "createdAt": row["created_at"].isoformat(),
    }


@router.get("/api/ai/detections")
async def list_ai_detections(
    review_status: Optional[str] = Query(default=None),
    limit: int = Query(default=200, ge=1, le=1000),
    _user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
):
    rows = (
        await db.execute(
            text(
                """
                SELECT id, model_version, source_type, source_filename, device_id, survey_id,
                       road_segment_id, defect_class::text AS defect_class, class_label, confidence,
                       bbox_x, bbox_y, bbox_width, bbox_height, image_width, image_height,
                       original_image_url, annotated_image_url, latitude, longitude, gps_accuracy_m,
                       gps_source, estimated_severity::text AS estimated_severity,
                       review_status::text AS review_status, review_notes, duplicate_count,
                       track_id, inference_time_ms, published_incident_id, is_demo_output, detected_at
                FROM public.ai_detections
                WHERE (:rstat IS NULL OR review_status::text = :rstat)
                ORDER BY detected_at DESC
                LIMIT :lim
                """
            ),
            {"rstat": review_status, "lim": limit},
        )
    ).mappings().all()

    return {
        "detections": [
            {
                "id": r["id"],
                "modelVersion": r["model_version"],
                "sourceType": r["source_type"],
                "sourceFilename": r["source_filename"],
                "deviceId": r["device_id"],
                "surveyId": str(r["survey_id"]) if r["survey_id"] else None,
                "roadSegmentId": r["road_segment_id"],
                "defectClass": r["defect_class"],
                "classLabel": r["class_label"],
                "confidence": float(r["confidence"]),
                "bbox": {
                    "x": float(r["bbox_x"]),
                    "y": float(r["bbox_y"]),
                    "width": float(r["bbox_width"]),
                    "height": float(r["bbox_height"]),
                },
                "imageWidth": int(r["image_width"]),
                "imageHeight": int(r["image_height"]),
                "originalImageUrl": r["original_image_url"],
                "annotatedImageUrl": r["annotated_image_url"],
                "latitude": r["latitude"],
                "longitude": r["longitude"],
                "gpsAccuracyM": float(r["gps_accuracy_m"]) if r["gps_accuracy_m"] is not None else None,
                "gpsSource": r["gps_source"],
                "estimatedSeverity": r["estimated_severity"],
                "reviewStatus": r["review_status"],
                "reviewNotes": r["review_notes"] or "",
                "duplicateCount": int(r["duplicate_count"]),
                "trackId": r["track_id"],
                "inferenceTimeMs": float(r["inference_time_ms"]) if r["inference_time_ms"] is not None else None,
                "publishedIncidentId": r["published_incident_id"],
                "isDemoOutput": bool(r["is_demo_output"]),
                "detectedAt": r["detected_at"].isoformat(),
            }
            for r in rows
        ]
    }


@router.patch("/api/ai/detections/{detection_id}")
async def patch_ai_detection(
    detection_id: str,
    payload: DetectionReviewPatchIn,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    await db.execute(
        text(
            """
            UPDATE public.ai_detections
            SET defect_class = COALESCE(CAST(:dcls AS defect_category_enum), defect_class),
                class_label = COALESCE(:clbl, class_label),
                estimated_severity = COALESCE(CAST(:sev AS incident_severity_enum), estimated_severity),
                review_status = COALESCE(CAST(:rstat AS detection_review_status_enum), review_status),
                review_notes = COALESCE(:notes, review_notes),
                latitude = COALESCE(:lat, latitude),
                longitude = COALESCE(:lng, longitude),
                location = CASE
                  WHEN :lat IS NOT NULL AND :lng IS NOT NULL
                  THEN ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                  ELSE location
                END,
                gps_accuracy_m = COALESCE(:acc, gps_accuracy_m),
                gps_source = COALESCE(:gsrc, gps_source),
                road_segment_id = COALESCE(:seg_id, road_segment_id),
                merged_into_id = COALESCE(:merged, merged_into_id),
                reviewed_by = CAST(:uid AS uuid)
            WHERE id = :id
            """
        ),
        {
            "id": detection_id,
            "dcls": payload.defectClass,
            "clbl": payload.classLabel,
            "sev": payload.estimatedSeverity,
            "rstat": payload.reviewStatus,
            "notes": payload.reviewNotes,
            "lat": payload.latitude,
            "lng": payload.longitude,
            "acc": payload.gpsAccuracyM,
            "gsrc": payload.gpsSource,
            "seg_id": payload.roadSegmentId,
            "merged": payload.mergedIntoId,
            "uid": user.id,
        },
    )
    return {"ok": True, "id": detection_id}


@router.post("/api/ai/detections/{detection_id}/publish")
async def publish_detection_as_incident(
    detection_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(require_roles("administrator", "field-operator", "maintenance-engineer")),
    db: AsyncSession = Depends(get_db_session),
):
    det = (
        await db.execute(
            text(
                """
                SELECT id, model_version, defect_class::text AS defect_class, class_label, confidence,
                       estimated_severity::text AS estimated_severity, latitude, longitude,
                       gps_accuracy_m, road_segment_id, survey_id, device_id, original_image_url,
                       annotated_image_url, published_incident_id
                FROM public.ai_detections
                WHERE id = :id
                """
            ),
            {"id": detection_id},
        )
    ).mappings().first()

    if not det:
        raise HTTPException(status_code=404, detail="AI detection record not found.")
    if det["published_incident_id"]:
        return {"incidentId": det["published_incident_id"], "alreadyPublished": True}
    if det["latitude"] is None or det["longitude"] is None:
        raise HTTPException(
            status_code=400,
            detail="Cannot publish unlocated detection to map. Attach GPS coordinates (EXIF, telemetry sync, or manual map pin) first.",
        )

    inc_id = f"INC-AI-{uuid.uuid4().hex[:6].upper()}"
    await db.execute(
        text(
            """
            INSERT INTO public.incidents
              (id, title, defect_type, category, road_segment_id, severity, location, latitude, longitude,
               gps_accuracy_m, yolo_confidence, yolo_model_version, original_image_url, annotated_image_url,
               source, survey_id, device_id, review_status, maintenance_status, summary, is_simulated)
            VALUES
              (:id, :title, :dtype, CAST(:cat AS defect_category_enum), :seg_id,
               CAST(:sev AS incident_severity_enum),
               ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
               :lat, :lng, :acc, :conf, :mver, :oimg, :aimg,
               'ai-vision', :sid, :dev_id, 'verified', 'open', :summary, FALSE)
            """
        ),
        {
            "id": inc_id,
            "title": f"YOLOv8 {det['class_label'].title()} Detection ({int(float(det['confidence']) * 100)}%)",
            "dtype": det["class_label"].replace("-", " ").title(),
            "cat": det["defect_class"],
            "seg_id": det["road_segment_id"],
            "sev": det["estimated_severity"],
            "lat": float(det["latitude"]),
            "lng": float(det["longitude"]),
            "acc": det["gps_accuracy_m"],
            "conf": float(det["confidence"]),
            "mver": det["model_version"],
            "oimg": det["original_image_url"],
            "aimg": det["annotated_image_url"],
            "sid": det["survey_id"],
            "dev_id": det["device_id"],
            "summary": f"Published from reviewed AI detection {detection_id} (model {det['model_version']}).",
        },
    )

    await db.execute(
        text(
            """
            UPDATE public.ai_detections
            SET review_status = 'published', published_incident_id = :inc_id, reviewed_by = CAST(:uid AS uuid)
            WHERE id = :det_id
            """
        ),
        {"inc_id": inc_id, "uid": user.id, "det_id": detection_id},
    )

    await write_audit_log(
        db=db,
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        category="vision",
        action="AI_DETECTION_PUBLISHED",
        entity_type="incident",
        entity_id=inc_id,
        detail=f"Published AI detection {detection_id} to incident {inc_id}",
        ip_address=request.client.host if request.client else None,
    )
    await realtime_hub.broadcast(
        "incident_published",
        {"id": inc_id, "detectionId": detection_id, "coordinates": [float(det["longitude"]), float(det["latitude"])]},
    )
    return {"incidentId": inc_id, "detectionId": detection_id, "status": "published"}
