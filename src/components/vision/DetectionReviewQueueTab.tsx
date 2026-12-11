import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Clock,
  GitMerge,
  Globe,
  MapPin,
  Upload,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { useRoadPulse } from '../../context/RoadPulseContext';
import { useVision } from '../../context/VisionContext';
import type { DefectCategory, IncidentSeverity } from '../../types/roadpulse';
import type { DetectionRecord } from '../../types/vision';
import { CorridorMiniMap } from '../shared/CorridorMiniMap';
import {
  matchGpsLogEntry,
  parseGpsLogCsv,
  syncDetectionWithTelemetryByTimestamp,
} from '../../utils/yoloMath';
import { RP_SPRING_MICRO } from '../../utils/motionPresets';

type QueueFilter = 'all' | 'pending' | 'unlocated' | 'accepted' | 'published' | 'rejected';

const DEFECT_CLASS_OPTIONS: { value: DefectCategory; label: string }[] = [
  { value: 'pothole', label: 'Pothole' },
  { value: 'surface-crack', label: 'Surface Crack' },
  { value: 'road-depression', label: 'Road Depression' },
  { value: 'uneven-surface', label: 'Uneven Surface' },
  { value: 'surface-deterioration', label: 'Surface Deterioration' },
  { value: 'other', label: 'Other Defect' },
];

export function DetectionReviewQueueTab() {
  const { user } = useAuth();
  const { state: platformState } = useRoadPulse();
  const {
    state,
    resolveMediaUrl,
    updateDetection,
    acceptDetection,
    rejectDetection,
    mergeDetections,
    publishDetectionToTwin,
  } = useVision();

  const gpsCsvInputRef = useRef<HTMLInputElement | null>(null);
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [selectedId, setSelectedId] = useState<string>(state.detections[0]?.id ?? '');
  const [showOriginal, setShowOriginal] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    incidentId?: string;
  } | null>(null);

  const counts = useMemo(() => {
    const all = state.detections.length;
    const pending = state.detections.filter((d) => d.reviewStatus === 'pending').length;
    const unlocated = state.detections.filter(
      (d) => d.latitude === null || d.longitude === null || d.gpsSource === 'unlocated'
    ).length;
    const accepted = state.detections.filter((d) => d.reviewStatus === 'accepted').length;
    const published = state.detections.filter((d) => d.reviewStatus === 'published').length;
    const rejected = state.detections.filter((d) => d.reviewStatus === 'rejected').length;
    return { all, pending, unlocated, accepted, published, rejected };
  }, [state.detections]);

  const filteredList = useMemo(() => {
    return state.detections.filter((d) => {
      if (filter === 'pending') return d.reviewStatus === 'pending';
      if (filter === 'unlocated')
        return d.latitude === null || d.longitude === null || d.gpsSource === 'unlocated';
      if (filter === 'accepted') return d.reviewStatus === 'accepted';
      if (filter === 'published') return d.reviewStatus === 'published';
      if (filter === 'rejected') return d.reviewStatus === 'rejected';
      return true;
    });
  }, [state.detections, filter]);

  const selected: DetectionRecord | null =
    filteredList.find((d) => d.id === selectedId) ?? filteredList[0] ?? null;

  const otherDetections = useMemo(
    () =>
      state.detections.filter(
        (d) => selected && d.id !== selected.id && d.reviewStatus !== 'merged'
      ),
    [state.detections, selected]
  );

  const isUnlocated =
    selected !== null &&
    (selected.latitude === null ||
      selected.longitude === null ||
      selected.gpsSource === 'unlocated');

  const handleSyncWithTelemetry = () => {
    if (!selected) return;
    const match = syncDetectionWithTelemetryByTimestamp(
      selected.timestamp,
      platformState.sensorReadings,
      86400 * 30 // generous window for demo telemetry timestamps
    );
    if (!match) {
      setFeedback({
        type: 'error',
        message: 'No device telemetry readings available to synchronize by timestamp.',
      });
      return;
    }
    const r = match.reading;
    updateDetection(selected.id, {
      latitude: r.latitude,
      longitude: r.longitude,
      gpsAccuracyM: 2.9,
      gpsSource: 'device-sync',
      deviceId: r.deviceId,
      surveyId: r.surveyId ?? selected.surveyId,
      vehicleSpeedKmh: r.speed,
      accelerometerX: Number((r.accelerationX / 9.81).toFixed(2)),
      accelerometerY: Number((r.accelerationY / 9.81).toFixed(2)),
      accelerometerZ: Number((r.accelerationZ / 9.81).toFixed(2)),
    });
    setFeedback({
      type: 'success',
      message: `Synchronized GPS & 6-axis IMU from ${r.deviceId} (${r.latitude.toFixed(5)} N, ${r.longitude.toFixed(5)} E).`,
    });
  };

  const handleGpsCsvUpload = async (file: File | null) => {
    if (!file || !selected) return;
    const text = await file.text();
    const entries = parseGpsLogCsv(text);
    const matched = matchGpsLogEntry(selected.timestamp, entries);
    if (!matched) {
      setFeedback({
        type: 'error',
        message: 'No valid latitude/longitude rows found in uploaded GPS log CSV.',
      });
      return;
    }
    updateDetection(selected.id, {
      latitude: matched.latitude,
      longitude: matched.longitude,
      gpsAccuracyM: matched.accuracyM ?? 3.0,
      gpsSource: 'gps-log',
      vehicleSpeedKmh: matched.speedKmh ?? selected.vehicleSpeedKmh,
    });
    setFeedback({
      type: 'success',
      message: `Attached GPS log coordinates from ${file.name} (${matched.latitude.toFixed(5)} N, ${matched.longitude.toFixed(5)} E).`,
    });
  };

  const handlePublish = () => {
    if (!selected) return;
    const res = publishDetectionToTwin(
      selected.id,
      user?.name ?? 'RoadPulse Engineer',
      user?.role ?? 'administrator'
    );
    if (res.ok) {
      setFeedback({
        type: 'success',
        message: `Published verified defect ${res.incidentId} to the 3D Digital Twin (raw detection preserved).`,
        incidentId: res.incidentId,
      });
    } else {
      setFeedback({
        type: 'error',
        message: res.error ?? 'Failed to publish detection.',
      });
    }
  };

  const origImgUrl = selected ? resolveMediaUrl(selected.originalImageRef) : '';
  const annImgUrl = selected ? resolveMediaUrl(selected.annotatedImageRef) : '';

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All', count: counts.all },
              { id: 'pending', label: 'Pending Review', count: counts.pending },
              { id: 'unlocated', label: 'Unlocated Queue', count: counts.unlocated },
              { id: 'accepted', label: 'Accepted', count: counts.accepted },
              { id: 'published', label: 'Published to Twin', count: counts.published },
              { id: 'rejected', label: 'Rejected', count: counts.rejected },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                setFeedback(null);
              }}
              className={`px-3 py-1.5 rounded-xl caption-4 border transition-colors inline-flex items-center gap-1.5 ${
                filter === tab.id
                  ? 'bg-teal-400/18 border-teal-300/40 text-teal-100'
                  : 'bg-white/[0.03] border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <span>{tab.label}</span>
              <span className="caption-5 rp-mono text-slate-400">{tab.count}</span>
            </button>
          ))}
        </div>

        <p className="caption-5 text-slate-400">
          Raw detection records are always preserved separately from published Digital Twin incidents.
        </p>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Queue List */}
        <div className="xl:col-span-4 rounded-2xl rp-glass p-3 space-y-2 max-h-[760px] overflow-y-auto rp-scroll">
          {filteredList.length === 0 ? (
            <div className="p-6 text-center caption-4 text-slate-400">
              No detections match this filter.
            </div>
          ) : (
            filteredList.map((det) => {
              const active = selected?.id === det.id;
              const unloc =
                det.latitude === null || det.longitude === null || det.gpsSource === 'unlocated';
              const thumb = resolveMediaUrl(det.annotatedImageRef || det.originalImageRef);
              return (
                <button
                  key={det.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(det.id);
                    setFeedback(null);
                    setShowMapPicker(false);
                  }}
                  className={`w-full text-left rounded-xl p-3 border transition-colors flex gap-3 items-start ${
                    active
                      ? 'bg-teal-400/14 border-teal-300/40'
                      : 'bg-white/[0.025] border-white/8 hover:bg-white/[0.05]'
                  }`}
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={det.classLabel}
                      className="w-16 h-12 rounded-lg object-cover bg-[#040911] shrink-0 border border-white/10"
                    />
                  ) : (
                    <div className="w-16 h-12 rounded-lg bg-[#040911] border border-white/10 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="caption-3 text-white capitalize truncate">
                        {det.classLabel} · {det.id}
                      </span>
                      <span className="caption-5 rp-mono text-teal-200 shrink-0">
                        {(det.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="caption-5 text-slate-400 flex flex-wrap items-center gap-x-1.5">
                      <span
                        className={
                          det.reviewStatus === 'published'
                            ? 'text-teal-300'
                            : det.reviewStatus === 'rejected'
                              ? 'text-red-300'
                              : det.reviewStatus === 'accepted'
                                ? 'text-sky-300'
                                : 'text-amber-200'
                        }
                      >
                        {det.reviewStatus}
                      </span>
                      <span>·</span>
                      <span className={unloc ? 'text-amber-300' : 'text-slate-400'}>
                        {unloc ? 'Unlocated' : det.gpsSource}
                      </span>
                      {det.isDemoOutput && (
                        <>
                          <span>·</span>
                          <span>Demo</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Review & GPS Assignment Inspector */}
        <div className="xl:col-span-8">
          {selected ? (
            <div className="rounded-2xl rp-glass p-5 space-y-5">
              {/* Top Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 caption-5 text-slate-400">
                    <span className="rp-mono text-teal-200">{selected.id}</span>
                    <span>·</span>
                    <span>{selected.modelVersion}</span>
                    <span>·</span>
                    <span className="capitalize">{selected.reviewStatus}</span>
                    {selected.isDemoOutput && (
                      <>
                        <span>·</span>
                        <span className="text-amber-200">Demonstration Output</span>
                      </>
                    )}
                  </div>
                  <h3 className="title-2 text-white capitalize mt-1">
                    {selected.classLabel} Detection Inspector
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    transition={RP_SPRING_MICRO}
                    onClick={() => {
                      acceptDetection(selected.id);
                      setFeedback({ type: 'success', message: `${selected.id} marked Accepted.` });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-sky-400/15 border border-sky-300/35 text-sky-100 hover:bg-sky-400/24 button-xsm"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    transition={RP_SPRING_MICRO}
                    onClick={() => {
                      rejectDetection(selected.id);
                      setFeedback({
                        type: 'success',
                        message: `${selected.id} rejected as false positive.`,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-red-500/14 border border-red-400/30 text-red-200 hover:bg-red-500/22 button-xsm"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reject False Positive</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    transition={RP_SPRING_MICRO}
                    disabled={isUnlocated || selected.reviewStatus === 'rejected'}
                    onClick={handlePublish}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-teal-400/22 border border-teal-300/45 text-teal-100 hover:bg-teal-400/30 disabled:opacity-40 button-xsm"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>
                      {selected.reviewStatus === 'published'
                        ? 'Re-Publish to Digital Twin'
                        : 'Publish to Digital Twin'}
                    </span>
                  </motion.button>
                </div>
              </div>

              {feedback && (
                <div
                  className={`rounded-xl px-4 py-3 caption-4 flex flex-wrap items-center justify-between gap-2 border ${
                    feedback.type === 'success'
                      ? 'bg-teal-400/12 border-teal-300/35 text-teal-100'
                      : 'bg-red-500/10 border-red-400/35 text-red-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{feedback.message}</span>
                  </div>
                  {feedback.incidentId && (
                    <Link
                      to={`/twin?autostart=1&incident=${encodeURIComponent(feedback.incidentId)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 caption-5"
                    >
                      <Globe className="w-3 h-3" />
                      <span>View on 3D Digital Twin</span>
                    </Link>
                  )}
                </div>
              )}

              {/* Image Preview + Core Metrics */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-7 rounded-xl overflow-hidden border border-white/10 bg-[#040911] relative">
                  <div className="aspect-[16/10] flex items-center justify-center">
                    {annImgUrl || origImgUrl ? (
                      <img
                        src={showOriginal ? origImgUrl || annImgUrl : annImgUrl || origImgUrl}
                        alt={`Detection ${selected.id}`}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <p className="caption-4 text-slate-500">No frame preview stored</p>
                    )}
                  </div>
                  <div className="absolute top-2.5 right-2.5 flex items-center gap-1 bg-[#040911]/85 border border-white/15 rounded-lg p-1">
                    <button
                      type="button"
                      onClick={() => setShowOriginal(false)}
                      className={`px-2 py-0.5 rounded caption-5 ${
                        !showOriginal ? 'bg-teal-400/25 text-teal-100' : 'text-slate-400'
                      }`}
                    >
                      Annotated
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowOriginal(true)}
                      className={`px-2 py-0.5 rounded caption-5 ${
                        showOriginal ? 'bg-teal-400/25 text-teal-100' : 'text-slate-400'
                      }`}
                    >
                      Original
                    </button>
                  </div>
                </div>

                {/* Classification & Separate Severity Controls */}
                <div className="md:col-span-5 space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-3">
                      <p className="caption-5 text-slate-400">YOLOv8 Confidence</p>
                      <p className="title-3 rp-mono text-teal-200 mt-0.5">
                        {(selected.confidence * 100).toFixed(1)}%
                      </p>
                    </div>
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-3">
                      <p className="caption-5 text-slate-400">Box Size (px)</p>
                      <p className="caption-2 rp-mono text-white mt-1">
                        {Math.round(selected.bbox.width)}×{Math.round(selected.bbox.height)}
                      </p>
                    </div>
                  </div>

                  {/* Defect Class */}
                  <div className="space-y-1">
                    <label htmlFor="review-defect-class" className="caption-5 text-slate-400">
                      Defect Class
                    </label>
                    <select
                      id="review-defect-class"
                      value={selected.defectClass}
                      onChange={(e) => {
                        const val = e.target.value as DefectCategory;
                        const label =
                          DEFECT_CLASS_OPTIONS.find((o) => o.value === val)?.label.toLowerCase() ??
                          val;
                        updateDetection(selected.id, { defectClass: val, classLabel: label });
                      }}
                      className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-3 py-2 caption-4 text-slate-100 focus:outline-none focus:border-teal-300/45"
                    >
                      {DEFECT_CLASS_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value} className="bg-[#07101c]">
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Independent Engineer Severity */}
                  <div className="space-y-1">
                    <label htmlFor="review-severity" className="caption-5 text-slate-400">
                      Severity (separate from model confidence)
                    </label>
                    <select
                      id="review-severity"
                      value={selected.estimatedSeverity}
                      onChange={(e) =>
                        updateDetection(selected.id, {
                          estimatedSeverity: e.target.value as IncidentSeverity,
                        })
                      }
                      className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-3 py-2 caption-4 text-slate-100 focus:outline-none focus:border-teal-300/45"
                    >
                      <option value="moderate" className="bg-[#07101c]">
                        Moderate priority
                      </option>
                      <option value="severe" className="bg-[#07101c]">
                        Severe priority
                      </option>
                      <option value="critical" className="bg-[#07101c]">
                        Critical priority
                      </option>
                    </select>
                  </div>

                  {/* Survey & Road Segment Association */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label htmlFor="review-road" className="caption-5 text-slate-400">
                        Road Segment
                      </label>
                      <select
                        id="review-road"
                        value={selected.roadSegmentId ?? ''}
                        onChange={(e) => {
                          const r = platformState.roads.find((x) => x.id === e.target.value);
                          updateDetection(selected.id, {
                            roadSegmentId: r ? r.id : null,
                            roadSegmentName: r ? r.name : undefined,
                          });
                        }}
                        className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-2.5 py-2 caption-5 text-slate-100 focus:outline-none focus:border-teal-300/45"
                      >
                        <option value="" className="bg-[#07101c]">
                          Auto-snap nearest
                        </option>
                        {platformState.roads.map((r) => (
                          <option key={r.id} value={r.id} className="bg-[#07101c]">
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="review-survey" className="caption-5 text-slate-400">
                        Survey Link
                      </label>
                      <select
                        id="review-survey"
                        value={selected.surveyId ?? ''}
                        onChange={(e) =>
                          updateDetection(selected.id, {
                            surveyId: e.target.value || null,
                          })
                        }
                        className="w-full rounded-xl bg-white/[0.04] border border-white/12 px-2.5 py-2 caption-5 text-slate-100 focus:outline-none focus:border-teal-300/45"
                      >
                        <option value="" className="bg-[#07101c]">
                          Unassigned
                        </option>
                        {platformState.surveys.map((s) => (
                          <option key={s.id} value={s.id} className="bg-[#07101c]">
                            {s.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* GPS Association & Unlocated Queue Resolution Section */}
              <div className="rounded-xl bg-white/[0.025] border border-white/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="caption-2 text-white flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-teal-300" />
                      <span>GPS Location & Telemetry Synchronization</span>
                    </h4>
                    <p className="caption-5 text-slate-400 mt-0.5">
                      {isUnlocated
                        ? 'No reliable GPS coordinates attached. Held in Unlocated Queue — never fabricated.'
                        : `${selected.latitude?.toFixed(6)} N, ${selected.longitude?.toFixed(6)} E · Source: ${selected.gpsSource}${
                            selected.gpsAccuracyM ? ` · ±${selected.gpsAccuracyM}m` : ''
                          }`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={gpsCsvInputRef}
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(e) => void handleGpsCsvUpload(e.target.files?.[0] ?? null)}
                    />
                    <button
                      type="button"
                      onClick={handleSyncWithTelemetry}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 bg-white/[0.05] border border-white/12 text-slate-200 hover:bg-white/[0.1] caption-5"
                    >
                      <Clock className="w-3.5 h-3.5 text-teal-300" />
                      <span>Sync Device Telemetry</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => gpsCsvInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 bg-white/[0.05] border border-white/12 text-slate-200 hover:bg-white/[0.1] caption-5"
                    >
                      <Upload className="w-3.5 h-3.5 text-teal-300" />
                      <span>Upload GPS Log CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowMapPicker((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 border caption-5 ${
                        showMapPicker
                          ? 'bg-teal-400/20 border-teal-300/40 text-teal-100'
                          : 'bg-white/[0.05] border-white/12 text-slate-200 hover:bg-white/[0.1]'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{showMapPicker ? 'Hide Map Picker' : 'Pick Location on Map'}</span>
                    </button>
                  </div>
                </div>

                {/* Telemetry readout if present */}
                {(selected.accelerometerZ !== null || selected.vehicleSpeedKmh !== null) && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 caption-5 rp-mono text-slate-300 pt-1 border-t border-white/8">
                    {selected.deviceId && <span>Device: {selected.deviceId}</span>}
                    {selected.vehicleSpeedKmh !== null && (
                      <span>Speed: {selected.vehicleSpeedKmh} km/h</span>
                    )}
                    {selected.accelerometerZ !== null && (
                      <span>
                        IMU: X {selected.accelerometerX ?? 0}g · Y {selected.accelerometerY ?? 0}g · Z{' '}
                        {selected.accelerometerZ}g
                      </span>
                    )}
                  </div>
                )}

                {/* Interactive RNSIT Map Picker */}
                {showMapPicker && (
                  <div className="space-y-1.5 pt-2">
                    <p className="caption-5 text-teal-200">
                      Click anywhere along the RNSIT & Channasandra road network below to assign exact WGS84 coordinates:
                    </p>
                    <CorridorMiniMap
                      roads={platformState.roads}
                      incidents={platformState.incidents}
                      heightClass="h-[240px]"
                      showFullTwinButton={false}
                      pickedCoordinates={
                        selected.longitude !== null && selected.latitude !== null
                          ? [selected.longitude, selected.latitude]
                          : null
                      }
                      onPickCoordinates={([lng, lat]) => {
                        updateDetection(selected.id, {
                          latitude: lat,
                          longitude: lng,
                          gpsAccuracyM: 1.5,
                          gpsSource: 'manual-map',
                        });
                        setFeedback({
                          type: 'success',
                          message: `Assigned manual map location (${lat.toFixed(5)} N, ${lng.toFixed(5)} E). Ready to publish.`,
                        });
                      }}
                      caption="Click to pin detection coordinates · RNSIT WGS84"
                    />
                  </div>
                )}
              </div>

              {/* Merge Duplicate Tool */}
              {otherDetections.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/10">
                  <div className="flex items-center gap-2 caption-5 text-slate-400">
                    <GitMerge className="w-3.5 h-3.5 text-slate-400" />
                    <span>Merge as duplicate of existing observation:</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Merge target detection"
                      value={mergeTargetId}
                      onChange={(e) => setMergeTargetId(e.target.value)}
                      className="rounded-lg bg-white/[0.04] border border-white/12 px-2.5 py-1.5 caption-5 text-slate-200 focus:outline-none"
                    >
                      <option value="" className="bg-[#07101c]">
                        Select target detection…
                      </option>
                      {otherDetections.map((o) => (
                        <option key={o.id} value={o.id} className="bg-[#07101c]">
                          {o.id} · {o.classLabel} ({(o.confidence * 100).toFixed(0)}%)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!mergeTargetId}
                      onClick={() => {
                        if (!mergeTargetId) return;
                        mergeDetections(selected.id, mergeTargetId);
                        setMergeTargetId('');
                        setFeedback({
                          type: 'success',
                          message: `Merged ${selected.id} into ${mergeTargetId}.`,
                        });
                      }}
                      className="rounded-lg px-3 py-1.5 bg-white/[0.06] border border-white/12 text-slate-200 hover:bg-white/[0.1] disabled:opacity-40 caption-5"
                    >
                      Merge Duplicate
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl rp-glass p-10 text-center caption-4 text-slate-400">
              Select a detection from the queue to review, assign GPS coordinates, or publish to the 3D Digital Twin.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
