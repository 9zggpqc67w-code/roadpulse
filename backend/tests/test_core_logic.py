"""Pure-Python stdlib unit tests for RoadPulse backend security, YOLO tracking, storage, and analytics."""

from __future__ import annotations

import os
import unittest

from app.config import _parse_origins
from app.security import (
    SlidingWindowRateLimiter,
    check_role_allowed,
    generate_device_api_key,
    hash_device_api_key,
    verify_device_api_key,
)
from app.services.analytics_service import compute_rule_based_projections, serialize_rows_to_csv
from app.services.storage_service import (
    StorageValidationError,
    build_safe_object_key,
    validate_upload_file,
)
from app.services.yolo_engine import (
    Box2D,
    ModelNotConfiguredError,
    VideoIoUTracker,
    YoloInferenceService,
    compute_box_iou,
)


class RoadPulseBackendCoreTests(unittest.TestCase):
    def test_cors_strips_wildcards(self):
        origins = _parse_origins("*, https://roadpulse.vercel.app/, http://localhost:3000")
        self.assertNotIn("*", origins)
        self.assertEqual(origins, ["https://roadpulse.vercel.app", "http://localhost:3000"])
        self.assertEqual(_parse_origins("*"), ["http://localhost:3000"])

    def test_device_api_key_generation_and_constant_time_verify(self):
        raw_key, prefix = generate_device_api_key()
        self.assertTrue(raw_key.startswith("rp_dev_"))
        self.assertEqual(prefix, raw_key[:14])
        hashed = hash_device_api_key(raw_key, pepper="test-pepper-123")
        self.assertNotEqual(hashed, raw_key)
        self.assertTrue(verify_device_api_key(raw_key, hashed, pepper="test-pepper-123"))
        self.assertFalse(verify_device_api_key(raw_key + "x", hashed, pepper="test-pepper-123"))
        self.assertFalse(verify_device_api_key(raw_key, hashed, pepper="wrong-pepper"))

    def test_rbac_enforcement(self):
        self.assertTrue(check_role_allowed("administrator", ("administrator",)))
        self.assertFalse(check_role_allowed("viewer", ("administrator", "field-operator")))
        self.assertFalse(check_role_allowed("superadmin", ("administrator",)))

    def test_sliding_window_rate_limiter(self):
        limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=10)
        self.assertEqual(limiter.allow("dev-1", now=100.0)[0], True)
        self.assertEqual(limiter.allow("dev-1", now=101.0)[0], True)
        allowed, retry = limiter.allow("dev-1", now=102.0)
        self.assertFalse(allowed)
        self.assertGreaterEqual(retry, 1)
        # Window slides past 110.0
        self.assertEqual(limiter.allow("dev-1", now=111.0)[0], True)

    def test_upload_validation_and_uuid_keys(self):
        mime, ext = validate_upload_file(b"\xff\xd8\xff\xe0test", "image/jpeg; charset=binary", category="image")
        self.assertEqual(mime, "image/jpeg")
        self.assertEqual(ext, ".jpg")

        with self.assertRaises(StorageValidationError):
            validate_upload_file(b"#!/bin/sh", "application/x-sh", category="image")

        with self.assertRaises(StorageValidationError):
            validate_upload_file(b"", "image/png", category="image")

        key = build_safe_object_key("../../etc/passwd", ".jpg")
        self.assertNotIn("..", key)
        self.assertTrue(key.endswith(".jpg"))

    def test_yolo_missing_weights_honest_error(self):
        old_val = os.environ.get("YOLO_WEIGHTS_PATH")
        try:
            os.environ["YOLO_WEIGHTS_PATH"] = ""
            svc = YoloInferenceService()
            status = svc.get_status()
            self.assertFalse(status["ready"])
            self.assertEqual(status["status"], "MODEL_NOT_CONFIGURED")
            self.assertIsNone(status["metrics"])

            with self.assertRaises(ModelNotConfiguredError) as ctx:
                svc.infer_image_bytes(b"fake-image-bytes")
            self.assertEqual(ctx.exception.code, "MODEL_NOT_CONFIGURED")
        finally:
            if old_val is not None:
                os.environ["YOLO_WEIGHTS_PATH"] = old_val

    def test_video_iou_tracker_deduplicates_same_pothole(self):
        iou_same = compute_box_iou(Box2D(10, 10, 100, 100), Box2D(15, 15, 100, 100))
        self.assertGreater(iou_same, 0.7)

        tracker = VideoIoUTracker(iou_threshold=0.35, max_frame_gap=3)
        f0 = tracker.update(
            0,
            0.0,
            [
                {
                    "classLabel": "pothole",
                    "defectClass": "pothole",
                    "confidence": 0.68,
                    "bbox": {"x": 100, "y": 200, "width": 80, "height": 60},
                }
            ],
        )
        f1 = tracker.update(
            1,
            0.5,
            [
                {
                    "classLabel": "pothole",
                    "defectClass": "pothole",
                    "confidence": 0.89,
                    "bbox": {"x": 104, "y": 202, "width": 82, "height": 60},
                }
            ],
        )
        self.assertEqual(f0[0]["trackId"], f1[0]["trackId"])
        self.assertEqual(len(tracker.tracks), 1)
        self.assertEqual(tracker.tracks[0].seen_frames, 2)
        self.assertAlmostEqual(tracker.tracks[0].best_confidence, 0.89)

    def test_analytics_projections_never_fabricate_calibrated_life(self):
        segs = [
            {"id": "cor-1", "name": "Dr. Vishnuvardhan Rd", "zone": "RNSIT", "latest_measured_iri": None},
            {"id": "cor-2", "name": "Channasandra Main Rd", "zone": "RNSIT", "latest_measured_iri": None},
        ]
        proj = compute_rule_based_projections(segs, {"cor-1": {"total": 3, "critical": 1, "severe": 1}})
        self.assertFalse(proj[0]["isCalibrated"])
        self.assertIsNone(proj[0]["remainingServiceLifeYears"])
        self.assertTrue(proj[0]["hasMeasuredBaseline"])
        self.assertFalse(proj[1]["hasMeasuredBaseline"])
        self.assertIsNone(proj[1]["projected30dRisk"])

        csv_out = serialize_rows_to_csv(
            [{"id": "INC-1", "severity": "critical"}],
            {"reportType": "incidents", "includeSimulated": False},
        )
        self.assertIn("# RoadPulse Report: incidents", csv_out)
        self.assertIn("INC-1,critical", csv_out)


if __name__ == "__main__":
    unittest.main()
