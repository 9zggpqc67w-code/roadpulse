import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type {
  DefectCategory,
  IncidentSeverity,
  RoadIncident,
  UserRole,
} from '../types/roadpulse';
import type {
  BatchDetectionJob,
  DetectionRecord,
  InferenceSettings,
  VideoDetectionJob,
  VisionAnalyticsSummary,
  VisionStoreState,
  YoloModelProfile,
} from '../types/vision';
import { useRoadPulse } from './RoadPulseContext';
import {
  clearVisionStateInDb,
  loadVisionMediaDataUrl,
  loadVisionStateFromDb,
  saveVisionMediaDataUrl,
  saveVisionStateToDb,
} from '../services/visionIndexedDb';
import {
  onnxBrowserInferenceAdapter,
  remoteInferenceAdapter,
  type ServerHealthResponse,
} from '../services/inferenceService';
import { computeVisionAnalytics } from '../utils/yoloMath';
import { getDemoRoadSamples, renderAnnotatedImageToDataUrl } from '../utils/visionCanvas';
import { snapPointToRoadSegments } from '../utils/geoMath';

const VISION_STORE_VERSION = 1;

function createInitialModels(): YoloModelProfile[] {
  return [
    {
      id: 'yolov8s-pothole-server',
      name: 'RoadPulse YOLOv8s Pothole Detector',
      architecture: 'YOLOv8s (CSPDarknet + PANet)',
      version: '1.0.0-custom',
      supportedClasses: ['pothole', 'crack', 'rutting', 'surface-damage'],
      fileFormat: 'PyTorch (.pt) — Server Only',
      inputResolution: 640,
      connectionStatus: 'disconnected',
      trainingDate: null,
      evaluation: {
        evaluated: false,
        datasetName: null,
        sampleCount: null,
        precision: null,
        recall: null,
        map50: null,
        map5095: null,
        avgLatencyMs: null,
        fpsEstimate: null,
      },
      notes:
        'Connect your custom-trained .pt weights via the Python FastAPI server (POST /api/ai/detect/image). Evaluation metrics remain hidden until validated on a labelled dataset.',
    },
    {
      id: 'yolov8n-edge-onnx',
      name: 'RoadPulse YOLOv8n Edge / Browser ONNX',
      architecture: 'YOLOv8n (Lightweight Nano)',
      version: '1.0.0-onnx',
      supportedClasses: ['pothole', 'crack'],
      fileFormat: 'ONNX (.onnx) — Server / Web',
      inputResolution: 640,
      connectionStatus: 'disconnected',
      trainingDate: null,
      evaluation: {
        evaluated: false,
        datasetName: null,
        sampleCount: null,
        precision: null,
        recall: null,
        map50: null,
        map5095: null,
        avgLatencyMs: null,
        fpsEstimate: null,
      },
      notes:
        'Exported via `yolo export model=best.pt format=onnx imgsz=640`. Suitable for Raspberry Pi / Jetson edge nodes or browser ONNX Runtime Web.',
    },
    {
      id: 'yolov8-demo-preview',
      name: 'Demonstration Preview Pipeline',
      architecture: 'YOLOv8 Interface Preview (No Weights)',
      version: 'demo-preview',
      supportedClasses: ['pothole', 'crack'],
      fileFormat: 'Mock Demo Pipeline',
      inputResolution: 640,
      connectionStatus: 'demo-only',
      trainingDate: null,
      evaluation: {
        evaluated: false,
        datasetName: null,
        sampleCount: null,
        precision: null,
        recall: null,
        map50: null,
        map5095: null,
        avgLatencyMs: null,
        fpsEstimate: null,
      },
      notes:
        'Clearly labelled demonstration pipeline for testing annotation overlays, review queues, GPS syncing, and Digital Twin publishing before connecting trained weights.',
    },
  ];
}

function createInitialSettings(): InferenceSettings {
  const envUrl = (import.meta.env.VITE_INFERENCE_API_URL as string | undefined) ?? '';
  return {
    activeAdapter: envUrl.trim() ? 'remote-fastapi' : 'mock-demo',
    remoteApiUrl: envUrl.trim(),
    confidenceThreshold: 0.5,
    iouThreshold: 0.45,
    inputResolution: 640,
    showBoundingBoxes: true,
    hardwareArchitecture: 'edge-on-device',
    selectedModelId: 'yolov8-demo-preview',
  };
}

async function createSeedDetections(): Promise<DetectionRecord[]> {
  const samples = getDemoRoadSamples();
  const s1 = samples[0];
  const s2 = samples[1];
  const s3 = samples[2];

  const [ann1, ann2, ann3] = await Promise.all([
    renderAnnotatedImageToDataUrl(
      s1.dataUrl,
      [
        {
          classId: 0,
          className: 'pothole',
          defectClass: 'pothole',
          confidence: 0.91,
          bbox: { x: 174, y: 264, width: 186, height: 110 },
        },
      ],
      { showBoxes: true, isDemoOutput: true, modelLabel: 'yolov8-demo-preview' }
    ),
    renderAnnotatedImageToDataUrl(
      s2.dataUrl,
      [
        {
          classId: 0,
          className: 'pothole',
          defectClass: 'pothole',
          confidence: 0.87,
          bbox: { x: 294, y: 274, width: 202, height: 118 },
        },
      ],
      { showBoxes: true, isDemoOutput: true, modelLabel: 'yolov8-demo-preview' }
    ),
    renderAnnotatedImageToDataUrl(
      s3.dataUrl,
      [
        {
          classId: 0,
          className: 'pothole',
          defectClass: 'pothole',
          confidence: 0.83,
          bbox: { x: 414, y: 288, width: 168, height: 104 },
        },
      ],
      { showBoxes: true, isDemoOutput: true, modelLabel: 'yolov8-demo-preview' }
    ),
  ]);

  const now = Date.now();
  return [
    {
      id: 'DET-DEMO-101',
      modelVersion: 'yolov8-demo-preview',
      inferenceMode: 'mock-demo',
      isDemoOutput: true,
      sourceType: 'image',
      sourceFilename: s1.filename,
      deviceId: 'DEV-RNSIT-01',
      surveyId: 'SRV-2026-041',
      roadSegmentId: 'dr-vishnuvardhan-rd',
      roadSegmentName: 'Dr. Vishnuvardhan Road',
      timestamp: new Date(now - 1000 * 60 * 52).toISOString(),
      defectClass: 'pothole',
      classLabel: 'pothole',
      confidence: 0.91,
      bbox: { x: 174, y: 264, width: 186, height: 110 },
      imageWidth: 800,
      imageHeight: 500,
      originalImageRef: s1.dataUrl,
      annotatedImageRef: ann1.annotatedUrl,
      latitude: 12.90184,
      longitude: 77.51862,
      gpsAccuracyM: 2.8,
      gpsSource: 'device-sync',
      vehicleSpeedKmh: 28.4,
      accelerometerX: 0.14,
      accelerometerY: -0.09,
      accelerometerZ: 2.18,
      estimatedSeverity: 'severe',
      reviewStatus: 'pending',
      reviewNotes: 'Demo detection near RNSIT Main Gate awaiting engineer verification.',
      inferenceTimeMs: null,
    },
    {
      id: 'DET-DEMO-102',
      modelVersion: 'yolov8-demo-preview',
      inferenceMode: 'mock-demo',
      isDemoOutput: true,
      sourceType: 'image',
      sourceFilename: s2.filename,
      deviceId: 'DEV-RNSIT-02',
      surveyId: 'SRV-2026-041',
      roadSegmentId: 'uttarahalli-main-rd',
      roadSegmentName: 'Uttarahalli Main Road',
      timestamp: new Date(now - 1000 * 60 * 35).toISOString(),
      defectClass: 'pothole',
      classLabel: 'pothole',
      confidence: 0.87,
      bbox: { x: 294, y: 274, width: 202, height: 118 },
      imageWidth: 800,
      imageHeight: 500,
      originalImageRef: s2.dataUrl,
      annotatedImageRef: ann2.annotatedUrl,
      latitude: 12.89942,
      longitude: 77.52145,
      gpsAccuracyM: 3.4,
      gpsSource: 'exif',
      vehicleSpeedKmh: 34.1,
      accelerometerX: 0.19,
      accelerometerY: 0.11,
      accelerometerZ: 2.46,
      estimatedSeverity: 'critical',
      reviewStatus: 'pending',
      reviewNotes: 'High-impact vertical spike observed alongside visual pothole detection.',
      inferenceTimeMs: null,
    },
    {
      id: 'DET-DEMO-103',
      modelVersion: 'yolov8-demo-preview',
      inferenceMode: 'mock-demo',
      isDemoOutput: true,
      sourceType: 'image',
      sourceFilename: s3.filename,
      deviceId: null,
      surveyId: null,
      roadSegmentId: null,
      timestamp: new Date(now - 1000 * 60 * 14).toISOString(),
      defectClass: 'pothole',
      classLabel: 'pothole',
      confidence: 0.83,
      bbox: { x: 414, y: 288, width: 168, height: 104 },
      imageWidth: 800,
      imageHeight: 500,
      originalImageRef: s3.dataUrl,
      annotatedImageRef: ann3.annotatedUrl,
      latitude: null,
      longitude: null,
      gpsAccuracyM: null,
      gpsSource: 'unlocated',
      vehicleSpeedKmh: null,
      accelerometerX: null,
      accelerometerY: null,
      accelerometerZ: null,
      estimatedSeverity: 'moderate',
      reviewStatus: 'pending',
      reviewNotes: 'No EXIF GPS or device sync present. Held in Unlocated Queue until coordinates are assigned.',
      inferenceTimeMs: null,
    },
  ];
}

function createInitialVisionState(): VisionStoreState {
  return {
    version: VISION_STORE_VERSION,
    detections: [],
    videoJobs: [],
    batchJobs: [],
    settings: createInitialSettings(),
    models: createInitialModels(),
  };
}

function mapDefectClassToTitle(defectClass: DefectCategory): RoadIncident['defectType'] {
  switch (defectClass) {
    case 'pothole':
      return 'Structural Pothole Cluster';
    case 'surface-crack':
      return 'Alligator Fatigue Cracking';
    case 'road-depression':
      return 'Wheel Path Rutting';
    case 'uneven-surface':
      return 'Utility Chamber Subsidence';
    case 'surface-deterioration':
      return 'Surface Delamination';
    default:
      return 'Edge Shoulder Fracture';
  }
}

interface VisionContextValue {
  state: VisionStoreState;
  hydrated: boolean;
  analytics: VisionAnalyticsSummary;
  mediaCache: Record<string, string>;
  resolveMediaUrl: (ref: string) => string;
  addDetections: (records: DetectionRecord[]) => Promise<void>;
  updateDetection: (id: string, patch: Partial<DetectionRecord>) => void;
  acceptDetection: (id: string) => void;
  rejectDetection: (id: string, reason?: string) => void;
  mergeDetections: (sourceId: string, targetId: string) => void;
  publishDetectionToTwin: (
    id: string,
    actor: string,
    role: UserRole
  ) => { ok: boolean; incidentId?: string; error?: string };
  addVideoJob: (job: VideoDetectionJob) => void;
  updateVideoJob: (id: string, patch: Partial<VideoDetectionJob>) => void;
  addBatchJob: (job: BatchDetectionJob) => void;
  updateSettings: (patch: Partial<InferenceSettings>) => void;
  testRemoteServerConnection: (urlOverride?: string) => Promise<ServerHealthResponse>;
  registerBrowserOnnxModel: (
    file: File
  ) => Promise<{ ok: boolean; message: string; runtimeReady: boolean }>;
  simulateHardwareVisionPacket: (actor?: string) => Promise<DetectionRecord>;
  resetVisionWorkspace: () => Promise<void>;
}

const VisionContext = createContext<VisionContextValue | null>(null);

export function VisionProvider({ children }: { children: ReactNode }) {
  const { state: platformState, addIncident, activeZone } = useRoadPulse();
  const [state, setState] = useState<VisionStoreState>(() => createInitialVisionState());
  const [hydrated, setHydrated] = useState(false);
  const [mediaCache, setMediaCache] = useState<Record<string, string>>({});
  const saveTimerRef = useRef<number | null>(null);

  // Hydrate state + seed initial demonstration records if store is empty
  useEffect(() => {
    let active = true;
    (async () => {
      const saved = await loadVisionStateFromDb();
      if (!active) return;

      if (saved && saved.version === VISION_STORE_VERSION) {
        setState(saved);
        // Pre-resolve any IndexedDB media: references into memory cache
        const refs = new Set<string>();
        for (const d of saved.detections) {
          if (d.originalImageRef.startsWith('media:')) refs.add(d.originalImageRef);
          if (d.annotatedImageRef.startsWith('media:')) refs.add(d.annotatedImageRef);
        }
        const entries: Record<string, string> = {};
        await Promise.all(
          Array.from(refs).map(async (ref) => {
            const url = await loadVisionMediaDataUrl(ref);
            if (url) entries[ref] = url;
          })
        );
        if (active && Object.keys(entries).length > 0) {
          setMediaCache((prev) => ({ ...prev, ...entries }));
        }
      } else {
        const seeded = await createSeedDetections();
        if (!active) return;
        const initial: VisionStoreState = {
          ...createInitialVisionState(),
          detections: seeded,
        };
        setState(initial);
      }
      if (active) setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Debounced IndexedDB persistence
  useEffect(() => {
    if (!hydrated) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      void saveVisionStateToDb(state);
    }, 350);
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [state, hydrated]);

  const resolveMediaUrl = useCallback(
    (ref: string): string => {
      if (!ref) return '';
      if (ref.startsWith('media:')) {
        return mediaCache[ref] ?? '';
      }
      return ref;
    },
    [mediaCache]
  );

  const addDetections = useCallback(async (records: DetectionRecord[]) => {
    if (records.length === 0) return;
    const nextCache: Record<string, string> = {};
    const persistedRecords = await Promise.all(
      records.map(async (rec) => {
        let origRef = rec.originalImageRef;
        let annRef = rec.annotatedImageRef;
        if (origRef.startsWith('data:')) {
          const key = await saveVisionMediaDataUrl(`${rec.id}-orig`, origRef);
          nextCache[key] = origRef;
          origRef = key;
        }
        if (annRef.startsWith('data:')) {
          const key = await saveVisionMediaDataUrl(`${rec.id}-ann`, annRef);
          nextCache[key] = annRef;
          annRef = key;
        }
        return {
          ...rec,
          originalImageRef: origRef,
          annotatedImageRef: annRef,
        };
      })
    );

    if (Object.keys(nextCache).length > 0) {
      setMediaCache((prev) => ({ ...prev, ...nextCache }));
    }

    setState((prev) => ({
      ...prev,
      detections: [...persistedRecords, ...prev.detections],
    }));
  }, []);

  const updateDetection = useCallback((id: string, patch: Partial<DetectionRecord>) => {
    setState((prev) => ({
      ...prev,
      detections: prev.detections.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
  }, []);

  const acceptDetection = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      detections: prev.detections.map((d) =>
        d.id === id ? { ...d, reviewStatus: 'accepted' } : d
      ),
    }));
  }, []);

  const rejectDetection = useCallback((id: string, reason?: string) => {
    setState((prev) => ({
      ...prev,
      detections: prev.detections.map((d) =>
        d.id === id
          ? {
              ...d,
              reviewStatus: 'rejected',
              reviewNotes: reason ?? d.reviewNotes ?? 'Marked as false positive during review.',
            }
          : d
      ),
    }));
  }, []);

  const mergeDetections = useCallback((sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    setState((prev) => ({
      ...prev,
      detections: prev.detections.map((d) => {
        if (d.id === sourceId) {
          return {
            ...d,
            reviewStatus: 'merged',
            mergedIntoId: targetId,
            reviewNotes: `Merged as duplicate observation of ${targetId}.`,
          };
        }
        if (d.id === targetId) {
          return {
            ...d,
            duplicateCount: (d.duplicateCount ?? 1) + 1,
          };
        }
        return d;
      }),
    }));
  }, []);

  /**
   * Publishes a reviewed, geolocated detection onto the 3D Digital Twin (RoadPulseContext)
   * while strictly preserving the raw DetectionRecord in VisionContext.
   */
  const publishDetectionToTwin = useCallback(
    (
      id: string,
      actor: string,
      role: UserRole
    ): { ok: boolean; incidentId?: string; error?: string } => {
      const rec = state.detections.find((d) => d.id === id);
      if (!rec) return { ok: false, error: 'Detection record not found.' };
      if (rec.latitude === null || rec.longitude === null || rec.gpsSource === 'unlocated') {
        return {
          ok: false,
          error:
            'Cannot publish an unlocated detection to the 3D Digital Twin. Assign GPS coordinates first via EXIF, telemetry sync, GPS log, or map picker.',
        };
      }

      // Snap to nearest road segment if within 85m
      let matchedRoad = platformState.roads.find((r) => r.id === rec.roadSegmentId) ?? null;
      let snappedCoords: [number, number] = [rec.longitude, rec.latitude];

      const snapTargets = matchedRoad ? [matchedRoad] : platformState.roads;
      if (snapTargets.length > 0) {
        const snap = snapPointToRoadSegments([rec.longitude, rec.latitude], snapTargets, 0.085);
        if (snap.road) {
          matchedRoad = matchedRoad ?? snap.road;
          snappedCoords = snap.matchedCoord;
        }
      }

      const incidentId = `INC-AI-${Date.now().toString().slice(-5)}`;
      const severity: IncidentSeverity = rec.estimatedSeverity;
      const origUrl = resolveMediaUrl(rec.originalImageRef);
      const annUrl = resolveMediaUrl(rec.annotatedImageRef);
      const accelPeak =
        rec.accelerometerZ !== null
          ? Number(
              Math.hypot(
                rec.accelerometerX ?? 0,
                rec.accelerometerY ?? 0,
                rec.accelerometerZ
              ).toFixed(2)
            )
          : undefined;

      const newIncident: RoadIncident = {
        id: incidentId,
        title: `${rec.classLabel.charAt(0).toUpperCase() + rec.classLabel.slice(1)} · ${matchedRoad?.name ?? activeZone.name}`,
        defectType: mapDefectClassToTitle(rec.defectClass),
        corridorId: matchedRoad?.id ?? platformState.roads[0]?.id ?? 'dr-vishnuvardhan-rd',
        corridorName: matchedRoad?.name ?? rec.roadSegmentName ?? activeZone.name,
        locality: activeZone.description || activeZone.name || 'Channasandra, RR Nagar',
        severity,
        coordinates: snappedCoords,
        rawCoordinates: [rec.longitude, rec.latitude],
        iriScore: severity === 'critical' ? 6.8 : severity === 'severe' ? 5.1 : 3.6,
        depthMm: severity === 'critical' ? 65 : severity === 'severe' ? 42 : 24,
        affectedAreaSqm: severity === 'critical' ? 3.2 : severity === 'severe' ? 1.8 : 0.9,
        confidencePct: Number((rec.confidence * 100).toFixed(1)),
        detectedAt: new Date(rec.timestamp).toLocaleString('en-IN', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        recommendedAction:
          severity === 'critical'
            ? 'Dispatch immediate bituminous cold-mix patching crew and traffic safety cones.'
            : severity === 'severe'
              ? 'Schedule full-depth asphalt pothole repair within 48 hours.'
              : 'Include in next preventive sealing and surface maintenance cycle.',
        summary: rec.isDemoOutput
          ? `Verified from YOLOv8 Demonstration Pipeline (${rec.modelVersion}, confidence ${(rec.confidence * 100).toFixed(1)}%). Engineer assigned ${severity} severity. Physical depth/dimensions require field or lidar measurement.`
          : `Verified from YOLOv8 model ${rec.modelVersion} (confidence ${(rec.confidence * 100).toFixed(1)}%). Engineer assigned ${severity} severity.`,
        category: rec.defectClass,
        surveyId: rec.surveyId ?? undefined,
        deviceId: rec.deviceId ?? undefined,
        timestampIso: rec.timestamp,
        imageUrl: origUrl || undefined,
        annotatedImageUrl: annUrl || undefined,
        detectionId: rec.id,
        yoloConfidencePct: Number((rec.confidence * 100).toFixed(1)),
        yoloModelVersion: rec.modelVersion,
        gpsAccuracyM: rec.gpsAccuracyM ?? undefined,
        vehicleSpeedKmh: rec.vehicleSpeedKmh ?? undefined,
        isDemoDetection: rec.isDemoOutput,
        accelerometerPeakG: accelPeak,
        accelerometerX: rec.accelerometerX ?? undefined,
        accelerometerY: rec.accelerometerY ?? undefined,
        accelerometerZ: rec.accelerometerZ ?? undefined,
        reviewStatus: 'verified',
        maintenanceStatus: 'open',
        source: 'ai-vision',
        isSimulated: rec.isDemoOutput,
      };

      addIncident(newIncident, actor, role);

      setState((prev) => ({
        ...prev,
        detections: prev.detections.map((d) =>
          d.id === id
            ? {
                ...d,
                reviewStatus: 'published',
                publishedIncidentId: incidentId,
                roadSegmentId: matchedRoad?.id ?? d.roadSegmentId,
                roadSegmentName: matchedRoad?.name ?? d.roadSegmentName,
              }
            : d
        ),
      }));

      return { ok: true, incidentId };
    },
    [state.detections, platformState.roads, activeZone, addIncident, resolveMediaUrl]
  );

  const addVideoJob = useCallback((job: VideoDetectionJob) => {
    setState((prev) => ({
      ...prev,
      videoJobs: [job, ...prev.videoJobs].slice(0, 12),
    }));
  }, []);

  const updateVideoJob = useCallback((id: string, patch: Partial<VideoDetectionJob>) => {
    setState((prev) => ({
      ...prev,
      videoJobs: prev.videoJobs.map((j) => (j.id === id ? { ...j, ...patch } : j)),
    }));
  }, []);

  const addBatchJob = useCallback((job: BatchDetectionJob) => {
    setState((prev) => ({
      ...prev,
      batchJobs: [job, ...prev.batchJobs].slice(0, 12),
    }));
  }, []);

  const updateSettings = useCallback((patch: Partial<InferenceSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

  const testRemoteServerConnection = useCallback(
    async (urlOverride?: string): Promise<ServerHealthResponse> => {
      const targetUrl = (urlOverride ?? state.settings.remoteApiUrl).trim();
      const res = await remoteInferenceAdapter.testConnection(targetUrl);

      setState((prev) => {
        const updatedModels = prev.models.map((m) => {
          if (m.id === 'yolov8s-pothole-server') {
            return {
              ...m,
              connectionStatus: res.connected ? ('connected' as const) : ('disconnected' as const),
            };
          }
          return m;
        });

        // Merge any dynamically discovered server models
        const existingIds = new Set(updatedModels.map((m) => m.id));
        const extraRemote = res.models.filter((rm) => !existingIds.has(rm.id));

        return {
          ...prev,
          settings: {
            ...prev.settings,
            remoteApiUrl: targetUrl,
            ...(res.connected ? { activeAdapter: 'remote-fastapi' as const } : {}),
          },
          models: [...extraRemote, ...updatedModels],
        };
      });

      return res;
    },
    [state.settings.remoteApiUrl]
  );

  const registerBrowserOnnxModel = useCallback(async (file: File) => {
    const res = await onnxBrowserInferenceAdapter.loadModelFile(file);
    if (res.ok) {
      setState((prev) => ({
        ...prev,
        models: prev.models.map((m) =>
          m.id === 'yolov8n-edge-onnx'
            ? {
                ...m,
                name: `${file.name} (Browser ONNX)`,
                connectionStatus: res.runtimeReady ? 'browser-loaded' : 'disconnected',
                notes: res.message,
              }
            : m
        ),
        settings: res.runtimeReady
          ? {
              ...prev.settings,
              activeAdapter: 'browser-onnx',
              selectedModelId: 'yolov8n-edge-onnx',
            }
          : prev.settings,
      }));
    }
    return res;
  }, []);

  /**
   * Simulates a timestamp-synchronized Camera + GPS + 6-Axis IMU telemetry packet
   * from a vehicle-mounted RoadPulse device (supports both edge-on-device and remote-server modes).
   */
  const simulateHardwareVisionPacket = useCallback(async (): Promise<DetectionRecord> => {
    const samples = getDemoRoadSamples();
    const pick = samples[Math.floor(Math.random() * 2)]; // GPS-tagged road sample
    const device = platformState.devices[0];
    const survey = platformState.surveys[0];
    const road = platformState.roads[0];
    const arch = state.settings.hardwareArchitecture;

    const jitterLat = (Math.random() - 0.5) * 0.0014;
    const jitterLng = (Math.random() - 0.5) * 0.0014;
    const lat = Number(((pick.simulatedGps?.latitude ?? activeZone.center[1]) + jitterLat).toFixed(6));
    const lng = Number(((pick.simulatedGps?.longitude ?? activeZone.center[0]) + jitterLng).toFixed(6));
    const conf = Number((0.76 + Math.random() * 0.17).toFixed(2));
    const box = pick.groundRegions[0];

    const { annotatedUrl } = await renderAnnotatedImageToDataUrl(
      pick.dataUrl,
      [
        {
          classId: 0,
          className: 'pothole',
          defectClass: 'pothole',
          confidence: conf,
          bbox: { x: box.x, y: box.y, width: box.width, height: box.height },
        },
      ],
      {
        showBoxes: true,
        isDemoOutput: true,
        modelLabel:
          arch === 'edge-on-device'
            ? 'edge-yolov8n-sim-packet'
            : 'remote-yolov8s-sim-packet',
      }
    );

    const record: DetectionRecord = {
      id: `DET-HW-${Date.now().toString().slice(-5)}`,
      modelVersion:
        arch === 'edge-on-device'
          ? 'edge-yolov8n-sim (demo)'
          : 'remote-yolov8s-sim (demo)',
      inferenceMode: state.settings.activeAdapter,
      isDemoOutput: true,
      sourceType: 'device-sim',
      sourceFilename: `${device?.id ?? 'DEV-RNSIT-01'}_cam_sync.jpg`,
      deviceId: device?.id ?? 'DEV-RNSIT-01',
      surveyId: survey?.id ?? null,
      roadSegmentId: road?.id ?? null,
      roadSegmentName: road?.name ?? activeZone.name,
      timestamp: new Date().toISOString(),
      defectClass: 'pothole',
      classLabel: 'pothole',
      confidence: conf,
      bbox: { x: box.x, y: box.y, width: box.width, height: box.height },
      imageWidth: pick.width,
      imageHeight: pick.height,
      originalImageRef: pick.dataUrl,
      annotatedImageRef: annotatedUrl,
      latitude: lat,
      longitude: lng,
      gpsAccuracyM: Number((2.2 + Math.random() * 1.8).toFixed(1)),
      gpsSource: 'device-sync',
      vehicleSpeedKmh: Number((24 + Math.random() * 16).toFixed(1)),
      accelerometerX: Number(((Math.random() - 0.5) * 0.4).toFixed(2)),
      accelerometerY: Number(((Math.random() - 0.5) * 0.35).toFixed(2)),
      accelerometerZ: Number((1.75 + Math.random() * 0.95).toFixed(2)),
      estimatedSeverity: 'severe',
      reviewStatus: 'pending',
      reviewNotes:
        arch === 'edge-on-device'
          ? 'Simulated Edge On-Device YOLOv8 packet synced with vehicle GPS + 6-axis IMU.'
          : 'Simulated Remote Server Inference packet synced with vehicle GPS + 6-axis IMU.',
      inferenceTimeMs: null,
    };

    await addDetections([record]);
    return record;
  }, [platformState.devices, platformState.surveys, platformState.roads, activeZone, state.settings, addDetections]);

  const resetVisionWorkspace = useCallback(async () => {
    await clearVisionStateInDb();
    const seeded = await createSeedDetections();
    setMediaCache({});
    setState({
      ...createInitialVisionState(),
      detections: seeded,
    });
  }, []);

  const analytics = useMemo(
    () =>
      computeVisionAnalytics(
        state.detections,
        platformState.roads,
        platformState.surveys
      ),
    [state.detections, platformState.roads, platformState.surveys]
  );

  const value = useMemo<VisionContextValue>(
    () => ({
      state,
      hydrated,
      analytics,
      mediaCache,
      resolveMediaUrl,
      addDetections,
      updateDetection,
      acceptDetection,
      rejectDetection,
      mergeDetections,
      publishDetectionToTwin,
      addVideoJob,
      updateVideoJob,
      addBatchJob,
      updateSettings,
      testRemoteServerConnection,
      registerBrowserOnnxModel,
      simulateHardwareVisionPacket,
      resetVisionWorkspace,
    }),
    [
      state,
      hydrated,
      analytics,
      mediaCache,
      resolveMediaUrl,
      addDetections,
      updateDetection,
      acceptDetection,
      rejectDetection,
      mergeDetections,
      publishDetectionToTwin,
      addVideoJob,
      updateVideoJob,
      addBatchJob,
      updateSettings,
      testRemoteServerConnection,
      registerBrowserOnnxModel,
      simulateHardwareVisionPacket,
      resetVisionWorkspace,
    ]
  );

  return <VisionContext.Provider value={value}>{children}</VisionContext.Provider>;
}

export function useVision(): VisionContextValue {
  const ctx = useContext(VisionContext);
  if (!ctx) {
    throw new Error('useVision must be used within a VisionProvider');
  }
  return ctx;
}
