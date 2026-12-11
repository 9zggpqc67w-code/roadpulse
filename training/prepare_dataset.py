"""Validate YOLO annotations, normalize EXIF orientation, and create deterministic train/val/test splits."""

from __future__ import annotations

import argparse
import random
import shutil
from pathlib import Path
from typing import List, Tuple

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def validate_yolo_label_file(label_path: Path, num_classes: int) -> Tuple[bool, int, List[str]]:
    """Validate normalized YOLO bounding-box lines: <class_id> <xc> <yc> <w> <h>."""
    errors: List[str] = []
    box_count = 0
    if not label_path.exists():
        # Background image (negative sample with 0 defects) is valid in YOLOv8
        return True, 0, errors

    lines = [ln.strip() for ln in label_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    for line_no, line in enumerate(lines, start=1):
        parts = line.split()
        if len(parts) != 5:
            errors.append(f"{label_path.name}:{line_no} expected 5 columns, got {len(parts)}")
            continue
        try:
            cls_id = int(parts[0])
            xc, yc, w, h = [float(v) for v in parts[1:]]
        except ValueError:
            errors.append(f"{label_path.name}:{line_no} non-numeric label values")
            continue

        if cls_id < 0 or cls_id >= num_classes:
            errors.append(f"{label_path.name}:{line_no} class_id {cls_id} out of range [0, {num_classes - 1}]")
        if not (0.0 <= xc <= 1.0 and 0.0 <= yc <= 1.0 and 0.0 < w <= 1.0 and 0.0 < h <= 1.0):
            errors.append(f"{label_path.name}:{line_no} coordinates out of normalized [0,1] bounds")
        box_count += 1

    return len(errors) == 0, box_count, errors


def copy_image_with_exif_fix(src: Path, dst: Path) -> None:
    """Apply EXIF orientation transpose so smartphone road photos match annotation coordinates."""
    try:
        from PIL import Image, ImageOps

        with Image.open(src) as img:
            fixed = ImageOps.exif_transpose(img).convert("RGB")
            fixed.save(dst.with_suffix(".jpg"), format="JPEG", quality=92)
    except Exception:
        shutil.copy2(src, dst)


def prepare_dataset(
    raw_images_dir: Path,
    raw_labels_dir: Path,
    output_dir: Path,
    num_classes: int = 1,
    train_ratio: float = 0.75,
    val_ratio: float = 0.15,
    seed: int = 42,
) -> None:
    images = sorted([p for p in raw_images_dir.iterdir() if p.suffix.lower() in IMAGE_EXTS])
    if not images:
        raise SystemExit(f"No images found in {raw_images_dir}")

    valid_pairs: List[Tuple[Path, Path]] = []
    total_boxes = 0
    all_errors: List[str] = []

    for img_path in images:
        lbl_path = raw_labels_dir / f"{img_path.stem}.txt"
        ok, boxes, errs = validate_yolo_label_file(lbl_path, num_classes)
        if ok:
            valid_pairs.append((img_path, lbl_path))
            total_boxes += boxes
        else:
            all_errors.extend(errs)

    if all_errors:
        print(f"Skipped invalid label entries ({len(all_errors)} errors):")
        for e in all_errors[:20]:
            print("  -", e)

    rng = random.Random(seed)
    rng.shuffle(valid_pairs)

    n = len(valid_pairs)
    n_train = int(n * train_ratio)
    n_val = int(n * val_ratio)
    splits = {
        "train": valid_pairs[:n_train],
        "val": valid_pairs[n_train : n_train + n_val],
        "test": valid_pairs[n_train + n_val :],
    }

    for split_name, pairs in splits.items():
        img_out = output_dir / "images" / split_name
        lbl_out = output_dir / "labels" / split_name
        img_out.mkdir(parents=True, exist_ok=True)
        lbl_out.mkdir(parents=True, exist_ok=True)
        for img_path, lbl_path in pairs:
            copy_image_with_exif_fix(img_path, img_out / f"{img_path.stem}.jpg")
            target_lbl = lbl_out / f"{img_path.stem}.txt"
            if lbl_path.exists():
                shutil.copy2(lbl_path, target_lbl)
            else:
                target_lbl.write_text("", encoding="utf-8")

    print(
        f"Prepared dataset at {output_dir}: "
        f"train={len(splits['train'])}, val={len(splits['val'])}, test={len(splits['test'])}, "
        f"total_boxes={total_boxes}"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare and validate RoadPulse YOLOv8 dataset splits.")
    parser.add_argument("--images", type=Path, required=True, help="Directory of raw road images")
    parser.add_argument("--labels", type=Path, required=True, help="Directory of YOLO .txt label files")
    parser.add_argument("--out", type=Path, default=Path("./dataset_split"), help="Output dataset directory")
    parser.add_argument("--nc", type=int, default=1, help="Number of defect classes (default: 1 for pothole)")
    parser.add_argument("--seed", type=int, default=42, help="Deterministic split seed")
    args = parser.parse_args()
    prepare_dataset(args.images, args.labels, args.out, num_classes=args.nc, seed=args.seed)


if __name__ == "__main__":
    main()
