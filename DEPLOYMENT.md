# RoadPulse — Full-Stack Cloud Deployment Guide

This guide deploys RoadPulse end-to-end on free/open-source infrastructure with **zero paid AI APIs**:
- **Database, Auth & Private Storage**: Supabase (PostgreSQL 15 + PostGIS + Auth + Storage)
- **Backend & YOLOv8 Inference API**: Python FastAPI on Render (Docker)
- **Frontend SPA**: React + Vite on Vercel
- **Custom Model Training**: Free Google Colab T4 GPU (`/training/RoadPulse_YOLOv8_Colab.ipynb`)

---

## 1. Provision Supabase (PostgreSQL + PostGIS + Auth + Storage)

1. Create a free Supabase project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run the three SQL scripts in order:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_and_storage.sql`
   - `supabase/seed.sql`
3. In **Authentication -> Providers -> Email**, verify email confirmations are enabled.
4. Collect your backend credentials from **Project Settings -> API & Database**:
   - `DATABASE_URL` (PostgreSQL URI with password)
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (**backend only — NEVER expose in Vercel `VITE_*` variables**)
   - `SUPABASE_JWT_SECRET`
5. Promote your first registered user to Administrator inside Supabase SQL Editor:
   ```sql
   UPDATE public.users SET role = 'administrator' WHERE email = 'your-admin@example.com';
   ```

---

## 2. Deploy the FastAPI Backend on Render

1. Push this repository to GitHub.
2. In Render, create a new **Web Service** (or Blueprint using `backend/render.yaml`) pointing to the `backend/` root directory with runtime **Docker**.
3. Configure Environment Variables on Render (see `backend/.env.example`):
   - `APP_ENV=production`
   - `DATABASE_URL`
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SUPABASE_JWT_SECRET`
   - `DEVICE_KEY_PEPPER` (random 32+ byte secret)
   - `ALLOWED_ORIGINS=https://your-vercel-app.vercel.app,http://localhost:3000`
   - `YOLO_WEIGHTS_PATH` (leave blank until trained `best.pt` is added; backend honestly reports `MODEL_NOT_CONFIGURED`)
4. Verify deployment:
   ```bash
   curl https://YOUR_RENDER_APP.onrender.com/health
   ```
   Confirm `database.connected: true` and PostGIS version is returned.

---

## 3. Deploy the Frontend on Vercel

1. Import the repository in [vercel.com](https://vercel.com) (`vercel.json` is preconfigured for SPA routing and camera/GPS/IMU permissions).
2. Set Environment Variables in Vercel:
   - `VITE_API_BASE_URL=https://YOUR_RENDER_APP.onrender.com`
   - `VITE_INFERENCE_API_URL=https://YOUR_RENDER_APP.onrender.com`
   - `VITE_APP_MODE=production`
   - `VITE_GOOGLE_MAPS_API_KEY` (optional, for Google Maps 3D view)
3. Deploy and visit `/login` to sign in with your verified Supabase account. Client-side role switching is automatically disabled in production mode.

---

## 4. Train & Connect Custom YOLOv8 Weights (Free Colab T4)

1. Follow `/training/README.md` to label road pothole frames (`0: pothole`).
2. Open `/training/RoadPulse_YOLOv8_Colab.ipynb` in Google Colab (T4 GPU), run all cells, and download:
   - `best.pt` (FastAPI server weights)
   - `best.onnx` (optional browser ONNX Runtime Web weights)
   - `evaluation_metrics.json` (verified held-out Precision, Recall, mAP@50, mAP@50-95)
3. Place `best.pt` and `evaluation_metrics.json` on your backend storage volume and set:
   - `YOLO_WEIGHTS_PATH=/app/weights/best.pt`
   - `YOLO_METRICS_PATH=/app/weights/evaluation_metrics.json`

---

## 5. Hardware-Independent Testing Without Edge Hardware

- **Smartphone Browser Test**: Open `/devices` on a smartphone over HTTPS and tap **Start Smartphone Telemetry** to stream real GPS + 6-axis IMU batches to `POST /api/telemetry/batch`.
- **Edge Hardware Units (Raspberry Pi / Jetson / ESP32)**: Register a node on `/devices`, copy the one-time `X-Device-API-Key`, and send heartbeats to `POST /api/devices/heartbeat` and batches to `POST /api/telemetry/batch`.
