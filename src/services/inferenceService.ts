import type {
  InferenceAdapterMode,
  InferenceSettings,
  RawBoxPrediction,
  YoloModelProfile,
} from '../types/vision';
import {
  computeLetterboxParams,
  decodeYolov8Tensor,
  mapClassLabelToDefectCategory,
  nonMaxSuppression,
} from '../utils/yoloMath';
import {
  getDemoRoadSamples,
  loadHtmlImage,
  renderAnnotatedImageToDataUrl,
} from '../utils/visionCanvas';

export interface ImageInferenceInput {
  imageUrl: string;
  filename: string;
  file?: File;
  /** Optional known regions when running deterministic demo samples */
  demoRegionsHint?: {
    className: string;
    x: number;
    y: number;
    width: number;
    height: number;
    baseConf: number;
  }[];
}

export interface ImageInferenceOutput {
  predictions: RawBoxPrediction[];
  annotatedImageUrl: string;
  imageWidth: number;
  imageHeight: number;
  inferenceTimeMs: number | null; // null unless measured by a real connected model
  modelVersion: string;
  adapterMode: InferenceAdapterMode;
  isDemoOutput: boolean;
  statusMessage: string;
}

export interface ServerHealthResponse {
  connected: boolean;
  endpoint: string;
  latencyMs: number | null;
  serverStatus: string;
  models: YoloModelProfile[];
  error?: string;
}

export interface ApiEndpointContract {
  method: 'GET' | 'POST';
  path: string;
  purpose: string;
  requestSchema: string;
  responseSchema: string;
}

/**
 * Canonical FastAPI YOLOv8 Inference Server API specification documented for backend engineering.
 */
export const API_ENDPOINT_CONTRACTS: ApiEndpointContract[] = [
  {
    method: 'GET',
    path: '/api/ai/health',
    purpose: 'Verify inference server liveness, GPU/CPU runtime availability, and loaded model state.',
    requestSchema: 'None',
    responseSchema:
      '{ "status": "ok", "device": "cuda:0|cpu", "activeModel": "yolov8s-pothole-v1.pt", "uptimeSec": 1420 }',
  },
  {
    method: 'GET',
    path: '/api/ai/models',
    purpose: 'List installed YOLOv8 weights, supported classes, resolutions, and verified validation metrics (if evaluated).',
    requestSchema: 'None',
    responseSchema:
      '{ "models": [{ "id": "yolov8s-v1", "name": "YOLOv8s Pothole", "version": "1.0.0", "classes": ["pothole","crack"], "format": ".pt", "inputResolution": 640, "evaluation": { "evaluated": true, "precision": 0.89, "recall": 0.84, "map50": 0.87, "map5095": 0.61 } }] }',
  },
  {
    method: 'POST',
    path: '/api/ai/detect/image',
    purpose: 'Run synchronous YOLOv8 inference on a single road image frame.',
    requestSchema:
      'multipart/form-data { file: Image, conf: 0.50, iou: 0.45, imgsz: 640, model_id?: string }',
    responseSchema:
      '{ "modelVersion": "yolov8s-pothole-v1", "inferenceTimeMs": 28.4, "imageWidth": 1280, "imageHeight": 720, "detections": [{ "classId": 0, "className": "pothole", "confidence": 0.88, "bbox": { "x": 310, "y": 420, "width": 164, "height": 92 } }] }',
  },
  {
    method: 'POST',
    path: '/api/ai/detect/video',
    purpose: 'Submit dashcam video for asynchronous frame-sampled YOLOv8 detection with ByteTrack/IoU tracking.',
    requestSchema:
      'multipart/form-data { file: Video, conf: 0.50, iou: 0.45, imgsz: 640, sample_fps: 2 }',
    responseSchema: '{ "jobId": "vid_98a4f2", "status": "queued" }',
  },
  {
    method: 'POST',
    path: '/api/ai/detect/batch',
    purpose: 'Submit a batch of survey images for asynchronous YOLOv8 inference.',
    requestSchema: 'multipart/form-data { files: Image[], conf: 0.50, iou: 0.45, imgsz: 640 }',
    responseSchema: '{ "jobId": "bat_71c2e9", "status": "queued", "totalImages": 24 }',
  },
  {
    method: 'GET',
    path: '/api/ai/jobs/{jobId}',
    purpose: 'Poll asynchronous video or batch processing progress percentage and frame counters.',
    requestSchema: 'Path param: jobId',
    responseSchema:
      '{ "jobId": "vid_98a4f2", "status": "processing|completed|failed", "progressPct": 68, "processedFrames": 142, "totalFrames": 210 }',
  },
  {
    method: 'GET',
    path: '/api/ai/results/{jobId}',
    purpose: 'Fetch completed detections, deduplicated tracked pothole IDs, and measured latency statistics.',
    requestSchema: 'Path param: jobId',
    responseSchema:
      '{ "jobId": "vid_98a4f2", "avgInferenceMs": 31.2, "uniqueTracks": [...], "items": [...] }',
  },
];

export interface VisionInferenceAdapter {
  readonly mode: InferenceAdapterMode;
  detectImage(input: ImageInferenceInput, settings: InferenceSettings): Promise<ImageInferenceOutput>;
}

/**
 * Deterministic luminance/contrast patch finder for arbitrary user-uploaded road photos
 * when running in clearly labelled Demonstration Mode (no real model connected).
 */
function analyzeUploadedImageDemoRegions(
  img: HTMLImageElement,
  filename: string
): RawBoxPrediction[] {
  const width = img.naturalWidth || img.width || 640;
  const height = img.naturalHeight || img.height || 480;

  // Check if this matches one of the built-in RNSIT demo samples
  const sampleMatch = getDemoRoadSamples().find((s) => s.filename === filename);
  if (sampleMatch) {
    return sampleMatch.groundRegions.map((r, idx) => ({
      classId: r.className === 'crack' ? 1 : 0,
      className: r.className,
      defectClass: mapClassLabelToDefectCategory(r.className),
      confidence: r.baseConf,
      bbox: {
        x: Math.round((r.x / sampleMatch.width) * width),
        y: Math.round((r.y / sampleMatch.height) * height),
        width: Math.round((r.width / sampleMatch.width) * width),
        height: Math.round((r.height / sampleMatch.height) * height),
      },
    })).slice(0, 4 + idxSafe(sampleMatch.groundRegions.length));
  }

  // Scan lower 65% (road surface region) on a small 64x48 grid to locate dark textured patches
  const probeW = 64;
  const probeH = 48;
  const canvas = document.createElement('canvas');
  canvas.width = probeW;
  canvas.height = probeH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, probeW, probeH);
  const data = ctx.getImageData(0, 0, probeW, probeH).data;

  // Compute average luminance in road region (rows 18..45)
  let sumLum = 0;
  let count = 0;
  const lumGrid = new Float32Array(probeW * probeH);
  for (let y = 0; y < probeH; y++) {
    for (let x = 0; x < probeW; x++) {
      const i = (y * probeW + x) * 4;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      lumGrid[y * probeW + x] = lum;
      if (y >= 18 && y <= 44) {
        sumLum += lum;
        count += 1;
      }
    }
  }
  const avgRoadLum = count > 0 ? sumLum / count : 80;

  // Find up to 2 highest-contrast dark candidate windows in lower road area
  const candidates: { score: number; gx: number; gy: number; gw: number; gh: number }[] = [];
  for (let gy = 20; gy <= 36; gy += 4) {
    for (let gx = 6; gx <= 48; gx += 6) {
      const gw = 12;
      const gh = 8;
      let patchSum = 0;
      for (let py = gy; py < gy + gh; py++) {
        for (let px = gx; px < gx + gw; px++) {
          patchSum += lumGrid[py * probeW + px];
        }
      }
      const patchMean = patchSum / (gw * gh);
      const contrast = Math.max(0, avgRoadLum - patchMean);
      candidates.push({ score: contrast, gx, gy, gw, gh });
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  const selected = candidates.slice(0, 2);
  const results: RawBoxPrediction[] = [];
  selected.forEach((c, idx) => {
    const conf = Number(Math.min(0.92, Math.max(0.56, 0.62 + (c.score / 120) * 0.28 - idx * 0.08)).toFixed(2));
    results.push({
      classId: idx === 0 ? 0 : 1,
      className: idx === 0 ? 'pothole' : 'crack',
      defectClass: idx === 0 ? 'pothole' : 'surface-crack',
      confidence: conf,
      bbox: {
        x: Math.round((c.gx / probeW) * width),
        y: Math.round((c.gy / probeH) * height),
        width: Math.round((c.gw / probeW) * width),
        height: Math.round((c.gh / probeH) * height),
      },
    });
  });

  return results;
}

function idxSafe(n: number): number {
  return Math.max(0, n);
}

/**
 * 1. MockInferenceAdapter — Clearly labelled demonstration pipeline.
 * Runs deterministic bounding-box detection & NMS filtering with zero fabricated model accuracy claims.
 */
export class MockInferenceAdapter implements VisionInferenceAdapter {
  readonly mode: InferenceAdapterMode = 'mock-demo';

  async detectImage(
    input: ImageInferenceInput,
    settings: InferenceSettings
  ): Promise<ImageInferenceOutput> {
    const img = await loadHtmlImage(input.imageUrl);
    const width = img.naturalWidth || img.width || 640;
    const height = img.naturalHeight || img.height || 480;

    const rawCandidates: RawBoxPrediction[] = input.demoRegionsHint
      ? input.demoRegionsHint.map((r) => ({
          classId: r.className === 'crack' ? 1 : 0,
          className: r.className,
          defectClass: mapClassLabelToDefectCategory(r.className),
          confidence: r.baseConf,
          bbox: { x: r.x, y: r.y, width: r.width, height: r.height },
        }))
      : analyzeUploadedImageDemoRegions(img, input.filename);

    const predictions = nonMaxSuppression(
      rawCandidates,
      settings.confidenceThreshold,
      settings.iouThreshold
    );

    const modelVersion = 'yolov8-demo-preview';
    const { annotatedUrl } = await renderAnnotatedImageToDataUrl(input.imageUrl, predictions, {
      showBoxes: settings.showBoundingBoxes,
      isDemoOutput: true,
      modelLabel: modelVersion,
    });

    return {
      predictions,
      annotatedImageUrl: annotatedUrl,
      imageWidth: width,
      imageHeight: height,
      inferenceTimeMs: null, // Never fabricate real GPU/CPU inference latency in demonstration mode
      modelVersion,
      adapterMode: 'mock-demo',
      isDemoOutput: true,
      statusMessage:
        'Demonstration inference complete · Connect a FastAPI YOLOv8 server or browser ONNX model for live weights.',
    };
  }
}

/**
 * 2. RemoteInferenceAdapter — Production HTTP client for the future Python FastAPI YOLOv8 server.
 */
export class RemoteInferenceAdapter implements VisionInferenceAdapter {
  readonly mode: InferenceAdapterMode = 'remote-fastapi';

  private getBaseUrl(settings: InferenceSettings): string {
    const configured = (
      settings.remoteApiUrl ||
      import.meta.env.VITE_INFERENCE_API_URL ||
      import.meta.env.VITE_API_BASE_URL ||
      ''
    ).trim();
    return configured.replace(/\/+$/, '');
  }

  async testConnection(baseUrlRaw: string): Promise<ServerHealthResponse> {
    const endpoint = baseUrlRaw.trim().replace(/\/+$/, '');
    if (!endpoint) {
      return {
        connected: false,
        endpoint: '(Not configured)',
        latencyMs: null,
        serverStatus: 'Disconnected — set VITE_INFERENCE_API_URL or VITE_API_BASE_URL.',
        models: [],
      };
    }

    const { getAccessToken } = await import('./apiClient');
    const authHeaders: Record<string, string> = { Accept: 'application/json' };
    const token = getAccessToken();
    if (token) {
      authHeaders.Authorization = `Bearer ${token}`;
    }

    const t0 = performance.now();
    try {
      const healthRes = await fetch(`${endpoint}/api/ai/health`, {
        method: 'GET',
        headers: authHeaders,
      });
      const latencyMs = Number((performance.now() - t0).toFixed(1));
      if (!healthRes.ok) {
        return {
          connected: false,
          endpoint,
          latencyMs,
          serverStatus: `HTTP ${healthRes.status} from ${endpoint}/api/ai/health`,
          models: [],
          error: `Server responded with status ${healthRes.status}`,
        };
      }

      const healthJson = (await healthRes.json()) as Record<string, unknown>;
      const weightsReady = healthJson.ready !== false && healthJson.status !== 'MODEL_NOT_CONFIGURED';
      let models: YoloModelProfile[] = [];
      try {
        const modelsRes = await fetch(`${endpoint}/api/ai/models`, {
          method: 'GET',
          headers: authHeaders,
        });
        if (modelsRes.ok) {
          const modelsPayload = (await modelsRes.json()) as {
            models?: Array<{
              id?: string;
              name?: string;
              architecture?: string;
              version?: string;
              classes?: string[];
              supportedClasses?: string[];
              format?: string;
              fileFormat?: string;
              inputResolution?: number;
              trainingDate?: string | null;
              trainedAt?: string | null;
              evaluated?: boolean;
              metrics?: {
                precision?: number | null;
                recall?: number | null;
                map50?: number | null;
                map5095?: number | null;
                avgInferenceMs?: number | null;
              } | null;
              evaluation?: YoloModelProfile['evaluation'];
            }>;
          };
          models = (modelsPayload.models ?? []).map((m, idx) => {
            const evalData: YoloModelProfile['evaluation'] = m.evaluation ?? {
              evaluated: Boolean(m.evaluated && m.metrics),
              datasetName: null,
              sampleCount: null,
              precision: m.metrics?.precision ?? null,
              recall: m.metrics?.recall ?? null,
              map50: m.metrics?.map50 ?? null,
              map5095: m.metrics?.map5095 ?? null,
              avgLatencyMs: m.metrics?.avgInferenceMs ?? null,
              fpsEstimate:
                m.metrics?.avgInferenceMs && m.metrics.avgInferenceMs > 0
                  ? Number((1000 / m.metrics.avgInferenceMs).toFixed(1))
                  : null,
            };
            const fmt = m.fileFormat ?? m.format ?? '';
            return {
              id: m.id ?? `remote-model-${idx + 1}`,
              name: m.name ?? 'Remote YOLOv8 Model',
              architecture: m.architecture ?? 'YOLOv8n',
              version: m.version ?? '1.0.0',
              supportedClasses: m.supportedClasses ?? m.classes ?? ['pothole'],
              fileFormat: fmt.toLowerCase().includes('onnx')
                ? 'ONNX (.onnx) — Server / Web'
                : 'PyTorch (.pt) — Server Only',
              inputResolution: m.inputResolution ?? 640,
              connectionStatus: weightsReady ? 'connected' : 'disconnected',
              trainingDate: m.trainingDate ?? m.trainedAt ?? null,
              evaluation: evalData,
              notes: weightsReady
                ? `Connected via ${endpoint}`
                : `Server reachable at ${endpoint}, awaiting trained .pt weights (YOLO_WEIGHTS_PATH).`,
            };
          });
        }
      } catch {
        // Optional models endpoint
      }

      return {
        connected: weightsReady,
        endpoint,
        latencyMs,
        serverStatus: weightsReady
          ? `Connected (${String(healthJson.modelVersion ?? healthJson.device ?? 'YOLOv8 runtime')})`
          : `Backend reachable · MODEL_NOT_CONFIGURED (${String(healthJson.message ?? 'Upload trained .pt weights')})`,
        models,
      };
    } catch (err) {
      return {
        connected: false,
        endpoint,
        latencyMs: null,
        serverStatus: 'Unreachable — verify FastAPI server is running and CORS is enabled.',
        models: [],
        error: err instanceof Error ? err.message : 'Network error',
      };
    }
  }

  async detectImage(
    input: ImageInferenceInput,
    settings: InferenceSettings
  ): Promise<ImageInferenceOutput> {
    const baseUrl = this.getBaseUrl(settings);
    if (!baseUrl) {
      throw new Error(
        'Remote inference server URL is not configured. Set VITE_API_BASE_URL / VITE_INFERENCE_API_URL or switch to Demonstration Mode.'
      );
    }

    const { getAccessToken } = await import('./apiClient');
    const headers: Record<string, string> = {};
    const token = getAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const blob = input.file
      ? input.file
      : await (await fetch(input.imageUrl)).blob();
    const form = new FormData();
    form.append('file', blob, input.filename || 'frame.jpg');
    form.append('confidence', String(settings.confidenceThreshold));
    form.append('conf', String(settings.confidenceThreshold));
    form.append('iou', String(settings.iouThreshold));
    form.append('imgsz', String(settings.inputResolution));
    if (settings.selectedModelId) {
      form.append('model_id', settings.selectedModelId);
    }

    const t0 = performance.now();
    let res = await fetch(`${baseUrl}/api/ai/infer/image`, {
      method: 'POST',
      headers,
      body: form,
    });
    if (res.status === 404) {
      res = await fetch(`${baseUrl}/api/ai/detect/image`, {
        method: 'POST',
        headers,
        body: form,
      });
    }
    if (!res.ok) {
      let detailMessage = `FastAPI inference server returned HTTP ${res.status}.`;
      try {
        const errJson = (await res.json()) as {
          detail?: { code?: string; message?: string } | string;
        };
        if (typeof errJson.detail === 'object' && errJson.detail?.code === 'MODEL_NOT_CONFIGURED') {
          detailMessage =
            errJson.detail.message ||
            'MODEL_NOT_CONFIGURED: No trained YOLOv8 .pt weights are loaded on the server. Train weights via /training/RoadPulse_YOLOv8_Colab.ipynb and set YOLO_WEIGHTS_PATH.';
        } else if (typeof errJson.detail === 'string') {
          detailMessage = errJson.detail;
        }
      } catch {
        // fallback message
      }
      throw new Error(detailMessage);
    }

    const payload = (await res.json()) as {
      modelVersion?: string;
      inferenceTimeMs?: number;
      detections?: Array<{
        classId?: number;
        className?: string;
        classLabel?: string;
        confidence?: number;
        bbox?: { x: number; y: number; width: number; height: number };
      }>;
    };

    const rawPreds: RawBoxPrediction[] = (payload.detections ?? [])
      .filter((d) => d.bbox && typeof d.confidence === 'number')
      .map((d) => {
        const label = d.classLabel ?? d.className ?? 'pothole';
        return {
          classId: d.classId ?? 0,
          className: label,
          defectClass: mapClassLabelToDefectCategory(label),
          confidence: d.confidence ?? 0,
          bbox: d.bbox!,
        };
      });

    const predictions = nonMaxSuppression(
      rawPreds,
      settings.confidenceThreshold,
      settings.iouThreshold
    );

    const modelVersion = payload.modelVersion ?? settings.selectedModelId ?? 'yolov8-remote';
    const measuredMs =
      typeof payload.inferenceTimeMs === 'number'
        ? Number(payload.inferenceTimeMs.toFixed(1))
        : Number((performance.now() - t0).toFixed(1));

    const { annotatedUrl, width, height } = await renderAnnotatedImageToDataUrl(
      input.imageUrl,
      predictions,
      {
        showBoxes: settings.showBoundingBoxes,
        isDemoOutput: false,
        modelLabel: modelVersion,
      }
    );

    return {
      predictions,
      annotatedImageUrl: annotatedUrl,
      imageWidth: width,
      imageHeight: height,
      inferenceTimeMs: measuredMs,
      modelVersion,
      adapterMode: 'remote-fastapi',
      isDemoOutput: false,
      statusMessage: `Live inference complete via ${baseUrl} (${measuredMs} ms).`,
    };
  }
}

interface GlobalOrtLike {
  InferenceSession: {
    create: (buffer: ArrayBuffer, options?: Record<string, unknown>) => Promise<{
      inputNames: string[];
      outputNames: string[];
      run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array; dims: number[] }>>;
    }>;
  };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown;
}

/**
 * 3. OnnxBrowserInferenceAdapter — Browser-side ONNX preparation & execution.
 * Explicitly blocks PyTorch `.pt` files in browser and runs real letterbox + RGB NCHW preprocessing
 * + `decodeYolov8Tensor` + NMS when an exported `.onnx` model and ONNX Runtime Web session are active.
 */
export class OnnxBrowserInferenceAdapter implements VisionInferenceAdapter {
  readonly mode: InferenceAdapterMode = 'browser-onnx';
  private loadedFileName: string | null = null;
  private loadedByteLength = 0;
  private classNames: string[] = ['pothole', 'crack', 'rutting', 'surface-damage'];
  private ortSession: {
    inputNames: string[];
    outputNames: string[];
    run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array; dims: number[] }>>;
  } | null = null;

  getLoadedModelInfo() {
    return {
      loaded: Boolean(this.loadedFileName),
      fileName: this.loadedFileName,
      byteLength: this.loadedByteLength,
      runtimeReady: Boolean(this.ortSession),
      classNames: this.classNames,
    };
  }

  /**
   * Validates a user-selected weight file. Rejects `.pt` / `.pth` PyTorch checkpoints cleanly.
   */
  async loadModelFile(
    file: File,
    classNames?: string[]
  ): Promise<{ ok: boolean; message: string; runtimeReady: boolean }> {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.pt') || lower.endsWith('.pth')) {
      return {
        ok: false,
        runtimeReady: false,
        message:
          'PyTorch (.pt) models cannot execute directly in a browser. Deploy .pt weights on the Python FastAPI server or export to ONNX first: `yolo export model=best.pt format=onnx imgsz=640`.',
      };
    }
    if (!lower.endsWith('.onnx')) {
      return {
        ok: false,
        runtimeReady: false,
        message: 'Unsupported model format. Please upload an exported YOLOv8 `.onnx` file.',
      };
    }

    const buffer = await file.arrayBuffer();
    this.loadedFileName = file.name;
    this.loadedByteLength = buffer.byteLength;
    if (classNames && classNames.length > 0) {
      this.classNames = classNames;
    }

    const globalOrt = (window as unknown as { ort?: GlobalOrtLike }).ort;
    if (globalOrt?.InferenceSession) {
      try {
        this.ortSession = await globalOrt.InferenceSession.create(buffer, {
          executionProviders: ['webgpu', 'wasm'],
        });
        return {
          ok: true,
          runtimeReady: true,
          message: `Loaded ${file.name} (${(buffer.byteLength / 1024 / 1024).toFixed(2)} MB) into ONNX Runtime Web.`,
        };
      } catch (err) {
        this.ortSession = null;
        return {
          ok: true,
          runtimeReady: false,
          message: `Registered ${file.name}, but ONNX Runtime Web session creation failed (${err instanceof Error ? err.message : 'WASM error'}). Preprocessing & YOLOv8 tensor decoding remain ready.`,
        };
      }
    }

    this.ortSession = null;
    return {
      ok: true,
      runtimeReady: false,
      message: `Registered ${file.name} (${(buffer.byteLength / 1024 / 1024).toFixed(2)} MB). Browser preprocessing (letterbox NCHW) and YOLOv8 tensor post-processing (NMS) are configured; attach onnxruntime-web or use the FastAPI server for live tensor execution.`,
    };
  }

  /**
   * Builds a normalized RGB NCHW Float32Array [1, 3, targetSize, targetSize] with letterbox padding.
   */
  private preprocessToNchwTensor(img: HTMLImageElement, targetSize: number) {
    const srcW = img.naturalWidth || img.width || 640;
    const srcH = img.naturalHeight || img.height || 480;
    const letterbox = computeLetterboxParams(srcW, srcH, targetSize);

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable for ONNX preprocessing.');

    // Ultralytics standard 114/255 gray letterbox pad
    ctx.fillStyle = '#727272';
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.drawImage(
      img,
      letterbox.padX,
      letterbox.padY,
      srcW * letterbox.scale,
      srcH * letterbox.scale
    );

    const rgba = ctx.getImageData(0, 0, targetSize, targetSize).data;
    const area = targetSize * targetSize;
    const tensor = new Float32Array(3 * area);
    for (let i = 0; i < area; i++) {
      tensor[i] = rgba[i * 4] / 255;
      tensor[area + i] = rgba[i * 4 + 1] / 255;
      tensor[2 * area + i] = rgba[i * 4 + 2] / 255;
    }

    return { tensor, letterbox };
  }

  async detectImage(
    input: ImageInferenceInput,
    settings: InferenceSettings
  ): Promise<ImageInferenceOutput> {
    if (!this.loadedFileName) {
      throw new Error(
        'No browser ONNX model loaded. Upload an exported `.onnx` model in AI Models or switch to Demonstration Mode.'
      );
    }

    const globalOrt = (window as unknown as { ort?: GlobalOrtLike }).ort;
    if (!this.ortSession || !globalOrt) {
      throw new Error(
        `Model "${this.loadedFileName}" is registered, but ONNX Runtime Web WASM runtime is not initialized in this browser session. Connect the FastAPI server or switch to Demonstration Mode to preview detections.`
      );
    }

    const img = await loadHtmlImage(input.imageUrl);
    const t0 = performance.now();
    const { tensor, letterbox } = this.preprocessToNchwTensor(img, settings.inputResolution);
    const inputName = this.ortSession.inputNames[0];
    const ortTensor = new globalOrt.Tensor('float32', tensor, [
      1,
      3,
      settings.inputResolution,
      settings.inputResolution,
    ]);
    const outputs = await this.ortSession.run({ [inputName]: ortTensor });
    const firstOutput = outputs[this.ortSession.outputNames[0]];
    const numBoxes = firstOutput.dims[2] ?? 8400;

    const predictions = decodeYolov8Tensor(
      firstOutput.data,
      numBoxes,
      this.classNames,
      settings.confidenceThreshold,
      settings.iouThreshold,
      letterbox
    );
    const measuredMs = Number((performance.now() - t0).toFixed(1));

    const { annotatedUrl, width, height } = await renderAnnotatedImageToDataUrl(
      input.imageUrl,
      predictions,
      {
        showBoxes: settings.showBoundingBoxes,
        isDemoOutput: false,
        modelLabel: this.loadedFileName,
      }
    );

    return {
      predictions,
      annotatedImageUrl: annotatedUrl,
      imageWidth: width,
      imageHeight: height,
      inferenceTimeMs: measuredMs,
      modelVersion: this.loadedFileName,
      adapterMode: 'browser-onnx',
      isDemoOutput: false,
      statusMessage: `Browser ONNX inference complete (${measuredMs} ms).`,
    };
  }
}

export const mockInferenceAdapter = new MockInferenceAdapter();
export const remoteInferenceAdapter = new RemoteInferenceAdapter();
export const onnxBrowserInferenceAdapter = new OnnxBrowserInferenceAdapter();

export function getInferenceAdapter(mode: InferenceAdapterMode): VisionInferenceAdapter {
  if (mode === 'remote-fastapi') return remoteInferenceAdapter;
  if (mode === 'browser-onnx') return onnxBrowserInferenceAdapter;
  return mockInferenceAdapter;
}
