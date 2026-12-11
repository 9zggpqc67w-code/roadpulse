import type {
  BuildingFootprint,
  CameraPose,
  LandmarkPreset,
  LayerControls,
  LngLat,
  RoadIncident,
  RoadSegment,
} from '../types/roadpulse';
import {
  computePolylineLengthKm,
  samplePolylineAt,
} from '../utils/geoMath';
import {
  RNSIT_OSM_ROADS,
  RNSIT_OSM_SEED_BUILDINGS,
} from './rnsitOsmGeometry';

export const RNSIT_LOCATION_LABEL =
  'RNS Institute of Technology (RNSIT), Dr. Vishnuvardhan Road, Channasandra, Rajarajeshwari Nagar, Bengaluru, Karnataka 560098';

export const BENGALURU_OVERVIEW_CAMERA: CameraPose = {
  lng: 77.5285,
  lat: 12.9185,
  zoom: 12.5,
  pitch: 44,
  bearing: -24,
};

export const RNSIT_DEFAULT_CAMERA: CameraPose = {
  lng: 77.51838,
  lat: 12.90179,
  zoom: 16.5,
  pitch: 60,
  bearing: -30,
};

// Backwards-compatible alias pointing to the corrected RNSIT default camera
export const RR_NAGAR_DEFAULT_CAMERA: CameraPose = RNSIT_DEFAULT_CAMERA;

export const DEFAULT_LAYER_CONTROLS: LayerControls = {
  buildingOutlineIntensity: 1.05,
  roadIlluminationIntensity: 1.0,
  fogIntensity: 0.68,
  satelliteVisible: true,
  satelliteOpacity: 0.64,
  roadsVisible: true,
  incidentsVisible: true,
};

export const RNSIT_LANDMARKS: LandmarkPreset[] = [
  {
    id: 'rnsit-campus',
    name: 'RNSIT Campus',
    subtitle: 'Dr. Vishnuvardhan Rd · Channasandra (Default)',
    center: [77.51838, 12.90179],
    zoom: 16.5,
    pitch: 60,
    bearing: -30,
  },
  {
    id: 'dr-vishnuvardhan-corridor',
    name: 'Dr. Vishnuvardhan Road',
    subtitle: 'RNSIT Main Gate & Channasandra arterial',
    center: [77.5204, 12.9031],
    zoom: 16.4,
    pitch: 62,
    bearing: -18,
  },
  {
    id: 'uttarahalli-approach',
    name: 'Uttarahalli Main Rd Approach',
    subtitle: 'Eastern high-volume commuter corridor',
    center: [77.5282, 12.9052],
    zoom: 16.0,
    pitch: 58,
    bearing: -42,
  },
  {
    id: 'channasandra-residential',
    name: 'Channasandra Main & 3rd Main',
    subtitle: 'North Channasandra residential grid',
    center: [77.5202, 12.9078],
    zoom: 16.2,
    pitch: 58,
    bearing: 18,
  },
  {
    id: 'rns-farms-road',
    name: 'RNS Farms / 23rd Cross',
    subtitle: 'Southern campus frontage & link road',
    center: [77.5191, 12.8992],
    zoom: 16.4,
    pitch: 62,
    bearing: -12,
  },
  {
    id: 'srinivaspura-arterial',
    name: 'Srinivaspura Main Corridor',
    subtitle: 'Western residential & school connector',
    center: [77.5128, 12.9022],
    zoom: 16.0,
    pitch: 60,
    bearing: 28,
  },
];

export const RR_NAGAR_LANDMARKS: LandmarkPreset[] = RNSIT_LANDMARKS;

function buildRoad(
  spec: Omit<RoadSegment, 'lengthKm' | 'coordinates' | 'isSimulated'> & {
    coordsKey: string;
  }
): RoadSegment {
  const coordinates = RNSIT_OSM_ROADS[spec.coordsKey] ?? [[77.51838, 12.90179]];
  const computedKm = Number(
    Math.max(0.18, computePolylineLengthKm(coordinates)).toFixed(2)
  );
  return {
    id: spec.id,
    name: spec.name,
    zone: spec.zone,
    condition: spec.condition,
    roadClass: spec.roadClass,
    iriScore: spec.iriScore,
    lengthKm: computedKm,
    lanes: spec.lanes,
    lastScanLabel: spec.lastScanLabel,
    coordinates,
    isSimulated: true,
  };
}

/**
 * Authentic OpenStreetMap road LineString corridors around RNS Institute of Technology (RNSIT),
 * Channasandra, Dr. Vishnuvardhan Road, Uttarahalli Main Road, Srinivaspura, and RNS Farms Road.
 * Geometry: © OpenStreetMap contributors. Road condition indices are simulated for demonstration.
 */
export const RR_NAGAR_ROADS: RoadSegment[] = [
  buildRoad({
    id: 'drv-west-rnsit',
    coordsKey: 'drv-west-rnsit',
    name: 'Dr. Vishnuvardhan Road (RNSIT Frontage)',
    zone: 'Channasandra / RNSIT',
    condition: 'critical',
    roadClass: 'arterial',
    iriScore: 6.8,
    lanes: 4,
    lastScanLabel: '14 min ago (Sim)',
  }),
  buildRoad({
    id: 'drv-east-uttarahalli',
    coordsKey: 'drv-east-uttarahalli',
    name: 'Dr. Vishnuvardhan Rd — Uttarahalli Main Rd',
    zone: 'Uttarahalli / Channasandra',
    condition: 'severe',
    roadClass: 'arterial',
    iriScore: 5.4,
    lanes: 4,
    lastScanLabel: '22 min ago (Sim)',
  }),
  buildRoad({
    id: 'rnsit-campus-loop',
    coordsKey: 'rnsit-campus-loop',
    name: 'RNSIT Campus Internal Ring Road',
    zone: 'RNSIT Campus',
    condition: 'healthy',
    roadClass: 'local',
    iriScore: 1.7,
    lanes: 2,
    lastScanLabel: '8 min ago (Sim)',
  }),
  buildRoad({
    id: 'rnsit-campus-east',
    coordsKey: 'rnsit-campus-east',
    name: 'RNSIT Main Gate & Academic Avenue',
    zone: 'RNSIT Campus',
    condition: 'healthy',
    roadClass: 'local',
    iriScore: 2.0,
    lanes: 2,
    lastScanLabel: '11 min ago (Sim)',
  }),
  buildRoad({
    id: 'rns-farms-23rd-cross',
    coordsKey: 'rns-farms-23rd-cross',
    name: 'RNS Farms Road (23rd Cross)',
    zone: 'Channasandra South',
    condition: 'critical',
    roadClass: 'collector',
    iriScore: 6.4,
    lanes: 2,
    lastScanLabel: '19 min ago (Sim)',
  }),
  buildRoad({
    id: 'rns-farms-south-link',
    coordsKey: 'rns-farms-south-link',
    name: 'RNS Farms — NICE Approach Link',
    zone: 'Channasandra South',
    condition: 'moderate',
    roadClass: 'collector',
    iriScore: 3.7,
    lanes: 2,
    lastScanLabel: '42 min ago (Sim)',
  }),
  buildRoad({
    id: 'jn-channasandra-north',
    coordsKey: 'jn-channasandra-north',
    name: 'Jawaharlal Nehru Rd (Channasandra Link)',
    zone: 'Channasandra / BEML',
    condition: 'severe',
    roadClass: 'collector',
    iriScore: 5.1,
    lanes: 2,
    lastScanLabel: '35 min ago (Sim)',
  }),
  buildRoad({
    id: 'srinivaspura-main',
    coordsKey: 'srinivaspura-main',
    name: 'Srinivaspura — Kenchenahalli Main Rd',
    zone: 'Srinivaspura',
    condition: 'moderate',
    roadClass: 'arterial',
    iriScore: 3.9,
    lanes: 2,
    lastScanLabel: '51 min ago (Sim)',
  }),
  buildRoad({
    id: 'uttarahalli-paduka',
    coordsKey: 'uttarahalli-paduka',
    name: 'Paduka Mandira Rd (Uttarahalli)',
    zone: 'Uttarahalli',
    condition: 'healthy',
    roadClass: 'collector',
    iriScore: 2.2,
    lanes: 2,
    lastScanLabel: '1 hr ago (Sim)',
  }),
  buildRoad({
    id: 'channasandra-3rd-main',
    coordsKey: 'channasandra-3rd-main',
    name: 'Channasandra 3rd Main Road',
    zone: 'Channasandra',
    condition: 'healthy',
    roadClass: 'local',
    iriScore: 2.1,
    lanes: 2,
    lastScanLabel: '1 hr ago (Sim)',
  }),
  buildRoad({
    id: 'channasandra-7th-main',
    coordsKey: 'channasandra-7th-main',
    name: 'Channasandra 7th Main Road',
    zone: 'Channasandra',
    condition: 'moderate',
    roadClass: 'local',
    iriScore: 3.4,
    lanes: 2,
    lastScanLabel: '2 hrs ago (Sim)',
  }),
  buildRoad({
    id: 'tms-road-channasandra',
    coordsKey: 'tms-road-channasandra',
    name: 'TMS Road (RNSIT North)',
    zone: 'Channasandra',
    condition: 'severe',
    roadClass: 'local',
    iriScore: 4.9,
    lanes: 2,
    lastScanLabel: '28 min ago (Sim)',
  }),
  buildRoad({
    id: 'channasandra-2nd-main',
    coordsKey: 'channasandra-2nd-main',
    name: 'Srinivaspura 2nd Main Road',
    zone: 'Srinivaspura',
    condition: 'unmonitored',
    roadClass: 'local',
    iriScore: 0,
    lanes: 2,
    lastScanLabel: 'Awaiting survey pass',
  }),
  buildRoad({
    id: 'srinivaspura-1st-cross',
    coordsKey: 'srinivaspura-1st-cross',
    name: 'Uttarahalli 1st Cross Residential',
    zone: 'Uttarahalli',
    condition: 'unmonitored',
    roadClass: 'local',
    iriScore: 0,
    lanes: 2,
    lastScanLabel: 'Awaiting survey pass',
  }),
];

function snapSeedCoord(
  roadId: string,
  t: number,
  rawOffsetLng = 0.000025,
  rawOffsetLat = -0.000018
): { matched: LngLat; raw: LngLat } {
  const road = RR_NAGAR_ROADS.find((r) => r.id === roadId);
  const matched = road ? samplePolylineAt(road.coordinates, t) : [77.51838, 12.90179];
  return {
    matched: [Number(matched[0].toFixed(6)), Number(matched[1].toFixed(6))],
    raw: [
      Number((matched[0] + rawOffsetLng).toFixed(6)),
      Number((matched[1] + rawOffsetLat).toFixed(6)),
    ],
  };
}

const pDrvWest1 = snapSeedCoord('drv-west-rnsit', 0.14, 0.00003, -0.00002);
const pDrvWest2 = snapSeedCoord('drv-west-rnsit', 0.48, -0.00002, 0.00003);
const pRnsFarms = snapSeedCoord('rns-farms-23rd-cross', 0.38, 0.00002, 0.00002);
const pDrvEast1 = snapSeedCoord('drv-east-uttarahalli', 0.72, -0.00003, -0.00002);
const pJnNorth = snapSeedCoord('jn-channasandra-north', 0.35, 0.00002, -0.00002);
const pTms = snapSeedCoord('tms-road-channasandra', 0.52, -0.00002, 0.00002);
const pSrinivaspura = snapSeedCoord('srinivaspura-main', 0.25, 0.00003, 0.00001);
const pChannasandra7 = snapSeedCoord('channasandra-7th-main', 0.55, -0.00002, -0.00002);
const pFarmsSouth = snapSeedCoord('rns-farms-south-link', 0.65, 0.00002, -0.00003);

/**
 * Simulated road surface incidents anchored directly to real OpenStreetMap road alignments
 * around RNSIT, Channasandra, Dr. Vishnuvardhan Road, Uttarahalli, and Srinivaspura.
 * Raw GPS readings are preserved separately from road-snapped coordinates.
 */
export const RR_NAGAR_INCIDENTS: RoadIncident[] = [
  {
    id: 'inc-rnsit-01',
    title: 'RNSIT Main Gate Bus Bay Pothole Cluster',
    defectType: 'Structural Pothole Cluster',
    corridorId: 'drv-west-rnsit',
    corridorName: 'Dr. Vishnuvardhan Road (RNSIT Frontage)',
    locality: 'Channasandra / RNSIT Gate',
    severity: 'critical',
    coordinates: pDrvWest1.matched,
    rawCoordinates: pDrvWest1.raw,
    iriScore: 7.4,
    depthMm: 92,
    affectedAreaSqm: 15.8,
    confidencePct: 97.1,
    detectedAt: 'Simulated · 14 min ago',
    recommendedAction: 'Emergency cold-mix stabilization & full-depth bituminous patch within 24h',
    summary:
      'Simulated severe wheel-track breakdown directly outside RNSIT main entrance bus stop triggered by heavy college bus braking.',
    isSimulated: true,
  },
  {
    id: 'inc-rnsit-02',
    title: 'RNS Farms 23rd Cross Stormwater Subsidence',
    defectType: 'Utility Chamber Subsidence',
    corridorId: 'rns-farms-23rd-cross',
    corridorName: 'RNS Farms Road (23rd Cross)',
    locality: 'Channasandra South',
    severity: 'critical',
    coordinates: pRnsFarms.matched,
    rawCoordinates: pRnsFarms.raw,
    iriScore: 6.9,
    depthMm: 86,
    affectedAreaSqm: 11.2,
    confidencePct: 95.6,
    detectedAt: 'Simulated · 19 min ago',
    recommendedAction: 'Reset stormwater chamber collar, re-compact base, and resurface 18m span',
    summary:
      'Simulated sub-base settlement along stormwater cross-drain immediately south of RNSIT campus wall.',
    isSimulated: true,
  },
  {
    id: 'inc-rnsit-03',
    title: 'Channasandra Curve Deep Pavement Fracture',
    defectType: 'Structural Pothole Cluster',
    corridorId: 'drv-west-rnsit',
    corridorName: 'Dr. Vishnuvardhan Road (RNSIT Frontage)',
    locality: 'Channasandra West',
    severity: 'critical',
    coordinates: pDrvWest2.matched,
    rawCoordinates: pDrvWest2.raw,
    iriScore: 6.5,
    depthMm: 79,
    affectedAreaSqm: 13.4,
    confidencePct: 96.2,
    detectedAt: 'Simulated · 26 min ago',
    recommendedAction: 'Mill 65mm wearing course and install reinforced asphalt overlay across bend',
    summary:
      'Simulated compound pothole formation along the outer curved lane of Dr. Vishnuvardhan Road.',
    isSimulated: true,
  },
  {
    id: 'inc-rnsit-04',
    title: 'Uttarahalli Approach Alligator Cracking',
    defectType: 'Alligator Fatigue Cracking',
    corridorId: 'drv-east-uttarahalli',
    corridorName: 'Dr. Vishnuvardhan Rd — Uttarahalli Main Rd',
    locality: 'Uttarahalli Approach',
    severity: 'severe',
    coordinates: pDrvEast1.matched,
    rawCoordinates: pDrvEast1.raw,
    iriScore: 5.6,
    depthMm: 46,
    affectedAreaSqm: 26.5,
    confidencePct: 93.8,
    detectedAt: 'Simulated · 22 min ago',
    recommendedAction: 'Schedule 50mm bituminous concrete milling and resurfacing within 10 days',
    summary:
      'Simulated interconnected polygonal fatigue cracking spanning the westbound commuter lane toward RNSIT.',
    isSimulated: true,
  },
  {
    id: 'inc-rnsit-05',
    title: 'Jawaharlal Nehru Link Wheel Rutting',
    defectType: 'Wheel Path Rutting',
    corridorId: 'jn-channasandra-north',
    corridorName: 'Jawaharlal Nehru Rd (Channasandra Link)',
    locality: 'Channasandra North',
    severity: 'severe',
    coordinates: pJnNorth.matched,
    rawCoordinates: pJnNorth.raw,
    iriScore: 5.2,
    depthMm: 41,
    affectedAreaSqm: 18.6,
    confidencePct: 91.9,
    detectedAt: 'Simulated · 35 min ago',
    recommendedAction: 'Profile leveling and micro-surfacing prior to monsoon runoff',
    summary:
      'Simulated longitudinal wheel-path rutting detected by 50 Hz vertical IMU vibration pass.',
    isSimulated: true,
  },
  {
    id: 'inc-rnsit-06',
    title: 'TMS Road Trench Reinstatement Failure',
    defectType: 'Surface Delamination',
    corridorId: 'tms-road-channasandra',
    corridorName: 'TMS Road (RNSIT North)',
    locality: 'Channasandra',
    severity: 'severe',
    coordinates: pTms.matched,
    rawCoordinates: pTms.raw,
    iriScore: 4.9,
    depthMm: 38,
    affectedAreaSqm: 14.2,
    confidencePct: 90.7,
    detectedAt: 'Simulated · 28 min ago',
    recommendedAction: 'Re-seal utility cut trench and restore tack-coated wearing layer',
    summary:
      'Simulated raveling and binder stripping along a recent fiber-optic utility trench north of RNSIT.',
    isSimulated: true,
  },
  {
    id: 'inc-rnsit-07',
    title: 'Srinivaspura Main Edge Shoulder Wear',
    defectType: 'Edge Shoulder Fracture',
    corridorId: 'srinivaspura-main',
    corridorName: 'Srinivaspura — Kenchenahalli Main Rd',
    locality: 'Srinivaspura',
    severity: 'moderate',
    coordinates: pSrinivaspura.matched,
    rawCoordinates: pSrinivaspura.raw,
    iriScore: 3.9,
    depthMm: 27,
    affectedAreaSqm: 10.5,
    confidencePct: 89.2,
    detectedAt: 'Simulated · 51 min ago',
    recommendedAction: 'Install curb-edge concrete haunching and preventive crack sealing',
    summary:
      'Simulated edge pavement break-off adjacent to unpaved shoulder along Srinivaspura arterial.',
    isSimulated: true,
  },
  {
    id: 'inc-rnsit-08',
    title: 'Channasandra 7th Main Transverse Cracking',
    defectType: 'Alligator Fatigue Cracking',
    corridorId: 'channasandra-7th-main',
    corridorName: 'Channasandra 7th Main Road',
    locality: 'Channasandra',
    severity: 'moderate',
    coordinates: pChannasandra7.matched,
    rawCoordinates: pChannasandra7.raw,
    iriScore: 3.5,
    depthMm: 21,
    affectedAreaSqm: 8.8,
    confidencePct: 88.4,
    detectedAt: 'Simulated · 2 hrs ago',
    recommendedAction: 'Preventive rubberized bitumen crack sealing during quarterly maintenance',
    summary:
      'Simulated early-stage residential transverse thermal cracking in Channasandra grid.',
    isSimulated: true,
  },
  {
    id: 'inc-rnsit-09',
    title: 'RNS Farms South Link Surface Undulation',
    defectType: 'Wheel Path Rutting',
    corridorId: 'rns-farms-south-link',
    corridorName: 'RNS Farms — NICE Approach Link',
    locality: 'Channasandra South',
    severity: 'moderate',
    coordinates: pFarmsSouth.matched,
    rawCoordinates: pFarmsSouth.raw,
    iriScore: 3.7,
    depthMm: 24,
    affectedAreaSqm: 12.1,
    confidencePct: 87.9,
    detectedAt: 'Simulated · 42 min ago',
    recommendedAction: 'Monitor roughness trend on next scheduled survey cycle',
    summary:
      'Simulated localized corrugation approaching the NICE Road underpass corridor.',
    isSimulated: true,
  },
];

// Authentic OpenStreetMap building footprints around RNSIT campus & Channasandra
export const RR_NAGAR_SEED_BUILDINGS: BuildingFootprint[] =
  RNSIT_OSM_SEED_BUILDINGS;
