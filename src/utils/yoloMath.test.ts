import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIoU,
  computeLetterboxParams,
  computeVisionAnalytics,
  decodeYolov8Tensor,
  nonMaxSuppression,
  parseGpsLogCsv,
  parseJpegExifGps,
  syncDetectionWithTelemetryByTimestamp,
  trackVideoDetections,
  transformLetterboxBoxToOriginal,
} from './yoloMath';
import type { DetectionRecord, RawBoxPrediction } from '../types/vision';
import type { SensorReading } from '../types/roadpulse';

describe('YOLOv8 Math, NMS, Tensor Decode & Tracking', () => {
  it('computes accurate IoU for overlapping and disjoint boxes', () => {
    const a = { x: 100, y: 100, width: 100, height: 100 };
    const identical = computeIoU(a, a);
    assert.equal(identical, 1);

    const disjoint = computeIoU(a, { x: 300, y: 300, width: 50, height: 50 });
    assert.equal(disjoint, 0);

    // Overlap 50x100 = 5000; Union = 10000 + 10000 - 5000 = 15000 => 1/3
    const partial = computeIoU(a, { x: 150, y: 100, width: 100, height: 100 });
    assert.ok(Math.abs(partial - 1 / 3) < 1e-6);
  });

  it('round-trips letterbox coordinates back to original 1280x720 image dimensions', () => {
    const params = computeLetterboxParams(1280, 720, 640);
    assert.equal(params.scale, 0.5);
    assert.equal(params.padX, 0);
    assert.equal(params.padY, 140);

    // Center of 640x640 tensor is (320, 320), box 100x60 => original center (640, 360), size 200x120
    const box = transformLetterboxBoxToOriginal(320, 320, 100, 60, params);
    assert.deepEqual(box, { x: 540, y: 300, width: 200, height: 120 });
  });

  it('suppresses overlapping lower-confidence duplicate boxes via NMS', () => {
    const preds: RawBoxPrediction[] = [
      {
        classId: 0,
        className: 'pothole',
        defectClass: 'pothole',
        confidence: 0.91,
        bbox: { x: 200, y: 200, width: 120, height: 80 },
      },
      {
        classId: 0,
        className: 'pothole',
        defectClass: 'pothole',
        confidence: 0.72,
        bbox: { x: 208, y: 204, width: 118, height: 78 }, // high IoU duplicate
      },
      {
        classId: 0,
        className: 'pothole',
        defectClass: 'pothole',
        confidence: 0.42, // below 0.50 threshold
        bbox: { x: 50, y: 50, width: 80, height: 60 },
      },
      {
        classId: 0,
        className: 'pothole',
        defectClass: 'pothole',
        confidence: 0.84,
        bbox: { x: 500, y: 400, width: 100, height: 70 }, // distinct pothole
      },
    ];

    const kept = nonMaxSuppression(preds, 0.5, 0.45);
    assert.equal(kept.length, 2);
    assert.equal(kept[0].confidence, 0.91);
    assert.equal(kept[1].confidence, 0.84);
  });

  it('decodes YOLOv8 [1, 4+C, N] channels-first tensor with NMS and inverse letterbox', () => {
    const numBoxes = 3;
    const classNames = ['pothole', 'crack'];
    // Channels = 4 + 2 = 6, layout: channel * numBoxes + boxIdx
    const tensor = new Float32Array(6 * numBoxes);
    // Box 0: pothole high conf at center (320, 320), size (80, 60)
    tensor[0 * numBoxes + 0] = 320;
    tensor[1 * numBoxes + 0] = 320;
    tensor[2 * numBoxes + 0] = 80;
    tensor[3 * numBoxes + 0] = 60;
    tensor[4 * numBoxes + 0] = 0.88;
    tensor[5 * numBoxes + 0] = 0.05;
    // Box 1: duplicate overlapping pothole with lower conf
    tensor[0 * numBoxes + 1] = 322;
    tensor[1 * numBoxes + 1] = 321;
    tensor[2 * numBoxes + 1] = 82;
    tensor[3 * numBoxes + 1] = 58;
    tensor[4 * numBoxes + 1] = 0.61;
    tensor[5 * numBoxes + 1] = 0.04;
    // Box 2: crack elsewhere with high conf
    tensor[0 * numBoxes + 2] = 120;
    tensor[1 * numBoxes + 2] = 240;
    tensor[2 * numBoxes + 2] = 100;
    tensor[3 * numBoxes + 2] = 40;
    tensor[4 * numBoxes + 2] = 0.08;
    tensor[5 * numBoxes + 2] = 0.79;

    const letterbox = computeLetterboxParams(640, 640, 640);
    const decoded = decodeYolov8Tensor(tensor, numBoxes, classNames, 0.5, 0.45, letterbox);
    assert.equal(decoded.length, 2);
    assert.equal(decoded[0].defectClass, 'pothole');
    assert.equal(decoded[1].defectClass, 'surface-crack');
  });

  it('collapses multi-frame video hits of the same physical pothole into 1 unique track', () => {
    const tracks = trackVideoDetections(
      [
        {
          frameIndex: 0,
          timestampSec: 0.5,
          predictions: [
            {
              classId: 0,
              className: 'pothole',
              defectClass: 'pothole',
              confidence: 0.74,
              bbox: { x: 260, y: 260, width: 110, height: 65 },
            },
          ],
        },
        {
          frameIndex: 1,
          timestampSec: 1.0,
          predictions: [
            {
              classId: 0,
              className: 'pothole',
              defectClass: 'pothole',
              confidence: 0.89,
              bbox: { x: 255, y: 285, width: 124, height: 72 },
            },
          ],
        },
        {
          frameIndex: 2,
          timestampSec: 1.5,
          predictions: [
            {
              classId: 0,
              className: 'pothole',
              defectClass: 'pothole',
              confidence: 0.81,
              bbox: { x: 250, y: 312, width: 136, height: 80 },
            },
          ],
        },
        {
          frameIndex: 6,
          timestampSec: 3.5,
          predictions: [
            {
              classId: 0,
              className: 'pothole',
              defectClass: 'pothole',
              confidence: 0.86,
              bbox: { x: 640, y: 300, width: 130, height: 74 },
            },
          ],
        },
      ],
      0.25,
      3
    );

    assert.equal(tracks.length, 2);
    assert.equal(tracks[0].frameCount, 3);
    assert.equal(tracks[0].bestFrameIndex, 1);
    assert.equal(tracks[0].maxConfidence, 0.89);
    assert.equal(tracks[1].frameCount, 1);
  });

  it('returns null for non-JPEG buffers in EXIF GPS parser and parses valid GPS log CSV', () => {
    const fakeBuf = new ArrayBuffer(32);
    assert.equal(parseJpegExifGps(fakeBuf), null);

    const csv = [
      'timestamp,latitude,longitude,speed_kmh,accuracy_m',
      '2026-12-11T08:15:00Z,12.90179,77.51838,34.5,3.2',
      '2026-12-11T08:15:05Z,12.90210,77.51890,36.0,2.8',
    ].join('\n');
    const parsed = parseGpsLogCsv(csv);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].latitude, 12.90179);
    assert.equal(parsed[0].speedKmh, 34.5);
  });

  it('synchronizes detection timestamp to closest telemetry reading and computes honest analytics', () => {
    const readings: SensorReading[] = [
      {
        id: 'R-1',
        deviceId: 'DEV-01',
        surveyId: 'SRV-1',
        timestamp: '2026-12-11T09:00:10Z',
        latitude: 12.90179,
        longitude: 77.51838,
        speed: 32,
        accelerationX: 0.12,
        accelerationY: -0.08,
        accelerationZ: 11.92,
        gyroscopeX: 0.4,
        gyroscopeY: -0.2,
        gyroscopeZ: 0.1,
      },
    ];
    const match = syncDetectionWithTelemetryByTimestamp('2026-12-11T09:00:14Z', readings, 60);
    assert.ok(match);
    assert.equal(match?.deltaSec, 4);
    assert.equal(match?.reading.deviceId, 'DEV-01');

    const sampleDetections: DetectionRecord[] = [
      {
        id: 'DET-1',
        modelVersion: 'yolov8s-demo',
        inferenceMode: 'mock-demo',
        isDemoOutput: true,
        sourceType: 'image',
        deviceId: 'DEV-01',
        surveyId: null,
        roadSegmentId: null,
        timestamp: '2026-12-11T09:00:14Z',
        defectClass: 'pothole',
        classLabel: 'pothole',
        confidence: 0.84,
        bbox: { x: 100, y: 120, width: 80, height: 60 },
        imageWidth: 640,
        imageHeight: 480,
        originalImageRef: '',
        annotatedImageRef: '',
        latitude: null,
        longitude: null,
        gpsAccuracyM: null,
        gpsSource: 'unlocated',
        vehicleSpeedKmh: null,
        accelerometerX: null,
        accelerometerY: null,
        accelerometerZ: null,
        estimatedSeverity: 'severe',
        reviewStatus: 'pending',
        inferenceTimeMs: null,
      },
      {
        id: 'DET-2',
        modelVersion: 'yolov8s-demo',
        inferenceMode: 'mock-demo',
        isDemoOutput: true,
        sourceType: 'image',
        deviceId: 'DEV-01',
        surveyId: null,
        roadSegmentId: null,
        timestamp: '2026-12-11T09:01:00Z',
        defectClass: 'pothole',
        classLabel: 'pothole',
        confidence: 0.72,
        bbox: { x: 110, y: 130, width: 80, height: 60 },
        imageWidth: 640,
        imageHeight: 480,
        originalImageRef: '',
        annotatedImageRef: '',
        latitude: 12.90179,
        longitude: 77.51838,
        gpsAccuracyM: 3.1,
        gpsSource: 'device-sync',
        vehicleSpeedKmh: 30,
        accelerometerX: 0.1,
        accelerometerY: 0.05,
        accelerometerZ: 2.1,
        estimatedSeverity: 'critical',
        reviewStatus: 'published',
        inferenceTimeMs: null,
      },
    ];

    const summary = computeVisionAnalytics(sampleDetections, [], []);
    assert.equal(summary.totalDetections, 2);
    assert.equal(summary.verifiedOrPublished, 1);
    assert.equal(summary.unlocatedCount, 1);
    assert.equal(summary.hasRealModelMetrics, false);
    assert.equal(summary.realInferenceAvgMs, null);
  });
});
