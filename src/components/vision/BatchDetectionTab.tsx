import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Images,
  Play,
  Send,
  Upload,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useVision } from '../../context/VisionContext';
import { getInferenceAdapter } from '../../services/inferenceService';
import type {
  BatchDetectionJob,
  BatchImageItemResult,
  DetectionRecord,
} from '../../types/vision';
import { getDemoRoadSamples } from '../../utils/visionCanvas';
import { parseJpegExifGps } from '../../utils/yoloMath';
import { RP_SPRING_MICRO } from '../../utils/motionPresets';

interface BatchDetectionTabProps {
  onSentToQueue?: (count: number) => void;
}

export function BatchDetectionTab({ onSentToQueue }: BatchDetectionTabProps) {
  const { state, addBatchJob, addDetections } = useVision();
  const { settings } = state;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [activeBatch, setActiveBatch] = useState<BatchDetectionJob | null>(null);
  const [showOriginalIds, setShowOriginalIds] = useState<Record<string, boolean>>({});
  const [queuedNotice, setQueuedNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const runDemoBatch = async () => {
    const samples = getDemoRoadSamples();
    setProcessing(true);
    setErrorMessage(null);
    setQueuedNotice(null);
    setProgressPct(5);

    try {
      const adapter = getInferenceAdapter(settings.activeAdapter);
      const items: BatchImageItemResult[] = [];
      let totalDetections = 0;

      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        setProgressText(`Processing ${s.filename} (${i + 1}/${samples.length})…`);
        const out = await adapter.detectImage(
          {
            imageUrl: s.dataUrl,
            filename: s.filename,
            demoRegionsHint: s.groundRegions,
          },
          settings
        );
        totalDetections += out.predictions.length;
        items.push({
          id: `BAT-ITEM-${i + 1}`,
          filename: s.filename,
          imageWidth: out.imageWidth,
          imageHeight: out.imageHeight,
          originalImageUrl: s.dataUrl,
          annotatedImageUrl: out.annotatedImageUrl,
          predictions: out.predictions,
          exifGps: s.simulatedGps,
          inferenceTimeMs: out.inferenceTimeMs,
          status: 'completed',
        });
        setProgressPct(Math.round(((i + 1) / samples.length) * 100));
      }

      const job: BatchDetectionJob = {
        id: `BAT-${Date.now().toString().slice(-5)}`,
        createdAt: new Date().toISOString(),
        status: 'completed',
        totalImages: samples.length,
        processedImages: samples.length,
        totalDetections,
        modelVersion:
          settings.activeAdapter === 'mock-demo'
            ? 'yolov8-demo-preview'
            : settings.selectedModelId,
        inferenceMode: settings.activeAdapter,
        isDemoOutput: settings.activeAdapter === 'mock-demo',
        items,
      };
      setActiveBatch(job);
      addBatchJob(job);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Batch inference failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const imgFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imgFiles.length === 0) {
      setErrorMessage('Please select one or more JPEG/PNG/WebP images.');
      return;
    }

    setProcessing(true);
    setErrorMessage(null);
    setQueuedNotice(null);
    setProgressPct(5);

    try {
      const adapter = getInferenceAdapter(settings.activeAdapter);
      const items: BatchImageItemResult[] = [];
      let totalDetections = 0;

      for (let i = 0; i < imgFiles.length; i++) {
        const file = imgFiles[i];
        setProgressText(`Processing ${file.name} (${i + 1}/${imgFiles.length})…`);
        const buf = await file.arrayBuffer();
        const exif = parseJpegExifGps(buf);
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.readAsDataURL(file);
        });

        try {
          const out = await adapter.detectImage(
            { imageUrl: dataUrl, filename: file.name, file },
            settings
          );
          totalDetections += out.predictions.length;
          items.push({
            id: `BAT-ITEM-${i + 1}`,
            filename: file.name,
            imageWidth: out.imageWidth,
            imageHeight: out.imageHeight,
            originalImageUrl: dataUrl,
            annotatedImageUrl: out.annotatedImageUrl,
            predictions: out.predictions,
            exifGps: exif,
            inferenceTimeMs: out.inferenceTimeMs,
            status: 'completed',
          });
        } catch (err) {
          items.push({
            id: `BAT-ITEM-${i + 1}`,
            filename: file.name,
            imageWidth: 0,
            imageHeight: 0,
            originalImageUrl: dataUrl,
            annotatedImageUrl: dataUrl,
            predictions: [],
            exifGps: exif,
            inferenceTimeMs: null,
            status: 'error',
            errorMessage: err instanceof Error ? err.message : 'Inference error',
          });
        }

        setProgressPct(Math.round(((i + 1) / imgFiles.length) * 100));
      }

      const job: BatchDetectionJob = {
        id: `BAT-${Date.now().toString().slice(-5)}`,
        createdAt: new Date().toISOString(),
        status: 'completed',
        totalImages: imgFiles.length,
        processedImages: imgFiles.length,
        totalDetections,
        modelVersion:
          settings.activeAdapter === 'mock-demo'
            ? 'yolov8-demo-preview'
            : settings.selectedModelId,
        inferenceMode: settings.activeAdapter,
        isDemoOutput: settings.activeAdapter === 'mock-demo',
        items,
      };
      setActiveBatch(job);
      addBatchJob(job);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Batch processing failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleQueueAll = async () => {
    if (!activeBatch) return;
    const now = Date.now();
    const records: DetectionRecord[] = [];

    activeBatch.items.forEach((item, itemIdx) => {
      item.predictions.forEach((pred, predIdx) => {
        records.push({
          id: `DET-BAT-${now.toString().slice(-5)}-${itemIdx + 1}-${predIdx + 1}`,
          modelVersion: activeBatch.modelVersion,
          inferenceMode: activeBatch.inferenceMode,
          isDemoOutput: activeBatch.isDemoOutput,
          sourceType: 'batch',
          sourceFilename: item.filename,
          deviceId: null,
          surveyId: null,
          roadSegmentId: null,
          timestamp: new Date(now + itemIdx * 1000).toISOString(),
          defectClass: pred.defectClass,
          classLabel: pred.className,
          confidence: pred.confidence,
          bbox: pred.bbox,
          imageWidth: item.imageWidth,
          imageHeight: item.imageHeight,
          originalImageRef: item.originalImageUrl,
          annotatedImageRef: item.annotatedImageUrl,
          latitude: item.exifGps ? item.exifGps.latitude : null,
          longitude: item.exifGps ? item.exifGps.longitude : null,
          gpsAccuracyM: item.exifGps ? 3.5 : null,
          gpsSource: item.exifGps ? 'exif' : 'unlocated',
          vehicleSpeedKmh: null,
          accelerometerX: null,
          accelerometerY: null,
          accelerometerZ: null,
          estimatedSeverity: 'moderate',
          reviewStatus: 'pending',
          reviewNotes: item.exifGps
            ? `Queued from Batch ${activeBatch.id} with EXIF GPS.`
            : `Queued from Batch ${activeBatch.id} without EXIF GPS (Unlocated Queue).`,
          inferenceTimeMs: item.inferenceTimeMs,
        });
      });
    });

    if (records.length === 0) return;
    await addDetections(records);
    setQueuedNotice(`Sent ${records.length} batch detections to Review Queue.`);
    onSentToQueue?.(records.length);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl rp-glass p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="title-3 text-white">Batch Image Survey Inference</h3>
          <p className="caption-4 text-slate-400">
            Upload multiple road survey images at once. EXIF GPS coordinates are extracted per image; untagged images route cleanly to the Unlocated Queue.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={RP_SPRING_MICRO}
            disabled={processing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 bg-white/[0.06] border border-white/12 text-slate-100 hover:bg-white/[0.1] disabled:opacity-50 button-xsm"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Multiple Images</span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={RP_SPRING_MICRO}
            disabled={processing}
            onClick={() => void runDemoBatch()}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/28 disabled:opacity-50 button-xsm"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run 3-Image RNSIT Batch (Demo)</span>
          </motion.button>
        </div>
      </div>

      {processing && (
        <div className="rounded-2xl rp-glass p-4 space-y-2">
          <div className="flex items-center justify-between caption-4">
            <span className="text-slate-200">{progressText}</span>
            <span className="rp-mono text-teal-200">{progressPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-teal-400 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-xl border border-red-400/35 bg-red-500/10 px-4 py-3 caption-4 text-red-200">
          {errorMessage}
        </div>
      )}

      {activeBatch ? (
        <div className="space-y-4">
          <div className="rounded-2xl rp-glass p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <p className="caption-5 text-slate-400">Batch ID</p>
                <p className="caption-2 rp-mono text-white mt-0.5">{activeBatch.id}</p>
              </div>
              <div>
                <p className="caption-5 text-slate-400">Images processed</p>
                <p className="caption-2 rp-mono text-white mt-0.5">
                  {activeBatch.processedImages} / {activeBatch.totalImages}
                </p>
              </div>
              <div>
                <p className="caption-5 text-slate-400">Total detections</p>
                <p className="caption-2 rp-mono text-teal-200 mt-0.5">
                  {activeBatch.totalDetections}
                </p>
              </div>
              <div>
                <p className="caption-5 text-slate-400">Mode</p>
                <p className="caption-3 text-amber-200 mt-0.5">
                  {activeBatch.isDemoOutput ? 'Demonstration Output' : 'Live Model'}
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={RP_SPRING_MICRO}
              disabled={activeBatch.totalDetections === 0}
              onClick={() => void handleQueueAll()}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/28 disabled:opacity-45 button-xsm"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send All {activeBatch.totalDetections} Detections to Review Queue</span>
            </motion.button>
          </div>

          {queuedNotice && (
            <div className="rounded-xl border border-teal-300/35 bg-teal-400/12 px-4 py-2.5 caption-4 text-teal-100 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-300 shrink-0" />
              <span>{queuedNotice}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {activeBatch.items.map((item) => {
              const viewingOriginal = Boolean(showOriginalIds[item.id]);
              return (
                <div
                  key={item.id}
                  className="rounded-2xl rp-glass overflow-hidden border border-white/10 flex flex-col"
                >
                  <div className="aspect-[16/10] bg-[#040911] overflow-hidden relative">
                    <img
                      src={viewingOriginal ? item.originalImageUrl : item.annotatedImageUrl}
                      alt={item.filename}
                      className="w-full h-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setShowOriginalIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-[#040911]/85 border border-white/15 caption-5 text-slate-200 hover:text-white"
                    >
                      {viewingOriginal ? 'Show Annotated' : 'Show Original'}
                    </button>
                  </div>
                  <div className="p-3.5 space-y-1.5 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="caption-3 text-white truncate">{item.filename}</p>
                      <span className="caption-4 rp-mono text-teal-200 shrink-0">
                        {item.predictions.length} det
                      </span>
                    </div>
                    <p className="caption-5 text-slate-400 rp-mono">
                      {item.exifGps
                        ? `EXIF: ${item.exifGps.latitude.toFixed(4)} N, ${item.exifGps.longitude.toFixed(4)} E`
                        : 'No EXIF GPS · Unlocated Queue'}
                    </p>
                    {item.predictions.length > 0 && (
                      <div className="pt-1 flex flex-wrap gap-x-2 gap-y-0.5 caption-5 text-slate-300">
                        {item.predictions.map((p, idx) => (
                          <span key={idx} className="rp-mono">
                            {p.className} {(p.confidence * 100).toFixed(0)}%
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl rp-glass p-10 text-center space-y-3 border border-white/10">
          <Images className="w-8 h-8 text-teal-300/80 mx-auto" />
          <p className="title-3 text-white">No batch survey run yet</p>
          <p className="caption-4 text-slate-400 max-w-md mx-auto">
            Upload a folder of inspection photos or launch the 3-image RNSIT sample batch to verify parallel detection and EXIF GPS extraction.
          </p>
        </div>
      )}
    </div>
  );
}
