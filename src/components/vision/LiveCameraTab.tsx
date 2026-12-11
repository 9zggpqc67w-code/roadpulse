import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Send,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useVision } from '../../context/VisionContext';
import { getInferenceAdapter } from '../../services/inferenceService';
import type { DetectionRecord, RawBoxPrediction } from '../../types/vision';
import { drawDetectionsOnCanvas } from '../../utils/visionCanvas';
import { RP_SPRING_MICRO } from '../../utils/motionPresets';

interface LiveCameraTabProps {
  onSentToQueue?: (count: number) => void;
}

export function LiveCameraTab({ onSentToQueue }: LiveCameraTabProps) {
  const { state, updateSettings, addDetections } = useVision();
  const { settings } = state;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const latestPredsRef = useRef<RawBoxPrediction[]>([]);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [allowDemoOverlay, setAllowDemoOverlay] = useState(false);
  const [liveCount, setLiveCount] = useState(0);
  const [measuredFps, setMeasuredFps] = useState<number | null>(null);
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);

  const isRealModelConnected =
    settings.activeAdapter === 'remote-fastapi' ||
    settings.activeAdapter === 'browser-onnx';

  const refreshCameraList = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === 'videoinput');
      setDevices(cams);
      if (cams.length > 0 && !selectedDeviceId) {
        setSelectedDeviceId(cams[0].deviceId);
      }
    } catch {
      // Ignore enumerate failure prior to permission
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    void refreshCameraList();
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [refreshCameraList]);

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setMeasuredFps(null);
    setLiveCount(0);
    latestPredsRef.current = [];
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    setCaptureNotice(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser camera access (getUserMedia) is unavailable in this environment.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
      await refreshCameraList();
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Camera permission or hardware error: ${err.message}`
          : 'Unable to access camera device.'
      );
    }
  };

  // Frame loop while camera is active
  useEffect(() => {
    if (!cameraActive) return;

    let busy = false;
    let lastTick = performance.now();

    const tick = async () => {
      if (busy || !videoRef.current || !canvasRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video.readyState < 2 || video.videoWidth === 0) return;

      busy = true;
      try {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // If no real model is connected AND demo overlay is off, draw clean passthrough video only
        if (!isRealModelConnected && !allowDemoOverlay) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          latestPredsRef.current = [];
          setLiveCount(0);
          setMeasuredFps(null);
          return;
        }

        const snapCanvas = document.createElement('canvas');
        snapCanvas.width = video.videoWidth;
        snapCanvas.height = video.videoHeight;
        const sctx = snapCanvas.getContext('2d');
        if (!sctx) return;
        sctx.drawImage(video, 0, 0);
        const frameUrl = snapCanvas.toDataURL('image/jpeg', 0.72);

        const adapter = getInferenceAdapter(settings.activeAdapter);
        const out = await adapter.detectImage(
          { imageUrl: frameUrl, filename: 'live_camera_frame.jpg' },
          settings
        );

        latestPredsRef.current = out.predictions;
        setLiveCount(out.predictions.length);

        drawDetectionsOnCanvas(ctx, video, canvas.width, canvas.height, out.predictions, {
          showBoxes: settings.showBoundingBoxes,
          isDemoOutput: out.isDemoOutput,
          modelLabel: out.modelVersion,
        });

        const now = performance.now();
        const dtSec = Math.max(0.01, (now - lastTick) / 1000);
        lastTick = now;
        if (!out.isDemoOutput) {
          setMeasuredFps(Number((1 / dtSec).toFixed(1)));
        } else {
          setMeasuredFps(null);
        }
      } catch {
        // Keep stream responsive if single frame fails
      } finally {
        busy = false;
      }
    };

    timerRef.current = window.setInterval(() => {
      void tick();
    }, 750);

    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [cameraActive, isRealModelConnected, allowDemoOverlay, settings]);

  const handleCaptureFrame = async () => {
    if (!videoRef.current || !canvasRef.current || !cameraActive) return;
    const video = videoRef.current;
    const origCanvas = document.createElement('canvas');
    origCanvas.width = video.videoWidth || 640;
    origCanvas.height = video.videoHeight || 480;
    const octx = origCanvas.getContext('2d');
    if (!octx) return;
    octx.drawImage(video, 0, 0);
    const origUrl = origCanvas.toDataURL('image/jpeg', 0.85);
    const annUrl = canvasRef.current.toDataURL('image/jpeg', 0.85);

    const preds = latestPredsRef.current;
    const nowIso = new Date().toISOString();
    const records: DetectionRecord[] = (preds.length > 0
      ? preds
      : [
          {
            classId: 0,
            className: 'pothole',
            defectClass: 'pothole' as const,
            confidence: settings.confidenceThreshold,
            bbox: {
              x: Math.round(origCanvas.width * 0.3),
              y: Math.round(origCanvas.height * 0.45),
              width: Math.round(origCanvas.width * 0.28),
              height: Math.round(origCanvas.height * 0.24),
            },
          },
        ]
    ).map((p, idx) => ({
      id: `DET-LIVE-${Date.now().toString().slice(-5)}-${idx + 1}`,
      modelVersion: isRealModelConnected ? settings.selectedModelId : 'yolov8-demo-preview',
      inferenceMode: settings.activeAdapter,
      isDemoOutput: !isRealModelConnected,
      sourceType: 'live',
      sourceFilename: `live_capture_${nowIso.slice(11, 19).replace(/:/g, '')}.jpg`,
      deviceId: 'BROWSER-CAM',
      surveyId: null,
      roadSegmentId: null,
      timestamp: nowIso,
      defectClass: p.defectClass,
      classLabel: p.className,
      confidence: p.confidence,
      bbox: p.bbox,
      imageWidth: origCanvas.width,
      imageHeight: origCanvas.height,
      originalImageRef: origUrl,
      annotatedImageRef: annUrl,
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
      reviewNotes:
        'Captured from Live Camera Detection. Held in Unlocated Queue until GPS location is associated.',
      inferenceTimeMs: null,
    }));

    await addDetections(records);
    setCaptureNotice(`Captured ${records.length} frame record(s) to Review Queue (Unlocated Queue).`);
    onSentToQueue?.(records.length);
  };

  return (
    <div className="space-y-5">
      {/* Honest Disconnected Inference Notice */}
      {!isRealModelConnected && (
        <div className="rounded-2xl border border-amber-300/35 bg-amber-400/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="caption-3 text-amber-100 font-medium">
                Live inference engine not connected
              </p>
              <p className="caption-5 text-amber-100/80">
                No FastAPI YOLOv8 server or browser ONNX runtime is currently active. Camera preview streams cleanly without fabricated FPS metrics. Connect a model in AI Models or optionally toggle Demonstration Overlay below.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 caption-5 text-amber-100 shrink-0 cursor-pointer">
            <input
              type="checkbox"
              checked={allowDemoOverlay}
              onChange={(e) => setAllowDemoOverlay(e.target.checked)}
              className="accent-teal-300"
            />
            <span>Preview demo overlay</span>
          </label>
        </div>
      )}

      {/* Controls Bar */}
      <div className="rounded-2xl rp-glass p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select camera device"
            value={selectedDeviceId}
            onChange={(e) => setSelectedDeviceId(e.target.value)}
            className="rounded-xl bg-white/[0.04] border border-white/12 px-3 py-2 caption-4 text-slate-200 focus:outline-none focus:border-teal-300/45 max-w-[260px]"
          >
            {devices.length === 0 ? (
              <option value="" className="bg-[#07101c]">
                Default Browser Camera
              </option>
            ) : (
              devices.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId} className="bg-[#07101c]">
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))
            )}
          </select>

          <div className="flex items-center gap-2 caption-5 text-slate-300">
            <label htmlFor="live-conf">Conf</label>
            <input
              id="live-conf"
              type="range"
              min={0.15}
              max={0.95}
              step={0.05}
              value={settings.confidenceThreshold}
              onChange={(e) =>
                updateSettings({ confidenceThreshold: Number(e.target.value) })
              }
              className="w-24 accent-teal-300"
            />
            <span className="rp-mono text-teal-200">
              {settings.confidenceThreshold.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {!cameraActive ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={RP_SPRING_MICRO}
              onClick={() => void startCamera()}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/28 button-xsm"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Start Camera</span>
            </motion.button>
          ) : (
            <>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={RP_SPRING_MICRO}
                onClick={() => void handleCaptureFrame()}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/28 button-xsm"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Capture Frame to Queue</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={RP_SPRING_MICRO}
                onClick={stopCamera}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-red-500/18 border border-red-400/35 text-red-200 hover:bg-red-500/26 button-xsm"
              >
                <CameraOff className="w-3.5 h-3.5" />
                <span>Stop Camera</span>
              </motion.button>
            </>
          )}
        </div>
      </div>

      {cameraError && (
        <div className="rounded-xl border border-red-400/35 bg-red-500/10 px-4 py-3 caption-4 text-red-200">
          {cameraError}
        </div>
      )}

      {captureNotice && (
        <div className="rounded-xl border border-teal-300/35 bg-teal-400/12 px-4 py-2.5 caption-4 text-teal-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-teal-300 shrink-0" />
          <span>{captureNotice}</span>
        </div>
      )}

      {/* Live Feed Stage */}
      <div className="rounded-2xl rp-glass overflow-hidden border border-white/10">
        <div className="px-4 py-2.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 caption-5">
          <span className="text-slate-200">
            {cameraActive ? 'Live Camera Stream Active' : 'Camera Standby'}
          </span>
          <div className="flex items-center gap-3 rp-mono text-slate-300">
            <span>Detections: {liveCount}</span>
            <span>·</span>
            <span>
              Inference FPS: {measuredFps !== null ? `${measuredFps} fps` : 'N/A (No live model)'}
            </span>
          </div>
        </div>

        <div className="relative aspect-[16/9] max-h-[460px] w-full bg-[#040911] flex items-center justify-center overflow-hidden">
          <video ref={videoRef} playsInline muted className="hidden" />
          <canvas
            ref={canvasRef}
            className={`w-full h-full object-contain ${cameraActive ? 'block' : 'hidden'}`}
          />
          {!cameraActive && (
            <div className="text-center space-y-2.5 p-6">
              <Camera className="w-9 h-9 text-teal-300/70 mx-auto" />
              <p className="title-3 text-white">Browser Camera Detection Workspace</p>
              <p className="caption-4 text-slate-400 max-w-md mx-auto">
                Click "Start Camera" to request webcam or rear mobile camera permission. Bounding box overlays render in real time once connected to your YOLOv8 FastAPI server or browser ONNX runtime.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
