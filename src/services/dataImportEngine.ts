import Papa from 'papaparse';
import { z } from 'zod';
import type {
  DefectCategory,
  IncidentSeverity,
  RoadIncident,
  RoadSegment,
  SensorReading,
} from '../types/roadpulse';
import { haversineKm, snapPointToRoadSegments } from '../utils/geoMath';

export type MappedFieldKey =
  | 'title'
  | 'latitude'
  | 'longitude'
  | 'severity'
  | 'category'
  | 'iriScore'
  | 'depthMm'
  | 'affectedAreaSqm'
  | 'confidencePct'
  | 'timestamp'
  | 'deviceId'
  | 'surveyId'
  | 'speed'
  | 'accelerationX'
  | 'accelerationY'
  | 'accelerationZ'
  | 'gyroscopeX'
  | 'gyroscopeY'
  | 'gyroscopeZ'
  | 'notes';

export type ColumnMapping = Partial<Record<MappedFieldKey, string>>;

export interface ParsedFileResult {
  format: 'csv' | 'json';
  headers: string[];
  rows: Record<string, unknown>[];
  parseErrors: string[];
}

export interface ValidatedRowResult {
  rowIndex: number;
  status: 'valid' | 'warning' | 'error' | 'duplicate';
  messages: string[];
  incident?: RoadIncident;
  reading?: SensorReading;
  raw: Record<string, unknown>;
}

export interface ValidationSummary {
  total: number;
  valid: number;
  warnings: number;
  errors: number;
  duplicates: number;
  rows: ValidatedRowResult[];
}

export const SUPPORTED_FIELDS: {
  key: MappedFieldKey;
  label: string;
  required?: boolean;
  group: 'location' | 'incident' | 'telemetry';
}[] = [
  { key: 'latitude', label: 'Latitude (WGS84)', required: true, group: 'location' },
  { key: 'longitude', label: 'Longitude (WGS84)', required: true, group: 'location' },
  { key: 'title', label: 'Incident title / description', group: 'incident' },
  { key: 'category', label: 'Defect category', group: 'incident' },
  { key: 'severity', label: 'Severity (critical/severe/moderate)', group: 'incident' },
  { key: 'iriScore', label: 'Roughness IRI (m/km)', group: 'incident' },
  { key: 'depthMm', label: 'Depth (mm)', group: 'incident' },
  { key: 'affectedAreaSqm', label: 'Affected area (m²)', group: 'incident' },
  { key: 'confidencePct', label: 'Confidence (%)', group: 'incident' },
  { key: 'timestamp', label: 'Timestamp (ISO-8601)', group: 'telemetry' },
  { key: 'deviceId', label: 'Device ID', group: 'telemetry' },
  { key: 'surveyId', label: 'Survey ID', group: 'telemetry' },
  { key: 'speed', label: 'Vehicle speed (km/h)', group: 'telemetry' },
  { key: 'accelerationX', label: 'Accel X (m/s²)', group: 'telemetry' },
  { key: 'accelerationY', label: 'Accel Y (m/s²)', group: 'telemetry' },
  { key: 'accelerationZ', label: 'Accel Z (m/s²)', group: 'telemetry' },
  { key: 'gyroscopeX', label: 'Gyro X (deg/s)', group: 'telemetry' },
  { key: 'gyroscopeY', label: 'Gyro Y (deg/s)', group: 'telemetry' },
  { key: 'gyroscopeZ', label: 'Gyro Z (deg/s)', group: 'telemetry' },
  { key: 'notes', label: 'Notes / summary', group: 'incident' },
];

const FIELD_SYNONYMS: Record<MappedFieldKey, string[]> = {
  latitude: ['latitude', 'lat', 'gps_lat', 'y'],
  longitude: ['longitude', 'lng', 'lon', 'long', 'gps_lng', 'gps_lon', 'x'],
  title: ['title', 'name', 'defect', 'description', 'anomaly', 'label'],
  category: ['category', 'defect_category', 'defecttype', 'type', 'class'],
  severity: ['severity', 'priority', 'level', 'risk'],
  iriScore: ['iriscore', 'iri', 'roughness', 'iri_score', 'roughness_iri'],
  depthMm: ['depthmm', 'depth', 'depth_mm', 'max_depth'],
  affectedAreaSqm: ['affectedareasqm', 'area', 'area_sqm', 'affected_area'],
  confidencePct: ['confidencepct', 'confidence', 'confidence_pct', 'score'],
  timestamp: ['timestamp', 'time', 'detectedat', 'detected_at', 'date', 'created_at'],
  deviceId: ['deviceid', 'device_id', 'device', 'unit_id', 'sensor_id'],
  surveyId: ['surveyid', 'survey_id', 'survey', 'run_id'],
  speed: ['speed', 'speed_kmh', 'vehicle_speed', 'velocity'],
  accelerationX: ['accelerationx', 'accel_x', 'acc_x', 'ax'],
  accelerationY: ['accelerationy', 'accel_y', 'acc_y', 'ay'],
  accelerationZ: ['accelerationz', 'accel_z', 'acc_z', 'az'],
  gyroscopeX: ['gyroscopex', 'gyro_x', 'gx'],
  gyroscopeY: ['gyroscopey', 'gyro_y', 'gy'],
  gyroscopeZ: ['gyroscopez', 'gyro_z', 'gz'],
  notes: ['notes', 'summary', 'comment', 'remarks'],
};

/**
 * Parses uploaded CSV or JSON text into normalized tabular rows and headers.
 */
export function parseRawUploadText(
  filename: string,
  text: string
): ParsedFileResult {
  const trimmed = text.trim();
  const isJson =
    filename.toLowerCase().endsWith('.json') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('{');

  if (isJson) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      let records: unknown[] = [];
      if (Array.isArray(parsed)) {
        records = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.records)) records = obj.records;
        else if (Array.isArray(obj.incidents)) records = obj.incidents;
        else if (Array.isArray(obj.readings)) records = obj.readings;
        else if (Array.isArray(obj.data)) records = obj.data;
        else records = [obj];
      }
      const rows = records.filter(
        (r): r is Record<string, unknown> => r !== null && typeof r === 'object'
      );
      const headerSet = new Set<string>();
      for (const row of rows) {
        Object.keys(row).forEach((k) => headerSet.add(k));
      }
      return {
        format: 'json',
        headers: Array.from(headerSet),
        rows,
        parseErrors: rows.length === 0 ? ['JSON file contained no object records.'] : [],
      };
    } catch (err) {
      return {
        format: 'json',
        headers: [],
        rows: [],
        parseErrors: [
          err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.',
        ],
      };
    }
  }

  const csvResult = Papa.parse<Record<string, unknown>>(trimmed, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
  });

  const headers = csvResult.meta.fields ?? [];
  const parseErrors = csvResult.errors.map(
    (e) => `Row ${e.row ?? '?'}: ${e.message}`
  );

  return {
    format: 'csv',
    headers,
    rows: csvResult.data,
    parseErrors,
  };
}

/**
 * Automatically maps source file headers to RoadPulse schema fields.
 */
export function inferColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: h.toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));

  (Object.keys(FIELD_SYNONYMS) as MappedFieldKey[]).forEach((field) => {
    const synonyms = FIELD_SYNONYMS[field].map((s) =>
      s.toLowerCase().replace(/[^a-z0-9]/g, '')
    );
    const match = normalizedHeaders.find((h) => synonyms.includes(h.norm));
    if (match) {
      mapping[field] = match.raw;
    }
  });

  return mapping;
}

const CoordsSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizeSeverity(raw: unknown, iri: number, accZ: number | null): IncidentSeverity {
  const s = String(raw ?? '').toLowerCase().trim();
  if (s === 'critical' || s === 'high' || s === 'urgent') return 'critical';
  if (s === 'severe' || s === 'major') return 'severe';
  if (s === 'moderate' || s === 'medium' || s === 'low') return 'moderate';
  if (iri >= 6.0 || (accZ !== null && Math.abs(accZ - 9.81) >= 8.5)) return 'critical';
  if (iri >= 4.5 || (accZ !== null && Math.abs(accZ - 9.81) >= 5.0)) return 'severe';
  return 'moderate';
}

function normalizeCategory(raw: unknown): {
  category: DefectCategory;
  defectType: RoadIncident['defectType'];
} {
  const s = String(raw ?? '').toLowerCase().trim();
  if (s.includes('pothole')) {
    return { category: 'pothole', defectType: 'Structural Pothole Cluster' };
  }
  if (s.includes('crack') || s.includes('fatigue')) {
    return { category: 'surface-crack', defectType: 'Alligator Fatigue Cracking' };
  }
  if (s.includes('depress') || s.includes('sink') || s.includes('subsid') || s.includes('chamber')) {
    return { category: 'road-depression', defectType: 'Utility Chamber Subsidence' };
  }
  if (s.includes('uneven') || s.includes('rut') || s.includes('undulat')) {
    return { category: 'uneven-surface', defectType: 'Wheel Path Rutting' };
  }
  if (s.includes('deterior') || s.includes('delam') || s.includes('ravel')) {
    return { category: 'surface-deterioration', defectType: 'Surface Delamination' };
  }
  return { category: 'other', defectType: 'Edge Shoulder Fracture' };
}

/**
 * Validates mapped CSV/JSON rows against WGS84 coordinate bounds, sensor ranges,
 * missing fields, and existing incident duplicates (~18m spatial threshold).
 * Supports unrestricted global WGS84 coordinates, preserving raw GPS separately
 * from map-matched coordinates without falsely snapping distant points onto local roads.
 */
export function validateMappedRows(
  rows: Record<string, unknown>[],
  mapping: ColumnMapping,
  existingIncidents: RoadIncident[],
  roads: RoadSegment[],
  sourceFormat: 'csv' | 'json',
  defaultImageUrl?: string
): ValidationSummary {
  const results: ValidatedRowResult[] = [];
  const seenCoords: { lat: number; lng: number; title: string }[] = existingIncidents.map(
    (inc) => ({
      lat: (inc.rawCoordinates ?? inc.coordinates)[1],
      lng: (inc.rawCoordinates ?? inc.coordinates)[0],
      title: inc.title.toLowerCase(),
    })
  );

  let valid = 0;
  let warnings = 0;
  let errors = 0;
  let duplicates = 0;

  rows.forEach((raw, idx) => {
    const get = (k: MappedFieldKey) => {
      const col = mapping[k];
      return col ? raw[col] : undefined;
    };

    const messages: string[] = [];
    const lat = toFiniteNumber(get('latitude'));
    const lng = toFiniteNumber(get('longitude'));

    if (lat === null || lng === null) {
      errors++;
      results.push({
        rowIndex: idx + 1,
        status: 'error',
        messages: ['Missing or non-numeric latitude/longitude coordinates.'],
        raw,
      });
      return;
    }

    const coordCheck = CoordsSchema.safeParse({ latitude: lat, longitude: lng });
    if (!coordCheck.success) {
      errors++;
      results.push({
        rowIndex: idx + 1,
        status: 'error',
        messages: ['Coordinates out of valid WGS84 geographic range.'],
        raw,
      });
      return;
    }

    const accX = toFiniteNumber(get('accelerationX'));
    const accY = toFiniteNumber(get('accelerationY'));
    const accZ = toFiniteNumber(get('accelerationZ'));
    const gyroX = toFiniteNumber(get('gyroscopeX')) ?? 0;
    const gyroY = toFiniteNumber(get('gyroscopeY')) ?? 0;
    const gyroZ = toFiniteNumber(get('gyroscopeZ')) ?? 0;
    const speed = toFiniteNumber(get('speed')) ?? 32;

    if (accZ !== null && Math.abs(accZ) > 60) {
      errors++;
      results.push({
        rowIndex: idx + 1,
        status: 'error',
        messages: [`Accelerometer Z reading (${accZ} m/s²) exceeds sensor range [-60, 60].`],
        raw,
      });
      return;
    }

    const rawTitle = String(get('title') ?? '').trim();
    const { category, defectType } = normalizeCategory(get('category') ?? rawTitle);
    const iriScore =
      toFiniteNumber(get('iriScore')) ??
      (accZ !== null ? Number((2.2 + Math.abs(accZ - 9.81) * 0.45).toFixed(1)) : 4.4);
    const severity = normalizeSeverity(get('severity'), iriScore, accZ);
    const depthMm =
      toFiniteNumber(get('depthMm')) ??
      (severity === 'critical' ? 78 : severity === 'severe' ? 46 : 24);
    const affectedAreaSqm =
      toFiniteNumber(get('affectedAreaSqm')) ??
      (severity === 'critical' ? 14.5 : severity === 'severe' ? 10.2 : 6.4);
    const confidencePct = Math.min(
      99.9,
      Math.max(50, toFiniteNumber(get('confidencePct')) ?? 91.5)
    );

    const title = rawTitle || `${defectType} (Imported #${idx + 1})`;
    if (!rawTitle) {
      messages.push('Missing incident title; generated default label.');
    }

    // Duplicate check (~18 meters spatial proximity)
    const isDuplicate = seenCoords.some(
      (pt) => haversineKm([lng, lat], [pt.lng, pt.lat]) < 0.018
    );

    // Map-match only if within 350m of a registered corridor; otherwise preserve global coordinates directly!
    const rawCoord: [number, number] = [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
    const snapped = snapPointToRoadSegments(rawCoord, roads, 0.35);
    const matchedRoad = snapped.road;

    const timestampIso =
      typeof get('timestamp') === 'string' && String(get('timestamp')).trim().length >= 8
        ? String(get('timestamp')).trim()
        : new Date().toISOString();
    const deviceId = String(get('deviceId') ?? 'dev-rp-edge-01').trim() || 'dev-rp-edge-01';
    const surveyId = String(get('surveyId') ?? 'srv-import-batch').trim() || 'srv-import-batch';

    const incident: RoadIncident = {
      id: `inc-imp-${Date.now().toString(36)}-${idx + 1}`,
      title,
      defectType,
      category,
      corridorId: matchedRoad?.id ?? 'external-gps-corridor',
      corridorName: matchedRoad?.name ?? 'Imported GPS Survey Track',
      locality:
        matchedRoad?.zone ??
        `GPS ${lat.toFixed(4)} N, ${lng.toFixed(4)} E`,
      severity,
      coordinates: matchedRoad ? snapped.matchedCoord : rawCoord,
      rawCoordinates: rawCoord,
      iriScore: Number(iriScore.toFixed(1)),
      depthMm: Math.round(depthMm),
      affectedAreaSqm: Number(affectedAreaSqm.toFixed(1)),
      confidencePct: Number(confidencePct.toFixed(1)),
      detectedAt: 'Imported · Just now',
      timestampIso,
      recommendedAction:
        severity === 'critical'
          ? 'Priority full-depth patch inspection within 48 hours'
          : severity === 'severe'
            ? 'Schedule localized milling and resurfacing'
            : 'Monitor and seal during preventive maintenance cycle',
      summary:
        String(get('notes') ?? '').trim() ||
        `Imported from ${sourceFormat.toUpperCase()} dataset at raw GPS ${lat.toFixed(5)} N, ${lng.toFixed(5)} E.`,
      surveyId,
      deviceId,
      imageUrl: defaultImageUrl,
      accelerometerPeakG:
        accZ !== null ? Number((Math.abs(accZ - 9.81) / 9.81).toFixed(2)) : 0.84,
      accelerometerX: accX ?? 0.22,
      accelerometerY: accY ?? -0.18,
      accelerometerZ: accZ ?? 14.2,
      estimatedDimensions: `${(Math.sqrt(affectedAreaSqm) * 1.1).toFixed(1)}m × ${(Math.sqrt(affectedAreaSqm) * 0.9).toFixed(1)}m × ${Math.round(depthMm)}mm`,
      reviewStatus: 'unreviewed',
      maintenanceStatus: 'open',
      source: sourceFormat === 'csv' ? 'csv-import' : 'json-import',
      isSimulated: false,
    };

    const reading: SensorReading | undefined =
      accX !== null || accY !== null || accZ !== null
        ? {
            id: `rd-imp-${Date.now().toString(36)}-${idx + 1}`,
            deviceId,
            surveyId,
            timestamp: timestampIso,
            latitude: lat,
            longitude: lng,
            speed,
            accelerationX: accX ?? 0.15,
            accelerationY: accY ?? -0.12,
            accelerationZ: accZ ?? 11.4,
            gyroscopeX: gyroX,
            gyroscopeY: gyroY,
            gyroscopeZ: gyroZ,
            imageUrl: defaultImageUrl,
          }
        : undefined;

    if (isDuplicate) {
      duplicates++;
      results.push({
        rowIndex: idx + 1,
        status: 'duplicate',
        messages: ['Duplicate location detected within 18m of an existing incident.'],
        incident,
        reading,
        raw,
      });
      return;
    }

    seenCoords.push({ lat, lng, title: title.toLowerCase() });

    if (messages.length > 0) {
      warnings++;
      results.push({
        rowIndex: idx + 1,
        status: 'warning',
        messages,
        incident,
        reading,
        raw,
      });
    } else {
      valid++;
      results.push({
        rowIndex: idx + 1,
        status: 'valid',
        messages: [
          matchedRoad
            ? `Validated & map-matched to ${matchedRoad.name} (raw GPS preserved).`
            : 'Validated global WGS84 coordinates (plotted at exact GPS position).',
        ],
        incident,
        reading,
        raw,
      });
    }
  });

  return {
    total: rows.length,
    valid,
    warnings,
    errors,
    duplicates,
    rows: results,
  };
}

export const SAMPLE_CSV_TEMPLATE = `title,category,severity,latitude,longitude,iri_score,depth_mm,affected_area_sqm,confidence_pct,device_id,survey_id,speed,acceleration_x,acceleration_y,acceleration_z,gyroscope_x,gyroscope_y,gyroscope_z,notes
"RNSIT East Bus Stop Pothole","pothole","critical",12.90342,77.52185,6.8,88,12.4,95.2,"dev-rp-edge-01","srv-rnsit-2026-06",28,0.42,-0.31,19.4,4.2,-3.1,1.8,"Imported field pass along Dr. Vishnuvardhan Road near RNSIT"
"Channasandra 3rd Main Fatigue Crack","surface-crack","severe",12.90812,77.52045,5.2,42,19.0,91.8,"dev-rp-edge-02","srv-rnsit-2026-06",34,0.18,-0.24,15.1,2.4,-1.9,0.9,"Polygonal cracking along Channasandra residential connector"
"Uttarahalli Approach Utility Depression","road-depression","moderate",12.90565,77.52842,3.8,29,8.5,89.4,"dev-rp-edge-01","srv-rnsit-2026-06",31,0.12,-0.15,12.6,1.5,-1.1,0.6,"Minor settlement along Uttarahalli Main Road reinstatement"`;

export const SAMPLE_JSON_TEMPLATE = JSON.stringify(
  {
    schema: 'roadpulse.import.v2',
    area: 'RNSIT / Channasandra, Rajarajeshwari Nagar, Bengaluru',
    records: [
      {
        title: 'Srinivaspura Cross Corner Spalling',
        category: 'surface-deterioration',
        severity: 'severe',
        latitude: 12.90418,
        longitude: 77.51292,
        iri_score: 5.1,
        depth_mm: 44,
        affected_area_sqm: 13.2,
        confidence_pct: 93.4,
        device_id: 'dev-rp-edge-03',
        survey_id: 'srv-rnsit-2026-07',
        speed: 29,
        acceleration_x: 0.31,
        acceleration_y: -0.22,
        acceleration_z: 15.8,
        gyroscope_x: 3.1,
        gyroscope_y: -2.0,
        gyroscope_z: 1.2,
        notes: 'JSON batch import from simulated evening edge sync near Srinivaspura.',
      },
      {
        title: 'RNS Farms Link Wheel Rutting',
        category: 'uneven-surface',
        severity: 'moderate',
        latitude: 12.89685,
        longitude: 77.51862,
        iri_score: 3.9,
        depth_mm: 31,
        affected_area_sqm: 15.6,
        confidence_pct: 90.1,
        device_id: 'dev-rp-edge-02',
        survey_id: 'srv-rnsit-2026-07',
        speed: 36,
        acceleration_x: 0.16,
        acceleration_y: -0.11,
        acceleration_z: 13.1,
        gyroscope_x: 1.8,
        gyroscope_y: -1.4,
        gyroscope_z: 0.5,
        notes: 'Wheel-track corrugation logged south of RNSIT campus.',
      },
    ],
  },
  null,
  2
);
