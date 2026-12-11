-- ============================================================================
-- RoadPulse — Migration 002: Supabase RLS Policies, Auth Sync Trigger & Storage
-- ============================================================================

-- Helper: Look up authenticated caller's server-assigned role
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role_enum
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT COALESCE(
    (SELECT role FROM public.users WHERE id = auth.uid() AND is_active = TRUE),
    'viewer'::user_role_enum
  );
$$;

-- Automatically create a public.users profile row when a Supabase Auth user signs up.
-- Security rule: New signups ALWAYS default to 'viewer' unless promoted by an Administrator.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
  v_initials TEXT;
BEGIN
  v_name := COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1));
  v_initials := UPPER(LEFT(v_name, 2));

  INSERT INTO public.users (id, email, full_name, role, department, avatar_initials, email_verified)
  VALUES (
    NEW.id,
    LOWER(NEW.email),
    v_name,
    'viewer',
    COALESCE(NEW.raw_user_meta_data->>'department', 'Operations'),
    v_initials,
    (NEW.email_confirmed_at IS NOT NULL)
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    email_verified = (NEW.email_confirmed_at IS NOT NULL),
    updated_at = NOW();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Enable Row Level Security on all tables
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.road_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.road_condition_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.surveys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_inference_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_detections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repair_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prediction_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Users: Read own profile (or all profiles for Administrators).
-- Users cannot self-escalate their role column; only Administrators may modify roles.
DROP POLICY IF EXISTS users_select_self_or_admin ON public.users;
CREATE POLICY users_select_self_or_admin ON public.users
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.current_user_role() = 'administrator');

DROP POLICY IF EXISTS users_update_self_profile ON public.users;
CREATE POLICY users_update_self_profile ON public.users
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid() AND role = (SELECT role FROM public.users WHERE id = auth.uid()));

DROP POLICY IF EXISTS users_admin_all ON public.users;
CREATE POLICY users_admin_all ON public.users
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'administrator');

-- Device API keys: strictly Administrator only (FastAPI service role validates hardware keys)
DROP POLICY IF EXISTS device_keys_admin_only ON public.device_api_keys;
CREATE POLICY device_keys_admin_only ON public.device_api_keys
  FOR ALL TO authenticated
  USING (public.current_user_role() = 'administrator');

-- Operational read access for all authenticated users (Viewer+)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'organizations', 'road_segments', 'road_condition_measurements',
    'devices', 'surveys', 'telemetry_readings', 'ai_models',
    'ai_inference_jobs', 'ai_detections', 'incidents', 'data_uploads',
    'evidence_assets', 'maintenance_work_orders', 'repair_verifications',
    'prediction_history'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_read_authenticated ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_read_authenticated ON public.%I FOR SELECT TO authenticated USING (TRUE);',
      tbl, tbl
    );
  END LOOP;
END $$;

-- Field Operator + Administrator write policies (surveys, uploads, incidents, detections)
DROP POLICY IF EXISTS surveys_operator_write ON public.surveys;
CREATE POLICY surveys_operator_write ON public.surveys
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('administrator', 'field-operator'))
  WITH CHECK (public.current_user_role() IN ('administrator', 'field-operator'));

DROP POLICY IF EXISTS incidents_ops_write ON public.incidents;
CREATE POLICY incidents_ops_write ON public.incidents
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('administrator', 'field-operator', 'maintenance-engineer'))
  WITH CHECK (public.current_user_role() IN ('administrator', 'field-operator', 'maintenance-engineer'));

DROP POLICY IF EXISTS maintenance_engineer_write ON public.maintenance_work_orders;
CREATE POLICY maintenance_engineer_write ON public.maintenance_work_orders
  FOR ALL TO authenticated
  USING (public.current_user_role() IN ('administrator', 'maintenance-engineer'))
  WITH CHECK (public.current_user_role() IN ('administrator', 'maintenance-engineer'));

DROP POLICY IF EXISTS repair_verifications_write ON public.repair_verifications;
CREATE POLICY repair_verifications_write ON public.repair_verifications
  FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() IN ('administrator', 'maintenance-engineer'));

-- Audit logs: append-only for authenticated users, readable by Administrators
DROP POLICY IF EXISTS audit_logs_admin_read ON public.audit_logs;
CREATE POLICY audit_logs_admin_read ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.current_user_role() = 'administrator');

DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
CREATE POLICY audit_logs_insert ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (actor_id = auth.uid());

-- Supabase Storage Buckets (private by default — served via signed URLs)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('evidence-media', 'evidence-media', FALSE, 157286400, ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']),
  ('ai-annotations', 'ai-annotations', FALSE, 20971520, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('maintenance-photos', 'maintenance-photos', FALSE, 15728640, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('survey-uploads', 'survey-uploads', FALSE, 26214400, ARRAY['text/csv', 'application/json'])
ON CONFLICT (id) DO NOTHING;

-- Storage RLS: Authenticated users can read signed objects; operators/engineers/admins can upload
DROP POLICY IF EXISTS storage_authenticated_read ON storage.objects;
CREATE POLICY storage_authenticated_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('evidence-media', 'ai-annotations', 'maintenance-photos', 'survey-uploads'));

DROP POLICY IF EXISTS storage_ops_insert ON storage.objects;
CREATE POLICY storage_ops_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('evidence-media', 'ai-annotations', 'maintenance-photos', 'survey-uploads')
    AND public.current_user_role() IN ('administrator', 'field-operator', 'maintenance-engineer')
  );
