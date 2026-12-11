# RoadPulse — Engineering Progress & Architecture Log

## Completed Milestones

### Phase 1: Architecture Audit & Design Preservation
- Audited existing frontend adapters (`AuthServiceAdapter`, `RoadPulseApiAdapter`, `RemoteInferenceAdapter`), stores (`RoadPulseContext`, `VisionContext`), Zod schemas, and IndexedDB persistence.
- Preserved 100% of the finalized dark holographic UI, teal glass panels, sidebar navigation, charts, animations, and RNSIT/Channasandra Bengaluru 3D Digital Twin.

### Phase 2: PostgreSQL + PostGIS Database & Supabase Security
- Created `/supabase/migrations/001_initial_schema.sql` with 18 relational & spatial tables, PostGIS `GEOGRAPHY(Point/LineString, 4326)` columns, GIST indexes, `UNIQUE (device_id, reading_id)` telemetry deduplication, and `updated_at` triggers.
- Created `/supabase/migrations/002_rls_and_storage.sql` enforcing Row Level Security across all tables, signup trigger assigning new accounts strictly to `'viewer'`, anti-self-escalation check, and 4 private Storage buckets.
- Created `/supabase/seed.sql` seeding the RNSIT organization, 4 unmonitored baseline Bengaluru corridors (`is_simulated=FALSE`), and 2 untrained YOLOv8 model registry entries with zero fabricated metrics.

### Phase 3: Standalone Python FastAPI Backend (`/backend/`)
- Implemented modular FastAPI application (`config.py`, `database.py`, `security.py`, `schemas.py`, `main.py`).
- Built all 5 API routers:
  - `auth.py`: Supabase Auth login/register/reset proxy, profile updates, Administrator-only user role management, immutable `audit_logs`.
  - `devices.py`: Device registration with one-time hashed `X-Device-API-Key` generation, key rotation/revocation, heartbeat updates, and deduplicated single/batch telemetry ingestion.
  - `infrastructure.py`: Road segments, surveys, PostGIS incidents, maintenance work orders, repair verification (without fabricating improved health scores), transactional dataset imports, and validated Supabase Storage uploads.
  - `vision.py`: Real Ultralytics YOLOv8 `.pt` image/batch/video inference with EXIF GPS extraction, IoU multi-frame video tracking, detection review workflow, and honest HTTP 503 `MODEL_NOT_CONFIGURED` responses when weights are absent.
  - `analytics_reports.py`: Real PostgreSQL KPI aggregations, transparent rule-based experimental forecasts (`isCalibrated: false`), 6 JSON/CSV report generators, and `/ws/live` WebSocket updates.

### Phase 4: YOLOv8 Training Pipeline (`/training/`)
- Created `dataset.yaml` (single-class `0: pothole` starter config), `prepare_dataset.py` (label validator + EXIF fix + train/val/test split), `train_yolov8.py` (prioritizing `yolov8n.pt`, supporting `yolov8s.pt`), `validate_model.py` (generates verified `evaluation_metrics.json`), `export_onnx.py`, `RoadPulse_YOLOv8_Colab.ipynb`, and `README.md`.

### Phase 5: Frontend Cloud Integration & Smartphone Sensor Testing
- Added `/src/services/apiClient.ts` with in-memory JWT storage (never `localStorage`), retries, backend health probe, WebSocket helper, and smartphone telemetry reading builder.
- Added `BackendAuthService` (production mode disables client-side role switching) and `RemoteHardwareApiAdapter`.
- Updated `RemoteInferenceAdapter` to attach Bearer tokens, support `/api/ai/infer/image` + `/api/ai/detect/image`, and surface `MODEL_NOT_CONFIGURED` honestly.
- Updated `PlatformShell.tsx`, `AuthPages.tsx`, `SettingsPage.tsx` (added live FastAPI/PostGIS health panel + Admin Role Governance), and `DevicesPage.tsx` (added Smartphone Field Sensor Test using `navigator.geolocation` + `DeviceMotionEvent` and one-time Device API key display).

### Phase 6: Cloud Deployment Configurations
- Added `backend/Dockerfile`, `backend/requirements.txt`, `backend/render.yaml`, `backend/.env.example`, `/vercel.json`, updated `/.env.example`, and wrote `/DEPLOYMENT.md`.

## Remaining User-Supplied Deployment Items
1. Supabase project credentials (`DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`).
2. Render web service environment variables + Vercel `VITE_API_BASE_URL`.
3. Custom-trained YOLOv8 weights (`best.pt` and optional `evaluation_metrics.json`) generated via `/training/RoadPulse_YOLOv8_Colab.ipynb` on labeled road photos.
