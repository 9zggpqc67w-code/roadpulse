"""PostgreSQL-backed analytics, transparent rule-based deterioration forecasts, and CSV/JSON report generators."""

from __future__ import annotations

import csv
import io
from datetime import datetime, timezone
from typing import Any, Dict, List


def compute_rule_based_projections(
    segments: List[Dict[str, Any]],
    incident_counts_by_segment: Dict[str, Dict[str, int]],
) -> List[Dict[str, Any]]:
    """
    Transparent rule-based experimental projections (30/90/180-day risk trajectory).
    NEVER fabricates calibrated IRI or remaining service life when measured IRI data is absent.
    """
    projections: List[Dict[str, Any]] = []
    for seg in segments:
        seg_id = str(seg["id"])
        counts = incident_counts_by_segment.get(seg_id, {"total": 0, "critical": 0, "severe": 0})
        measured_iri = seg.get("latest_measured_iri")
        has_calibrated_iri = measured_iri is not None

        if counts["total"] == 0 and not has_calibrated_iri:
            projections.append(
                {
                    "roadSegmentId": seg_id,
                    "roadSegmentName": seg["name"],
                    "zone": seg["zone"],
                    "modelType": "rule-based-experimental",
                    "isCalibrated": False,
                    "hasMeasuredBaseline": False,
                    "currentHealthIndex": None,
                    "projected30dRisk": None,
                    "projected90dRisk": None,
                    "projected180dRisk": None,
                    "remainingServiceLifeYears": None,
                    "rationale": "Insufficient field measurements. Run a survey or verify detections to establish a baseline.",
                }
            )
            continue

        # Simple, transparent weighted risk index (0–100, higher = greater deterioration risk)
        base_risk = min(
            95.0,
            18.0 + counts["critical"] * 22.0 + counts["severe"] * 12.0 + counts["total"] * 4.0,
        )
        if has_calibrated_iri:
            base_risk = min(98.0, max(base_risk, float(measured_iri) * 14.0))

        risk_30 = round(min(100.0, base_risk * 1.08), 1)
        risk_90 = round(min(100.0, base_risk * 1.21), 1)
        risk_180 = round(min(100.0, base_risk * 1.38), 1)

        projections.append(
            {
                "roadSegmentId": seg_id,
                "roadSegmentName": seg["name"],
                "zone": seg["zone"],
                "modelType": "rule-based-experimental",
                "isCalibrated": False,
                "hasMeasuredBaseline": True,
                "measuredIri": float(measured_iri) if has_calibrated_iri else None,
                "activeIncidentCount": counts["total"],
                "projected30dRisk": risk_30,
                "projected90dRisk": risk_90,
                "projected180dRisk": risk_180,
                "remainingServiceLifeYears": None,
                "rationale": (
                    "Experimental rule-based risk progression derived from verified incident density "
                    "(not calibrated to longitudinal roughness or structural pavement core tests)."
                ),
            }
        )

    return projections


def serialize_rows_to_csv(rows: List[Dict[str, Any]], metadata_header: Dict[str, Any]) -> str:
    """Serialize report rows to CSV with provenance comment headers."""
    buf = io.StringIO()
    buf.write(f"# RoadPulse Report: {metadata_header.get('reportType', 'export')}\n")
    buf.write(f"# Generated UTC: {metadata_header.get('generatedAt', datetime.now(timezone.utc).isoformat())}\n")
    buf.write(f"# Include Simulated: {metadata_header.get('includeSimulated', False)}\n")
    buf.write(f"# Record Count: {len(rows)}\n")

    if not rows:
        buf.write("message\nNo records matched the selected filters.\n")
        return buf.getvalue()

    fieldnames = list(rows[0].keys())
    writer = csv.DictWriter(buf, fieldnames=fieldnames, extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow({k: ("" if v is None else v) for k, v in row.items()})
    return buf.getvalue()
