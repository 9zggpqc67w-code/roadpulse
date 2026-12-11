-- ============================================================================
-- RoadPulse — Migration 001: Initial PostgreSQL + PostGIS Relational Schema
-- Target: Supabase PostgreSQL 15+ with PostGIS extension
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- Custom Enum Types (matching frontend TypeScript contracts)
DO $$ BEGIN
  CREATE TYPE user_role_enum AS ENUM (
    'administrator',
    'field-operator',
    'maintenance-engineer',
    'viewer'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE road_condition_enum AS ENUM (
    'healthy',
    'moderate',
    'severe',
    'critical',
    'unmonitored'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE incident_severity_enum AS ENUM ('moderate', 'severe', 'critical');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE defect_category_enum AS ENUM (
    'pothole',
    'surface-crack',
    'road-depression',
    'uneven-surface',
    'surface-deterioration',
    'other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE review_status_enum AS ENUM ('unreviewed', 'verified', 'rejected', 'merged');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE maintenance_status_enum AS ENUM (
    'open',
    'scheduled',
    'in-progress',
    'completed',
    'verified'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE device_status_enum AS ENUM ('online', 'syncing', 'idle', 'offline');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE survey_status_enum AS ENUM ('planned', 'active', 'completed', 'reviewed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE detection_review_status_enum AS ENUM (
    'pending',
    'accepted',
    'rejected',
    'merged',
    'published'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. Organizations
CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  city TEXT DEFAULT 'Bengaluru',
  region TEXT DEFAULT 'Karnataka, India',
  default_center GEOGRAPHY(Point, 4326) DEFAULT ST_SetSRID(ST_MakePoint(77.51838, 12.90179), 4326)::geography,
  default_radius_km NUMERIC(5,2) NOT NULL DEFAULT 2.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Users (linked 1:1 with Supabase auth.users via id)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role user_role_enum NOT NULL DEFAULT 'viewer',
  department TEXT DEFAULT '',
  avatar_initials TEXT DEFAULT 'RP',
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_org ON public.users(organization_id);
CREATE INDEX IF NOT EXISTS idx_users_role ON public.users(role);

-- 3. Road Segments & Geographic Geometry
CREATE TABLE IF NOT EXISTS public.road_segments (
  id TEXT PRIMARY KEY,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  zone TEXT NOT NULL DEFAULT 'RNSIT & Channasandra',
  road_class TEXT NOT NULL DEFAULT 'collector' CHECK (road_class IN ('arterial', 'collector', 'local')),
  condition road_condition_enum NOT NULL DEFAULT 'unmonitored',
  surface_material TEXT,
  lanes SMALLINT NOT NULL DEFAULT 2 CHECK (lanes BETWEEN 1 AND 12),
  length_km NUMERIC(8,3) NOT NULL DEFAULT 0,
  iri_score NUMERIC(6,2),
  health_score SMALLINT CHECK (health_score IS NULL OR health_score BETWEEN 0 AND 100),
  avg_daily_traffic INTEGER,
  geom GEOGRAPHY(LineString, 4326),
  coordinates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_survey_date TIMESTAMPTZ,
  last_maintenance_date TIMESTAMPTZ,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_road_segments_geom ON public.road_segments USING GIST(geom);
CREATE INDEX IF NOT EXISTS idx_road_segments_condition ON public.road_segments(condition);

-- 4. Historical Road Condition Measurements
CREATE TABLE IF NOT EXISTS public.road_condition_measurements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  road_segment_id TEXT NOT NULL REFERENCES public.road_segments(id) ON DELETE CASCADE,
  survey_id UUID,
  measured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  iri_score NUMERIC(6,2),
  health_score SMALLINT CHECK (health_score IS NULL OR health_score BETWEEN 0 AND 100),
  calibrated BOOLEAN NOT NULL DEFAULT FALSE,
  calibration_method TEXT,
  notes TEXT,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_road_measurements_segment_time
  ON public.road_condition_measurements(road_segment_id, measured_at DESC);

-- 5. Hardware-Independent Devices
CREATE TABLE IF NOT EXISTS public.devices (
  id TEXT PRIMARY KEY,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  unique_identifier TEXT UNIQUE NOT NULL,
  model TEXT NOT NULL,
  status device_status_enum NOT NULL DEFAULT 'offline',
  firmware_version TEXT NOT NULL DEFAULT '1.0.0',
  assigned_route_id TEXT REFERENCES public.road_segments(id) ON DELETE SET NULL,
  sampling_hz SMALLINT NOT NULL DEFAULT 50 CHECK (sampling_hz BETWEEN 1 AND 500),
  sensors_json JSONB NOT NULL DEFAULT '{"camera":true,"gps":true,"accelerometer":true,"gyroscope":true}'::jsonb,
  battery_pct SMALLINT CHECK (battery_pct IS NULL OR battery_pct BETWEEN 0 AND 100),
  vehicle_speed_kmh NUMERIC(6,2),
  storage_used_pct SMALLINT CHECK (storage_used_pct IS NULL OR storage_used_pct BETWEEN 0 AND 100),
  temperature_c NUMERIC(5,2),
  last_location GEOGRAPHY(Point, 4326),
  last_latitude DOUBLE PRECISION,
  last_longitude DOUBLE PRECISION,
  last_heartbeat_at TIMESTAMPTZ,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  registered_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_devices_location ON public.devices USING GIST(last_location);
CREATE INDEX IF NOT EXISTS idx_devices_status ON public.devices(status);

-- 6. Per-Device API Keys (stored hashed only — never plaintext)
CREATE TABLE IF NOT EXISTS public.device_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id TEXT NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  key_prefix TEXT NOT NULL,
  key_hash TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL DEFAULT 'Primary Ingestion Key',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_device_api_keys_device ON public.device_api_keys(device_id, is_active);

-- 7. Survey Sessions & Routes
CREATE TABLE IF NOT EXISTS public.surveys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT 'RNSIT & Channasandra',
  road_segment_id TEXT REFERENCES public.road_segments(id) ON DELETE SET NULL,
  device_id TEXT REFERENCES public.devices(id) ON DELETE SET NULL,
  operator_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  operator_name TEXT NOT NULL,
  status survey_status_enum NOT NULL DEFAULT 'planned',
  start_location TEXT DEFAULT '',
  end_location TEXT DEFAULT '',
  distance_km NUMERIC(8,3) NOT NULL DEFAULT 0,
  readings_count INTEGER NOT NULL DEFAULT 0,
  avg_iri NUMERIC(6,2),
  route_geom GEOGRAPHY(LineString, 4326),
  route_coordinates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  notes TEXT DEFAULT '',
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_surveys_road ON public.surveys(road_segment_id);
CREATE INDEX IF NOT EXISTS idx_surveys_device ON public.surveys(device_id);
CREATE INDEX IF NOT EXISTS idx_surveys_route_geom ON public.surveys USING GIST(route_geom);

-- 8. GPS + 6-Axis IMU Telemetry Readings (with reading_id deduplication)
CREATE TABLE IF NOT EXISTS public.telemetry_readings (
  id BIGSERIAL PRIMARY KEY,
  reading_id TEXT NOT NULL,
  device_id TEXT NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  survey_id UUID REFERENCES public.surveys(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  location GEOGRAPHY(Point, 4326) NOT NULL,
  gps_accuracy_m NUMERIC(6,2),
  speed_kmh NUMERIC(6,2) NOT NULL CHECK (speed_kmh BETWEEN 0 AND 250),
  acceleration_x NUMERIC(8,4) NOT NULL CHECK (acceleration_x BETWEEN -80 AND 80),
  acceleration_y NUMERIC(8,4) NOT NULL CHECK (acceleration_y BETWEEN -80 AND 80),
  acceleration_z NUMERIC(8,4) NOT NULL CHECK (acceleration_z BETWEEN -80 AND 80),
  gyroscope_x NUMERIC(8,3) NOT NULL CHECK (gyroscope_x BETWEEN -1000 AND 1000),
  gyroscope_y NUMERIC(8,3) NOT NULL CHECK (gyroscope_y BETWEEN -1000 AND 1000),
  gyroscope_z NUMERIC(8,3) NOT NULL CHECK (gyroscope_z BETWEEN -1000 AND 1000),
  battery_pct SMALLINT,
  firmware_version TEXT,
  evidence_url TEXT,
  edge_detections_json JSONB,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (device_id, reading_id)
);

CREATE INDEX IF NOT EXISTS idx_telemetry_device_time ON public.telemetry_readings(device_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_survey_time ON public.telemetry_readings(survey_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_location ON public.telemetry_readings USING GIST(location);

-- 9. AI Models & Versions
CREATE TABLE IF NOT EXISTS public.ai_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  architecture TEXT NOT NULL DEFAULT 'YOLOv8n',
  version TEXT NOT NULL,
  supported_classes JSONB NOT NULL DEFAULT '["pothole"]'::jsonb,
  file_format TEXT NOT NULL DEFAULT 'PyTorch (.pt) — Server Only',
  weights_uri TEXT,
  input_resolution SMALLINT NOT NULL DEFAULT 640,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  trained_at TIMESTAMPTZ,
  evaluated BOOLEAN NOT NULL DEFAULT FALSE,
  evaluation_dataset TEXT,
  evaluation_sample_count INTEGER,
  precision_score NUMERIC(6,4),
  recall_score NUMERIC(6,4),
  map50_score NUMERIC(6,4),
  map5095_score NUMERIC(6,4),
  avg_latency_ms NUMERIC(8,2),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. AI Inference Jobs (Video & Batch)
CREATE TABLE IF NOT EXISTS public.ai_inference_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type TEXT NOT NULL CHECK (job_type IN ('video', 'batch', 'image')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'model_not_configured')),
  model_id TEXT REFERENCES public.ai_models(id) ON DELETE SET NULL,
  source_filename TEXT NOT NULL,
  progress_pct SMALLINT NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  total_items INTEGER NOT NULL DEFAULT 0,
  processed_items INTEGER NOT NULL DEFAULT 0,
  raw_detections_count INTEGER NOT NULL DEFAULT 0,
  unique_tracks_count INTEGER NOT NULL DEFAULT 0,
  avg_inference_ms NUMERIC(8,2),
  result_payload_json JSONB,
  error_message TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_jobs_status ON public.ai_inference_jobs(status, created_at DESC);

-- 11. Evidence Media Assets (Supabase Storage references)
CREATE TABLE IF NOT EXISTS public.evidence_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_name TEXT NOT NULL DEFAULT 'evidence-media',
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size > 0),
  sha256 TEXT,
  width_px INTEGER,
  height_px INTEGER,
  exif_latitude DOUBLE PRECISION,
  exif_longitude DOUBLE PRECISION,
  captured_at TIMESTAMPTZ,
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Uploaded CSV/JSON Datasets History
CREATE TABLE IF NOT EXISTS public.data_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  filename TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('csv', 'json', 'manual', 'simulator')),
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  uploaded_by_name TEXT NOT NULL,
  total_records INTEGER NOT NULL DEFAULT 0,
  valid_records INTEGER NOT NULL DEFAULT 0,
  warning_records INTEGER NOT NULL DEFAULT 0,
  duplicate_records INTEGER NOT NULL DEFAULT 0,
  imported_incidents_count INTEGER NOT NULL DEFAULT 0,
  imported_readings_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'partial', 'failed')),
  row_errors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Incidents & Defect Classifications
CREATE TABLE IF NOT EXISTS public.incidents (
  id TEXT PRIMARY KEY,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  defect_type TEXT NOT NULL,
  category defect_category_enum NOT NULL DEFAULT 'pothole',
  road_segment_id TEXT REFERENCES public.road_segments(id) ON DELETE SET NULL,
  road_segment_name TEXT NOT NULL DEFAULT '',
  locality TEXT NOT NULL DEFAULT 'RNSIT & Channasandra',
  severity incident_severity_enum NOT NULL DEFAULT 'moderate',
  location GEOGRAPHY(Point, 4326) NOT NULL,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  raw_latitude DOUBLE PRECISION,
  raw_longitude DOUBLE PRECISION,
  gps_accuracy_m NUMERIC(6,2),
  iri_score NUMERIC(6,2),
  depth_mm NUMERIC(7,2),
  affected_area_sqm NUMERIC(8,2),
  yolo_confidence NUMERIC(5,4) CHECK (yolo_confidence IS NULL OR yolo_confidence BETWEEN 0 AND 1),
  yolo_model_version TEXT,
  vehicle_speed_kmh NUMERIC(6,2),
  accelerometer_peak_g NUMERIC(6,3),
  accelerometer_x NUMERIC(6,3),
  accelerometer_y NUMERIC(6,3),
  accelerometer_z NUMERIC(6,3),
  original_image_url TEXT,
  annotated_image_url TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('seed', 'csv-import', 'json-import', 'manual', 'simulator', 'ai-vision')),
  survey_id UUID REFERENCES public.surveys(id) ON DELETE SET NULL,
  device_id TEXT REFERENCES public.devices(id) ON DELETE SET NULL,
  upload_id UUID REFERENCES public.data_uploads(id) ON DELETE SET NULL,
  review_status review_status_enum NOT NULL DEFAULT 'unreviewed',
  maintenance_status maintenance_status_enum NOT NULL DEFAULT 'open',
  merged_into_id TEXT REFERENCES public.incidents(id) ON DELETE SET NULL,
  recommended_action TEXT DEFAULT '',
  summary TEXT DEFAULT '',
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_incidents_location ON public.incidents USING GIST(location);
CREATE INDEX IF NOT EXISTS idx_incidents_road ON public.incidents(road_segment_id);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON public.incidents(review_status, maintenance_status, severity);

-- 14. AI Detections & Bounding Boxes (raw records preserved separately from published incidents)
CREATE TABLE IF NOT EXISTS public.ai_detections (
  id TEXT PRIMARY KEY,
  job_id UUID REFERENCES public.ai_inference_jobs(id) ON DELETE SET NULL,
  model_id TEXT REFERENCES public.ai_models(id) ON DELETE SET NULL,
  model_version TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('image', 'video', 'batch', 'live', 'device-sim', 'edge-device')),
  source_filename TEXT,
  device_id TEXT REFERENCES public.devices(id) ON DELETE SET NULL,
  survey_id UUID REFERENCES public.surveys(id) ON DELETE SET NULL,
  road_segment_id TEXT REFERENCES public.road_segments(id) ON DELETE SET NULL,
  defect_class defect_category_enum NOT NULL DEFAULT 'pothole',
  class_label TEXT NOT NULL DEFAULT 'pothole',
  confidence NUMERIC(5,4) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  bbox_x NUMERIC(8,2) NOT NULL,
  bbox_y NUMERIC(8,2) NOT NULL,
  bbox_width NUMERIC(8,2) NOT NULL,
  bbox_height NUMERIC(8,2) NOT NULL,
  image_width INTEGER NOT NULL,
  image_height INTEGER NOT NULL,
  original_asset_id UUID REFERENCES public.evidence_assets(id) ON DELETE SET NULL,
  annotated_asset_id UUID REFERENCES public.evidence_assets(id) ON DELETE SET NULL,
  original_image_url TEXT,
  annotated_image_url TEXT,
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  location GEOGRAPHY(Point, 4326),
  gps_accuracy_m NUMERIC(6,2),
  gps_source TEXT NOT NULL DEFAULT 'unlocated' CHECK (gps_source IN ('unlocated', 'exif', 'device-sync', 'gps-log', 'manual-map')),
  vehicle_speed_kmh NUMERIC(6,2),
  accelerometer_x NUMERIC(6,3),
  accelerometer_y NUMERIC(6,3),
  accelerometer_z NUMERIC(6,3),
  estimated_severity incident_severity_enum NOT NULL DEFAULT 'moderate',
  review_status detection_review_status_enum NOT NULL DEFAULT 'pending',
  review_notes TEXT DEFAULT '',
  merged_into_id TEXT REFERENCES public.ai_detections(id) ON DELETE SET NULL,
  duplicate_count INTEGER NOT NULL DEFAULT 1,
  track_id TEXT,
  frame_timestamp_sec NUMERIC(8,2),
  inference_time_ms NUMERIC(8,2),
  published_incident_id TEXT REFERENCES public.incidents(id) ON DELETE SET NULL,
  is_demo_output BOOLEAN NOT NULL DEFAULT FALSE,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_detections_status ON public.ai_detections(review_status, gps_source);
CREATE INDEX IF NOT EXISTS idx_ai_detections_location ON public.ai_detections USING GIST(location);

-- 15. Maintenance Work Orders
CREATE TABLE IF NOT EXISTS public.maintenance_work_orders (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  road_segment_id TEXT REFERENCES public.road_segments(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('urgent', 'high', 'medium', 'low')),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'scheduled', 'in-progress', 'completed', 'verified')),
  assigned_personnel TEXT NOT NULL DEFAULT '',
  scheduled_date DATE,
  completed_date DATE,
  estimated_cost_inr NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (estimated_cost_inr >= 0),
  actual_cost_inr NUMERIC(12,2) CHECK (actual_cost_inr IS NULL OR actual_cost_inr >= 0),
  before_image_url TEXT,
  after_image_url TEXT,
  notes TEXT DEFAULT '',
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_maintenance_incident ON public.maintenance_work_orders(incident_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_status ON public.maintenance_work_orders(status, priority);

-- 16. Repair Verification Log
CREATE TABLE IF NOT EXISTS public.repair_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  work_order_id TEXT NOT NULL REFERENCES public.maintenance_work_orders(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  verified_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  verified_by_name TEXT NOT NULL,
  after_asset_id UUID REFERENCES public.evidence_assets(id) ON DELETE SET NULL,
  passed BOOLEAN NOT NULL DEFAULT TRUE,
  field_notes TEXT DEFAULT '',
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Prediction History (experimental vs calibrated explicitly marked)
CREATE TABLE IF NOT EXISTS public.prediction_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  road_segment_id TEXT NOT NULL REFERENCES public.road_segments(id) ON DELETE CASCADE,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_calibrated BOOLEAN NOT NULL DEFAULT FALSE,
  model_tag TEXT NOT NULL DEFAULT 'rule-based-experimental-v1',
  current_health_score SMALLINT,
  projected_30d_health SMALLINT,
  projected_90d_health SMALLINT,
  projected_180d_health SMALLINT,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('critical', 'high', 'moderate', 'low')),
  contributing_factors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommended_action TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_prediction_history_road ON public.prediction_history(road_segment_id, computed_at DESC);

-- 18. Immutable Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL,
  actor_role user_role_enum NOT NULL DEFAULT 'viewer',
  category TEXT NOT NULL CHECK (category IN ('auth', 'import', 'device', 'survey', 'incident', 'maintenance', 'vision', 'system')),
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  detail TEXT DEFAULT '',
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_category ON public.audit_logs(category, created_at DESC);

-- Attach updated_at triggers
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'organizations', 'users', 'road_segments', 'devices', 'surveys',
    'ai_models', 'ai_inference_jobs', 'incidents', 'ai_detections',
    'maintenance_work_orders'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;
