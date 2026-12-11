import type * as maplibregl from 'maplibre-gl';
import type { LngLat } from '../types/roadpulse';
import { haversineKm } from '../utils/geoMath';

export interface ExploredRoadGeometry {
  id: string;
  name: string;
  roadClass: 'arterial' | 'collector' | 'local';
  coordinates: LngLat[];
}

const roadTileCache = new Map<string, ExploredRoadGeometry[]>();

function normalizeRoadClass(rawClass: unknown): 'arterial' | 'collector' | 'local' {
  const c = String(rawClass ?? '').toLowerCase();
  if (c === 'motorway' || c === 'trunk' || c === 'primary') return 'arterial';
  if (c === 'secondary' || c === 'tertiary') return 'collector';
  return 'local';
}

/**
 * Extracts real OpenStreetMap road LineStrings around the current map viewport
 * from MapLibre's live `openmaptiles` vector source (`transportation` layer).
 * Always returns unmonitored raw road geometry — never fabricates road conditions.
 */
export function extractOsmRoadsFromMap(
  map: maplibregl.Map,
  center: LngLat,
  radiusKm = 2.0,
  maxRoads = 140
): ExploredRoadGeometry[] {
  if (!map.isStyleLoaded() || !map.getSource('openmaptiles')) {
    return [];
  }

  const cacheKey = `${Math.round(center[0] * 200)}:${Math.round(center[1] * 200)}`;
  let rawFeatures: maplibregl.GeoJSONFeature[] = [];
  try {
    rawFeatures = map.querySourceFeatures('openmaptiles', {
      sourceLayer: 'transportation',
    });
  } catch {
    return roadTileCache.get(cacheKey) ?? [];
  }

  const out: ExploredRoadGeometry[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < rawFeatures.length && out.length < maxRoads; i++) {
    const feat = rawFeatures[i];
    const geom = feat.geometry;
    if (!geom) continue;

    const props = (feat.properties ?? {}) as Record<string, unknown>;
    const cls = String(props.class ?? '');
    if (
      !['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'].includes(
        cls
      )
    ) {
      continue;
    }

    const lines: number[][][] =
      geom.type === 'LineString'
        ? [geom.coordinates as number[][]]
        : geom.type === 'MultiLineString'
          ? (geom.coordinates as number[][][])
          : [];

    for (let l = 0; l < lines.length && out.length < maxRoads; l++) {
      const rawLine = lines[l];
      if (!rawLine || rawLine.length < 2) continue;

      const coords: LngLat[] = [];
      for (const pt of rawLine) {
        if (pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
          coords.push([pt[0], pt[1]]);
        }
      }
      if (coords.length < 2) continue;

      const mid = coords[Math.floor(coords.length / 2)];
      if (haversineKm(mid, center) > radiusKm) continue;

      const dedupeKey = `${coords[0][0].toFixed(4)},${coords[0][1].toFixed(4)}:${coords[coords.length - 1][0].toFixed(4)},${coords[coords.length - 1][1].toFixed(4)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      out.push({
        id: `osm-road-${cacheKey}-${i}-${l}`,
        name: String(props.name ?? props.ref ?? `${cls} road`),
        roadClass: normalizeRoadClass(cls),
        coordinates: coords,
      });
    }
  }

  if (out.length > 0) {
    if (roadTileCache.size > 40) {
      const oldest = roadTileCache.keys().next().value;
      if (oldest) roadTileCache.delete(oldest);
    }
    roadTileCache.set(cacheKey, out);
    return out;
  }

  return roadTileCache.get(cacheKey) ?? [];
}
