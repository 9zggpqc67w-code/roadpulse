import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Film,
  Play,
  Send,
  Upload,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useVision } from '../../context/VisionContext';
import { getInferenceAdapter } from '../../services/inferenceService';
import type {
  DetectionRecord,
  FrameDetectionPacket,
  TrackedObjectObservation,
  VideoDetectionJob,
} from '../../types/vision';
import {
  extractSampledFramesFromVideo,
  generateDemoDashcamSequence,
} from '../../utils/visionCanvas';
import { trackVideoDetections } from '../../utils/yoloMath';
import { RP_SPRING_MICRO } from '../../utils/motionPresets';

interface ProcessedFrameView {
  frameIndex: number;
  timestampSec: number;
  originalUrl: string;
  annotatedUrl: string;
  detectionCount: number;
}

interface VideoDetectionTabProps {
  onSentToQueue?: (count: number) => void;
}

export function VideoDetectionTab({ onSentToQueue }: VideoDetectionTabProps) {
  const { state, addVideoJob, addDetections } = useVision();
  const { settings } = state;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);
  const [videoFilename, setVideoFilename] = useState<string>(
    'rnsit_vishnuvardhan_dashcam_demo.mp4'
  );
  const [processing, setProcessing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<VideoDetectionJob | null>(null);
  const [frameViews, setFrameViews] = useState<ProcessedFrameView[]>([]);
  const [selectedFrameIdx, setSelectedFrameIdx] = useState<number>(0);
  const [queuedNotice, setQueuedNotice] = useState<string | null>(null);

  const runDashcamDemoSequence = async () => {
    setProcessing(true);
    setErrorMessage(null);
    setQueuedNotice(null);
    setProgressPct(5);
    setUploadedVideoUrl(null);
    setVideoFilename('rnsit_vishnuvardhan_dashcam_demo.mp4');

    try {
      const adapter = getInferenceAdapter(settings.activeAdapter);
      const sequence = generateDemoDashcamSequence();
      const packets: FrameDetectionPacket[] = [];
      const views: ProcessedFrameView[] = [];
      let rawHits = 0;
      const latencies: number[] = [];

      for (let i = 0; i < sequence.length; i++) {
        const frame = sequence[i];
        const out = await adapter.detectImage(
          {
            imageUrl: frame.dataUrl,
            filename: `dashcam_f${frame.frameIndex}.jpg`,
            demoRegionsHint: frame.groundRegions,
          },
          settings
        );

        rawHits += out.predictions.length;
        if (typeof out.inferenceTimeMs === 'number') {
          latencies.push(out.inferenceTimeMs);
        }

        packets.push({
          frameIndex: frame.frameIndex,
          timestampSec: frame.timestampSec,
          predictions: out.predictions,
        });

        views.push({
          frameIndex: frame.frameIndex,
          timestampSec: frame.timestampSec,
          originalUrl: frame.dataUrl,
          annotatedUrl: out.annotatedImageUrl,
          detectionCount: out.predictions.length,
        });

        setProgressPct(Math.round(((i + 1) / sequence.length) * 100));
      }

      // Collapse repeated detections across consecutive frames into unique physical defects
      const tracks = trackVideoDetections(packets, 0.22, 3).map((trk) => {
        const bestView = views.find((v) => v.frameIndex === trk.bestFrameIndex);
        return {
          ...trk,
          originalFrameUrl: bestView?.originalUrl,
          annotatedFrameUrl: bestView?.annotatedUrl,
        };
      });

      const job: VideoDetectionJob = {
        id: `VID-${Date.now().toString().slice(-5)}`,
        filename: 'rnsit_vishnuvardhan_dashcam_demo.mp4',
        createdAt: new Date().toISOString(),
        status: 'completed',
        progressPct: 100,
        durationSec: 5.0,
        fpsSampled: 2,
        totalFramesSampled: sequence.length,
        processedFrames: sequence.length,
        rawFrameDetectionsCount: rawHits,
        uniqueTracks: tracks,
        modelVersion:
          settings.activeAdapter === 'mock-demo'
            ? 'yolov8-demo-preview'
            : settings.selectedModelId,
        inferenceMode: settings.activeAdapter,
        isDemoOutput: settings.activeAdapter === 'mock-demo',
        avgInferenceMs:
          latencies.length > 0
            ? Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1))
            : null,
      };

      setFrameViews(views);
      setSelectedFrameIdx(tracks[0]?.bestFrameIndex ?? 1);
      setActiveJob(job);
      addVideoJob(job);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to process dashcam sequence.'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleVideoFileUpload = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setErrorMessage('Please upload an MP4 or WebM dashcam video file.');
      return;
    }

    setErrorMessage(null);
    setQueuedNotice(null);
    setProcessing(true);
    setProgressPct(5);
    setVideoFilename(file.name);

    const objectUrl = URL.createObjectURL(file);
    setUploadedVideoUrl(objectUrl);

    try {
      const { durationSec, frames } = await extractSampledFramesFromVideo(
        objectUrl,
        1,
        12,
        (pct) => setProgressPct(Math.round(pct * 0.45))
      );

      const adapter = getInferenceAdapter(settings.activeAdapter);
      const packets: FrameDetectionPacket[] = [];
      const views: ProcessedFrameView[] = [];
      let rawHits = 0;
      const latencies: number[] = [];

      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        const out = await adapter.detectImage(
          {
            imageUrl: f.dataUrl,
            filename: `${file.name}_f${f.frameIndex}.jpg`,
          },
          settings
        );

        rawHits += out.predictions.length;
        if (typeof out.inferenceTimeMs === 'number') {
          latencies.push(out.inferenceTimeMs);
        }

        packets.push({
          frameIndex: f.frameIndex,
          timestampSec: f.timestampSec,
          predictions: out.predictions,
        });
        views.push({
          frameIndex: f.frameIndex,
          timestampSec: f.timestampSec,
          originalUrl: f.dataUrl,
          annotatedUrl: out.annotatedImageUrl,
          detectionCount: out.predictions.length,
        });
        setProgressPct(45 + Math.round(((i + 1) / frames.length) * 55));
      }

      const tracks = trackVideoDetections(packets, 0.22, 3).map((trk) => {
        const bestView = views.find((v) => v.frameIndex === trk.bestFrameIndex);
        return {
          ...trk,
          originalFrameUrl: bestView?.originalUrl,
          annotatedFrameUrl: bestView?.annotatedUrl,
        };
      });

      const job: VideoDetectionJob = {
        id: `VID-${Date.now().toString().slice(-5)}`,
        filename: file.name,
        createdAt: new Date().toISOString(),
        status: 'completed',
        progressPct: 100,
        durationSec,
        fpsSampled: 1,
        totalFramesSampled: frames.length,
        processedFrames: frames.length,
        rawFrameDetectionsCount: rawHits,
        uniqueTracks: tracks,
        modelVersion:
          settings.activeAdapter === 'mock-demo'
            ? 'yolov8-demo-preview'
            : settings.selectedModelId,
        inferenceMode: settings.activeAdapter,
        isDemoOutput: settings.activeAdapter === 'mock-demo',
        avgInferenceMs:
          latencies.length > 0
            ? Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1))
            : null,
      };

      setFrameViews(views);
      setSelectedFrameIdx(tracks[0]?.bestFrameIndex ?? 0);
      setActiveJob(job);
      addVideoJob(job);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to process uploaded video.'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleQueueUniqueTracks = async (tracks: TrackedObjectObservation[]) => {
    if (!activeJob || tracks.length === 0) return;

    const now = Date.now();
    const records: DetectionRecord[] = tracks.map((trk, idx) => ({
      id: `DET-VID-${now.toString().slice(-5)}-${idx + 1}`,
      modelVersion: activeJob.modelVersion,
      inferenceMode: activeJob.inferenceMode,
      isDemoOutput: activeJob.isDemoOutput,
      sourceType: 'video',
      sourceFilename: `${activeJob.filename} (${trk.trackId})`,
      deviceId: null,
      surveyId: null,
      roadSegmentId: null,
      timestamp: new Date(now + Math.round(trk.bestTimestampSec * 1000)).toISOString(),
      defectClass: trk.defectClass,
      classLabel: trk.classLabel,
      confidence: trk.maxConfidence,
      bbox: trk.representativeBox,
      imageWidth: 800,
      imageHeight: 500,
      originalImageRef: trk.originalFrameUrl ?? '',
      annotatedImageRef: trk.annotatedFrameUrl ?? '',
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
      duplicateCount: trk.frameCount,
      trackId: trk.trackId,
      frameTimestampSec: trk.bestTimestampSec,
      reviewNotes: `Tracked across ${trk.frameCount} video frame${
        trk.frameCount > 1 ? 's' : ''
      } (${trk.firstTimestampSec}s–${trk.lastTimestampSec}s). Collapsed into 1 unique physical defect; assign GPS log or map pin before publishing.`,
      inferenceTimeMs: activeJob.avgInferenceMs,
    }));

    await addDetections(records);
    setQueuedNotice(
      `Sent ${records.length} deduplicated video tracks to Review Queue (Unlocated Queue until GPS log or map position is attached).`
    );
    onSentToQueue?.(records.length);
  };

  const currentFrame = frameViews[selectedFrameIdx] ?? null;

  return (
    <div className="space-y-5">
      {/* Top Upload & Dashcam Sequence Bar */}
      <div className="rounded-2xl rp-glass p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="title-3 text-white">Video Detection & Multi-Frame Object Tracking</h3>
          <p className="caption-4 text-slate-400">
            Samples dashcam frames and runs IoU object tracking so consecutive sightings of the same pothole collapse into one physical defect record.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(e) => void handleVideoFileUpload(e.target.files?.[0] ?? null)}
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
            <span>Upload MP4 / WebM Video</span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={RP_SPRING_MICRO}
            disabled={processing}
            onClick={() => void runDashcamDemoSequence()}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/28 disabled:opacity-50 button-xsm"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run RNSIT Dashcam Sequence (Demo)</span>
          </motion.button>
        </div>
      </div>

      {/* Progress Bar */}
      {processing && (
        <div className="rounded-2xl rp-glass p-4 space-y-2">
          <div className="flex items-center justify-between caption-4">
            <span className="text-slate-200">Sampling & tracking frames for {videoFilename}…</span>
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

      {/* Results Workspace */}
      {activeJob ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Frame Viewer + Timeline */}
          <div className="xl:col-span-7 space-y-4">
            {/* Summary strip */}
            <div className="rounded-2xl rp-glass p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <p className="caption-5 text-slate-400">Video duration</p>
                <p className="title-3 rp-mono text-white mt-0.5">{activeJob.durationSec}s</p>
              </div>
              <div>
                <p className="caption-5 text-slate-400">Frames processed</p>
                <p className="title-3 rp-mono text-white mt-0.5">
                  {activeJob.processedFrames} / {activeJob.totalFramesSampled}
                </p>
              </div>
              <div>
                <p className="caption-5 text-slate-400">Raw frame hits</p>
                <p className="title-3 rp-mono text-amber-200 mt-0.5">
                  {activeJob.rawFrameDetectionsCount}
                </p>
              </div>
              <div>
                <p className="caption-5 text-slate-400">Unique tracked defects</p>
                <p className="title-3 rp-mono text-teal-200 mt-0.5">
                  {activeJob.uniqueTracks.length}
                </p>
              </div>
            </div>

            {/* Annotated Frame Preview */}
            <div className="rounded-2xl rp-glass overflow-hidden border border-white/10">
              <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-2 caption-4 text-slate-200">
                  <Film className="w-4 h-4 text-teal-300" />
                  <span>
                    Frame #{currentFrame?.frameIndex ?? 0} · T+
                    {(currentFrame?.timestampSec ?? 0).toFixed(1)}s
                  </span>
                </div>
                <span className="caption-5 rp-mono text-slate-400">
                  {activeJob.isDemoOutput ? 'Demo Sequence' : 'Live Model'} ·{' '}
                  {currentFrame?.detectionCount ?? 0} boxes
                </span>
              </div>
              <div className="aspect-[16/10] bg-[#040911] flex items-center justify-center overflow-hidden">
                {currentFrame ? (
                  <img
                    src={currentFrame.annotatedUrl}
                    alt={`Annotated video frame ${currentFrame.frameIndex}`}
                    className="w-full h-full object-contain"
                  />
                ) : null}
              </div>

              {/* Interactive Detection Timeline */}
              <div className="p-3.5 border-t border-white/10 space-y-2">
                <p className="caption-5 text-slate-400">Detection Timeline (click any sampled frame)</p>
                <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                  {frameViews.map((fv, idx) => {
                    const active = idx === selectedFrameIdx;
                    return (
                      <button
                        key={fv.frameIndex}
                        type="button"
                        onClick={() => {
                          setSelectedFrameIdx(idx);
                          if (videoRef.current) {
                            videoRef.current.currentTime = fv.timestampSec;
                          }
                        }}
                        className={`rounded-lg px-2 py-1.5 text-center border transition-colors ${
                          active
                            ? 'bg-teal-400/20 border-teal-300/45 text-teal-100'
                            : fv.detectionCount > 0
                              ? 'bg-amber-400/10 border-amber-300/25 text-amber-100 hover:bg-amber-400/18'
                              : 'bg-white/[0.03] border-white/8 text-slate-400 hover:text-white'
                        }`}
                      >
                        <div className="caption-5 rp-mono">{fv.timestampSec.toFixed(1)}s</div>
                        <div className="text-[10px] rp-mono text-slate-300 mt-0.5">
                          {fv.detectionCount} hit{fv.detectionCount === 1 ? '' : 's'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {uploadedVideoUrl && (
              <div className="rounded-2xl rp-glass p-3">
                <video
                  ref={videoRef}
                  src={uploadedVideoUrl}
                  controls
                  className="w-full rounded-xl max-h-[220px] bg-black"
                />
              </div>
            )}
          </div>

          {/* Deduplicated Tracked Observations */}
          <div className="xl:col-span-5 rounded-2xl rp-glass p-5 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="title-3 text-white">Deduplicated Tracked Defects</h4>
                <p className="caption-5 text-slate-400 mt-0.5">
                  {activeJob.rawFrameDetectionsCount} raw frame detections collapsed into{' '}
                  {activeJob.uniqueTracks.length} unique physical observations via IoU tracking.
                </p>
              </div>
            </div>

            {queuedNotice && (
              <div className="rounded-xl border border-teal-300/35 bg-teal-400/12 px-3.5 py-2.5 caption-4 text-teal-100 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-teal-300 shrink-0" />
                <span>{queuedNotice}</span>
              </div>
            )}

            <div className="space-y-2.5 flex-1 overflow-y-auto max-h-[420px] rp-scroll pr-1">
              {activeJob.uniqueTracks.map((trk) => (
                <button
                  key={trk.trackId}
                  type="button"
                  onClick={() => {
                    const idx = frameViews.findIndex((f) => f.frameIndex === trk.bestFrameIndex);
                    if (idx >= 0) setSelectedFrameIdx(idx);
                  }}
                  className="w-full text-left rounded-xl bg-white/[0.03] border border-white/10 hover:border-teal-300/35 p-3.5 transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="caption-3 text-white capitalize font-medium">
                      {trk.trackId} · {trk.classLabel}
                    </span>
                    <span className="caption-4 rp-mono text-teal-200">
                      Max {(trk.maxConfidence * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="caption-5 text-slate-400 rp-mono flex flex-wrap gap-x-2">
                    <span>{trk.frameCount} frame hits merged</span>
                    <span>·</span>
                    <span>
                      T+{trk.firstTimestampSec.toFixed(1)}s → {trk.lastTimestampSec.toFixed(1)}s
                    </span>
                    <span>·</span>
                    <span>Best frame #{trk.bestFrameIndex}</span>
                  </div>
                </button>
              ))}
              {activeJob.uniqueTracks.length === 0 && (
                <p className="caption-4 text-slate-400">
                  No defects exceeded confidence threshold {settings.confidenceThreshold.toFixed(2)}.
                </p>
              )}
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={RP_SPRING_MICRO}
              disabled={activeJob.uniqueTracks.length === 0}
              onClick={() => void handleQueueUniqueTracks(activeJob.uniqueTracks)}
              className="w-full flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/28 disabled:opacity-45 button-sm transition-colors"
            >
              <Send className="w-4 h-4" />
              <span>Send {activeJob.uniqueTracks.length} Unique Tracks to Review Queue</span>
            </motion.button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl rp-glass p-10 text-center space-y-3 border border-white/10">
          <Film className="w-8 h-8 text-teal-300/80 mx-auto" />
          <p className="title-3 text-white">No video job processed yet</p>
          <p className="caption-4 text-slate-400 max-w-md mx-auto">
            Upload a dashcam MP4/WebM recording or run the built-in 10-frame RNSIT dashcam sequence to see multi-frame IoU tracking prevent duplicate pothole counts.
          </p>
        </div>
      )}
    </div>
  );
}
