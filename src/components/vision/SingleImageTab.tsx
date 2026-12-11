import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  MapPin,
  Play,
  Send,
  Upload,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useVision } from '../../context/VisionContext';
import {
  getInferenceAdapter,
  type ImageInferenceOutput,
} from '../../services/inferenceService';
import type { DetectionRecord } from '../../types/vision';
import { getDemoRoadSamples, type DemoRoadSample } from '../../utils/visionCanvas';
import { parseJpegExifGps } from '../../utils/yoloMath';
import { RP_SPRING_MICRO } from '../../utils/motionPresets';

interface SingleImageTabProps {
  onSentToQueue?: (count: number) => void;
}

export function SingleImageTab({ onSentToQueue }: SingleImageTabProps) {
  const { state, updateSettings, addDetections } = useVision();
  const { settings } = state;

  const samples = useMemo(() => getDemoRoadSamples(), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedUrl, setSelectedUrl] = useState<string>(samples[0]?.dataUrl ?? '');
  const [selectedFilename, setSelectedFilename] = useState<string>(
    samples[0]?.filename ?? 'rnsit_sample.jpg'
  );
  const [selectedFile, setSelectedFile] = useState<File | undefined>(undefined);
  const [demoRegionsHint, setDemoRegionsHint] = useState<
    DemoRoadSample['groundRegions'] | undefined
  >(samples[0]?.groundRegions);
  const [extractedGps, setExtractedGps] = useState<{
    latitude: number;
    longitude: number;
    source: 'exif' | 'device-sync';
  } | null>(
    samples[0]?.simulatedGps
      ? { ...samples[0].simulatedGps, source: 'exif' }
      : null
  );

  const [dragActive, setDragActive] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ImageInferenceOutput | null>(null);
  const [queuedFeedback, setQueuedFeedback] = useState<string | null>(null);

  const runDetection = useCallback(
    async (
      urlOverride?: string,
      nameOverride?: string,
      fileOverride?: File,
      regionsOverride?: DemoRoadSample['groundRegions']
    ) => {
      const targetUrl = urlOverride ?? selectedUrl;
      if (!targetUrl) return;
      setProcessing(true);
      setErrorMessage(null);
      setQueuedFeedback(null);

      try {
        const adapter = getInferenceAdapter(settings.activeAdapter);
        const output = await adapter.detectImage(
          {
            imageUrl: targetUrl,
            filename: nameOverride ?? selectedFilename,
            file: fileOverride ?? selectedFile,
            demoRegionsHint: regionsOverride ?? demoRegionsHint,
          },
          settings
        );
        setResult(output);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Inference failed. Check adapter configuration.'
        );
      } finally {
        setProcessing(false);
      }
    },
    [selectedUrl, selectedFilename, selectedFile, demoRegionsHint, settings]
  );

  // Automatically re-render when threshold / bounding box controls change and a result already exists
  useEffect(() => {
    if (result && selectedUrl) {
      void runDetection();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    settings.confidenceThreshold,
    settings.iouThreshold,
    settings.showBoundingBoxes,
    settings.inputResolution,
    settings.activeAdapter,
  ]);

  const handleLoadSample = (sample: DemoRoadSample) => {
    setSelectedUrl(sample.dataUrl);
    setSelectedFilename(sample.filename);
    setSelectedFile(undefined);
    setDemoRegionsHint(sample.groundRegions);
    setExtractedGps(
      sample.simulatedGps ? { ...sample.simulatedGps, source: 'exif' } : null
    );
    setQueuedFeedback(null);
    void runDetection(sample.dataUrl, sample.filename, undefined, sample.groundRegions);
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Please select a JPEG, PNG, or WebP road surface image.');
      return;
    }

    setErrorMessage(null);
    setQueuedFeedback(null);
    setSelectedFile(file);
    setSelectedFilename(file.name);
    setDemoRegionsHint(undefined);

    // Parse real JPEG EXIF GPS if present
    try {
      const buf = await file.arrayBuffer();
      const exif = parseJpegExifGps(buf);
      setExtractedGps(exif ? { ...exif, source: 'exif' } : null);
    } catch {
      setExtractedGps(null);
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (dataUrl) {
        setSelectedUrl(dataUrl);
        void runDetection(dataUrl, file.name, file, undefined);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSendToReviewQueue = async () => {
    if (!result || result.predictions.length === 0) return;

    const nowIso = new Date().toISOString();
    const newRecords: DetectionRecord[] = result.predictions.map((pred, idx) => ({
      id: `DET-${Date.now().toString().slice(-5)}-${idx + 1}`,
      modelVersion: result.modelVersion,
      inferenceMode: result.adapterMode,
      isDemoOutput: result.isDemoOutput,
      sourceType: 'image',
      sourceFilename: selectedFilename,
      deviceId: null,
      surveyId: null,
      roadSegmentId: null,
      timestamp: nowIso,
      defectClass: pred.defectClass,
      classLabel: pred.className,
      confidence: pred.confidence,
      bbox: pred.bbox,
      imageWidth: result.imageWidth,
      imageHeight: result.imageHeight,
      originalImageRef: selectedUrl,
      annotatedImageRef: result.annotatedImageUrl,
      latitude: extractedGps ? extractedGps.latitude : null,
      longitude: extractedGps ? extractedGps.longitude : null,
      gpsAccuracyM: extractedGps ? 3.5 : null,
      gpsSource: extractedGps ? extractedGps.source : 'unlocated',
      vehicleSpeedKmh: null,
      accelerometerX: null,
      accelerometerY: null,
      accelerometerZ: null,
      estimatedSeverity: 'moderate', // Explicitly separate from YOLOv8 confidence; engineer adjusts in Review Queue
      reviewStatus: 'pending',
      reviewNotes: extractedGps
        ? 'Queued from Single Image Detection with EXIF GPS metadata.'
        : 'Queued from Single Image Detection without GPS metadata (held in Unlocated Queue).',
      inferenceTimeMs: result.inferenceTimeMs,
    }));

    await addDetections(newRecords);
    setQueuedFeedback(
      `Sent ${newRecords.length} detection${newRecords.length > 1 ? 's' : ''} to Review Queue${
        extractedGps ? '' : ' (Unlocated Queue — assign GPS before publishing)'
      }.`
    );
    onSentToQueue?.(newRecords.length);
  };

  const potholeCount =
    result?.predictions.filter((p) => p.defectClass === 'pothole').length ?? 0;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Left Control & Upload Rail */}
      <div className="xl:col-span-4 space-y-4">
        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const dropped = e.dataTransfer.files?.[0] ?? null;
            void handleFileSelected(dropped);
          }}
          className={`rounded-2xl rp-glass p-5 border transition-colors ${
            dragActive
              ? 'border-teal-300/60 bg-teal-400/10'
              : 'border-white/10 hover:border-white/20'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
          />
          <div className="flex flex-col items-center text-center gap-2.5 py-2">
            <div className="w-10 h-10 rounded-xl bg-teal-400/12 border border-teal-300/25 flex items-center justify-center text-teal-300">
              <Upload className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <p className="caption-2 text-white">Drop road inspection photo</p>
              <p className="caption-5 text-slate-400 mt-0.5">
                JPEG (EXIF GPS parsed automatically), PNG, or WebP
              </p>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={RP_SPRING_MICRO}
              onClick={() => fileInputRef.current?.click()}
              className="mt-1 rounded-xl px-4 py-2 bg-white/[0.06] border border-white/12 text-slate-100 hover:bg-white/[0.1] button-xsm transition-colors"
            >
              Browse local image
            </motion.button>
          </div>

          {/* 1-click built-in RNSIT sample frames */}
          <div className="mt-4 pt-4 border-t border-white/10 space-y-2">
            <p className="caption-5 text-slate-400 uppercase tracking-wider">
              Quick RNSIT Road Samples
            </p>
            <div className="space-y-1.5">
              {samples.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleLoadSample(s)}
                  className={`w-full text-left px-3 py-2 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                    selectedFilename === s.filename
                      ? 'bg-teal-400/14 border-teal-300/35 text-teal-100'
                      : 'bg-white/[0.025] border-white/8 text-slate-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <span className="caption-4 truncate">{s.label}</span>
                  <span className="caption-5 rp-mono text-slate-400 shrink-0">
                    {s.simulatedGps ? 'GPS' : 'No GPS'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* YOLOv8 Inference Parameters */}
        <div className="rounded-2xl rp-glass p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="caption-2 text-white">Inference Controls</h3>
            <span className="caption-5 rp-mono text-teal-200">
              {settings.inputResolution}×{settings.inputResolution}
            </span>
          </div>

          <div className="space-y-3">
            {/* Confidence threshold (default 0.50) */}
            <div>
              <div className="flex items-center justify-between caption-5 mb-1.5">
                <label htmlFor="conf-slider" className="text-slate-300">
                  Confidence threshold
                </label>
                <span className="rp-mono text-teal-200">
                  {settings.confidenceThreshold.toFixed(2)}
                </span>
              </div>
              <input
                id="conf-slider"
                type="range"
                min={0.1}
                max={0.95}
                step={0.05}
                value={settings.confidenceThreshold}
                onChange={(e) =>
                  updateSettings({ confidenceThreshold: Number(e.target.value) })
                }
                className="w-full accent-teal-300"
              />
            </div>

            {/* IoU threshold (default 0.45) */}
            <div>
              <div className="flex items-center justify-between caption-5 mb-1.5">
                <label htmlFor="iou-slider" className="text-slate-300">
                  NMS IoU threshold
                </label>
                <span className="rp-mono text-teal-200">
                  {settings.iouThreshold.toFixed(2)}
                </span>
              </div>
              <input
                id="iou-slider"
                type="range"
                min={0.15}
                max={0.85}
                step={0.05}
                value={settings.iouThreshold}
                onChange={(e) =>
                  updateSettings({ iouThreshold: Number(e.target.value) })
                }
                className="w-full accent-teal-300"
              />
            </div>

            {/* Resolution selector */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="caption-5 text-slate-300">Input resolution</span>
              <div className="flex items-center gap-1.5">
                {([416, 640, 800] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => updateSettings({ inputResolution: res })}
                    className={`px-2.5 py-1 rounded-lg caption-5 rp-mono border transition-colors ${
                      settings.inputResolution === res
                        ? 'bg-teal-400/18 border-teal-300/40 text-teal-100'
                        : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {res}
                  </button>
                ))}
              </div>
            </div>

            {/* Bounding box toggle */}
            <div className="flex items-center justify-between pt-1">
              <span className="caption-5 text-slate-300">Bounding box overlay</span>
              <button
                type="button"
                onClick={() =>
                  updateSettings({ showBoundingBoxes: !settings.showBoundingBoxes })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/10 caption-5 text-slate-200 hover:bg-white/[0.08]"
              >
                {settings.showBoundingBoxes ? (
                  <>
                    <Eye className="w-3.5 h-3.5 text-teal-300" />
                    <span>Visible</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                    <span>Hidden</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            transition={RP_SPRING_MICRO}
            disabled={!selectedUrl || processing}
            onClick={() => void runDetection()}
            className="w-full flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/28 disabled:opacity-50 button-sm transition-colors"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>{processing ? 'Running YOLOv8 Pipeline…' : 'Run Pothole Detection'}</span>
          </motion.button>
        </div>
      </div>

      {/* Right Preview & Output Workspace */}
      <div className="xl:col-span-8 space-y-4">
        {/* Telemetry / Inference Status Strip */}
        <div className="rounded-2xl rp-glass p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <p className="caption-5 text-slate-400">Detected potholes</p>
            <p className="title-2 rp-mono text-white mt-0.5">
              {result ? potholeCount : '—'}
              {result && result.predictions.length > potholeCount ? (
                <span className="caption-5 text-slate-400 ml-1.5">
                  ({result.predictions.length} total)
                </span>
              ) : null}
            </p>
          </div>
          <div>
            <p className="caption-5 text-slate-400">Inference time</p>
            <p className="title-3 rp-mono text-white mt-1">
              {result
                ? result.inferenceTimeMs !== null
                  ? `${result.inferenceTimeMs} ms`
                  : 'N/A (Demo)'
                : '—'}
            </p>
          </div>
          <div>
            <p className="caption-5 text-slate-400">Model version</p>
            <p className="caption-3 rp-mono text-teal-200 mt-1.5 truncate">
              {result?.modelVersion ?? settings.selectedModelId}
            </p>
          </div>
          <div>
            <p className="caption-5 text-slate-400">Status</p>
            <p className="caption-3 text-slate-200 mt-1.5 truncate">
              {processing
                ? 'Processing'
                : result
                  ? result.isDemoOutput
                    ? 'Demo Result'
                    : 'Live Model Output'
                  : 'Ready'}
            </p>
          </div>
        </div>

        {/* Honest demonstration notice or error */}
        {errorMessage && (
          <div className="rounded-xl border border-red-400/35 bg-red-500/10 px-4 py-3 caption-4 text-red-200">
            {errorMessage}
          </div>
        )}
        {result?.isDemoOutput && (
          <div className="rounded-xl border border-amber-300/30 bg-amber-400/8 px-4 py-2.5 caption-4 text-amber-100/90 flex flex-wrap items-center justify-between gap-2">
            <span>
              Demonstration Mode Output · Connect a FastAPI YOLOv8 server or browser ONNX model in{' '}
              <strong className="text-amber-200 font-medium">AI Models</strong> for live weight inference.
            </span>
            <span className="caption-5 rp-mono text-amber-200/85">
              Conf ≥ {settings.confidenceThreshold.toFixed(2)} · IoU {settings.iouThreshold.toFixed(2)}
            </span>
          </div>
        )}

        {/* Dual Side-by-Side Comparison: Original Input vs Annotated Detection Output */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl rp-glass overflow-hidden border border-white/10">
            <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 caption-4 text-slate-200">
                <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                <span>Original Input</span>
              </div>
              <span className="caption-5 rp-mono text-slate-400 truncate max-w-[180px]">
                {selectedFilename}
              </span>
            </div>
            <div className="aspect-[16/10] bg-[#040911] flex items-center justify-center overflow-hidden">
              {selectedUrl ? (
                <img
                  src={selectedUrl}
                  alt={`Original road input ${selectedFilename}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <p className="caption-4 text-slate-500">Select or drop an image</p>
              )}
            </div>
          </div>

          <div className="rounded-2xl rp-glass overflow-hidden border border-teal-300/20">
            <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 caption-4 text-teal-100">
                <Layers className="w-3.5 h-3.5 text-teal-300" />
                <span>Annotated YOLOv8 Output</span>
              </div>
              <span className="caption-5 rp-mono text-teal-200/80">
                {result
                  ? `${result.imageWidth}×${result.imageHeight}px`
                  : 'Awaiting run'}
              </span>
            </div>
            <div className="aspect-[16/10] bg-[#040911] flex items-center justify-center overflow-hidden">
              {result?.annotatedImageUrl ? (
                <img
                  src={result.annotatedImageUrl}
                  alt="Annotated YOLOv8 pothole detection output"
                  className="w-full h-full object-contain"
                />
              ) : (
                <p className="caption-4 text-slate-500">
                  Run detection to generate bounding boxes
                </p>
              )}
            </div>
          </div>
        </div>

        {/* GPS Metadata & Detected Bounding Box Table */}
        <div className="rounded-2xl rp-glass p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="caption-2 text-white">Detected Bounding Boxes</h3>
              <p className="caption-5 text-slate-400">
                Bounding box coordinates are pixel measurements only · Physical depth requires lidar or field verification.
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="caption-5 text-slate-300 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-teal-300" />
                {extractedGps
                  ? `EXIF GPS: ${extractedGps.latitude.toFixed(5)} N, ${extractedGps.longitude.toFixed(5)} E`
                  : 'No EXIF GPS · Will enter Unlocated Queue'}
              </span>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={RP_SPRING_MICRO}
                disabled={!result || result.predictions.length === 0}
                onClick={() => void handleSendToReviewQueue()}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-teal-400/18 border border-teal-300/35 text-teal-100 hover:bg-teal-400/26 disabled:opacity-45 button-xsm transition-colors"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Send to Review Queue</span>
              </motion.button>
            </div>
          </div>

          {queuedFeedback && (
            <div className="rounded-xl border border-teal-300/35 bg-teal-400/12 px-3.5 py-2.5 caption-4 text-teal-100 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-300 shrink-0" />
              <span>{queuedFeedback}</span>
            </div>
          )}

          {result && result.predictions.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 caption-5 text-slate-400">
                    <th className="py-2 pr-3 font-medium">#</th>
                    <th className="py-2 pr-3 font-medium">Class Label</th>
                    <th className="py-2 pr-3 font-medium">Model Confidence</th>
                    <th className="py-2 pr-3 font-medium">Bounding Box (px)</th>
                    <th className="py-2 font-medium">Severity Assignment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6 caption-4">
                  {result.predictions.map((p, idx) => (
                    <tr key={`${p.className}-${idx}`} className="text-slate-200">
                      <td className="py-2 pr-3 rp-mono text-slate-400">{idx + 1}</td>
                      <td className="py-2 pr-3 capitalize text-white font-medium">
                        {p.className}
                      </td>
                      <td className="py-2 pr-3 rp-mono text-teal-200">
                        {(p.confidence * 100).toFixed(1)}%
                      </td>
                      <td className="py-2 pr-3 rp-mono text-slate-300">
                        x:{Math.round(p.bbox.x)} y:{Math.round(p.bbox.y)} ·{' '}
                        {Math.round(p.bbox.width)}×{Math.round(p.bbox.height)}px
                      </td>
                      <td className="py-2 caption-5 text-slate-400">
                        Assigned during engineer review (separate from confidence)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="caption-4 text-slate-400 py-3">
              {result
                ? 'No detections met the current confidence threshold. Lower the threshold or test another road frame.'
                : 'Click "Run Pothole Detection" to analyze the loaded frame.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
