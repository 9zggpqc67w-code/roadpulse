"""Evaluate trained YOLOv8 weights on a held-out labelled split and write verified evaluation_metrics.json."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path


def validate(
    weights: Path,
    data_yaml: Path,
    split: str = "test",
    imgsz: int = 640,
    output_json: Path = Path("./evaluation_metrics.json"),
) -> None:
    from ultralytics import YOLO

    if not weights.is_file():
        raise SystemExit(f"Weights file not found: {weights}")

    model = YOLO(str(weights))
    metrics = model.val(data=str(data_yaml), split=split, imgsz=imgsz, verbose=True)

    speed_ms = getattr(metrics, "speed", {}) or {}
    payload = {
        "evaluated": True,
        "evaluatedAt": datetime.now(timezone.utc).isoformat(),
        "weightsFile": weights.name,
        "datasetYaml": str(data_yaml),
        "split": split,
        "imgsz": imgsz,
        "precision": round(float(metrics.box.mp), 4),
        "recall": round(float(metrics.box.mr), 4),
        "map50": round(float(metrics.box.map50), 4),
        "map5095": round(float(metrics.box.map), 4),
        "avgInferenceMs": round(float(speed_ms.get("inference", 0.0)), 2),
        "classes": model.names,
    }
    output_json.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Verified evaluation metrics saved to {output_json}:")
    print(json.dumps(payload, indent=2))


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate RoadPulse YOLOv8 model and export verified metrics JSON.")
    parser.add_argument("--weights", type=Path, required=True, help="Path to trained best.pt")
    parser.add_argument("--data", type=Path, default=Path("./dataset.yaml"))
    parser.add_argument("--split", type=str, default="test", choices=["val", "test"])
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--out", type=Path, default=Path("./evaluation_metrics.json"))
    args = parser.parse_args()
    validate(args.weights, args.data, split=args.split, imgsz=args.imgsz, output_json=args.out)


if __name__ == "__main__":
    main()
