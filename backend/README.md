# RoadPulse Python FastAPI Backend

Standalone cloud backend for RoadPulse providing PostgreSQL + PostGIS geospatial persistence, Supabase Auth JWT + server-side RBAC, Supabase private Storage signed URLs, hardware-independent telemetry ingestion, and custom YOLOv8 `.pt` inference.

## Quick Local Run

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Fill DATABASE_URL, SUPABASE_*, DEVICE_KEY_PEPPER in .env
uvicorn app.main:app --reload --port 8000
```

## Key Endpoints

- `GET /health` — Database, PostGIS, and YOLOv8 weight readiness status
- `POST /api/auth/login`, `/api/auth/register`, `/api/auth/reset-password`, `GET /api/auth/me`
- `GET /api/admin/users`, `PATCH /api/admin/users/{id}/role`, `GET /api/audit-logs` (Admin only)
- `POST /api/devices/register`, `POST /api/devices/{id}/rotate-key`, `POST /api/devices/heartbeat`
- `POST /api/telemetry`, `POST /api/telemetry/batch` (Device API Key or Field Operator JWT)
- `GET/POST/PATCH /api/road-segments`, `/api/surveys`, `/api/incidents`, `/api/maintenance`
- `GET /api/ai/health`, `GET /api/ai/models`, `POST /api/ai/infer/image`, `/api/ai/infer/batch`, `/api/ai/infer/video`
- `GET /api/analytics`, `GET /api/predictions`, `GET /api/reports/{type}?format=json|csv`
- `WS /ws/live` — Real-time incident, telemetry, and verification broadcasts

## Running Unit Tests

```bash
PYTHONPATH=backend python3 -m unittest discover -s backend/tests -v
```
