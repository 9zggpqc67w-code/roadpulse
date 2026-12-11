import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Clock,
  Compass,
  Loader2,
  MapPin,
  Search,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  GeocodingResult,
  LngLat,
  SavedLocation,
} from '../types/roadpulse';
import { geocodingService } from '../services/geocodingService';
import { RP_EASE, RP_SPRING_MICRO, RP_SPRING_PANEL } from '../utils/motionPresets';

interface GlobalMapSearchProps {
  biasCenter: LngLat;
  recentSearches: GeocodingResult[];
  savedLocations: SavedLocation[];
  exploredLocation: GeocodingResult | null;
  hasMonitoringDataAtExplored: boolean;
  exploredRoadsCount: number;
  uiOpacity: number;
  onSelectLocation: (result: GeocodingResult) => void;
  onClearExplored: () => void;
  onSaveLocation: (loc: { name: string; displayName: string; coordinates: LngLat }) => void;
  onRemoveSavedLocation: (id: string) => void;
  onOpenSetMonitoringArea: (location: GeocodingResult) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function GlobalMapSearch({
  biasCenter,
  recentSearches,
  savedLocations,
  exploredLocation,
  hasMonitoringDataAtExplored,
  exploredRoadsCount,
  uiOpacity,
  onSelectLocation,
  onClearExplored,
  onSaveLocation,
  onRemoveSavedLocation,
  onOpenSetMonitoringArea,
  inputRef,
}: GlobalMapSearchProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<GeocodingResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const revealed = uiOpacity > 0.12;

  // Close dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Debounced live autocomplete suggestions (uses Photon + local + coordinate parser)
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();

    if (abortRef.current) abortRef.current.abort();

    if (!trimmed) {
      setLoading(false);
      setHasSearched(false);
      setResults([]);
      setActiveIndex(-1);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        const items = await geocodingService.autocomplete(
          trimmed,
          biasCenter,
          controller.signal
        );
        if (!controller.signal.aborted) {
          setResults(items);
          setHasSearched(true);
          setActiveIndex(items.length > 0 ? 0 : -1);
          setLoading(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, biasCenter]);

  const handleExplicitSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    if (activeIndex >= 0 && results[activeIndex]) {
      handleChooseResult(results[activeIndex]);
      return;
    }

    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setOpen(true);

    try {
      const items = await geocodingService.search(
        trimmed,
        biasCenter,
        controller.signal
      );
      if (!controller.signal.aborted) {
        setResults(items);
        setHasSearched(true);
        setLoading(false);
        if (items.length > 0) {
          handleChooseResult(items[0]);
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleChooseResult = (item: GeocodingResult) => {
    setQuery(item.name);
    setOpen(false);
    setActiveIndex(-1);
    onSelectLocation(item);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (results.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && results[activeIndex]) {
      e.preventDefault();
      handleChooseResult(results[activeIndex]);
    }
  };

  const isExploredSaved = Boolean(
    exploredLocation &&
      savedLocations.some(
        (s) =>
          Math.abs(s.coordinates[0] - exploredLocation.coordinates[0]) < 0.0005 &&
          Math.abs(s.coordinates[1] - exploredLocation.coordinates[1]) < 0.0005
      )
  );

  const toggleSaveExplored = () => {
    if (!exploredLocation) return;
    const match = savedLocations.find(
      (s) =>
        Math.abs(s.coordinates[0] - exploredLocation.coordinates[0]) < 0.0005 &&
        Math.abs(s.coordinates[1] - exploredLocation.coordinates[1]) < 0.0005
    );
    if (match) {
      onRemoveSavedLocation(match.id);
    } else {
      onSaveLocation({
        name: exploredLocation.name,
        displayName: exploredLocation.displayName,
        coordinates: exploredLocation.coordinates,
      });
    }
  };

  return (
    <motion.div
      ref={containerRef}
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: uiOpacity, y: revealed ? 0 : -12 }}
      transition={{ duration: 0.5, delay: 0.14, ease: RP_EASE }}
      className="pointer-events-auto fixed top-20 right-4 md:right-6 z-25 w-[calc(100vw-2rem)] sm:w-[344px] flex flex-col gap-2"
    >
      {/* Floating Global Search Input */}
      <form
        onSubmit={handleExplicitSearch}
        role="search"
        aria-label="Global map location search"
        className="relative flex items-center rounded-xl rp-glass px-3 py-2 border border-white/12 focus-within:border-teal-300/50 transition-colors"
      >
        {loading ? (
          <Loader2
            className="w-4 h-4 text-teal-300 animate-spin shrink-0 mr-2.5"
            aria-hidden="true"
          />
        ) : (
          <Search
            className="w-4 h-4 text-teal-300/80 shrink-0 mr-2.5"
            aria-hidden="true"
          />
        )}

        <label htmlFor="global-map-search-input" className="sr-only">
          Search places, streets, colleges, cities, postal codes, or coordinates
        </label>
        <input
          ref={inputRef}
          id="global-map-search-input"
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search place, road, city, or lat, lng..."
          autoComplete="off"
          aria-expanded={open}
          aria-controls="global-map-search-listbox"
          aria-autocomplete="list"
          className="w-full bg-transparent caption-4 text-white placeholder:text-slate-400 focus:outline-none"
        />

        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults([]);
              setHasSearched(false);
              onClearExplored();
            }}
            aria-label="Clear location search"
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0 ml-1"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </form>

      {/* Dropdown: Live Suggestions / Recent Searches / Saved Locations */}
      <AnimatePresence>
        {open && (
          <motion.div
            id="global-map-search-listbox"
            role="listbox"
            aria-label="Search suggestions"
            initial={{ opacity: 0, y: -6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.985 }}
            transition={RP_SPRING_PANEL}
            className="rounded-xl rp-glass-elevated border border-white/12 overflow-hidden max-h-[360px] overflow-y-auto rp-scroll"
          >
            {query.trim() ? (
              results.length > 0 ? (
                <div className="divide-y divide-white/[0.06]">
                  {results.map((item, idx) => {
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => handleChooseResult(item)}
                        onMouseEnter={() => setActiveIndex(idx)}
                        className={`w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 transition-colors ${
                          active ? 'bg-teal-400/15' : 'hover:bg-white/[0.05]'
                        }`}
                      >
                        <MapPin
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            active ? 'text-teal-300' : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="caption-3 text-white truncate">
                              {item.name}
                            </p>
                            <span className="caption-5 text-teal-200/80 shrink-0">
                              {item.category}
                            </span>
                          </div>
                          <p className="caption-5 text-slate-400 truncate mt-0.5">
                            {item.displayName}
                          </p>
                          <p className="caption-5 rp-mono text-slate-500 mt-0.5">
                            {item.coordinates[1].toFixed(5)} N,{' '}
                            {item.coordinates[0].toFixed(5)} E
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : !loading && hasSearched ? (
                <div className="px-4 py-5 text-center space-y-1">
                  <p className="caption-3 text-slate-200">No matching locations found</p>
                  <p className="caption-5 text-slate-400">
                    Try a street name, landmark, postal code, or coordinates like{' '}
                    <span className="rp-mono text-teal-200">12.90179, 77.51838</span>.
                  </p>
                </div>
              ) : (
                <div className="px-4 py-4 flex items-center gap-2 caption-4 text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-300" />
                  <span>Searching global OpenStreetMap index...</span>
                </div>
              )
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {/* Recent searches */}
                {recentSearches.length > 0 && (
                  <div className="p-2.5 space-y-1">
                    <p className="px-1.5 caption-5 uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>Recent searches</span>
                    </p>
                    {recentSearches.slice(0, 4).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleChooseResult(item)}
                        className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-white/[0.06] flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="caption-4 text-slate-100 truncate">
                            {item.name}
                          </p>
                          <p className="caption-5 rp-mono text-slate-500">
                            {item.coordinates[1].toFixed(4)} N,{' '}
                            {item.coordinates[0].toFixed(4)} E
                          </p>
                        </div>
                        <Compass className="w-3.5 h-3.5 text-teal-300/75 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Saved locations */}
                <div className="p-2.5 space-y-1">
                  <p className="px-1.5 caption-5 uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Bookmark className="w-3 h-3 text-teal-300" aria-hidden="true" />
                    <span>Saved locations ({savedLocations.length})</span>
                  </p>
                  {savedLocations.length === 0 ? (
                    <p className="px-2 py-2 caption-5 text-slate-500">
                      Search any place and bookmark it for quick camera access.
                    </p>
                  ) : (
                    savedLocations.slice(0, 5).map((loc) => (
                      <div
                        key={loc.id}
                        className="flex items-center justify-between gap-1 rounded-lg hover:bg-white/[0.05] pr-1"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            handleChooseResult({
                              id: loc.id,
                              name: loc.name,
                              displayName: loc.displayName,
                              category: 'Saved',
                              coordinates: loc.coordinates,
                              provider: 'saved',
                            })
                          }
                          className="flex-1 min-w-0 text-left px-2.5 py-2"
                        >
                          <p className="caption-4 text-white truncate">{loc.name}</p>
                          <p className="caption-5 text-slate-400 truncate">
                            {loc.displayName}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveSavedLocation(loc.id)}
                          aria-label={`Remove saved location ${loc.name}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-red-300 hover:bg-red-500/15 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Explored Location Contextual Card */}
      <AnimatePresence>
        {exploredLocation && !open && (
          <motion.section
            key={exploredLocation.id}
            aria-label={`Explored location: ${exploredLocation.name}`}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: RP_EASE }}
            className="rounded-xl rp-glass-elevated p-3.5 space-y-2.5 border border-teal-300/25"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="caption-5 uppercase tracking-wider text-teal-300/90">
                  Explored Location
                </p>
                <h2 className="title-4 text-white truncate mt-0.5">
                  {exploredLocation.name}
                </h2>
                <p className="caption-5 rp-mono text-slate-400 mt-0.5">
                  {exploredLocation.coordinates[1].toFixed(5)} N,{' '}
                  {exploredLocation.coordinates[0].toFixed(5)} E
                </p>
              </div>
              <button
                type="button"
                onClick={onClearExplored}
                aria-label="Dismiss explored location banner"
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {hasMonitoringDataAtExplored ? (
              <div className="rounded-lg bg-teal-400/10 border border-teal-300/25 px-2.5 py-1.5 caption-5 text-teal-100">
                Active RoadPulse survey & simulated monitoring data linked nearby.
              </div>
            ) : (
              <div
                role="status"
                className="rounded-lg bg-slate-900/80 border border-white/12 px-2.5 py-2 space-y-0.5"
              >
                <p className="caption-4 text-amber-200 font-medium">
                  No survey data available
                </p>
                <p className="caption-5 text-slate-400">
                  Displaying live OpenStreetMap 3D structures &{' '}
                  {exploredRoadsCount > 0 ? `${exploredRoadsCount} local` : 'unmonitored'}{' '}
                  roads. No road conditions fabricated.
                </p>
              </div>
            )}

            <div className="flex items-center gap-2 pt-0.5">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={RP_SPRING_MICRO}
                onClick={() => onOpenSetMonitoringArea(exploredLocation)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 bg-teal-400/18 border border-teal-300/35 text-teal-100 hover:bg-teal-400/28 caption-5 font-medium transition-colors"
              >
                <Target className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Set Monitoring Area</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={RP_SPRING_MICRO}
                onClick={toggleSaveExplored}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 border caption-5 transition-colors ${
                  isExploredSaved
                    ? 'bg-amber-400/15 border-amber-300/35 text-amber-200'
                    : 'bg-white/[0.04] border-white/12 text-slate-200 hover:bg-white/[0.08]'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{isExploredSaved ? 'Saved' : 'Save'}</span>
              </motion.button>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
