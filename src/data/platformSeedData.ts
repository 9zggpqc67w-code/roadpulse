import type {
  ActivityLogEntry,
  DataUpload,
  DefectCategory,
  Device,
  MaintenanceRecord,
  MonitoringZone,
  PlatformDataState,
  RoadHealthPoint,
  RoadIncident,
  RoadSegment,
  SavedLocation,
  SensorReading,
  Survey,
} from '../types/roadpulse';
import {
  RR_NAGAR_INCIDENTS,
  RR_NAGAR_ROADS,
} from './rrNagarData';
import { samplePolylineAt } from '../utils/geoMath';

/**
 * Generates clean, dark-nocturnal road surface telemetry evidence SVGs as inline data URLs
 * so defect inspection photos and camera captures render reliably offline with zero broken links.
 */
function makeInspectionEvidenceSvg(
  label: string,
  sublabel: string,
  accentHex: string,
  variant: 'pothole' | 'crack' | 'repaired'
): string {
  const crackPath =
    variant === 'pothole'
      ? `<ellipse cx="160" cy="112" rx="54" ry="28" fill="#070b12" stroke="${accentHex}" stroke-width="2.5" stroke-dasharray="6 4"/>
         <ellipse cx="158" cy="115" rx="34" ry="16" fill="#03050a" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
         <path d="M110 108 L82 95 M212 118 L244 130 M162 84 L172 62" stroke="${accentHex}" stroke-width="1.6" opacity="0.7"/>`
      : variant === 'crack'
        ? `<path d="M64 148 L112 126 L148 134 L192 98 L254 88 M148 134 L172 158 M112 126 L98 94 M192 98 L216 124" fill="none" stroke="${accentHex}" stroke-width="2.4" stroke-linecap="round"/>
           <path d="M88 158 L138 110 L214 114" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.2" stroke-dasharray="4 3"/>`
        : `<rect x="74" y="78" width="172" height="68" rx="6" fill="#111a26" stroke="${accentHex}" stroke-width="2" stroke-dasharray="5 3"/>
           <path d="M96 112 L138 112 M160 112 L224 112" stroke="${accentHex}" stroke-width="2.5" stroke-linecap="round" opacity="0.75"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0b1523"/>
        <stop offset="100%" stop-color="#040911"/>
      </linearGradient>
    </defs>
    <rect width="320" height="200" fill="url(#bg)"/>
    <g opacity="0.14" stroke="#64d8cb" stroke-width="0.7">
      <line x1="0" y1="40" x2="320" y2="40"/><line x1="0" y1="80" x2="320" y2="80"/>
      <line x1="0" y1="120" x2="320" y2="120"/><line x1="0" y1="160" x2="320" y2="160"/>
      <line x1="80" y1="0" x2="80" y2="200"/><line x1="160" y1="0" x2="160" y2="200"/>
      <line x1="240" y1="0" x2="240" y2="200"/>
    </g>
    <path d="M18 190 L88 26 M302 190 L232 26" stroke="rgba(148,226,213,0.18)" stroke-width="1.5"/>
    ${crackPath}
    <rect x="12" y="12" width="142" height="22" rx="4" fill="rgba(4,9,17,0.84)" stroke="rgba(148,226,213,0.28)"/>
    <text x="20" y="27" fill="#e2f1f5" font-family="monospace" font-size="10">${label}</text>
    <text x="16" y="186" fill="#94a3b8" font-family="monospace" font-size="9.5">${sublabel}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const PHOTO_POTHOLE = makeInspectionEvidenceSvg(
  'CAM-01 · POTHOLE',
  'RNSIT / DR. VISHNUVARDHAN RD · SIMULATED',
  '#ef4444',
  'pothole'
);
export const PHOTO_CRACK = makeInspectionEvidenceSvg(
  'CAM-02 · CRACKING',
  'UTTARAHALLI / CHANNASANDRA · SIMULATED',
  '#f97316',
  'crack'
);
export const PHOTO_DEPRESSION = makeInspectionEvidenceSvg(
  'CAM-03 · SUBSIDENCE',
  'RNS FARMS 23RD CROSS · SIMULATED',
  '#f59e0b',
  'pothole'
);
export const PHOTO_REPAIRED = makeInspectionEvidenceSvg(
  'QA-AFTER · RESURFACED',
  'POST-PATCH VERIFICATION · IRI 2.1',
  '#10b981',
  'repaired'
);
export const PHOTO_RESURFACED = PHOTO_REPAIRED;

function mapDefectTypeToCategory(
  defectType: RoadIncident['defectType']
): DefectCategory {
  switch (defectType) {
    case 'Structural Pothole Cluster':
      return 'pothole';
    case 'Alligator Fatigue Cracking':
      return 'surface-crack';
    case 'Utility Chamber Subsidence':
      return 'road-depression';
    case 'Wheel Path Rutting':
      return 'uneven-surface';
    case 'Surface Delamination':
      return 'surface-deterioration';
    default:
      return 'other';
  }
}

function buildHistoricalHealth(
  condition: RoadSegment['condition'],
  iriScore: number
): { healthScore: number; history: RoadHealthPoint[] } {
  const baseHealth =
    condition === 'healthy'
      ? 89
      : condition === 'moderate'
        ? 68
        : condition === 'severe'
          ? 47
          : condition === 'critical'
            ? 29
            : 0;

  if (condition === 'unmonitored') {
    return { healthScore: 0, history: [] };
  }

  const months = [
    '2026-07',
    '2026-08',
    '2026-09',
    '2026-10',
    '2026-11',
    '2026-12',
  ];
  const decayStep =
    condition === 'critical'
      ? 3.8
      : condition === 'severe'
        ? 2.6
        : condition === 'moderate'
          ? 1.5
          : 0.4;

  const history: RoadHealthPoint[] = months.map((date, idx) => {
    const stepsFromNow = months.length - 1 - idx;
    const score = Math.min(98, Math.max(18, Math.round(baseHealth + stepsFromNow * decayStep)));
    const iri = Number(
      Math.max(1.2, iriScore - stepsFromNow * (decayStep * 0.08)).toFixed(2)
    );
    return { date, healthScore: score, iri };
  });

  return { healthScore: baseHealth, history };
}

function enrichRoads(): RoadSegment[] {
  const materials: RoadSegment['surfaceMaterial'][] = [
    'Bituminous Concrete',
    'Dense Bituminous Macadam',
    'Mastic Asphalt',
    'Cement Concrete',
  ];

  return RR_NAGAR_ROADS.map((road, idx) => {
    const { healthScore, history } = buildHistoricalHealth(
      road.condition,
      road.iriScore
    );
    return {
      ...road,
      surfaceMaterial: materials[idx % materials.length],
      healthScore,
      historicalScores: history,
      lastSurveyDate:
        road.condition === 'unmonitored' ? 'Not yet surveyed' : '2026-12-10',
      lastMaintenanceDate:
        road.condition === 'healthy'
          ? '2026-09-18'
          : road.condition === 'moderate'
            ? '2026-03-14'
            : '2025-08-22',
      avgDailyTraffic:
        road.roadClass === 'arterial'
          ? 18400 + idx * 950
          : road.roadClass === 'collector'
            ? 9200 + idx * 540
            : 3100 + idx * 280,
      isSimulated: true,
    };
  });
}

function enrichIncidents(): RoadIncident[] {
  const now = Date.now();
  return RR_NAGAR_INCIDENTS.map((inc, idx) => {
    const category = mapDefectTypeToCategory(inc.defectType);
    const peakG =
      inc.severity === 'critical'
        ? Number((1.42 + idx * 0.06).toFixed(2))
        : inc.severity === 'severe'
          ? Number((0.94 + idx * 0.04).toFixed(2))
          : Number((0.62 + idx * 0.03).toFixed(2));
    return {
      ...inc,
      category,
      surveyId: idx < 4 ? 'srv-rnsit-2026-01' : idx < 7 ? 'srv-rnsit-2026-02' : 'srv-rnsit-2026-03',
      deviceId:
        idx % 3 === 0
          ? 'dev-rp-edge-01'
          : idx % 3 === 1
            ? 'dev-rp-edge-02'
            : 'dev-rp-edge-03',
      timestampIso: new Date(now - (idx + 1) * 36 * 60 * 1000).toISOString(),
      imageUrl:
        category === 'pothole'
          ? PHOTO_POTHOLE
          : category === 'surface-crack'
            ? PHOTO_CRACK
            : PHOTO_DEPRESSION,
      accelerometerPeakG: peakG,
      accelerometerX: Number((0.28 + (idx % 3) * 0.14).toFixed(2)),
      accelerometerY: Number((-0.19 - (idx % 2) * 0.12).toFixed(2)),
      accelerometerZ: Number((9.81 + peakG * 9.81).toFixed(2)),
      estimatedDimensions: `${(Math.sqrt(inc.affectedAreaSqm) * 1.15).toFixed(1)}m × ${(Math.sqrt(inc.affectedAreaSqm) * 0.85).toFixed(1)}m × ${inc.depthMm}mm`,
      reviewStatus: idx < 5 ? 'verified' : 'unreviewed',
      maintenanceStatus:
        idx === 0
          ? 'in-progress'
          : idx === 1
            ? 'scheduled'
            : idx === 7
              ? 'completed'
              : 'open',
      source: 'seed',
      isSimulated: true,
    };
  });
}

function createSeedDevices(roads: RoadSegment[]): Device[] {
  const nowIso = new Date().toISOString();
  const r0 = roads[0];
  const r1 = roads[1];
  const r4 = roads[4];
  const r6 = roads[6];
  const p0 = samplePolylineAt(r0.coordinates, 0.25);
  const p1 = samplePolylineAt(r1.coordinates, 0.55);
  const p4 = samplePolylineAt(r4.coordinates, 0.45);
  const p6 = samplePolylineAt(r6.coordinates, 0.4);

  return [
    {
      id: 'dev-rp-edge-01',
      name: 'RNSIT Patrol Unit Alpha',
      uniqueIdentifier: 'RP-EDGE-RNSIT-01',
      model: 'RoadPulse Vision + 6-Axis IMU Mk II',
      status: 'online',
      lastSyncAt: nowIso,
      batteryPct: 86,
      latitude: p0[1],
      longitude: p0[0],
      firmwareVersion: 'v2.4.1-edge',
      sensors: { camera: true, gps: true, accelerometer: true, gyroscope: true },
      assignedRouteId: r0.id,
      assignedRouteName: r0.name,
      samplingHz: 50,
      vehicleSpeedKmh: 31,
      storageUsedPct: 42,
      temperatureC: 37,
      activityHistory: [
        {
          id: 'act-01',
          timestamp: nowIso,
          event: 'Telemetry sync completed',
          detail: 'Uploaded 480 GPS+IMU packets along Dr. Vishnuvardhan Road (RNSIT Frontage).',
        },
        {
          id: 'act-02',
          timestamp: new Date(Date.now() - 25 * 60000).toISOString(),
          event: 'Critical shock threshold crossed',
          detail: 'Vertical peak 1.48 G captured outside RNSIT Main Gate bus bay.',
        },
      ],
      transmissionHistory: [
        {
          id: 'tx-01',
          timestamp: nowIso,
          packets: 480,
          sizeKb: 2140,
          latencyMs: 142,
          status: 'acknowledged',
        },
        {
          id: 'tx-02',
          timestamp: new Date(Date.now() - 45 * 60000).toISOString(),
          packets: 512,
          sizeKb: 2290,
          latencyMs: 168,
          status: 'acknowledged',
        },
      ],
      cameraCaptures: [
        {
          id: 'cap-01',
          timestamp: nowIso,
          imageUrl: PHOTO_POTHOLE,
          latitude: p0[1],
          longitude: p0[0],
          caption: 'RNSIT Main Gate Bus Bay Pothole Cluster (Simulated)',
          flaggedCategory: 'pothole',
        },
        {
          id: 'cap-02',
          timestamp: new Date(Date.now() - 30 * 60000).toISOString(),
          imageUrl: PHOTO_CRACK,
          latitude: p1[1],
          longitude: p1[0],
          caption: 'Dr. Vishnuvardhan Rd — Uttarahalli lane fatigue pass',
          flaggedCategory: 'surface-crack',
        },
      ],
    },
    {
      id: 'dev-rp-edge-02',
      name: 'Uttarahalli Corridor Van Beta',
      uniqueIdentifier: 'RP-EDGE-RNSIT-02',
      model: 'RoadPulse Compact Roof Pod v1.9',
      status: 'syncing',
      lastSyncAt: new Date(Date.now() - 6 * 60000).toISOString(),
      batteryPct: 68,
      latitude: p1[1],
      longitude: p1[0],
      firmwareVersion: 'v2.4.0-edge',
      sensors: { camera: true, gps: true, accelerometer: true, gyroscope: true },
      assignedRouteId: r1.id,
      assignedRouteName: r1.name,
      samplingHz: 50,
      vehicleSpeedKmh: 26,
      storageUsedPct: 61,
      temperatureC: 39,
      activityHistory: [
        {
          id: 'act-03',
          timestamp: new Date(Date.now() - 6 * 60000).toISOString(),
          event: 'Batch upload in progress',
          detail: 'Streaming 320 readings from Uttarahalli Main Road corridor.',
        },
      ],
      transmissionHistory: [
        {
          id: 'tx-03',
          timestamp: new Date(Date.now() - 6 * 60000).toISOString(),
          packets: 320,
          sizeKb: 1480,
          latencyMs: 195,
          status: 'acknowledged',
        },
      ],
      cameraCaptures: [
        {
          id: 'cap-03',
          timestamp: new Date(Date.now() - 18 * 60000).toISOString(),
          imageUrl: PHOTO_CRACK,
          latitude: p1[1],
          longitude: p1[0],
          caption: 'Uttarahalli Approach Alligator Cracking',
          flaggedCategory: 'surface-crack',
        },
      ],
    },
    {
      id: 'dev-rp-edge-03',
      name: 'Channasandra Survey Scooter Gamma',
      uniqueIdentifier: 'RP-EDGE-RNSIT-03',
      model: 'RoadPulse Two-Wheeler IMU Pod',
      status: 'idle',
      lastSyncAt: new Date(Date.now() - 52 * 60000).toISOString(),
      batteryPct: 91,
      latitude: p4[1],
      longitude: p4[0],
      firmwareVersion: 'v2.3.8-edge',
      sensors: { camera: true, gps: true, accelerometer: true, gyroscope: true },
      assignedRouteId: r4.id,
      assignedRouteName: r4.name,
      samplingHz: 25,
      vehicleSpeedKmh: 0,
      storageUsedPct: 24,
      temperatureC: 33,
      activityHistory: [
        {
          id: 'act-04',
          timestamp: new Date(Date.now() - 52 * 60000).toISOString(),
          event: 'Survey pass parked at RNSIT Campus',
          detail: 'Completed RNS Farms 23rd Cross and TMS Road residential sweep.',
        },
      ],
      transmissionHistory: [
        {
          id: 'tx-04',
          timestamp: new Date(Date.now() - 55 * 60000).toISOString(),
          packets: 290,
          sizeKb: 1120,
          latencyMs: 121,
          status: 'acknowledged',
        },
      ],
      cameraCaptures: [
        {
          id: 'cap-04',
          timestamp: new Date(Date.now() - 60 * 60000).toISOString(),
          imageUrl: PHOTO_DEPRESSION,
          latitude: p4[1],
          longitude: p4[0],
          caption: 'RNS Farms 23rd Cross Stormwater Subsidence',
          flaggedCategory: 'road-depression',
        },
      ],
    },
    {
      id: 'dev-rp-edge-04',
      name: 'Srinivaspura Reserve Node Delta',
      uniqueIdentifier: 'RP-EDGE-RNSIT-04',
      model: 'RoadPulse Vision + 6-Axis IMU Mk II',
      status: 'offline',
      lastSyncAt: new Date(Date.now() - 16 * 3600000).toISOString(),
      batteryPct: 19,
      latitude: p6[1],
      longitude: p6[0],
      firmwareVersion: 'v2.3.5-edge',
      sensors: { camera: true, gps: true, accelerometer: true, gyroscope: false },
      assignedRouteId: r6.id,
      assignedRouteName: r6.name,
      samplingHz: 25,
      vehicleSpeedKmh: 0,
      storageUsedPct: 78,
      temperatureC: 29,
      activityHistory: [
        {
          id: 'act-05',
          timestamp: new Date(Date.now() - 16 * 3600000).toISOString(),
          event: 'Low battery sleep mode',
          detail: 'Awaiting charging dock at Channasandra field depot.',
        },
      ],
      transmissionHistory: [],
      cameraCaptures: [],
    },
  ];
}

function createSeedReadings(roads: RoadSegment[]): SensorReading[] {
  const readings: SensorReading[] = [];
  const baseTs = Date.now() - 40 * 60 * 1000;
  const targetRoads = roads.slice(0, 3);

  targetRoads.forEach((road, rIdx) => {
    const deviceId =
      rIdx === 0
        ? 'dev-rp-edge-01'
        : rIdx === 1
          ? 'dev-rp-edge-02'
          : 'dev-rp-edge-03';
    const surveyId = `srv-rnsit-2026-0${rIdx + 1}`;
    const samples = 14;
    for (let i = 0; i < samples; i++) {
      const t = i / (samples - 1);
      const coord = samplePolylineAt(road.coordinates, t);
      const isSpike = i === 5 || i === 10;
      const shock = isSpike ? 6.8 + rIdx * 1.7 : (Math.sin(i * 1.3 + rIdx) * 1.2);
      readings.push({
        id: `rd-seed-${rIdx}-${i}`,
        deviceId,
        surveyId,
        timestamp: new Date(baseTs + (rIdx * 15 + i) * 45000).toISOString(),
        latitude: Number(coord[1].toFixed(6)),
        longitude: Number(coord[0].toFixed(6)),
        speed: Number((26 + Math.cos(i * 0.7) * 8).toFixed(1)),
        accelerationX: Number((Math.sin(i * 0.9) * (isSpike ? 2.1 : 0.65)).toFixed(2)),
        accelerationY: Number((Math.cos(i * 1.1) * (isSpike ? 1.8 : 0.55)).toFixed(2)),
        accelerationZ: Number((9.81 + shock).toFixed(2)),
        gyroscopeX: Number((Math.sin(i) * (isSpike ? 11.4 : 2.8)).toFixed(2)),
        gyroscopeY: Number((Math.cos(i * 0.8) * (isSpike ? 9.2 : 2.1)).toFixed(2)),
        gyroscopeZ: Number((Math.sin(i * 0.5) * 1.4).toFixed(2)),
        imageUrl: isSpike ? PHOTO_POTHOLE : undefined,
      });
    }
  });

  return readings;
}

function createSeedSurveys(
  roads: RoadSegment[],
  incidents: RoadIncident[]
): Survey[] {
  return [
    {
      id: 'srv-rnsit-2026-01',
      title: 'Dr. Vishnuvardhan Rd — RNSIT Frontage Scan',
      area: 'RNSIT Campus & Channasandra',
      roadSegmentId: roads[0].id,
      roadSegmentName: roads[0].name,
      deviceId: 'dev-rp-edge-01',
      deviceName: 'RNSIT Patrol Unit Alpha',
      operatorName: 'Karthik Rao',
      surveyDate: '2026-12-10',
      status: 'completed',
      startLocation: 'RNSIT Main Gate',
      endLocation: 'Channasandra West Curve',
      distanceKm: roads[0].lengthKm,
      readingsCount: 480,
      avgIri: 6.8,
      detectedDefectIds: incidents.slice(0, 3).map((i) => i.id),
      routeCoordinates: roads[0].coordinates,
      notes: 'Simulated multi-lane pass along real OpenStreetMap Dr. Vishnuvardhan Road alignment.',
    },
    {
      id: 'srv-rnsit-2026-02',
      title: 'Uttarahalli Main Road Commuter Corridor Pass',
      area: 'Uttarahalli / Channasandra East',
      roadSegmentId: roads[1].id,
      roadSegmentName: roads[1].name,
      deviceId: 'dev-rp-edge-02',
      deviceName: 'Uttarahalli Corridor Van Beta',
      operatorName: 'Karthik Rao',
      surveyDate: '2026-12-09',
      status: 'reviewed',
      startLocation: 'RNSIT Gate East',
      endLocation: 'Uttarahalli Main Junction',
      distanceKm: roads[1].lengthKm,
      readingsCount: 540,
      avgIri: 5.4,
      detectedDefectIds: incidents.slice(3, 5).map((i) => i.id),
      routeCoordinates: roads[1].coordinates,
      notes: 'Verified eastbound fatigue cracking along real OSM road polyline.',
    },
    {
      id: 'srv-rnsit-2026-03',
      title: 'RNS Farms 23rd Cross & Campus Perimeter Sweep',
      area: 'Channasandra South / RNSIT',
      roadSegmentId: roads[4].id,
      roadSegmentName: roads[4].name,
      deviceId: 'dev-rp-edge-03',
      deviceName: 'Channasandra Survey Scooter Gamma',
      operatorName: 'Ananya Deshmukh',
      surveyDate: '2026-12-08',
      status: 'completed',
      startLocation: 'RNSIT South Gate',
      endLocation: 'RNS Farms Link Junction',
      distanceKm: roads[4].lengthKm,
      readingsCount: 290,
      avgIri: 6.4,
      detectedDefectIds: incidents.slice(5, 7).map((i) => i.id),
      routeCoordinates: roads[4].coordinates,
      notes: 'Simulated two-wheeler IMU scan capturing stormwater chamber settlement.',
    },
    {
      id: 'srv-rnsit-2026-04',
      title: 'Srinivaspura — Kenchenahalli Arterial Inspection',
      area: 'Srinivaspura',
      roadSegmentId: roads[7].id,
      roadSegmentName: roads[7].name,
      deviceId: 'dev-rp-edge-01',
      deviceName: 'RNSIT Patrol Unit Alpha',
      operatorName: 'Karthik Rao',
      surveyDate: '2026-12-11',
      status: 'active',
      startLocation: 'Srinivaspura North',
      endLocation: 'Kenchenahalli Cross',
      distanceKm: roads[7].lengthKm,
      readingsCount: 165,
      avgIri: 3.9,
      detectedDefectIds: [incidents[6].id],
      routeCoordinates: roads[7].coordinates,
      notes: 'Active daytime roughness telemetry run.',
    },
    {
      id: 'srv-rnsit-2026-05',
      title: 'Srinivaspura 2nd Main Baseline Mapping',
      area: 'Srinivaspura',
      roadSegmentId: roads[12].id,
      roadSegmentName: roads[12].name,
      deviceId: 'dev-rp-edge-03',
      deviceName: 'Channasandra Survey Scooter Gamma',
      operatorName: 'Karthik Rao',
      surveyDate: '2026-12-14',
      status: 'planned',
      startLocation: 'Srinivaspura 2nd Main North',
      endLocation: 'Dr. Vishnuvardhan Rd Junction',
      distanceKm: roads[12].lengthKm,
      readingsCount: 0,
      avgIri: 0,
      detectedDefectIds: [],
      routeCoordinates: roads[12].coordinates,
      notes: 'Planned baseline survey for currently unmonitored residential corridor.',
    },
  ];
}

function createSeedMaintenance(incidents: RoadIncident[]): MaintenanceRecord[] {
  return [
    {
      id: 'mnt-2026-01',
      incidentId: incidents[0].id,
      incidentTitle: incidents[0].title,
      roadSegmentId: incidents[0].corridorId,
      roadSegmentName: incidents[0].corridorName,
      priority: 'urgent',
      status: 'in-progress',
      assignedPersonnel: 'Meera Krishnan · Rapid Patch Crew A',
      scheduledDate: '2026-12-11',
      estimatedCostInr: 185000,
      beforeImageUrl: PHOTO_POTHOLE,
      notes: 'Night milling and hot-mix patching scheduled outside RNSIT Main Gate.',
    },
    {
      id: 'mnt-2026-02',
      incidentId: incidents[1].id,
      incidentTitle: incidents[1].title,
      roadSegmentId: incidents[1].corridorId,
      roadSegmentName: incidents[1].corridorName,
      priority: 'urgent',
      status: 'scheduled',
      assignedPersonnel: 'Suresh Gowda · Civil Drainage Squad',
      scheduledDate: '2026-12-13',
      estimatedCostInr: 142000,
      beforeImageUrl: PHOTO_DEPRESSION,
      notes: 'Stormwater chamber collar reinforcement & sub-base compaction on 23rd Cross.',
    },
    {
      id: 'mnt-2026-03',
      incidentId: incidents[3].id,
      incidentTitle: incidents[3].title,
      roadSegmentId: incidents[3].corridorId,
      roadSegmentName: incidents[3].corridorName,
      priority: 'high',
      status: 'requested',
      assignedPersonnel: 'Meera Krishnan · Resurfacing Unit B',
      scheduledDate: '2026-12-18',
      estimatedCostInr: 295000,
      beforeImageUrl: PHOTO_CRACK,
      notes: '50mm bituminous concrete overlay for Dr. Vishnuvardhan Rd eastbound lane.',
    },
    {
      id: 'mnt-2026-04',
      incidentId: incidents[7].id,
      incidentTitle: incidents[7].title,
      roadSegmentId: incidents[7].corridorId,
      roadSegmentName: incidents[7].corridorName,
      priority: 'medium',
      status: 'verified',
      assignedPersonnel: 'Ramesh Babu · Preventive Sealing Team',
      scheduledDate: '2026-12-03',
      completedDate: '2026-12-05',
      estimatedCostInr: 64000,
      actualCostInr: 61500,
      beforeImageUrl: PHOTO_CRACK,
      afterImageUrl: PHOTO_REPAIRED,
      notes: 'Rubberized bitumen sealing completed and verified with follow-up IMU scan (IRI 2.1).',
      verifiedBy: 'Ananya Deshmukh',
    },
  ];
}

function createSeedUploads(): DataUpload[] {
  return [
    {
      id: 'upl-seed-01',
      filename: 'rnsit_vishnuvardhan_survey_20261210.csv',
      format: 'csv',
      uploadedAt: new Date(Date.now() - 3 * 3600000).toISOString(),
      uploadedBy: 'Karthik Rao',
      totalRecords: 480,
      validRecords: 476,
      warningRecords: 4,
      duplicateRecords: 0,
      importedIncidentsCount: 4,
      importedReadingsCount: 480,
      status: 'completed',
      notes: 'Simulated morning Dr. Vishnuvardhan Road & RNSIT frontage edge pass.',
    },
    {
      id: 'upl-seed-02',
      filename: 'channasandra_uttarahalli_telemetry_20261209.json',
      format: 'json',
      uploadedAt: new Date(Date.now() - 26 * 3600000).toISOString(),
      uploadedBy: 'Ananya Deshmukh',
      totalRecords: 540,
      validRecords: 534,
      warningRecords: 2,
      duplicateRecords: 4,
      importedIncidentsCount: 5,
      importedReadingsCount: 540,
      status: 'completed',
      notes: 'Simulated evening sweep across Uttarahalli Main Rd & RNS Farms 23rd Cross.',
    },
  ];
}

function createSeedActivity(): ActivityLogEntry[] {
  const now = Date.now();
  return [
    {
      id: 'log-01',
      timestamp: new Date(now - 12 * 60000).toISOString(),
      actor: 'Ananya Deshmukh',
      role: 'administrator',
      category: 'system',
      title: 'Active monitoring zone initialized',
      detail: 'Default zone set to RNSIT Campus & Surroundings (12.90179 N, 77.51838 E · 2 km radius).',
    },
    {
      id: 'log-02',
      timestamp: new Date(now - 22 * 60000).toISOString(),
      actor: 'Karthik Rao',
      role: 'field-operator',
      category: 'device',
      title: 'Telemetry packet acknowledged',
      detail: 'RP-EDGE-RNSIT-01 synced 480 readings along Dr. Vishnuvardhan Road.',
    },
    {
      id: 'log-03',
      timestamp: new Date(now - 55 * 60000).toISOString(),
      actor: 'Meera Krishnan',
      role: 'maintenance-engineer',
      category: 'maintenance',
      title: 'Work order mnt-2026-01 started',
      detail: 'Rapid Patch Crew A dispatched to RNSIT Main Gate bus bay pothole cluster.',
    },
    {
      id: 'log-04',
      timestamp: new Date(now - 3 * 3600000).toISOString(),
      actor: 'Karthik Rao',
      role: 'field-operator',
      category: 'import',
      title: 'Dataset imported via Data Centre',
      detail: 'rnsit_vishnuvardhan_survey_20261210.csv validated (476 valid, 0 errors).',
    },
  ];
}

export const DEFAULT_RNSIT_ZONE: MonitoringZone = {
  id: 'zone-rnsit-default',
  name: 'RNSIT Campus & Surroundings',
  description:
    'RNS Institute of Technology (RNSIT), Dr. Vishnuvardhan Road, Channasandra, Rajarajeshwari Nagar, Bengaluru 560098',
  center: [77.51838, 12.90179],
  radiusKm: 2,
  isDefault: true,
  createdAt: '2026-12-01T00:00:00.000Z',
};

const DEFAULT_SAVED_LOCATIONS: SavedLocation[] = [
  {
    id: 'saved-rnsit-campus',
    name: 'RNS Institute of Technology (RNSIT)',
    displayName: 'Dr. Vishnuvardhan Road, Channasandra, RR Nagar, Bengaluru 560098',
    coordinates: [77.51838, 12.90179],
    savedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'saved-uttarahalli',
    name: 'Uttarahalli Main Road Junction',
    displayName: 'Uttarahalli Main Road, Bengaluru 560061',
    coordinates: [77.5298, 12.9054],
    savedAt: '2026-12-04T00:00:00.000Z',
  },
];

export function createInitialPlatformState(): PlatformDataState {
  const roads = enrichRoads();
  const incidents = enrichIncidents();
  return {
    version: 2,
    roads,
    incidents,
    devices: createSeedDevices(roads),
    sensorReadings: createSeedReadings(roads),
    surveys: createSeedSurveys(roads, incidents),
    maintenanceRecords: createSeedMaintenance(incidents),
    uploads: createSeedUploads(),
    activityLog: createSeedActivity(),
    monitoringZones: [DEFAULT_RNSIT_ZONE],
    activeZoneId: DEFAULT_RNSIT_ZONE.id,
    savedLocations: DEFAULT_SAVED_LOCATIONS,
    recentSearches: [],
  };
}
