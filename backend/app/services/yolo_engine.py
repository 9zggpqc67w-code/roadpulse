"""YOLOv8 inference engine, EXIF GPS extraction, IoU video tracker, and honest missing-model handling."""

from __future__ import annotations

import base64
import io
import json
import os
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from ..config import get_settings

CLASS_TO_DEFECT_CATEGORY: Dict[str, str] = {
    "pothole": "pothole",
    "surface-crack": "surface-crack",
    "crack": "surface-crack",
    "road-depression": "road-depression",
    "depression": "road-depression",
    "uneven-surface": "uneven-surface",
    "surface-deterioration": "surface-deterioration",
}


class ModelNotConfiguredError(RuntimeError):
    """Raised whenever trained YOLOv8 .pt weights are unavailable. Never fabricate detections."""

    code = "MODEL_NOT_CONFIGURED"

    def __init__(self, message: Optional[str] = None) -> None:
        super().__init__(
            message
            or (
                "No trained YOLOv8 weights (.pt) are configured on this server. "
                "Train a model using /training/train_yolov8.py or /training/RoadPulse_YOLOv8_Colab.ipynb "
                "and set YOLO_WEIGHTS_PATH in backend environment variables."
            )
        )


@dataclass
class Box2D:
    x: float
    y: float
    width: float
    height: float


def compute_box_iou(a: Box2D, b: Box2D) -> float:
    """Compute Intersection-over-Union (IoU) between two [x, y, width, height] boxes."""
    ax2 = a.x + a.width
    ay2 = a.y + a.height
    bx2 = b.x + b.width
    by2 = b.y + b.height

    inter_x1 = max(a.x, b.x)
    inter_y1 = max(a.y, b.y)
    inter_x2 = min(ax2, bx2)
    inter_y2 = min(ay2, by2)

    inter_w = max(0.0, inter_x2 - inter_x1)
    inter_h = max(0.0, inter_y2 - inter_y1)
    inter_area = inter_w * inter_h
    if inter_area <= 0:
        return 0.0

    area_a = max(0.0, a.width) * max(0.0, a.height)
    area_b = max(0.0, b.width) * max(0.0, b.height)
    denom = area_a + area_b - inter_area
    return inter_area / denom if denom > 0 else 0.0


@dataclass
class TrackedObject:
    track_id: str
    class_label: str
    defect_class: str
    best_confidence: float
    best_frame_index: int
    best_timestamp_sec: float
    last_box: Box2D
    last_frame_index: int
    seen_frames: int = 1
    best_box: Box2D = field(default_factory=lambda: Box2D(0, 0, 0, 0))


class VideoIoUTracker:
    """Simple, deterministic IoU-based multi-frame tracker to deduplicate detections across video frames."""

    def __init__(self, iou_threshold: float = 0.35, max_frame_gap: int = 4) -> None:
        self.iou_threshold = iou_threshold
        self.max_frame_gap = max_frame_gap
        self.tracks: List[TrackedObject] = []

    def update(
        self,
        frame_index: int,
        timestamp_sec: float,
        detections: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """Assign track_id to detections in the current sampled frame and update best-confidence summaries."""
        annotated: List[Dict[str, Any]] = []
        used_tracks: set[str] = set()

        for det in detections:
            b = det["bbox"]
            box = Box2D(float(b["x"]), float(b["y"]), float(b["width"]), float(b["height"]))
            best_match: Optional[TrackedObject] = None
            best_iou = self.iou_threshold

            for track in self.tracks:
                if track.track_id in used_tracks:
                    continue
                if frame_index - track.last_frame_index > self.max_frame_gap:
                    continue
                if track.class_label != det["classLabel"]:
                    continue
                score = compute_box_iou(track.last_box, box)
                if score >= best_iou:
                    best_iou = score
                    best_match = track

            if best_match is not None:
                used_tracks.add(best_match.track_id)
                best_match.last_box = box
                best_match.last_frame_index = frame_index
                best_match.seen_frames += 1
                if float(det["confidence"]) > best_match.best_confidence:
                    best_match.best_confidence = float(det["confidence"])
                    best_match.best_frame_index = frame_index
                    best_match.best_timestamp_sec = timestamp_sec
                    best_match.best_box = box
                det_copy = dict(det)
                det_copy["trackId"] = best_match.track_id
                annotated.append(det_copy)
            else:
                tid = f"trk_{len(self.tracks) + 1:03d}"
                new_track = TrackedObject(
                    track_id=tid,
                    class_label=det["classLabel"],
                    defect_class=det["defectClass"],
                    best_confidence=float(det["confidence"]),
                    best_frame_index=frame_index,
                    best_timestamp_sec=timestamp_sec,
                    last_box=box,
                    last_frame_index=frame_index,
                    seen_frames=1,
                    best_box=box,
                )
                self.tracks.append(new_track)
                used_tracks.add(tid)
                det_copy = dict(det)
                det_copy["trackId"] = tid
                annotated.append(det_copy)

        return annotated


def estimate_severity_from_area(area_ratio: float, confidence: float) -> str:
    """Rule-based visual severity tier from bounding-box frame coverage (explicitly labeled estimated)."""
    if area_ratio >= 0.09 or (area_ratio >= 0.055 and confidence >= 0.8):
        return "critical"
    if area_ratio >= 0.032 or confidence >= 0.72:
        return "severe"
    return "moderate"


def _dms_to_decimal(dms: Any, ref: str) -> Optional[float]:
    try:
        degrees = float(dms[0])
        minutes = float(dms[1])
        seconds = float(dms[2])
        decimal = degrees + (minutes / 60.0) + (seconds / 3600.0)
        if str(ref).upper() in ("S", "W"):
            decimal = -decimal
        return round(decimal, 6)
    except Exception:
        return None


def extract_exif_gps(image_bytes: bytes) -> Optional[Tuple[float, float]]:
    """Extract (latitude, longitude) from JPEG/WEBP EXIF GPS tags when present."""
    try:
        from PIL import ExifTags, Image

        with Image.open(io.BytesIO(image_bytes)) as img:
            exif = img.getexif()
            if not exif:
                return None
            gps_ifd = None
            for tag_id, value in exif.items():
                if ExifTags.TAGS.get(tag_id) == "GPSInfo":
                    gps_ifd = exif.get_ifd(tag_id)
                    break
            if not gps_ifd:
                return None
            gps_parsed = {ExifTags.GPSTAGS.get(k, k): v for k, v in gps_ifd.items()}
            lat = _dms_to_decimal(gps_parsed.get("GPSLatitude"), gps_parsed.get("GPSLatitudeRef", "N"))
            lng = _dms_to_decimal(gps_parsed.get("GPSLongitude"), gps_parsed.get("GPSLongitudeRef", "E"))
            if lat is not None and lng is not None and -90 <= lat <= 90 and -180 <= lng <= 180:
                return (lat, lng)
    except Exception:
        return None
    return None


def load_verified_evaluation_metrics(metrics_path: str) -> Optional[Dict[str, Any]]:
    """Load real validation metrics JSON only when produced by validate_model.py and present on disk."""
    if not metrics_path:
        return None
    p = Path(metrics_path)
    if not p.is_file():
        return None
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not data.get("evaluated"):
            return None
        return data
    except Exception:
        return None


class YoloInferenceService:
    """Lazy-loaded Ultralytics YOLOv8 inference engine with strict missing-weight honesty."""

    def __init__(self) -> None:
        self._model: Any = None
        self._loaded_path: Optional[str] = None
        self._load_error: Optional[str] = None

    def get_status(self) -> Dict[str, Any]:
        settings = get_settings()
        weights_path = settings.yolo_weights_path
        weights_exists = bool(weights_path and Path(weights_path).is_file())
        metrics = load_verified_evaluation_metrics(settings.yolo_metrics_path)

        if not weights_path:
            return {
                "ready": False,
                "status": "MODEL_NOT_CONFIGURED",
                "weightsConfigured": False,
                "weightsPath": None,
                "modelVersion": None,
                "evaluated": False,
                "metrics": None,
                "message": "YOLO_WEIGHTS_PATH is not configured. Upload trained .pt weights to enable live YOLOv8 inference.",
            }

        if not weights_exists:
            return {
                "ready": False,
                "status": "MODEL_NOT_CONFIGURED",
                "weightsConfigured": False,
                "weightsPath": os.path.basename(weights_path),
                "modelVersion": None,
                "evaluated": False,
                "metrics": None,
                "message": f"Configured weights file '{os.path.basename(weights_path)}' was not found on disk.",
            }

        return {
            "ready": True,
            "status": "ready",
            "weightsConfigured": True,
            "weightsPath": os.path.basename(weights_path),
            "modelVersion": Path(weights_path).stem,
            "evaluated": bool(metrics),
            "metrics": metrics,
            "loadError": self._load_error,
        }

    def _ensure_model(self) -> Tuple[Any, str]:
        settings = get_settings()
        weights_path = settings.yolo_weights_path
        if not weights_path or not Path(weights_path).is_file():
            raise ModelNotConfiguredError()

        if self._model is not None and self._loaded_path == weights_path:
            return self._model, Path(weights_path).stem

        try:
            from ultralytics import YOLO

            self._model = YOLO(weights_path)
            self._loaded_path = weights_path
            self._load_error = None
            return self._model, Path(weights_path).stem
        except ImportError as exc:
            self._load_error = "ultralytics package is not installed on this server."
            raise ModelNotConfiguredError(self._load_error) from exc
        except Exception as exc:
            self._load_error = str(exc)
            raise ModelNotConfiguredError(f"Failed to load YOLOv8 weights: {exc}") from exc

    def infer_image_bytes(
        self,
        image_bytes: bytes,
        conf: float = 0.50,
        iou: float = 0.45,
        imgsz: int = 640,
        render_annotated: bool = True,
    ) -> Dict[str, Any]:
        """Run real YOLOv8 inference on image bytes. Raises ModelNotConfiguredError if no trained weights exist."""
        model, model_version = self._ensure_model()

        from PIL import Image, ImageDraw

        with Image.open(io.BytesIO(image_bytes)) as img:
            rgb_img = img.convert("RGB")
            width, height = rgb_img.size

            t0 = time.perf_counter()
            results = model.predict(
                source=rgb_img,
                conf=max(0.05, min(0.99, conf)),
                iou=max(0.05, min(0.95, iou)),
                imgsz=imgsz,
                verbose=False,
            )
            inference_ms = round((time.perf_counter() - t0) * 1000.0, 2)

            detections: List[Dict[str, Any]] = []
            if results:
                res = results[0]
                names = res.names or {0: "pothole"}
                boxes = res.boxes
                if boxes is not None:
                    for idx in range(len(boxes)):
                        xyxy = boxes.xyxy[idx].tolist()
                        x1, y1, x2, y2 = [float(v) for v in xyxy]
                        bw = max(1.0, x2 - x1)
                        bh = max(1.0, y2 - y1)
                        cls_id = int(boxes.cls[idx].item())
                        confidence = round(float(boxes.conf[idx].item()), 4)
                        class_label = str(names.get(cls_id, f"class_{cls_id}")).lower()
                        defect_class = CLASS_TO_DEFECT_CATEGORY.get(class_label, "other")
                        area_ratio = round((bw * bh) / max(1.0, float(width * height)), 5)
                        detections.append(
                            {
                                "id": f"det_{uuid.uuid4().hex[:12]}",
                                "classId": cls_id,
                                "classLabel": class_label,
                                "defectClass": defect_class,
                                "confidence": confidence,
                                "bbox": {
                                    "x": round(x1, 1),
                                    "y": round(y1, 1),
                                    "width": round(bw, 1),
                                    "height": round(bh, 1),
                                },
                                "bboxNormalized": {
                                    "x": round(x1 / width, 5),
                                    "y": round(y1 / height, 5),
                                    "width": round(bw / width, 5),
                                    "height": round(bh / height, 5),
                                },
                                "areaRatio": area_ratio,
                                "estimatedSeverity": estimate_severity_from_area(area_ratio, confidence),
                            }
                        )

            annotated_b64: Optional[str] = None
            if render_annotated:
                draw = ImageDraw.Draw(rgb_img)
                for det in detections:
                    b = det["bbox"]
                    color = "#ef4444" if det["estimatedSeverity"] == "critical" else (
                        "#f59e0b" if det["estimatedSeverity"] == "severe" else "#22d3ee"
                    )
                    draw.rectangle([b["x"], b["y"], b["x"] + b["width"], b["y"] + b["height"]], outline=color, width=3)
                    label = f"{det['classLabel']} {int(det['confidence'] * 100)}%"
                    draw.text((b["x"] + 4, max(2, b["y"] - 14)), label, fill=color)
                buf = io.BytesIO()
                rgb_img.save(buf, format="JPEG", quality=86)
                annotated_b64 = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

        exif_gps = extract_exif_gps(image_bytes)
        return {
            "mode": "remote-yolov8",
            "modelVersion": model_version,
            "inferenceTimeMs": inference_ms,
            "imageWidth": width,
            "imageHeight": height,
            "detectionCount": len(detections),
            "detections": detections,
            "annotatedImageDataUrl": annotated_b64,
            "exifGps": {"latitude": exif_gps[0], "longitude": exif_gps[1]} if exif_gps else None,
        }


yolo_service = YoloInferenceService()
