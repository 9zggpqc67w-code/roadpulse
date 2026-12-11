import type {
  DefectCategory,
  RoadSegment,
  SensorReading,
  Survey,
} from '../types/roadpulse';
import type {
  BoundingBoxPx,
  DetectionRecord,
  FrameDetectionPacket,
  RawBoxPrediction,
  TrackedObjectObservation,
  VisionAnalyticsSummary,
} from '../types/vision';

export interface LetterboxParams {
  srcWidth: number;
  srcHeight: number;
  targetSize: number;
  scale: number;
  padX: number;
  padY: number;
}

export interface GpsLogEntry {
  timestampMs: number;
  timestampIso: string;
  latitude: number;
  longitude: number;
  speedKmh: number | null;
  accuracyM: number | null;
}

/**
 * Computes standard Intersection-over-Union (IoU) between two pixel bounding boxes.
 */
export function computeIoU(a: BoundingBoxPx, b: BoundingBoxPx): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;

  const areaA = Math.max(0, a.width) * Math.max(0, a.height);
  const areaB = Math.max(0, b.width) * Math.max(0, b.height);
  const unionArea = areaA + areaB - interArea;
  if (unionArea <= 0) return 0;

  return interArea / unionArea;
}

/**
 * Computes Ultralytics YOLOv8 letterbox resize & padding geometry for square input tensors.
 */
export function computeLetterboxParams(
  srcWidth: number,
  srcHeight: number,
  targetSize: number
): LetterboxParams {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  const scale = Math.min(targetSize / safeW, targetSize / safeH);
  const resizedW = safeW * scale;
  const resizedH = safeH * scale;
  const padX = (targetSize - resizedW) / 2;
  const padY = (targetSize - resizedH) / 2;
  return {
    srcWidth: safeW,
    srcHeight: safeH,
    targetSize,
    scale,
    padX,
    padY,
  };
}

/**
 * Maps a YOLOv8 center-format prediction (cx, cy, w, h) in letterboxed tensor coordinates
 * back to original image pixel space, clamped cleanly to image dimensions.
 */
export function transformLetterboxBoxToOriginal(
  cx: number,
  cy: number,
  w: number,
  h: number,
  params: LetterboxParams
): BoundingBoxPx {
  const left = (cx - w / 2 - params.padX) / params.scale;
  const top = (cy - h / 2 - params.padY) / params.scale;
  const right = (cx + w / 2 - params.padX) / params.scale;
  const bottom = (cy + h / 2 - params.padY) / params.scale;

  const clampedLeft = Math.max(0, Math.min(params.srcWidth, left));
  const clampedTop = Math.max(0, Math.min(params.srcHeight, top));
  const clampedRight = Math.max(clampedLeft, Math.min(params.srcWidth, right));
  const clampedBottom = Math.max(clampedTop, Math.min(params.srcHeight, bottom));

  return {
    x: Number(clampedLeft.toFixed(1)),
    y: Number(clampedTop.toFixed(1)),
    width: Number((clampedRight - clampedLeft).toFixed(1)),
    height: Number((clampedBottom - clampedTop).toFixed(1)),
  };
}

/**
 * Maps raw YOLOv8 class label strings to canonical RoadPulse DefectCategory values.
 */
export function mapClassLabelToDefectCategory(label: string): DefectCategory {
  const normalized = label.trim().toLowerCase();
  if (normalized.includes('pothole')) return 'pothole';
  if (normalized.includes('rut') || normalized.includes('depression') || normalized.includes('subsidence')) {
    return 'road-depression';
  }
  if (normalized.includes('uneven') || normalized.includes('bump')) {
    return 'uneven-surface';
  }
  if (normalized.includes('crack') || normalized.includes('alligator') || normalized.includes('fracture')) {
    return 'surface-crack';
  }
  if (normalized.includes('surface') || normalized.includes('delam') || normalized.includes('wear')) {
    return 'surface-deterioration';
  }
  return 'other';
}

/**
 * Class-aware Non-Maximum Suppression (NMS) matching standard YOLOv8 post-processing.
 */
export function nonMaxSuppression(
  predictions: RawBoxPrediction[],
  confidenceThreshold: number,
  iouThreshold: number
): RawBoxPrediction[] {
  const filtered = predictions
    .filter((p) => p.confidence >= confidenceThreshold && p.bbox.width > 0 && p.bbox.height > 0)
    .sort((a, b) => b.confidence - a.confidence);

  const kept: RawBoxPrediction[] = [];
  for (const candidate of filtered) {
    let suppressed = false;
    for (const existing of kept) {
      if (
        existing.classId === candidate.classId &&
        computeIoU(existing.bbox, candidate.bbox) >= iouThreshold
      ) {
        suppressed = true;
        break;
      }
    }
    if (!suppressed) {
      kept.push(candidate);
    }
  }
  return kept;
}

/**
 * Decodes raw Ultralytics YOLOv8 ONNX output tensor of shape [1, 4 + numClasses, numBoxes]
 * (channels-first, e.g. [1, 5, 8400] for single-class pothole models or [1, 8, 8400] for 4-class).
 */
export function decodeYolov8Tensor(
  outputData: Float32Array | number[],
  numBoxes: number,
  classNames: string[],
  confidenceThreshold: number,
  iouThreshold: number,
  letterbox: LetterboxParams
): RawBoxPrediction[] {
  const numClasses = Math.max(1, classNames.length);
  const expectedLength = (4 + numClasses) * numBoxes;
  if (outputData.length < expectedLength) {
    return [];
  }

  const candidates: RawBoxPrediction[] = [];
  for (let i = 0; i < numBoxes; i++) {
    let bestClassId = 0;
    let bestScore = -Infinity;
    for (let c = 0; c < numClasses; c++) {
      const score = outputData[(4 + c) * numBoxes + i];
      if (score > bestScore) {
        bestScore = score;
        bestClassId = c;
      }
    }

    if (bestScore < confidenceThreshold) continue;

    const cx = outputData[0 * numBoxes + i];
    const cy = outputData[1 * numBoxes + i];
    const w = outputData[2 * numBoxes + i];
    const h = outputData[3 * numBoxes + i];

    const bbox = transformLetterboxBoxToOriginal(cx, cy, w, h, letterbox);
    if (bbox.width < 2 || bbox.height < 2) continue;

    const className = classNames[bestClassId] ?? 'pothole';
    candidates.push({
      classId: bestClassId,
      className,
      defectClass: mapClassLabelToDefectCategory(className),
      confidence: Number(Math.min(1, Math.max(0, bestScore)).toFixed(4)),
      bbox,
    });
  }

  return nonMaxSuppression(candidates, confidenceThreshold, iouThreshold);
}

/**
 * Multi-frame IoU & motion-tolerant object tracker for video detection.
 * Groups consecutive frames observing the same physical pothole into a single TrackedObjectObservation
 * so continuous dashcam footage never inflates defect counts with duplicate detections.
 */
export function trackVideoDetections(
  frames: FrameDetectionPacket[],
  iouThreshold = 0.25,
  maxGapFrames = 3
): TrackedObjectObservation[] {
  interface InternalTrack {
    trackId: string;
    defectClass: DefectCategory;
    classLabel: string;
    firstTimestampSec: number;
    lastTimestampSec: number;
    lastFrameIndex: number;
    lastBox: BoundingBoxPx;
    frameCount: number;
    bestFrameIndex: number;
    bestTimestampSec: number;
    maxConfidence: number;
    sumConfidence: number;
    representativeBox: BoundingBoxPx;
  }

  const activeTracks: InternalTrack[] = [];
  const sortedFrames = [...frames].sort((a, b) => a.frameIndex - b.frameIndex);
  let nextTrackSeq = 1;

  for (const frame of sortedFrames) {
    const usedTrackIds = new Set<string>();

    // Sort predictions by confidence so strongest detections claim tracks first
    const preds = [...frame.predictions].sort((a, b) => b.confidence - a.confidence);

    for (const pred of preds) {
      let bestTrack: InternalTrack | null = null;
      let bestScore = 0;

      for (const track of activeTracks) {
        if (usedTrackIds.has(track.trackId)) continue;
        if (track.defectClass !== pred.defectClass) continue;
        const frameGap = frame.frameIndex - track.lastFrameIndex;
        if (frameGap <= 0 || frameGap > maxGapFrames) continue;

        const iou = computeIoU(track.lastBox, pred.bbox);
        // Also allow moderate forward dashcam perspective shift (pothole moves down & slightly wider)
        const prevCenterX = track.lastBox.x + track.lastBox.width / 2;
        const prevCenterY = track.lastBox.y + track.lastBox.height / 2;
        const currCenterX = pred.bbox.x + pred.bbox.width / 2;
        const currCenterY = pred.bbox.y + pred.bbox.height / 2;
        const diag = Math.hypot(
          Math.max(track.lastBox.width, pred.bbox.width, 40),
          Math.max(track.lastBox.height, pred.bbox.height, 40)
        );
        const centerDistNorm = Math.hypot(currCenterX - prevCenterX, currCenterY - prevCenterY) / diag;
        const proximityBonus = centerDistNorm < 1.15 ? (1.15 - centerDistNorm) * 0.32 : 0;
        const matchScore = Math.max(iou, proximityBonus);

        if (matchScore >= iouThreshold && matchScore > bestScore) {
          bestScore = matchScore;
          bestTrack = track;
        }
      }

      if (bestTrack) {
        usedTrackIds.add(bestTrack.trackId);
        bestTrack.lastFrameIndex = frame.frameIndex;
        bestTrack.lastTimestampSec = frame.timestampSec;
        bestTrack.lastBox = pred.bbox;
        bestTrack.frameCount += 1;
        bestTrack.sumConfidence += pred.confidence;
        if (pred.confidence > bestTrack.maxConfidence) {
          bestTrack.maxConfidence = pred.confidence;
          bestTrack.bestFrameIndex = frame.frameIndex;
          bestTrack.bestTimestampSec = frame.timestampSec;
          bestTrack.representativeBox = pred.bbox;
        }
      } else {
        const trackId = `TRK-${String(nextTrackSeq++).padStart(3, '0')}`;
        usedTrackIds.add(trackId);
        activeTracks.push({
          trackId,
          defectClass: pred.defectClass,
          classLabel: pred.className,
          firstTimestampSec: frame.timestampSec,
          lastTimestampSec: frame.timestampSec,
          lastFrameIndex: frame.frameIndex,
          lastBox: pred.bbox,
          frameCount: 1,
          bestFrameIndex: frame.frameIndex,
          bestTimestampSec: frame.timestampSec,
          maxConfidence: pred.confidence,
          sumConfidence: pred.confidence,
          representativeBox: pred.bbox,
        });
      }
    }
  }

  return activeTracks.map((t) => ({
    trackId: t.trackId,
    defectClass: t.defectClass,
    classLabel: t.classLabel,
    firstTimestampSec: Number(t.firstTimestampSec.toFixed(2)),
    lastTimestampSec: Number(t.lastTimestampSec.toFixed(2)),
    frameCount: t.frameCount,
    bestFrameIndex: t.bestFrameIndex,
    bestTimestampSec: Number(t.bestTimestampSec.toFixed(2)),
    maxConfidence: Number(t.maxConfidence.toFixed(4)),
    avgConfidence: Number((t.sumConfidence / t.frameCount).toFixed(4)),
    representativeBox: t.representativeBox,
  }));
}

/**
 * Pure binary JPEG EXIF GPS reader (APP1 -> TIFF IFD0 -> GPSInfo IFD).
 * Returns WGS84 decimal latitude/longitude if embedded in image EXIF, otherwise null.
 */
export function parseJpegExifGps(
  buffer: ArrayBuffer
): { latitude: number; longitude: number } | null {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 14 || view.getUint16(0, false) !== 0xffd8) {
      return null;
    }

    let offset = 2;
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset, false);
      offset += 2;
      if (marker === 0xffda || marker === 0xffd9) break;
      const segLength = view.getUint16(offset, false);
      if (segLength < 2 || offset + segLength > view.byteLength) break;

      if (marker === 0xffe1) {
        // Check "Exif\0\0"
        if (
          offset + 8 < view.byteLength &&
          view.getUint32(offset + 2, false) === 0x45786966 &&
          view.getUint16(offset + 6, false) === 0x0000
        ) {
          const tiffStart = offset + 8;
          const byteOrder = view.getUint16(tiffStart, false);
          const littleEndian = byteOrder === 0x4949;
          if (!littleEndian && byteOrder !== 0x4d4d) return null;

          const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
          const ifd0Start = tiffStart + firstIfdOffset;
          if (ifd0Start + 2 > view.byteLength) return null;

          const entries = view.getUint16(ifd0Start, littleEndian);
          let gpsIfdOffset: number | null = null;
          for (let i = 0; i < entries; i++) {
            const entryOffset = ifd0Start + 2 + i * 12;
            if (entryOffset + 12 > view.byteLength) break;
            const tag = view.getUint16(entryOffset, littleEndian);
            if (tag === 0x8825) {
              gpsIfdOffset = view.getUint32(entryOffset + 8, littleEndian);
              break;
            }
          }

          if (gpsIfdOffset === null) return null;
          const gpsStart = tiffStart + gpsIfdOffset;
          if (gpsStart + 2 > view.byteLength) return null;

          const gpsEntries = view.getUint16(gpsStart, littleEndian);
          let latRef = 'N';
          let lonRef = 'E';
          let latVals: [number, number, number] | null = null;
          let lonVals: [number, number, number] | null = null;

          const readRationals3 = (valOffset: number): [number, number, number] | null => {
            const abs = tiffStart + valOffset;
            if (abs + 24 > view.byteLength) return null;
            const vals: number[] = [];
            for (let k = 0; k < 3; k++) {
              const num = view.getUint32(abs + k * 8, littleEndian);
              const den = view.getUint32(abs + k * 8 + 4, littleEndian);
              if (den === 0) return null;
              vals.push(num / den);
            }
            return [vals[0], vals[1], vals[2]];
          };

          for (let i = 0; i < gpsEntries; i++) {
            const entryOffset = gpsStart + 2 + i * 12;
            if (entryOffset + 12 > view.byteLength) break;
            const tag = view.getUint16(entryOffset, littleEndian);
            if (tag === 0x0001) {
              latRef = String.fromCharCode(view.getUint8(entryOffset + 8));
            } else if (tag === 0x0002) {
              latVals = readRationals3(view.getUint32(entryOffset + 8, littleEndian));
            } else if (tag === 0x0003) {
              lonRef = String.fromCharCode(view.getUint8(entryOffset + 8));
            } else if (tag === 0x0004) {
              lonVals = readRationals3(view.getUint32(entryOffset + 8, littleEndian));
            }
          }

          if (!latVals || !lonVals) return null;
          const lat = (latVals[0] + latVals[1] / 60 + latVals[2] / 3600) * (latRef === 'S' ? -1 : 1);
          const lon = (lonVals[0] + lonVals[1] / 60 + lonVals[2] / 3600) * (lonRef === 'W' ? -1 : 1);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
          return {
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lon.toFixed(6)),
          };
        }
      }

      offset += segLength;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Parses a GPS log CSV file (`timestamp,latitude,longitude[,speed_kmh][,accuracy_m]`).
 */
export function parseGpsLogCsv(csvText: string): GpsLogEntry[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const tsIdx = headers.findIndex((h) => h.includes('time'));
  const latIdx = headers.findIndex((h) => h === 'lat' || h.includes('latitude'));
  const lonIdx = headers.findIndex((h) => h === 'lng' || h === 'lon' || h.includes('longitude'));
  const spdIdx = headers.findIndex((h) => h.includes('speed'));
  const accIdx = headers.findIndex((h) => h.includes('acc'));

  if (latIdx < 0 || lonIdx < 0) return [];

  const entries: GpsLogEntry[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const lat = Number(cols[latIdx]);
    const lon = Number(cols[lonIdx]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    const rawTs = tsIdx >= 0 ? cols[tsIdx] : '';
    const parsedMs = rawTs ? Date.parse(rawTs) : NaN;
    const timestampMs = Number.isFinite(parsedMs) ? parsedMs : Date.now() + i * 1000;
    const speedKmh = spdIdx >= 0 && Number.isFinite(Number(cols[spdIdx])) ? Number(cols[spdIdx]) : null;
    const accuracyM = accIdx >= 0 && Number.isFinite(Number(cols[accIdx])) ? Number(cols[accIdx]) : null;

    entries.push({
      timestampMs,
      timestampIso: new Date(timestampMs).toISOString(),
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lon.toFixed(6)),
      speedKmh,
      accuracyM,
    });
  }

  return entries.sort((a, b) => a.timestampMs - b.timestampMs);
}

/**
 * Finds the nearest GPS + IMU SensorReading to a given detection timestamp within maxWindowSec.
 */
export function syncDetectionWithTelemetryByTimestamp(
  timestampIso: string,
  readings: SensorReading[],
  maxWindowSec = 300
): { reading: SensorReading; deltaSec: number } | null {
  const targetMs = Date.parse(timestampIso);
  if (!Number.isFinite(targetMs) || readings.length === 0) return null;

  let best: SensorReading | null = null;
  let bestDeltaMs = Infinity;

  for (const r of readings) {
    const rMs = Date.parse(r.timestamp);
    if (!Number.isFinite(rMs)) continue;
    const delta = Math.abs(rMs - targetMs);
    if (delta < bestDeltaMs) {
      bestDeltaMs = delta;
      best = r;
    }
  }

  if (!best) return null;
  const deltaSec = bestDeltaMs / 1000;
  if (deltaSec > maxWindowSec) return null;

  return {
    reading: best,
    deltaSec: Number(deltaSec.toFixed(2)),
  };
}

/**
 * Matches the closest GPS log entry by timestamp (or returns first entry if timestamps aren't aligned).
 */
export function matchGpsLogEntry(
  timestampIso: string,
  entries: GpsLogEntry[]
): GpsLogEntry | null {
  if (entries.length === 0) return null;
  const targetMs = Date.parse(timestampIso);
  if (!Number.isFinite(targetMs)) return entries[0];

  let best = entries[0];
  let bestDelta = Math.abs(entries[0].timestampMs - targetMs);
  for (let i = 1; i < entries.length; i++) {
    const delta = Math.abs(entries[i].timestampMs - targetMs);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = entries[i];
    }
  }
  return best;
}

/**
 * Computes transparent AI analytics strictly from stored DetectionRecords.
 * Never fabricates precision, recall, or mAP metrics.
 */
export function computeVisionAnalytics(
  detections: DetectionRecord[],
  roads: RoadSegment[],
  surveys: Survey[]
): VisionAnalyticsSummary {
  const totalDetections = detections.length;
  const verifiedOrPublished = detections.filter(
    (d) => d.reviewStatus === 'accepted' || d.reviewStatus === 'published'
  ).length;
  const pendingReview = detections.filter((d) => d.reviewStatus === 'pending').length;
  const unlocatedCount = detections.filter(
    (d) => d.latitude === null || d.longitude === null || d.gpsSource === 'unlocated'
  ).length;
  const rejectedCount = detections.filter((d) => d.reviewStatus === 'rejected').length;
  const mergedDuplicatesCount = detections.filter((d) => d.reviewStatus === 'merged').length;
  const duplicateRatePct =
    totalDetections > 0
      ? Number(((mergedDuplicatesCount / totalDetections) * 100).toFixed(1))
      : 0;

  // Confidence distribution histogram (0.50-0.60, 0.60-0.70, 0.70-0.80, 0.80-0.90, 0.90-1.00, <0.50)
  const bins = [
    { range: '<50%', min: 0, max: 0.5, count: 0 },
    { range: '50–60%', min: 0.5, max: 0.6, count: 0 },
    { range: '60–70%', min: 0.6, max: 0.7, count: 0 },
    { range: '70–80%', min: 0.7, max: 0.8, count: 0 },
    { range: '80–90%', min: 0.8, max: 0.9, count: 0 },
    { range: '90–100%', min: 0.9, max: 1.01, count: 0 },
  ];
  for (const d of detections) {
    const bin = bins.find((b) => d.confidence >= b.min && d.confidence < b.max);
    if (bin) bin.count += 1;
  }

  // Group by survey (deduplicated by resolved display label)
  const surveyMap = new Map<string, { surveyId: string; count: number }>();
  for (const d of detections) {
    const match = d.surveyId ? surveys.find((s) => s.id === d.surveyId) : undefined;
    const label = match ? match.title : d.surveyId ? `Survey ${d.surveyId}` : 'Unassigned survey';
    const prev = surveyMap.get(label) ?? { surveyId: d.surveyId ?? 'unassigned', count: 0 };
    prev.count += 1;
    surveyMap.set(label, prev);
  }
  const detectionsBySurvey = Array.from(surveyMap.entries()).map(([label, entry]) => ({
    surveyId: entry.surveyId,
    label,
    count: entry.count,
  }));

  // Group by road segment (deduplicated by resolved display label, using roadSegmentName fallback)
  const roadMap = new Map<string, { roadId: string; count: number }>();
  for (const d of detections) {
    const match = d.roadSegmentId ? roads.find((r) => r.id === d.roadSegmentId) : undefined;
    const label = match
      ? match.name
      : d.roadSegmentName?.trim()
        ? d.roadSegmentName.trim()
        : 'Unassigned road';
    const prev = roadMap.get(label) ?? { roadId: d.roadSegmentId ?? 'unlocated-road', count: 0 };
    prev.count += 1;
    roadMap.set(label, prev);
  }
  const detectionsByRoad = Array.from(roadMap.entries()).map(([label, entry]) => ({
    roadId: entry.roadId,
    label,
    count: entry.count,
  }));

  // Frequency over time (by YYYY-MM-DD)
  const dateMap = new Map<string, { detections: number; verified: number }>();
  for (const d of detections) {
    const day = d.timestamp.slice(0, 10);
    const prev = dateMap.get(day) ?? { detections: 0, verified: 0 };
    prev.detections += 1;
    if (d.reviewStatus === 'accepted' || d.reviewStatus === 'published') {
      prev.verified += 1;
    }
    dateMap.set(day, prev);
  }
  const detectionsOverTime = Array.from(dateMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([label, counts]) => ({
      label,
      detections: counts.detections,
      verified: counts.verified,
    }));

  // Separate real inference latencies from demo outputs
  const realLatencies = detections
    .filter((d) => !d.isDemoOutput && typeof d.inferenceTimeMs === 'number')
    .map((d) => d.inferenceTimeMs as number);
  const demoLatencies = detections
    .filter((d) => d.isDemoOutput && typeof d.inferenceTimeMs === 'number')
    .map((d) => d.inferenceTimeMs as number);

  const realInferenceAvgMs =
    realLatencies.length > 0
      ? Number((realLatencies.reduce((s, v) => s + v, 0) / realLatencies.length).toFixed(1))
      : null;
  const demoInferenceAvgMs =
    demoLatencies.length > 0
      ? Number((demoLatencies.reduce((s, v) => s + v, 0) / demoLatencies.length).toFixed(1))
      : null;

  return {
    totalDetections,
    verifiedOrPublished,
    pendingReview,
    unlocatedCount,
    rejectedCount,
    mergedDuplicatesCount,
    duplicateRatePct,
    confidenceBins: bins.map(({ range, count }) => ({ range, count })),
    detectionsBySurvey,
    detectionsByRoad,
    detectionsOverTime,
    realInferenceAvgMs,
    demoInferenceAvgMs,
    hasRealModelMetrics: realLatencies.length > 0,
  };
}
