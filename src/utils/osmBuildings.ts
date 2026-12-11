import type * as maplibregl from 'maplibre-gl';
import type { BuildingFootprint, LngLat } from '../types/roadpulse';
import {
  RNSIT_ORIGIN,
  computeRingAreaSqm,
  deduplicateBuildings,
  haversineKm,
  resolveBuildingHeight,
} from './geoMath';

function parseNumericProp(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

/**
 * Extracts real OpenStreetMap building footprint polygons dynamically around the
 * current map center from MapLibre's live `openmaptiles` vector source.
 *
 * Works anywhere on Earth — NO hardcoded city bounds!
 * Only merges authentic RNSIT seed OSM buildings when the viewport is within 3 km of RNSIT.
 */
export function extractOsmBuildingsFromMap(
  map: maplibregl.Map,
  rnsitSeedBuildings: BuildingFootprint[],
  maxBuildings = 1150,
  radiusKm = 2.2
): BuildingFootprint[] {
  const centerObj = map.getCenter();
  const center: LngLat = [centerObj.lng, centerObj.lat];
  const nearRnsit = haversineKm(center, RNSIT_ORIGIN) <= 3.0;

  if (!map.isStyleLoaded() || !map.getSource('openmaptiles')) {
    return nearRnsit ? rnsitSeedBuildings : [];
  }

  let rawFeatures: maplibregl.GeoJSONFeature[] = [];
  try {
    rawFeatures = map.querySourceFeatures('openmaptiles', {
      sourceLayer: 'building',
    });
  } catch {
    return nearRnsit ? rnsitSeedBuildings : [];
  }

  const liveBuildings: BuildingFootprint[] = [];

  for (let i = 0; i < rawFeatures.length && liveBuildings.length < maxBuildings; i++) {
    const feat = rawFeatures[i];
    const geom = feat.geometry;
    if (!geom) continue;

    const polygons: number[][][][] =
      geom.type === 'Polygon'
        ? [geom.coordinates as number[][][]]
        : geom.type === 'MultiPolygon'
          ? (geom.coordinates as number[][][][])
          : [];

    for (let p = 0; p < polygons.length; p++) {
      const outerRing = polygons[p]?.[0];
      if (!outerRing || outerRing.length < 4) continue;

      // Strip closing vertex if duplicated
      const ring: LngLat[] = [];
      let sumLng = 0;
      let sumLat = 0;
      const limit =
        outerRing[0][0] === outerRing[outerRing.length - 1][0] &&
        outerRing[0][1] === outerRing[outerRing.length - 1][1]
          ? outerRing.length - 1
          : outerRing.length;

      for (let k = 0; k < limit; k++) {
        const pt = outerRing[k];
        if (!pt || pt.length < 2) continue;
        ring.push([pt[0], pt[1]]);
        sumLng += pt[0];
        sumLat += pt[1];
      }

      if (ring.length < 3) continue;

      const cLng = sumLng / ring.length;
      const cLat = sumLat / ring.length;

      // Dynamic radius filter centered around the user's current map viewport!
      if (haversineKm([cLng, cLat], center) > radiusKm) {
        continue;
      }

      const areaSqm = computeRingAreaSqm(ring, center);
      if (areaSqm < 24 || areaSqm > 55000) continue;

      const props = (feat.properties ?? {}) as Record<string, unknown>;
      const osmHeight =
        parseNumericProp(props.render_height) ?? parseNumericProp(props.height);
      const osmLevels =
        parseNumericProp(props['building:levels']) ??
        parseNumericProp(props.levels);
      const id = `osm-${feat.id ?? i}-${p}-${Math.round(cLng * 1e5)}-${Math.round(cLat * 1e5)}`;
      const height = resolveBuildingHeight(
        osmHeight,
        osmLevels,
        areaSqm,
        hashString(id)
      );

      liveBuildings.push({
        id,
        ring,
        height,
        source: 'osm-live',
      });
    }
  }

  // Only merge RNSIT seed OSM buildings when actually viewing RNSIT; never pollute other cities!
  if (!nearRnsit) {
    return deduplicateBuildings(liveBuildings).slice(0, maxBuildings);
  }

  const combined = deduplicateBuildings([...rnsitSeedBuildings, ...liveBuildings]);
  return combined.slice(0, maxBuildings);
}
