import type { RawBoxPrediction } from '../types/vision';

export interface RenderAnnotationOptions {
  showBoxes: boolean;
  isDemoOutput: boolean;
  modelLabel: string;
}

export interface DemoRoadSample {
  id: string;
  filename: string;
  label: string;
  roadHint: string;
  width: number;
  height: number;
  dataUrl: string;
  /** True simulated coordinates only attached if sample simulates GPS-tagged capture; null tests Unlocated Queue */
  simulatedGps: { latitude: number; longitude: number } | null;
  groundRegions: {
    className: string;
    x: number;
    y: number;
    width: number;
    height: number;
    baseConf: number;
  }[];
}

const CLASS_COLORS: Record<string, { stroke: string; fill: string; badgeBg: string }> = {
  pothole: {
    stroke: '#2dd4bf',
    fill: 'rgba(45, 212, 191, 0.14)',
    badgeBg: 'rgba(6, 20, 32, 0.9)',
  },
  'surface-crack': {
    stroke: '#f59e0b',
    fill: 'rgba(245, 158, 11, 0.14)',
    badgeBg: 'rgba(24, 16, 4, 0.9)',
  },
  'road-depression': {
    stroke: '#f97316',
    fill: 'rgba(249, 115, 22, 0.14)',
    badgeBg: 'rgba(28, 12, 6, 0.9)',
  },
  'surface-deterioration': {
    stroke: '#38bdf8',
    fill: 'rgba(56, 189, 248, 0.14)',
    badgeBg: 'rgba(6, 18, 32, 0.9)',
  },
};

function getStyleForPrediction(pred: RawBoxPrediction) {
  return CLASS_COLORS[pred.defectClass] ?? CLASS_COLORS.pothole;
}

/**
 * Draws bounding boxes, holographic corner brackets, class labels, and confidence percentages
 * directly onto a canvas over any HTMLImageElement, HTMLVideoElement, or HTMLCanvasElement.
 */
export function drawDetectionsOnCanvas(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  width: number,
  height: number,
  predictions: RawBoxPrediction[],
  options: RenderAnnotationOptions
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);

  if (options.showBoxes) {
    const lineScale = Math.max(1.5, Math.min(3.5, width / 380));
    const fontSize = Math.max(12, Math.min(18, Math.round(width / 54)));

    for (const pred of predictions) {
      const style = getStyleForPrediction(pred);
      const { x, y, width: bw, height: bh } = pred.bbox;

      // Translucent interior tint
      ctx.fillStyle = style.fill;
      ctx.fillRect(x, y, bw, bh);

      // Primary crisp box outline
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = lineScale;
      ctx.strokeRect(x, y, bw, bh);

      // Corner accent ticks
      const tick = Math.min(16, bw * 0.22, bh * 0.22);
      ctx.lineWidth = lineScale * 1.45;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x, y + tick);
      ctx.lineTo(x, y);
      ctx.lineTo(x + tick, y);
      // Top-right
      ctx.moveTo(x + bw - tick, y);
      ctx.lineTo(x + bw, y);
      ctx.lineTo(x + bw, y + tick);
      // Bottom-left
      ctx.moveTo(x, y + bh - tick);
      ctx.lineTo(x, y + bh);
      ctx.lineTo(x + tick, y + bh);
      // Bottom-right
      ctx.moveTo(x + bw - tick, y + bh);
      ctx.lineTo(x + bw, y + bh);
      ctx.lineTo(x + bw, y + bh - tick);
      ctx.stroke();

      // Label tag with class + confidence %
      const labelText = `${pred.className} ${(pred.confidence * 100).toFixed(1)}%`;
      ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const textMetrics = ctx.measureText(labelText);
      const padX = 7;
      const boxH = fontSize + 10;
      const boxW = textMetrics.width + padX * 2;
      const labelY = y - boxH - 3 >= 0 ? y - boxH - 3 : y + 3;
      const labelX = Math.max(2, Math.min(width - boxW - 2, x));

      ctx.fillStyle = style.badgeBg;
      ctx.fillRect(labelX, labelY, boxW, boxH);
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(labelX, labelY, boxW, boxH);

      ctx.fillStyle = '#f0fdfa';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, labelX + padX, labelY + boxH / 2 + 0.5);
    }
  }

  // Subtle honest provenance watermark in bottom-left of annotated export
  const badgeText = options.isDemoOutput
    ? `DEMO INFERENCE · ${options.modelLabel}`
    : `${options.modelLabel}`;
  const wmFont = Math.max(10, Math.round(width / 76));
  ctx.font = `500 ${wmFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const wmW = ctx.measureText(badgeText).width + 14;
  const wmH = wmFont + 10;
  ctx.fillStyle = 'rgba(4, 9, 17, 0.82)';
  ctx.fillRect(8, height - wmH - 8, wmW, wmH);
  ctx.strokeStyle = options.isDemoOutput
    ? 'rgba(251, 191, 36, 0.55)'
    : 'rgba(45, 212, 191, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(8, height - wmH - 8, wmW, wmH);
  ctx.fillStyle = options.isDemoOutput ? '#fde68a' : '#99f6e4';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, 15, height - wmH / 2 - 7.5);
}

/**
 * Loads an image URL/dataUrl and produces an annotated PNG data URL via offscreen canvas.
 */
export async function renderAnnotatedImageToDataUrl(
  imageUrl: string,
  predictions: RawBoxPrediction[],
  options: RenderAnnotationOptions
): Promise<{ annotatedUrl: string; width: number; height: number }> {
  const img = await loadHtmlImage(imageUrl);
  const width = img.naturalWidth || img.width || 640;
  const height = img.naturalHeight || img.height || 480;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { annotatedUrl: imageUrl, width, height };
  }

  drawDetectionsOnCanvas(ctx, img, width, height, predictions, options);
  return {
    annotatedUrl: canvas.toDataURL('image/jpeg', 0.88),
    width,
    height,
  };
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image frame.'));
    img.src = src;
  });
}

/**
 * Renders a realistic dark-lit asphalt road surface scene with procedural potholes/cracks
 * onto an offscreen canvas so engineers can test Single Image, Batch, and Video workflows immediately.
 */
function paintProceduralRoadFrame(
  width: number,
  height: number,
  seed: number,
  defects: {
    type: 'pothole' | 'crack';
    x: number;
    y: number;
    w: number;
    h: number;
  }[],
  subtitle: string
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Sky / horizon dusk gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.32);
  skyGrad.addColorStop(0, '#0a1220');
  skyGrad.addColorStop(1, '#182436');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height * 0.34);

  // Perspective asphalt road plane
  const roadGrad = ctx.createLinearGradient(0, height * 0.32, 0, height);
  roadGrad.addColorStop(0, '#1e2530');
  roadGrad.addColorStop(0.45, '#2b323d');
  roadGrad.addColorStop(1, '#222831');
  ctx.fillStyle = roadGrad;
  ctx.fillRect(0, height * 0.32, width, height * 0.68);

  // Subtle asphalt aggregate texture (deterministic pseudo-random)
  let s = seed * 9301 + 49297;
  const nextRand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  for (let i = 0; i < 1600; i++) {
    const px = nextRand() * width;
    const py = height * 0.33 + nextRand() * (height * 0.67);
    const shade = nextRand() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.08)';
    ctx.fillStyle = shade;
    ctx.fillRect(px, py, 2, 2);
  }

  // Roadside curb / verge triangles
  ctx.fillStyle = '#141c24';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.32);
  ctx.lineTo(width * 0.16, height * 0.32);
  ctx.lineTo(0, height * 0.72);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(width, height * 0.32);
  ctx.lineTo(width * 0.84, height * 0.32);
  ctx.lineTo(width, height * 0.72);
  ctx.closePath();
  ctx.fill();

  // Perspective dashed lane markings
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
  ctx.lineWidth = 4;
  ctx.setLineDash([28, 22]);
  ctx.beginPath();
  ctx.moveTo(width * 0.5, height * 0.34);
  ctx.lineTo(width * 0.5, height);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle roadside light reflections
  const lampGrad = ctx.createRadialGradient(width * 0.25, height * 0.36, 4, width * 0.25, height * 0.36, 150);
  lampGrad.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
  lampGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = lampGrad;
  ctx.fillRect(0, height * 0.2, width, height * 0.5);

  // Paint physical defects (potholes & alligator cracks)
  for (const d of defects) {
    const cx = d.x + d.w / 2;
    const cy = d.y + d.h / 2;
    if (d.type === 'pothole') {
      // Crumbled outer asphalt lip
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, d.w * 0.52, d.h * 0.48, 0.08, 0, Math.PI * 2);
      ctx.fillStyle = '#151920';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Deep shaded cavity
      const cavityGrad = ctx.createRadialGradient(cx - d.w * 0.08, cy - d.h * 0.08, 4, cx, cy, d.w * 0.46);
      cavityGrad.addColorStop(0, '#090c11');
      cavityGrad.addColorStop(0.65, '#11161f');
      cavityGrad.addColorStop(1, '#262d38');
      ctx.beginPath();
      ctx.ellipse(cx, cy, d.w * 0.43, d.h * 0.38, -0.05, 0, Math.PI * 2);
      ctx.fillStyle = cavityGrad;
      ctx.fill();

      // Gravel speckles inside pothole
      for (let g = 0; g < 38; g++) {
        const ang = nextRand() * Math.PI * 2;
        const rad = nextRand() * 0.36;
        const gx = cx + Math.cos(ang) * d.w * rad;
        const gy = cy + Math.sin(ang) * d.h * rad;
        ctx.fillStyle = g % 2 === 0 ? 'rgba(148, 163, 184, 0.32)' : 'rgba(15, 23, 42, 0.7)';
        ctx.fillRect(gx, gy, 3, 2);
      }
      ctx.restore();
    } else {
      // Alligator / longitudinal fatigue crack network
      ctx.save();
      ctx.strokeStyle = '#0c1017';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(d.x + 8, cy);
      ctx.lineTo(d.x + d.w * 0.32, cy - d.h * 0.22);
      ctx.lineTo(d.x + d.w * 0.62, cy + d.h * 0.16);
      ctx.lineTo(d.x + d.w - 8, cy - d.h * 0.08);
      ctx.moveTo(d.x + d.w * 0.32, cy - d.h * 0.22);
      ctx.lineTo(d.x + d.w * 0.48, cy + d.h * 0.3);
      ctx.lineTo(d.x + d.w * 0.78, cy + d.h * 0.22);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Dashcam timestamp header strip
  ctx.fillStyle = 'rgba(4, 9, 17, 0.72)';
  ctx.fillRect(0, 0, width, 28);
  ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`ROADPULSE CAM · ${subtitle}`, 12, 18);

  return canvas.toDataURL('image/jpeg', 0.9);
}

let cachedSamples: DemoRoadSample[] | null = null;

/**
 * Generates 3 crisp RNSIT sample road frames once per browser session for 1-click Single Image & Batch testing.
 */
export function getDemoRoadSamples(): DemoRoadSample[] {
  if (cachedSamples) return cachedSamples;

  const sample1Url = paintProceduralRoadFrame(
    800,
    500,
    11,
    [
      { type: 'pothole', x: 180, y: 270, w: 175, h: 98 },
      { type: 'pothole', x: 470, y: 235, w: 130, h: 74 },
    ],
    'DR. VISHNUVARDHAN RD · RNSIT MAIN GATE (SAMPLE)'
  );

  const sample2Url = paintProceduralRoadFrame(
    800,
    500,
    27,
    [
      { type: 'pothole', x: 300, y: 280, w: 190, h: 108 },
      { type: 'crack', x: 115, y: 245, w: 160, h: 82 },
    ],
    'UTTARAHALLI MAIN RD · CHANNASANDRA JN (SAMPLE)'
  );

  const sample3Url = paintProceduralRoadFrame(
    800,
    500,
    43,
    [
      { type: 'pothole', x: 420, y: 295, w: 155, h: 92 },
    ],
    'RNS FARMS RD · NO EXIF GPS TAG (SAMPLE)'
  );

  cachedSamples = [
    {
      id: 'sample-rnsit-gate',
      filename: 'rnsit_vishnuvardhan_rd_frame01.jpg',
      label: 'Dr. Vishnuvardhan Rd · Dual Pothole',
      roadHint: 'Dr. Vishnuvardhan Road',
      width: 800,
      height: 500,
      dataUrl: sample1Url,
      simulatedGps: { latitude: 12.90184, longitude: 77.51862 },
      groundRegions: [
        { className: 'pothole', x: 174, y: 264, width: 186, height: 110, baseConf: 0.91 },
        { className: 'pothole', x: 464, y: 230, width: 142, height: 84, baseConf: 0.78 },
      ],
    },
    {
      id: 'sample-uttarahalli',
      filename: 'uttarahalli_main_rd_frame02.jpg',
      label: 'Uttarahalli Main Rd · Pothole + Crack',
      roadHint: 'Uttarahalli Main Road',
      width: 800,
      height: 500,
      dataUrl: sample2Url,
      simulatedGps: { latitude: 12.89942, longitude: 77.52145 },
      groundRegions: [
        { className: 'pothole', x: 294, y: 274, width: 202, height: 118, baseConf: 0.87 },
        { className: 'crack', x: 108, y: 240, width: 174, height: 90, baseConf: 0.66 },
      ],
    },
    {
      id: 'sample-unlocated',
      filename: 'rns_farms_untagged_frame03.jpg',
      label: 'RNS Farms Rd · Untagged (No GPS)',
      roadHint: 'RNS Farms Road',
      width: 800,
      height: 500,
      dataUrl: sample3Url,
      simulatedGps: null,
      groundRegions: [
        { className: 'pothole', x: 414, y: 288, width: 168, height: 104, baseConf: 0.83 },
      ],
    },
  ];

  return cachedSamples;
}

/**
 * Generates a realistic 10-frame RNSIT dashcam sequence where 2 physical potholes travel downward
 * across consecutive frames (demonstrating multi-frame IoU tracking deduplication).
 */
export function generateDemoDashcamSequence(): {
  frameIndex: number;
  timestampSec: number;
  width: number;
  height: number;
  dataUrl: string;
  groundRegions: { className: string; x: number; y: number; width: number; height: number; baseConf: number }[];
}[] {
  const frames: {
    frameIndex: number;
    timestampSec: number;
    width: number;
    height: number;
    dataUrl: string;
    groundRegions: { className: string; x: number; y: number; width: number; height: number; baseConf: number }[];
  }[] = [];

  for (let i = 0; i < 10; i++) {
    const ts = Number((i * 0.5).toFixed(1));
    const defects: { type: 'pothole' | 'crack'; x: number; y: number; w: number; h: number }[] = [];
    const regions: { className: string; x: number; y: number; width: number; height: number; baseConf: number }[] = [];

    // Physical Pothole #1 visible across frames 1..4 (approaching camera)
    if (i >= 1 && i <= 4) {
      const t = i - 1;
      const x = 225 - t * 14;
      const y = 215 + t * 34;
      const w = 108 + t * 24;
      const h = 58 + t * 14;
      defects.push({ type: 'pothole', x, y, w, h });
      regions.push({
        className: 'pothole',
        x: x - 6,
        y: y - 5,
        width: w + 12,
        height: h + 10,
        baseConf: t === 2 ? 0.92 : t === 1 ? 0.85 : 0.74,
      });
    }

    // Physical Pothole #2 visible across frames 5..8 on right lane
    if (i >= 5 && i <= 8) {
      const t = i - 5;
      const x = 445 + t * 10;
      const y = 220 + t * 32;
      const w = 112 + t * 22;
      const h = 62 + t * 12;
      defects.push({ type: 'pothole', x, y, w, h });
      regions.push({
        className: 'pothole',
        x: x - 6,
        y: y - 5,
        width: w + 12,
        height: h + 10,
        baseConf: t === 2 ? 0.88 : t === 1 ? 0.81 : 0.69,
      });
    }

    // Subtle fatigue crack in frames 6..7 on left lane
    if (i === 6 || i === 7) {
      const t = i - 6;
      const x = 140 - t * 8;
      const y = 265 + t * 24;
      const w = 138 + t * 14;
      const h = 68 + t * 10;
      defects.push({ type: 'crack', x, y, w, h });
      regions.push({
        className: 'crack',
        x: x - 5,
        y: y - 5,
        width: w + 10,
        height: h + 10,
        baseConf: t === 1 ? 0.64 : 0.58,
      });
    }

    const url = paintProceduralRoadFrame(
      800,
      500,
      100 + i * 7,
      defects,
      `RNSIT DASHCAM SEQ · T+${ts.toFixed(1)}s`
    );

    frames.push({
      frameIndex: i,
      timestampSec: ts,
      width: 800,
      height: 500,
      dataUrl: url,
      groundRegions: regions,
    });
  }

  return frames;
}

/**
 * Extracts sampled frames from an uploaded HTML5 video File/ObjectURL using offscreen canvas seeking.
 */
export async function extractSampledFramesFromVideo(
  videoUrl: string,
  sampleFps = 1,
  maxFrames = 14,
  onProgress?: (pct: number) => void
): Promise<{
  durationSec: number;
  frames: { frameIndex: number; timestampSec: number; width: number; height: number; dataUrl: string }[];
}> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.preload = 'auto';
    video.src = videoUrl;

    const cleanup = () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    video.onerror = () => {
      cleanup();
      reject(new Error('Unable to decode video file in browser.'));
    };

    video.onloadedmetadata = async () => {
      try {
        const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
        const width = video.videoWidth || 640;
        const height = video.videoHeight || 360;
        const step = Math.max(durationSec / maxFrames, 1 / Math.max(0.5, sampleFps));
        const timestamps: number[] = [];
        for (let t = 0; t < durationSec && timestamps.length < maxFrames; t += step) {
          timestamps.push(Number(t.toFixed(2)));
        }
        if (timestamps.length === 0) timestamps.push(0);

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          reject(new Error('Canvas 2D context unavailable for frame extraction.'));
          return;
        }

        const frames: {
          frameIndex: number;
          timestampSec: number;
          width: number;
          height: number;
          dataUrl: string;
        }[] = [];

        for (let i = 0; i < timestamps.length; i++) {
          const ts = timestamps[i];
          await new Promise<void>((resSeek) => {
            const onSeeked = () => {
              video.removeEventListener('seeked', onSeeked);
              resSeek();
            };
            video.addEventListener('seeked', onSeeked);
            video.currentTime = Math.min(ts, Math.max(0, durationSec - 0.05));
          });
          ctx.drawImage(video, 0, 0, width, height);
          frames.push({
            frameIndex: i,
            timestampSec: ts,
            width,
            height,
            dataUrl: canvas.toDataURL('image/jpeg', 0.82),
          });
          onProgress?.(Math.round(((i + 1) / timestamps.length) * 100));
        }

        cleanup();
        resolve({ durationSec: Number(durationSec.toFixed(1)), frames });
      } catch (err) {
        cleanup();
        reject(err);
      }
    };
  });
}
