# RoadPulse YOLOv8 Training Pipeline

This folder contains the complete, reproducible pipeline for training and evaluating custom RoadPulse pothole detection weights without any paid AI services.

## Recommended Strategy

1. **Start with single-class `pothole` (`nc: 1`)** using **`yolov8n.pt`** for fast CPU cloud inference (Render) and browser WebAssembly/ONNX inference. Switch to `yolov8s.pt` only if you need higher recall on GPU/faster CPU instances.
2. **Collect realistic Bengaluru / Indian road data**:
   - Capture 400–1,000 road surface images around RNSIT, Channasandra, and RR Nagar across morning, afternoon glare, overcast, and wet/shaded pavement conditions.
   - Include 10–15% negative samples (clean asphalt, speed breakers, shadows, manhole covers) to minimize false positives.
3. **Annotate in Roboflow or CVAT** and export in **YOLOv8 format** (`images/` + `labels/*.txt`).
4. **Validate & Split Locally**:
   ```bash
   python3 prepare_dataset.py --images ./raw/images --labels ./raw/labels --out ./dataset_split --nc 1
   ```
5. **Train on Free Google Colab T4 GPU** (recommended):
   - Open `RoadPulse_YOLOv8_Colab.ipynb` in Google Colab, enable T4 GPU, upload your dataset ZIP, and run all cells.
   - Or train locally with `python3 train_yolov8.py --data ./dataset.yaml --model yolov8n.pt --epochs 80`.
6. **Evaluate Honest Held-Out Metrics**:
   ```bash
   python3 validate_model.py --weights ./runs/roadpulse_pothole_v1/weights/best.pt --data ./dataset.yaml --split test
   ```
   This writes `evaluation_metrics.json` containing real Precision, Recall, mAP@50, and mAP@50-95.
7. **Export for Browser / Edge Inference**:
   ```bash
   python3 export_onnx.py --weights ./runs/roadpulse_pothole_v1/weights/best.pt --imgsz 640
   ```
8. **Deploy Weights**:
   - **Backend (Render / Docker)**: Mount `best.pt` and `evaluation_metrics.json`, then set `YOLO_WEIGHTS_PATH=/app/weights/best.pt` and `YOLO_METRICS_PATH=/app/weights/evaluation_metrics.json`.
   - **Browser Offline Mode**: Load `best.onnx` directly inside RoadPulse **AI Detection Lab** -> Local Browser ONNX mode.
