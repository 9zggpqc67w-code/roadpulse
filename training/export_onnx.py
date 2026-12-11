"""Export trained YOLOv8 .pt weights to ONNX (opset 12) for RoadPulse browser ONNX Runtime Web / edge inference."""

from __future__ import annotations

import argparse
from pathlib import Path


def export_onnx(weights: Path, imgsz: int = 640, simplify: bool = True) -> Path:
    from ultralytics import YOLO

    if not weights.is_file():
        raise SystemExit(f"Weights file not found: {weights}")

    model = YOLO(str(weights))
    exported = Path(
        model.export(
            format="onnx",
            imgsz=imgsz,
            opset=12,
            simplify=simplify,
            dynamic=False,
        )
    )
    print(f"Exported browser/edge ONNX model to: {exported}")
    print(
        "Tip: Upload this .onnx file directly in RoadPulse -> AI Detection Lab (Local Browser ONNX mode) "
        "or deploy best.pt to the FastAPI backend via YOLO_WEIGHTS_PATH."
    )
    return exported


def main() -> None:
    parser = argparse.ArgumentParser(description="Export trained RoadPulse YOLOv8 weights to ONNX.")
    parser.add_argument("--weights", type=Path, required=True, help="Path to trained best.pt")
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--no-simplify", action="store_true")
    args = parser.parse_args()
    export_onnx(args.weights, imgsz=args.imgsz, simplify=not args.no_simplify)


if __name__ == "__main__":
    main()
