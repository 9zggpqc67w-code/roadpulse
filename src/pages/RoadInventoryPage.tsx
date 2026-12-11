import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowUpRight, Globe, Search } from 'lucide-react';
import { useRoadPulse } from '../context/RoadPulseContext';
import type { RoadCondition } from '../types/roadpulse';
import { CONDITION_COLORS } from '../utils/geoMath';
import { RP_EASE } from '../utils/motionPresets';

export function RoadInventoryPage() {
  const { state } = useRoadPulse();
  const [query, setQuery] = useState('');
  const [conditionFilter, setConditionFilter] = useState<'all' | RoadCondition>('all');
  const [classFilter, setClassFilter] = useState<'all' | 'arterial' | 'collector' | 'local'>('all');

  const incidentCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const inc of state.incidents) {
      if (inc.reviewStatus === 'rejected' || inc.reviewStatus === 'merged') continue;
      map[inc.corridorId] = (map[inc.corridorId] ?? 0) + 1;
    }
    return map;
  }, [state.incidents]);

  const filteredRoads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.roads.filter((r) => {
      if (conditionFilter !== 'all' && r.condition !== conditionFilter) return false;
      if (classFilter !== 'all' && r.roadClass !== classFilter) return false;
      if (q && !`${r.name} ${r.id} ${r.zone} ${r.surfaceMaterial ?? ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [state.roads, query, conditionFilter, classFilter]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="caption-5 uppercase tracking-[0.14em] text-teal-300/85">
            Corridor Asset Database
          </p>
          <h1 className="title-1 text-white mt-1">Road Inventory</h1>
          <p className="body-6 text-slate-400 mt-1">
            Structured registry of monitored arterial, collector, and local road segments across Rajarajeshwari Nagar with surface composition, health history, and defect counts.
          </p>
        </div>
        <Link
          to="/twin?autostart=1"
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm shrink-0"
        >
          <Globe className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Explore Network in 3D</span>
        </Link>
      </div>

      {/* Filters */}
      <div className="rp-glass rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search road name, ID, zone, surface..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#071120] border border-white/12 caption-4 text-slate-100 placeholder:text-slate-500"
          />
        </div>
        <select
          aria-label="Filter by condition"
          value={conditionFilter}
          onChange={(e) => setConditionFilter(e.target.value as 'all' | RoadCondition)}
          className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-200"
        >
          <option value="all">All Conditions</option>
          <option value="healthy">Healthy</option>
          <option value="moderate">Moderate</option>
          <option value="severe">Severe</option>
          <option value="critical">Critical</option>
          <option value="unmonitored">Unmonitored</option>
        </select>
        <select
          aria-label="Filter by road class"
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value as typeof classFilter)}
          className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-200"
        >
          <option value="all">All Classes</option>
          <option value="arterial">Arterial</option>
          <option value="collector">Collector</option>
          <option value="local">Local</option>
        </select>
      </div>

      {/* Inventory Table */}
      <div className="rp-glass rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/[0.03] border-b border-white/10 caption-5 text-slate-400">
                <th className="py-3 px-4">Road Segment</th>
                <th className="py-3 px-3">Condition</th>
                <th className="py-3 px-3">Health / IRI</th>
                <th className="py-3 px-3">Length & Surface</th>
                <th className="py-3 px-3">Last Survey / Repair</th>
                <th className="py-3 px-3">Incidents</th>
                <th className="py-3 px-4 text-right">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8 caption-4">
              {filteredRoads.map((road) => {
                const startCoord = road.coordinates[0] ?? [77.51838, 12.90179];
                const count = incidentCounts[road.id] ?? 0;
                return (
                  <tr key={road.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4">
                      <Link
                        to={`/roads/${road.id}`}
                        className="text-white font-medium hover:text-teal-200 transition-colors"
                      >
                        {road.name}
                      </Link>
                      <p className="caption-5 text-slate-500 rp-mono">
                        {road.id} · {road.zone} · {startCoord[1].toFixed(4)} N, {startCoord[0].toFixed(4)} E
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className="inline-flex items-center gap-1.5 capitalize caption-5 font-medium"
                        style={{ color: CONDITION_COLORS[road.condition] }}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: CONDITION_COLORS[road.condition] }}
                        />
                        {road.condition}
                      </span>
                    </td>
                    <td className="py-3 px-3 rp-mono text-slate-200">
                      {road.healthScore ?? '—'}/100 ·{' '}
                      <span className="text-slate-400">
                        {road.iriScore > 0 ? `${road.iriScore.toFixed(1)} IRI` : 'N/A'}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <p className="text-slate-200 rp-mono">{road.lengthKm.toFixed(2)} km · {road.lanes} lanes</p>
                      <p className="caption-5 text-slate-400">
                        {road.surfaceMaterial ?? 'Bituminous Concrete'}
                      </p>
                    </td>
                    <td className="py-3 px-3 caption-5 text-slate-300 rp-mono">
                      <div>Survey: {road.lastSurveyDate ?? 'Pending'}</div>
                      <div className="text-slate-500">Maint: {road.lastMaintenanceDate ?? '—'}</div>
                    </td>
                    <td className="py-3 px-3 rp-mono">
                      <span className={count > 0 ? 'text-amber-300 font-semibold' : 'text-slate-500'}>
                        {count}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to={`/twin?autostart=1&road=${road.id}`}
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-teal-400/20 text-slate-300 hover:text-teal-200"
                          title="Fly to segment in Digital Twin"
                        >
                          <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                        <Link
                          to={`/roads/${road.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.05] border border-white/12 text-teal-200 hover:bg-teal-400/18 caption-5"
                        >
                          <span>Inspect</span>
                          <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </motion.div>
  );
}
