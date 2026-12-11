import type {
  BuildingFootprint,
  IncidentSeverity,
  IntroFrameState,
  LngLat,
  MonitoringZone,
  NetworkHealthSummary,
  RoadCondition,
  RoadIncident,
  RoadSegment,
} from '../types/roadpulse';

// RNS Institute of Technology (RNSIT), Dr. Vishnuvardhan Road, Channasandra, RR Nagar, Bengaluru
export const RNSIT_ORIGIN: LngLat = [77.51838, 12.90179];
// Backwards-compatible alias pointing to the corrected RNSIT monitoring origin
export const RR_NAGAR_ORIGIN: LngLat = RNSIT_ORIGIN;

const EARTH_RADIUS_M = 6378137;
const DEG_TO_RAD = Math.PI / 180;

/**
 * Converts [lng, lat] to local tangent-plane meters [xEast, yNorth]
 * relative to a given origin (defaults to RNSIT campus center).
 */
export function lngLatToLocalMeters(
  coord: LngLat,
  origin: LngLat = RNSIT_ORIGIN
): [number, number] {
  const [lng, lat] = coord;
  const [oLng, oLat] = origin;
  const latRad = oLat * DEG_TO_RAD;
  const xEast = (lng - oLng) * DEG_TO_RAD * EARTH_RADIUS_M * Math.cos(latRad);
  const yNorth = (lat - oLat) * DEG_TO_RAD * EARTH_RADIUS_M;
  return [xEast, yNorth];
}

/**
 * Computes great-circle haversine distance in kilometers between two [lng, lat] points.
 */
export function haversineKm(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * DEG_TO_RAD;
  const dLng = (b[0] - a[0]) * DEG_TO_RAD;
  const lat1 = a[1] * DEG_TO_RAD;
  const lat2 = b[1] * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return (2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))) / 1000;
}

/**
 * Computes total polyline length in kilometers.
 */
export function computePolylineLengthKm(coords: LngLat[]): number {
  if (coords.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKm(coords[i - 1], coords[i]);
  }
  return total;
}

/**
 * Samples a [lng, lat] point along a polyline at normalized progress t in [0, 1].
 */
export function samplePolylineAt(coords: LngLat[], t: number): LngLat {
  if (coords.length === 0) return RNSIT_ORIGIN;
  if (coords.length === 1) return coords[0];
  const clampedT = Math.max(0, Math.min(1, t));

  const segLengths: number[] = [];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const dx = coords[i][0] - coords[i - 1][0];
    const dy = coords[i][1] - coords[i - 1][1];
    const len = Math.hypot(dx, dy);
    segLengths.push(len);
    total += len;
  }

  if (total === 0) return coords[0];
  let target = clampedT * total;

  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (target <= segLen || i === segLengths.length - 1) {
      const localT = segLen > 0 ? target / segLen : 0;
      return [
        coords[i][0] + (coords[i + 1][0] - coords[i][0]) * localT,
        coords[i][1] + (coords[i + 1][1] - coords[i][1]) * localT,
      ];
    }
    target -= segLen;
  }

  return coords[coords.length - 1];
}

/**
 * Parses direct latitude, longitude coordinate queries like:
 * - "12.90179, 77.51838"
 * - "12.90179 77.51838"
 * - "12.90179 N, 77.51838 E"
 * - "35.6762° N, 139.6503° E"
 * Returns [lng, lat] in GeoJSON/MapLibre order, or null if not a coordinate string.
 */
export function parseCoordinateQuery(rawQuery: string): LngLat | null {
  const q = rawQuery.trim();
  if (!q) return null;

  const cardinalMatch = q.match(
    /^(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?[\s,;]+(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?$/i
  );
  if (!cardinalMatch) return null;

  let lat = Number(cardinalMatch[1]);
  const ns = cardinalMatch[2]?.toUpperCase();
  let lng = Number(cardinalMatch[3]);
  const ew = cardinalMatch[4]?.toUpperCase();

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (ns === 'S') lat = -Math.abs(lat);
  if (ns === 'N') lat = Math.abs(lat);
  if (ew === 'W') lng = -Math.abs(lng);
  if (ew === 'E') lng = Math.abs(lng);

  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
}

/**
 * Ray-casting point-in-polygon check for custom monitoring area boundaries.
 */
export function isPointInPolygon(point: LngLat, polygon: LngLat[]): boolean {
  if (polygon.length < 3) return false;
  const [px, py] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersects =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Checks whether a [lng, lat] coordinate falls inside a MonitoringZone
 * (either custom polygon boundary if >= 3 vertices, or circular radius).
 */
export function isPointInsideMonitoringZone(
  coord: LngLat,
  zone: MonitoringZone
): boolean {
  if (zone.customBoundary && zone.customBoundary.length >= 3) {
    return isPointInPolygon(coord, zone.customBoundary);
  }
  return haversineKm(coord, zone.center) <= zone.radiusKm;
}

/**
 * Generates a closed circular polygon [lng, lat][] for rendering a monitoring zone radius.
 */
export function createCirclePolygon(
  center: LngLat,
  radiusKm: number,
  steps = 64
): LngLat[] {
  const [cLng, cLat] = center;
  const latDegPerKm = 1 / 111.32;
  const lngDegPerKm = 1 / (111.32 * Math.max(0.15, Math.cos(cLat * DEG_TO_RAD)));
  const ring: LngLat[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const lng = cLng + Math.cos(angle) * radiusKm * lngDegPerKm;
    const lat = cLat + Math.sin(angle) * radiusKm * latDegPerKm;
    ring.push([Number(lng.toFixed(6)), Number(lat.toFixed(6))]);
  }
  return ring;
}

/**
 * Projects a raw GPS coordinate onto the nearest point on a road segment polyline
 * if within maxSnapKm (default 0.35 km). Preserves raw coordinates by returning both.
 * If no road segment is within maxSnapKm, returns road: null and original rawCoord untouched.
 */
export function snapPointToRoadSegments(
  rawCoord: LngLat,
  roads: RoadSegment[],
  maxSnapKm = 0.35
): {
  matchedCoord: LngLat;
  road: RoadSegment | null;
  distanceKm: number;
} {
  let bestRoad: RoadSegment | null = null;
  let bestPoint: LngLat = rawCoord;
  let bestDistKm = Infinity;

  const cosLat = Math.max(0.15, Math.cos(rawCoord[1] * DEG_TO_RAD));

  for (const road of roads) {
    const coords = road.coordinates;
    if (coords.length < 2) continue;

    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i];
      const b = coords[i + 1];

      // Local scaled degree space for accurate perpendicular projection
      const ax = a[0] * cosLat;
      const ay = a[1];
      const bx = b[0] * cosLat;
      const by = b[1];
      const px = rawCoord[0] * cosLat;
      const py = rawCoord[1];

      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      const t =
        lenSq > 1e-14
          ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
          : 0;

      const proj: LngLat = [
        Number((a[0] + (b[0] - a[0]) * t).toFixed(6)),
        Number((a[1] + (b[1] - a[1]) * t).toFixed(6)),
      ];

      const dKm = haversineKm(rawCoord, proj);
      if (dKm < bestDistKm) {
        bestDistKm = dKm;
        bestPoint = proj;
        bestRoad = road;
      }
    }
  }

  if (bestRoad && bestDistKm <= maxSnapKm) {
    return {
      matchedCoord: bestPoint,
      road: bestRoad,
      distanceKm: bestDistKm,
    };
  }

  return {
    matchedCoord: rawCoord,
    road: null,
    distanceKm: bestDistKm,
  };
}

/**
 * Computes [minLng, minLat, maxLng, maxLat] bounding box for an array of coordinates.
 */
export function computeBoundsForCoords(
  coords: LngLat[]
): [number, number, number, number] | null {
  if (coords.length === 0) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of coords) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  if (!Number.isFinite(minLng)) return null;
  return [minLng, minLat, maxLng, maxLat];
}

/**
 * Computes approximate footprint area in square meters using the shoelace formula.
 */
export function computeRingAreaSqm(
  ring: LngLat[],
  origin: LngLat = RNSIT_ORIGIN
): number {
  if (ring.length < 3) return 0;
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = lngLatToLocalMeters(ring[i], origin);
    const [x2, y2] = lngLatToLocalMeters(ring[(i + 1) % ring.length], origin);
    area2 += x1 * y2 - x2 * y1;
  }
  return Math.abs(area2) * 0.5;
}

/**
 * Resolves realistic building height in meters from OpenStreetMap attributes.
 * Uses actual OSM height / levels first, and caps estimated fallback to realistic urban heights.
 */
export function resolveBuildingHeight(
  osmHeight: number | undefined,
  osmLevels: number | undefined,
  footprintAreaSqm: number,
  seedHash: number
): number {
  if (typeof osmHeight === 'number' && Number.isFinite(osmHeight) && osmHeight >= 3) {
    return Math.min(85, Math.max(4, osmHeight));
  }
  if (typeof osmLevels === 'number' && Number.isFinite(osmLevels) && osmLevels >= 1) {
    return Math.min(80, Math.max(4.5, osmLevels * 3.3 + 1.2));
  }
  const jitter = ((Math.abs(seedHash) % 100) / 100) * 3.2;
  if (footprintAreaSqm > 1200) {
    return Number((14.5 + jitter * 1.4).toFixed(1));
  }
  if (footprintAreaSqm > 480) {
    return Number((10.5 + jitter * 1.1).toFixed(1));
  }
  return Number((6.8 + jitter * 0.95).toFixed(1));
}

/**
 * Computes a spatial deduplication key from a building ring centroid (~8m grid).
 */
export function computeBuildingSpatialKey(ring: LngLat[]): string {
  if (ring.length === 0) return 'empty';
  let sumLng = 0;
  let sumLat = 0;
  for (const pt of ring) {
    sumLng += pt[0];
    sumLat += pt[1];
  }
  const cx = Math.round((sumLng / ring.length) * 12500);
  const cy = Math.round((sumLat / ring.length) * 12500);
  return `${cx}:${cy}`;
}

/**
 * Deduplicates building footprints preferring real live OSM tiles over seed footprints.
 */
export function deduplicateBuildings(
  buildings: BuildingFootprint[]
): BuildingFootprint[] {
  const byKey = new Map<string, BuildingFootprint>();
  for (const b of buildings) {
    if (b.ring.length < 3) continue;
    const key = computeBuildingSpatialKey(b.ring);
    const existing = byKey.get(key);
    if (!existing || (existing.source === 'osm-seed' && b.source === 'osm-live')) {
      byKey.set(key, b);
    }
  }
  return Array.from(byKey.values());
}

/**
 * Aggregates live road corridor conditions and incidents into network health KPIs.
 */
export function computeNetworkHealthSummary(
  roads: RoadSegment[],
  incidents: RoadIncident[]
): NetworkHealthSummary {
  const monitored = roads.filter((r) => r.condition !== 'unmonitored');
  const monitoredKm = monitored.reduce((acc, r) => acc + r.lengthKm, 0);
  const healthyKm = monitored
    .filter((r) => r.condition === 'healthy')
    .reduce((acc, r) => acc + r.lengthKm, 0);

  const conditionScore: Record<RoadCondition, number> = {
    healthy: 92,
    moderate: 72,
    severe: 46,
    critical: 24,
    unmonitored: 0,
  };

  let weightedScore = 0;
  let weightedIri = 0;
  for (const road of monitored) {
    weightedScore += conditionScore[road.condition] * road.lengthKm;
    weightedIri += road.iriScore * road.lengthKm;
  }

  const healthIndex =
    monitoredKm > 0 ? Number((weightedScore / monitoredKm).toFixed(1)) : 0;
  const avgIri =
    monitoredKm > 0 ? Number((weightedIri / monitoredKm).toFixed(2)) : 0;

  let criticalCount = 0;
  let severeCount = 0;
  let moderateCount = 0;
  for (const inc of incidents) {
    if (inc.severity === 'critical') criticalCount++;
    else if (inc.severity === 'severe') severeCount++;
    else moderateCount++;
  }

  return {
    healthIndex,
    monitoredKm: Number(monitoredKm.toFixed(1)),
    healthySharePct:
      monitoredKm > 0 ? Math.round((healthyKm / monitoredKm) * 100) : 0,
    criticalCount,
    severeCount,
    moderateCount,
    activeCorridors: monitored.length,
    avgIri,
  };
}

/**
 * Filters and ranks road incidents by severity (critical -> severe -> moderate) and search text.
 */
export function filterIncidents(
  incidents: RoadIncident[],
  severity: 'all' | IncidentSeverity,
  query = ''
): RoadIncident[] {
  const normalized = query.trim().toLowerCase();
  const rank: Record<IncidentSeverity, number> = {
    critical: 0,
    severe: 1,
    moderate: 2,
  };

  return incidents
    .filter((inc) => {
      if (severity !== 'all' && inc.severity !== severity) return false;
      if (!normalized) return true;
      const haystack = `${inc.title} ${inc.corridorName} ${inc.locality} ${inc.defectType}`.toLowerCase();
      return haystack.includes(normalized);
    })
    .sort((a, b) => rank[a.severity] - rank[b.severity] || b.iriScore - a.iriScore);
}

/**
 * Pure deterministic timeline evaluator for the cinematic Bengaluru -> RNSIT introduction.
 */
export function computeIntroState(
  elapsedSec: number,
  skipImmediate: boolean
): IntroFrameState {
  if (skipImmediate || elapsedSec >= 5.2) {
    return {
      phase: 'complete',
      buildingReveal: 1,
      roadFlowReveal: 1,
      markersReveal: 1,
      uiOpacity: 1,
      taglineVisible: false,
    };
  }

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const smoothstep = (edge0: number, edge1: number, x: number) => {
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
  };

  const buildingReveal = smoothstep(1.3, 3.6, elapsedSec);
  const roadFlowReveal = smoothstep(2.4, 4.2, elapsedSec);
  const markersReveal = smoothstep(3.1, 4.6, elapsedSec);
  const uiOpacity = smoothstep(3.8, 5.1, elapsedSec);
  const taglineVisible = elapsedSec < 3.9;

  const phase: IntroFrameState['phase'] =
    elapsedSec < 1.2 ? 'bengaluru' : elapsedSec < 3.4 ? 'descent' : 'reveal';

  return {
    phase,
    buildingReveal,
    roadFlowReveal,
    markersReveal,
    uiOpacity,
    taglineVisible,
  };
}

export const CONDITION_COLORS: Record<RoadCondition, string> = {
  healthy: '#10b981',
  moderate: '#f59e0b',
  severe: '#f97316',
  critical: '#ef4444',
  unmonitored: '#64748b',
};

export const CONDITION_LABELS: Record<RoadCondition, string> = {
  healthy: 'Healthy',
  moderate: 'Moderate Wear',
  severe: 'Severe Damage',
  critical: 'Critical Hazard',
  unmonitored: 'Unmonitored',
};
