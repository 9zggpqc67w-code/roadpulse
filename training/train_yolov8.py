"""Train custom RoadPulse YOLOv8 pothole detection weights (defaulting to YOLOv8n for fast CPU/edge speed)."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path


def train(
    data_yaml: Path,
    base_model: str = "yolov8n.pt",
    epochs: int = 80,
    imgsz: int = 640,
    batch: int = 16,
    device: str = "auto",
    project: Path = Path("./runs"),
    name: str = "roadpulse_pothole_v1",
) -> None:
    from ultralytics import YOLO

    resolved_device = None if device == "auto" else device
    model = YOLO(base_model)
    results = model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        device=resolved_device,
        project=str(project),
        name=name,
        patience=20,
        cos_lr=True,
        hsv_h=0.015,
        hsv_s=0.5,
        hsv_v=0.4,
        degrees=5.0,
        translate=0.1,
        scale=0.4,
        fliplr=0.5,
        mosaic=0.8,
    )

    save_dir = Path(results.save_dir)
    best_pt = save_dir / "weights" / "best.pt"
    manifest = {
        "name": name,
        "baseArchitecture": base_model,
        "dataYaml": str(data_yaml),
        "epochs": epochs,
        "imgsz": imgsz,
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "bestWeightsPath": str(best_pt),
        "evaluated": False,
        "note": "Run validate_model.py on the held-out test split before publishing accuracy metrics.",
    }
    (save_dir / "model_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Training finished. Best weights saved to: {best_pt}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Train RoadPulse YOLOv8 pothole detector.")
    parser.add_argument("--data", type=Path, default=Path("./dataset.yaml"), help="Path to dataset.yaml")
    parser.add_argument(
        "--model",
        type=str,
        default="yolov8n.pt",
        choices=["yolov8n.pt", "yolov8s.pt"],
        help="Base checkpoint (yolov8n.pt prioritized for speed; yolov8s.pt for higher accuracy)",
    )
    parser.add_argument("--epochs", type=int, default=80)
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--device", type=str, default="auto", help="CUDA index (0), cpu, mps, or auto")
    parser.add_argument("--name", type=str, default="roadpulse_pothole_v1")
    args = parser.parse_args()
    train(
        data_yaml=args.data,
        base_model=args.model,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=args.device,
        name=args.name,
    )


if __name__ == "__main__":
    main()
