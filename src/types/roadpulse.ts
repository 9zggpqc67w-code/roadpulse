export type RoadCondition =
  | 'healthy'
  | 'moderate'
  | 'severe'
  | 'critical'
  | 'unmonitored';

export type IncidentSeverity = 'critical' | 'severe' | 'moderate';

export type ExplorationMode = 'digital-twin' | 'satellite-twin' | 'google-3d';

export type NavSection = 'overview' | 'corridors' | 'incidents' | 'atmosphere';

export type LngLat = [number, number];

export type UserRole =
  | 'administrator'
  | 'field-operator'
  | 'maintenance-engineer'
  | 'viewer';

export interface DemoUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  organization: string;
  department: string;
  avatarInitials: string;
  lastLoginAt: string;
}

export type DefectCategory =
  | 'pothole'
  | 'surface-crack'
  | 'road-depression'
  | 'uneven-surface'
  | 'surface-deterioration'
  | 'other';

export type ReviewStatus = 'unreviewed' | 'verified' | 'rejected' | 'merged';

export type MaintenanceStatus =
  | 'open'
  | 'scheduled'
  | 'in-progress'
  | 'completed'
  | 'verified';

export interface RoadHealthPoint {
  date: string;
  healthScore: number;
  iri: number;
}

export interface RoadSegment {
  id: string;
  name: string;
  zone: string;
  condition: RoadCondition;
  roadClass: 'arterial' | 'collector' | 'local';
  iriScore: number; // International Roughness Index (m/km)
  lengthKm: number;
  lanes: number;
  lastScanLabel: string;
  coordinates: LngLat[];
  // Extended infrastructure inventory fields
  surfaceMaterial?: 'Bituminous Concrete' | 'Dense Bituminous Macadam' | 'Cement Concrete' | 'Mastic Asphalt';
  healthScore?: number; // 0 to 100
  historicalScores?: RoadHealthPoint[];
  lastSurveyDate?: string;
  lastMaintenanceDate?: string;
  avgDailyTraffic?: number;
  isSimulated?: boolean;
}

export interface RoadIncident {
  id: string;
  title: string;
  defectType:
    | 'Structural Pothole Cluster'
    | 'Alligator Fatigue Cracking'
    | 'Wheel Path Rutting'
    | 'Utility Chamber Subsidence'
    | 'Edge Shoulder Fracture'
    | 'Surface Delamination';
  corridorId: string;
  corridorName: string;
  locality: string;
  severity: IncidentSeverity;
  coordinates: LngLat; // Map-matched or display coordinates [lng, lat]
  rawCoordinates?: LngLat; // Preserved raw GPS reading [lng, lat] prior to map-matching
  iriScore: number;
  depthMm: number;
  affectedAreaSqm: number;
  confidencePct: number;
  detectedAt: string;
  recommendedAction: string;
  summary: string;
  // Extended platform management fields
  category?: DefectCategory;
  surveyId?: string;
  deviceId?: string;
  timestampIso?: string;
  imageUrl?: string;
  annotatedImageUrl?: string;
  detectionId?: string;
  yoloConfidencePct?: number;
  yoloModelVersion?: string;
  gpsAccuracyM?: number;
  vehicleSpeedKmh?: number;
  isDemoDetection?: boolean;
  accelerometerPeakG?: number;
  accelerometerX?: number;
  accelerometerY?: number;
  accelerometerZ?: number;
  estimatedDimensions?: string;
  reviewStatus?: ReviewStatus;
  maintenanceStatus?: MaintenanceStatus;
  mergedIntoId?: string;
  source?: 'seed' | 'csv-import' | 'json-import' | 'manual' | 'simulator' | 'ai-vision';
  isSimulated?: boolean;
}

export interface BuildingFootprint {
  id: string;
  ring: LngLat[];
  height: number;
  source: 'osm-live' | 'osm-seed';
}

export interface LandmarkPreset {
  id: string;
  name: string;
  subtitle: string;
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
}

export interface LayerControls {
  buildingOutlineIntensity: number; // 0 to 1.5
  roadIlluminationIntensity: number; // 0 to 1.5
  fogIntensity: number; // 0 to 1.2
  satelliteVisible: boolean;
  satelliteOpacity: number; // 0.15 to 1.0
  roadsVisible: boolean;
  incidentsVisible: boolean;
}

export interface CameraPose {
  lng: number;
  lat: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

export interface NetworkHealthSummary {
  healthIndex: number;
  monitoredKm: number;
  healthySharePct: number;
  criticalCount: number;
  severeCount: number;
  moderateCount: number;
  activeCorridors: number;
  avgIri: number;
}

export interface IntroFrameState {
  phase: 'bengaluru' | 'descent' | 'reveal' | 'complete';
  buildingReveal: number; // 0 -> 1
  roadFlowReveal: number; // 0 -> 1
  markersReveal: number; // 0 -> 1
  uiOpacity: number; // 0 -> 1
  taglineVisible: boolean;
}

/**
 * Future hardware-agnostic sensor reading contract.
 * Units:
 * - latitude / longitude: WGS84 decimal degrees
 * - speed: km/h
 * - accelerationX/Y/Z: m/s^2 (gravity ~9.81 on Z)
 * - gyroscopeX/Y/Z: deg/s
 * - timestamp: ISO-8601 UTC string
 */
export interface SensorReading {
  id: string;
  deviceId: string;
  surveyId: string;
  timestamp: string;
  latitude: number;
  longitude: number;
  speed: number;
  accelerationX: number;
  accelerationY: number;
  accelerationZ: number;
  gyroscopeX: number;
  gyroscopeY: number;
  gyroscopeZ: number;
  imageUrl?: string;
}

export type DeviceStatus = 'online' | 'syncing' | 'idle' | 'offline';

export interface DeviceActivityEntry {
  id: string;
  timestamp: string;
  event: string;
  detail: string;
}

export interface DeviceTransmissionEntry {
  id: string;
  timestamp: string;
  packets: number;
  sizeKb: number;
  latencyMs: number;
  status: 'acknowledged' | 'queued' | 'retrying';
}

export interface DeviceCameraCapture {
  id: string;
  timestamp: string;
  imageUrl: string;
  latitude: number;
  longitude: number;
  caption: string;
  flaggedCategory?: DefectCategory;
}

export interface Device {
  id: string;
  name: string;
  uniqueIdentifier: string;
  model: string;
  status: DeviceStatus;
  lastSyncAt: string;
  batteryPct: number;
  latitude: number;
  longitude: number;
  firmwareVersion: string;
  sensors: {
    camera: boolean;
    gps: boolean;
    accelerometer: boolean;
    gyroscope: boolean;
  };
  assignedRouteId: string;
  assignedRouteName: string;
  samplingHz: number;
  vehicleSpeedKmh: number;
  storageUsedPct: number;
  temperatureC: number;
  activityHistory: DeviceActivityEntry[];
  transmissionHistory: DeviceTransmissionEntry[];
  cameraCaptures: DeviceCameraCapture[];
}

export type SurveyStatus = 'planned' | 'active' | 'completed' | 'reviewed';

export interface Survey {
  id: string;
  title: string;
  area: string;
  roadSegmentId: string;
  roadSegmentName: string;
  deviceId: string;
  deviceName: string;
  operatorName: string;
  surveyDate: string;
  status: SurveyStatus;
  startLocation: string;
  endLocation: string;
  distanceKm: number;
  readingsCount: number;
  avgIri: number;
  detectedDefectIds: string[];
  routeCoordinates: LngLat[];
  notes: string;
}

export type MaintenancePriority = 'urgent' | 'high' | 'medium' | 'low';

export interface MaintenanceRecord {
  id: string;
  incidentId: string;
  incidentTitle: string;
  roadSegmentId: string;
  roadSegmentName: string;
  priority: MaintenancePriority;
  status: 'requested' | 'scheduled' | 'in-progress' | 'completed' | 'verified';
  assignedPersonnel: string;
  scheduledDate: string;
  completedDate?: string;
  estimatedCostInr: number;
  actualCostInr?: number;
  beforeImageUrl?: string;
  afterImageUrl?: string;
  notes: string;
  verifiedBy?: string;
}

export interface PredictionFactor {
  factor: string;
  weightPct: number;
  detail: string;
}

export interface Prediction {
  roadSegmentId: string;
  roadSegmentName: string;
  zone: string;
  currentHealthScore: number;
  currentIri: number;
  projected30dHealth: number;
  projected90dHealth: number;
  projected180dHealth: number;
  deteriorationRatePerMonth: number;
  riskLevel: 'critical' | 'high' | 'moderate' | 'low';
  priorityRank: number;
  remainingServiceMonths: number;
  recommendedAction: string;
  contributingFactors: PredictionFactor[];
}

export interface DataUpload {
  id: string;
  filename: string;
  format: 'csv' | 'json' | 'manual' | 'simulator';
  uploadedAt: string;
  uploadedBy: string;
  totalRecords: number;
  validRecords: number;
  warningRecords: number;
  duplicateRecords: number;
  importedIncidentsCount: number;
  importedReadingsCount: number;
  status: 'completed' | 'partial' | 'failed';
  notes: string;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  category: 'import' | 'device' | 'survey' | 'incident' | 'maintenance' | 'system';
  title: string;
  detail: string;
}

export interface MonitoringZone {
  id: string;
  name: string;
  description?: string;
  center: LngLat;
  radiusKm: 0.5 | 1 | 2 | 5;
  customBoundary?: LngLat[]; // Optional closed/open polygon vertices [lng, lat][]
  isDefault?: boolean;
  createdAt: string;
}

export interface GeocodingResult {
  id: string;
  name: string;
  displayName: string;
  category: string;
  coordinates: LngLat; // [lng, lat]
  bbox?: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  provider: 'coordinates' | 'local' | 'photon' | 'nominatim' | 'saved';
}

export interface SavedLocation {
  id: string;
  name: string;
  displayName: string;
  coordinates: LngLat;
  savedAt: string;
}

export interface PlatformDataState {
  version: number;
  roads: RoadSegment[];
  incidents: RoadIncident[];
  devices: Device[];
  sensorReadings: SensorReading[];
  surveys: Survey[];
  maintenanceRecords: MaintenanceRecord[];
  uploads: DataUpload[];
  activityLog: ActivityLogEntry[];
  monitoringZones: MonitoringZone[];
  activeZoneId: string;
  savedLocations: SavedLocation[];
  recentSearches: GeocodingResult[];
}
