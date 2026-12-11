import type { DefectCategory, IncidentSeverity } from './roadpulse';

export type InferenceAdapterMode =
  | 'mock-demo'
  | 'remote-fastapi'
  | 'browser-onnx';

export type HardwareInferenceArchitecture =
  | 'edge-on-device'
  | 'remote-server';

export type DetectionReviewStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'merged'
  | 'published';

export type DetectionGpsSource =
  | 'unlocated'
  | 'exif'
  | 'device-sync'
  | 'gps-log'
  | 'manual-map';

export interface BoundingBoxPx {
  x: number; // left pixel in original image
  y: number; // top pixel in original image
  width: number; // width in original image pixels
  height: number; // height in original image pixels
}

export interface RawBoxPrediction {
  classId: number;
  className: string;
  defectClass: DefectCategory;
  confidence: number; // 0..1 model confidence (strictly separate from severity)
  bbox: BoundingBoxPx;
}

export interface DetectionRecord {
  id: string;
  modelVersion: string;
  inferenceMode: InferenceAdapterMode;
  isDemoOutput: boolean;
  sourceType: 'image' | 'video' | 'batch' | 'live' | 'device-sim';
  sourceFilename?: string;
  deviceId: string | null;
  surveyId: string | null;
  roadSegmentId: string | null;
  roadSegmentName?: string;
  timestamp: string; // ISO-8601
  defectClass: DefectCategory;
  classLabel: string;
  confidence: number; // 0..1 YOLOv8 confidence score (NOT severity)
  bbox: BoundingBoxPx;
  imageWidth: number;
  imageHeight: number;
  originalImageRef: string; // IndexedDB media key or inline data URL
  annotatedImageRef: string; // IndexedDB media key or inline data URL
  latitude: number | null;
  longitude: number | null;
  gpsAccuracyM: number | null;
  gpsSource: DetectionGpsSource;
  vehicleSpeedKmh: number | null;
  accelerometerX: number | null;
  accelerometerY: number | null;
  accelerometerZ: number | null;
  estimatedSeverity: IncidentSeverity; // Assigned separately by engineer or vibration heuristic
  reviewStatus: DetectionReviewStatus;
  reviewNotes?: string;
  mergedIntoId?: string;
  duplicateCount?: number;
  publishedIncidentId?: string;
  trackId?: string;
  frameTimestampSec?: number;
  inferenceTimeMs: number | null; // null if not measured by a real model
}

export interface FrameDetectionPacket {
  frameIndex: number;
  timestampSec: number;
  predictions: RawBoxPrediction[];
}

export interface TrackedObjectObservation {
  trackId: string;
  defectClass: DefectCategory;
  classLabel: string;
  firstTimestampSec: number;
  lastTimestampSec: number;
  frameCount: number;
  bestFrameIndex: number;
  bestTimestampSec: number;
  maxConfidence: number;
  avgConfidence: number;
  representativeBox: BoundingBoxPx;
  annotatedFrameUrl?: string;
  originalFrameUrl?: string;
}

export interface VideoDetectionJob {
  id: string;
  filename: string;
  createdAt: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progressPct: number;
  durationSec: number;
  fpsSampled: number;
  totalFramesSampled: number;
  processedFrames: number;
  rawFrameDetectionsCount: number;
  uniqueTracks: TrackedObjectObservation[];
  modelVersion: string;
  inferenceMode: InferenceAdapterMode;
  isDemoOutput: boolean;
  avgInferenceMs: number | null;
  remoteJobId?: string;
  errorMessage?: string;
}

export interface BatchImageItemResult {
  id: string;
  filename: string;
  imageWidth: number;
  imageHeight: number;
  originalImageUrl: string;
  annotatedImageUrl: string;
  predictions: RawBoxPrediction[];
  exifGps: { latitude: number; longitude: number } | null;
  inferenceTimeMs: number | null;
  status: 'completed' | 'error';
  errorMessage?: string;
}

export interface BatchDetectionJob {
  id: string;
  createdAt: string;
  status: 'processing' | 'completed' | 'failed';
  totalImages: number;
  processedImages: number;
  totalDetections: number;
  modelVersion: string;
  inferenceMode: InferenceAdapterMode;
  isDemoOutput: boolean;
  items: BatchImageItemResult[];
}

export interface ModelEvaluationMetrics {
  evaluated: boolean;
  datasetName: string | null;
  sampleCount: number | null;
  precision: number | null;
  recall: number | null;
  map50: number | null;
  map5095: number | null;
  avgLatencyMs: number | null;
  fpsEstimate: number | null;
}

export interface YoloModelProfile {
  id: string;
  name: string;
  architecture: string;
  version: string;
  supportedClasses: string[];
  fileFormat: 'PyTorch (.pt) — Server Only' | 'ONNX (.onnx) — Server / Web' | 'Mock Demo Pipeline';
  inputResolution: number; // e.g. 640
  connectionStatus: 'connected' | 'disconnected' | 'demo-only' | 'browser-loaded';
  trainingDate: string | null;
  evaluation: ModelEvaluationMetrics;
  notes: string;
}

export interface InferenceSettings {
  activeAdapter: InferenceAdapterMode;
  remoteApiUrl: string;
  confidenceThreshold: number; // default 0.5
  iouThreshold: number; // default 0.45
  inputResolution: 416 | 640 | 800;
  showBoundingBoxes: boolean;
  hardwareArchitecture: HardwareInferenceArchitecture;
  selectedModelId: string;
}

export interface VisionStoreState {
  version: number;
  detections: DetectionRecord[];
  videoJobs: VideoDetectionJob[];
  batchJobs: BatchDetectionJob[];
  settings: InferenceSettings;
  models: YoloModelProfile[];
}

export interface VisionAnalyticsSummary {
  totalDetections: number;
  verifiedOrPublished: number;
  pendingReview: number;
  unlocatedCount: number;
  rejectedCount: number;
  mergedDuplicatesCount: number;
  duplicateRatePct: number;
  confidenceBins: { range: string; count: number }[];
  detectionsBySurvey: { surveyId: string; label: string; count: number }[];
  detectionsByRoad: { roadId: string; label: string; count: number }[];
  detectionsOverTime: { label: string; detections: number; verified: number }[];
  realInferenceAvgMs: number | null;
  demoInferenceAvgMs: number | null;
  hasRealModelMetrics: boolean;
}
