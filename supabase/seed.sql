-- ============================================================================
-- RoadPulse — Seed Baseline Geography (RNSIT Campus & Channasandra, Bengaluru)
-- Note: Seeds ONLY geographic corridors & unregistered model placeholders.
-- Does NOT fabricate real road defects, IRI scores, or model evaluation metrics.
-- ============================================================================

INSERT INTO public.organizations (name, slug, city, region, default_radius_km)
VALUES (
  'RNSIT Smart Road Infrastructure Lab',
  'rnsit-roadpulse',
  'Bengaluru',
  'Karnataka 560098, India',
  2.00
)
ON CONFLICT (slug) DO NOTHING;

-- Baseline unmonitored RNSIT & Channasandra corridors (real WGS84 road geometry)
INSERT INTO public.road_segments (
  id, name, zone, road_class, condition, surface_material, lanes, length_km,
  geom, coordinates_json, is_simulated
)
VALUES
  (
    'rnsit-ring-road',
    'RNSIT Campus Internal Ring Road',
    'RNSIT Campus',
    'local',
    'unmonitored',
    'Bituminous Concrete',
    2,
    0.82,
    ST_GeogFromText('SRID=4326;LINESTRING(77.5171 12.9022, 77.5184 12.9026, 77.5197 12.9021, 77.5194 12.9009, 77.5176 12.9011)'),
    '[[77.5171,12.9022],[77.5184,12.9026],[77.5197,12.9021],[77.5194,12.9009],[77.5176,12.9011]]'::jsonb,
    FALSE
  ),
  (
    'dr-vishnuvardhan-rd',
    'Dr. Vishnuvardhan Road',
    'Channasandra · RR Nagar',
    'arterial',
    'unmonitored',
    'Dense Bituminous Macadam',
    4,
    2.45,
    ST_GeogFromText('SRID=4326;LINESTRING(77.5112 12.8981, 77.5156 12.9001, 77.5184 12.9018, 77.5229 12.9044, 77.5274 12.9069)'),
    '[[77.5112,12.8981],[77.5156,12.9001],[77.5184,12.9018],[77.5229,12.9044],[77.5274,12.9069]]'::jsonb,
    FALSE
  ),
  (
    'uttarahalli-main-rd',
    'Uttarahalli Main Road',
    'Channasandra · Uttarahalli',
    'arterial',
    'unmonitored',
    'Bituminous Concrete',
    4,
    2.10,
    ST_GeogFromText('SRID=4326;LINESTRING(77.5141 12.8942, 77.5189 12.8976, 77.5215 12.8994, 77.5262 12.9022)'),
    '[[77.5141,12.8942],[77.5189,12.8976],[77.5215,12.8994],[77.5262,12.9022]]'::jsonb,
    FALSE
  ),
  (
    'rns-farms-rd',
    'RNS Farms Road',
    'Channasandra',
    'collector',
    'unmonitored',
    'Bituminous Concrete',
    2,
    1.15,
    ST_GeogFromText('SRID=4326;LINESTRING(77.5162 12.9014, 77.5151 12.9042, 77.5145 12.9071)'),
    '[[77.5162,12.9014],[77.5151,12.9042],[77.5145,12.9071]]'::jsonb,
    FALSE
  )
ON CONFLICT (id) DO NOTHING;

-- Baseline YOLOv8 Model Registry Entries (untrained — evaluated=FALSE, zero fabricated metrics)
INSERT INTO public.ai_models (
  id, name, architecture, version, supported_classes, file_format,
  input_resolution, is_active, evaluated, notes
)
VALUES
  (
    'yolov8n-pothole-v1',
    'RoadPulse YOLOv8n Pothole Detector',
    'YOLOv8n (Lightweight Deployment)',
    '1.0.0-untrained',
    '["pothole"]'::jsonb,
    'PyTorch (.pt) — Server Only',
    640,
    TRUE,
    FALSE,
    'Initial lightweight pothole model slot. Train weights via training/train_yolov8.py and configure YOLO_WEIGHTS_PATH.'
  ),
  (
    'yolov8s-pothole-v1',
    'RoadPulse YOLOv8s Higher-Accuracy Pothole Detector',
    'YOLOv8s',
    '1.0.0-untrained',
    '["pothole"]'::jsonb,
    'PyTorch (.pt) — Server Only',
    640,
    FALSE,
    FALSE,
    'Optional higher-accuracy model slot for GPU/dedicated inference workers.'
  )
ON CONFLICT (id) DO NOTHING;
