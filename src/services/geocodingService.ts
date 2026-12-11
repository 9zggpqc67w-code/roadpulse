import type { GeocodingResult, LngLat } from '../types/roadpulse';
import { RNSIT_ORIGIN, parseCoordinateQuery } from '../utils/geoMath';

/**
 * Modular geocoding adapter contract so providers can be swapped or extended cleanly
 * without changing UI components.
 */
export interface GeocodingProviderAdapter {
  readonly providerId: string;
  autocomplete(query: string, biasCenter?: LngLat, signal?: AbortSignal): Promise<GeocodingResult[]>;
  search(query: string, biasCenter?: LngLat, signal?: AbortSignal): Promise<GeocodingResult[]>;
}

const LOCAL_CURATED_PLACES: GeocodingResult[] = [
  {
    id: 'local-rnsit',
    name: 'RNS Institute of Technology (RNSIT)',
    displayName: 'RNS Institute of Technology, Dr. Vishnuvardhan Road, Channasandra, RR Nagar, Bengaluru 560098',
    category: 'College / Default Monitoring Area',
    coordinates: [77.51838, 12.90179],
    provider: 'local',
  },
  {
    id: 'local-dr-vishnuvardhan',
    name: 'Dr. Vishnuvardhan Road',
    displayName: 'Dr. Vishnuvardhan Road, Channasandra — Uttarahalli Corridor, Bengaluru 560098',
    category: 'Major Road',
    coordinates: [77.5204, 12.9029],
    provider: 'local',
  },
  {
    id: 'local-channasandra',
    name: 'Channasandra, RR Nagar',
    displayName: 'Channasandra, Rajarajeshwari Nagar, Bengaluru, Karnataka 560098',
    category: 'Neighbourhood',
    coordinates: [77.5194, 12.9056],
    provider: 'local',
  },
  {
    id: 'local-uttarahalli-main-rd',
    name: 'Uttarahalli Main Road',
    displayName: 'Uttarahalli Main Road, Uttarahalli Hobli, Bengaluru 560061',
    category: 'Major Road',
    coordinates: [77.5298, 12.9054],
    provider: 'local',
  },
  {
    id: 'local-srinivaspura',
    name: 'Srinivaspura',
    displayName: 'Srinivaspura, Rajarajeshwari Nagar, Bengaluru 560098',
    category: 'Neighbourhood',
    coordinates: [77.5122, 12.9014],
    provider: 'local',
  },
  {
    id: 'local-rns-farms',
    name: 'RNS Farms Road (23rd Cross)',
    displayName: 'RNS Farms Road / 23rd Cross, Channasandra, Bengaluru 560098',
    category: 'Road',
    coordinates: [77.5191, 12.8998],
    provider: 'local',
  },
  {
    id: 'local-mg-road',
    name: 'MG Road, Bengaluru',
    displayName: 'Mahatma Gandhi Road, Central Business District, Bengaluru, Karnataka 560001',
    category: 'Landmark / Commercial',
    coordinates: [77.6066, 12.9756],
    provider: 'local',
  },
  {
    id: 'local-indiranagar',
    name: 'Indiranagar 100 Feet Road',
    displayName: '100 Feet Road, Indiranagar, Bengaluru, Karnataka 560038',
    category: 'Neighbourhood',
    coordinates: [77.6408, 12.9784],
    provider: 'local',
  },
  {
    id: 'local-koramangala',
    name: 'Koramangala 4th Block',
    displayName: 'Koramangala 4th Block, Bengaluru, Karnataka 560034',
    category: 'Neighbourhood',
    coordinates: [77.6245, 12.9352],
    provider: 'local',
  },
  {
    id: 'local-electronic-city',
    name: 'Electronic City Phase 1',
    displayName: 'Electronic City Phase 1, Hosur Road, Bengaluru, Karnataka 560100',
    category: 'Technology Hub',
    coordinates: [77.6648, 12.8452],
    provider: 'local',
  },
  {
    id: 'local-mysuru',
    name: 'Mysuru Palace',
    displayName: 'Mysuru Palace, Sayyaji Rao Road, Mysuru, Karnataka 570001',
    category: 'City Landmark',
    coordinates: [76.6552, 12.3052],
    provider: 'local',
  },
];

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
    state?: string;
    postcode?: string;
    country?: string;
    osm_value?: string;
    osm_key?: string;
    extent?: [number, number, number, number];
  };
}

interface NominatimItem {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  type?: string;
  class?: string;
  boundingbox?: [string, string, string, string];
}

function matchLocalPlaces(query: string): GeocodingResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return LOCAL_CURATED_PLACES.slice(0, 6);
  return LOCAL_CURATED_PLACES.filter((item) =>
    `${item.name} ${item.displayName} ${item.category}`.toLowerCase().includes(q)
  );
}

function formatPhotonDisplayName(p: NonNullable<PhotonFeature['properties']>): {
  name: string;
  displayName: string;
  category: string;
} {
  const primary =
    p.name ||
    [p.housenumber, p.street].filter(Boolean).join(' ') ||
    p.city ||
    p.postcode ||
    'Location';
  const parts = [
    primary,
    p.street && p.street !== primary ? p.street : undefined,
    p.district,
    p.city,
    p.state,
    p.postcode,
    p.country,
  ].filter(Boolean);
  const uniqueParts = Array.from(new Set(parts));
  const rawCat = p.osm_value || p.osm_key || 'Place';
  const category = rawCat.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  return {
    name: primary,
    displayName: uniqueParts.join(', '),
    category,
  };
}

/**
 * Composite open-data geocoding service:
 * 1. Instant direct lat/lng coordinate parsing.
 * 2. Instant curated RNSIT / Bengaluru local matches.
 * 3. Live autocomplete via Photon (Komoot OpenStreetMap geocoder — designed for search-as-you-type).
 * 4. Explicit-submit fallback/enrichment via Nominatim (strictly rate-limited & cached per OSM policy).
 */
export class CompositeFreeGeocodingService implements GeocodingProviderAdapter {
  readonly providerId = 'open-osm-composite';
  private cache = new Map<string, { ts: number; results: GeocodingResult[] }>();
  private lastNominatimCall = 0;
  private readonly cacheTtlMs = 5 * 60 * 1000;

  private getCached(key: string): GeocodingResult[] | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.ts > this.cacheTtlMs) {
      this.cache.delete(key);
      return null;
    }
    return entry.results;
  }

  private setCached(key: string, results: GeocodingResult[]): void {
    if (this.cache.size > 120) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
    this.cache.set(key, { ts: Date.now(), results });
  }

  private dedupeResults(items: GeocodingResult[]): GeocodingResult[] {
    const seen = new Set<string>();
    const out: GeocodingResult[] = [];
    for (const item of items) {
      const key = `${item.name.toLowerCase()}|${item.coordinates[0].toFixed(3)}|${item.coordinates[1].toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  }

  private async fetchPhoton(
    query: string,
    biasCenter: LngLat,
    signal?: AbortSignal
  ): Promise<GeocodingResult[]> {
    const params = new URLSearchParams({
      q: query,
      limit: '6',
      lat: String(biasCenter[1]),
      lon: String(biasCenter[0]),
      lang: 'en',
    });
    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const features = data.features ?? [];
    const results: GeocodingResult[] = [];

    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      const coords = f.geometry?.coordinates;
      const props = f.properties;
      if (!coords || coords.length < 2 || !props) continue;
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;

      const { name, displayName, category } = formatPhotonDisplayName(props);
      const ext = props.extent;
      const bbox: [number, number, number, number] | undefined =
        ext && ext.length === 4
          ? [
              Math.min(ext[0], ext[2]),
              Math.min(ext[1], ext[3]),
              Math.max(ext[0], ext[2]),
              Math.max(ext[1], ext[3]),
            ]
          : undefined;

      results.push({
        id: `photon-${props.osm_id ?? i}-${lng.toFixed(4)}`,
        name,
        displayName,
        category,
        coordinates: [Number(lng.toFixed(6)), Number(lat.toFixed(6))],
        bbox,
        provider: 'photon',
      });
    }

    return results;
  }

  private async fetchNominatim(
    query: string,
    signal?: AbortSignal
  ): Promise<GeocodingResult[]> {
    // Respect Nominatim usage policy: minimum 1.1s between requests, explicit submit only
    const now = Date.now();
    if (now - this.lastNominatimCall < 1100) {
      return [];
    }
    this.lastNominatimCall = now;

    const params = new URLSearchParams({
      q: query,
      format: 'json',
      addressdetails: '1',
      limit: '6',
      'accept-language': 'en',
    });

    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      {
        signal,
        headers: { Accept: 'application/json' },
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as NominatimItem[];
    return data
      .map((item): GeocodingResult | null => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const name = item.name || item.display_name.split(',')[0] || query;
        const bb = item.boundingbox;
        const bbox: [number, number, number, number] | undefined =
          bb && bb.length === 4
            ? [Number(bb[2]), Number(bb[0]), Number(bb[3]), Number(bb[1])]
            : undefined;
        return {
          id: `nom-${item.place_id}`,
          name,
          displayName: item.display_name,
          category: (item.type || item.class || 'Place')
            .replace(/_/g, ' ')
            .replace(/^\w/, (c) => c.toUpperCase()),
          coordinates: [Number(lng.toFixed(6)), Number(lat.toFixed(6))],
          bbox,
          provider: 'nominatim',
        };
      })
      .filter((x): x is GeocodingResult => x !== null);
  }

  async autocomplete(
    query: string,
    biasCenter: LngLat = RNSIT_ORIGIN,
    signal?: AbortSignal
  ): Promise<GeocodingResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return LOCAL_CURATED_PLACES.slice(0, 6);

    const parsedCoord = parseCoordinateQuery(trimmed);
    if (parsedCoord) {
      return [
        {
          id: `coord-${parsedCoord[0]}-${parsedCoord[1]}`,
          name: `${parsedCoord[1].toFixed(5)} N, ${parsedCoord[0].toFixed(5)} E`,
          displayName: `Direct WGS84 Coordinates (Lat ${parsedCoord[1].toFixed(5)}, Lng ${parsedCoord[0].toFixed(5)})`,
          category: 'Coordinates',
          coordinates: parsedCoord,
          provider: 'coordinates',
        },
      ];
    }

    const localMatches = matchLocalPlaces(trimmed);
    if (trimmed.length < 2) {
      return localMatches.slice(0, 6);
    }

    const cacheKey = `ac:${trimmed.toLowerCase()}`;
    const cached = this.getCached(cacheKey);
    if (cached) return cached;

    let remote: GeocodingResult[] = [];
    try {
      remote = await this.fetchPhoton(trimmed, biasCenter, signal);
    } catch {
      remote = [];
    }

    const merged = this.dedupeResults([...localMatches, ...remote]).slice(0, 7);
    this.setCached(cacheKey, merged);
    return merged;
  }

  async search(
    query: string,
    biasCenter: LngLat = RNSIT_ORIGIN,
    signal?: AbortSignal
  ): Promise<GeocodingResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const parsedCoord = parseCoordinateQuery(trimmed);
    if (parsedCoord) {
      return [
        {
          id: `coord-${parsedCoord[0]}-${parsedCoord[1]}`,
          name: `${parsedCoord[1].toFixed(5)} N, ${parsedCoord[0].toFixed(5)} E`,
          displayName: `Direct WGS84 Coordinates (Lat ${parsedCoord[1].toFixed(5)}, Lng ${parsedCoord[0].toFixed(5)})`,
          category: 'Coordinates',
          coordinates: parsedCoord,
          provider: 'coordinates',
        },
      ];
    }

    const cacheKey = `search:${trimmed.toLowerCase()}`;
    const cached = this.getCached(cacheKey);
    if (cached) return cached;

    const localMatches = matchLocalPlaces(trimmed);

    // Query Photon first; fall back/augment with Nominatim on explicit submit
    let remote: GeocodingResult[] = [];
    try {
      remote = await this.fetchPhoton(trimmed, biasCenter, signal);
    } catch {
      remote = [];
    }

    if (remote.length < 3) {
      try {
        const nom = await this.fetchNominatim(trimmed, signal);
        remote = [...remote, ...nom];
      } catch {
        // Ignore network errors cleanly
      }
    }

    const merged = this.dedupeResults([...localMatches, ...remote]).slice(0, 8);
    this.setCached(cacheKey, merged);
    return merged;
  }
}

export const geocodingService: GeocodingProviderAdapter =
  new CompositeFreeGeocodingService();
