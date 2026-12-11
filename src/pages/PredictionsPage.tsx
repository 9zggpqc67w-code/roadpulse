import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { AlertTriangle, Globe, Info, TrendingDown } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useRoadPulse } from '../context/RoadPulseContext';
import { RP_EASE } from '../utils/motionPresets';

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(6, 15, 27, 0.96)',
  border: '1px solid rgba(148, 226, 213, 0.24)',
  borderRadius: '10px',
  fontSize: '12px',
  color: '#e2e8f0',
};

export function PredictionsPage() {
  const { predictions } = useRoadPulse();
  const [selectedRoadId, setSelectedRoadId] = useState<string>(
    predictions[0]?.roadSegmentId ?? ''
  );

  const activePrediction = useMemo(
    () =>
      predictions.find((p) => p.roadSegmentId === selectedRoadId) ??
      predictions[0],
    [predictions, selectedRoadId]
  );

  const projectionChartData = useMemo(() => {
    if (!activePrediction) return [];
    return [
      { horizon: 'Current', health: activePrediction.currentHealthScore },
      { horizon: '+30 Days', health: activePrediction.projected30dHealth },
      { horizon: '+90 Days', health: activePrediction.projected90dHealth },
      { horizon: '+180 Days', health: activePrediction.projected180dHealth },
    ];
  }, [activePrediction]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      {/* Header */}
      <div>
        <p className="caption-5 uppercase tracking-[0.14em] text-teal-300/85">
          Predictive Maintenance Engine
        </p>
        <h1 className="title-1 text-white mt-1">
          Deterioration Forecasts & Risk Prioritization
        </h1>
        <p className="body-6 text-slate-400 mt-1">
          30-day, 90-day, and 180-day pavement health projections, remaining service life estimates, and maintenance action priorities across RR Nagar.
        </p>
      </div>

      {/* Explicit Transparency Notice */}
      <div className="rounded-2xl p-4 bg-cyan-500/10 border border-cyan-300/30 flex items-start gap-3">
        <Info className="w-5 h-5 text-cyan-300 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="caption-4 text-slate-200 space-y-0.5">
          <p className="font-medium text-white">
            Transparent Demonstration Model (Rule-Based Engineering Formula)
          </p>
          <p className="text-slate-300">
            Projections below are computed deterministically from measured surface roughness (IRI), open defect density, road traffic class multiplier, and local IMU Z-axis vibration variance. This is an explainable demonstration model designed to be replaced or augmented with calibrated pavement deterioration models once multi-year hardware data is collected.
          </p>
        </div>
      </div>

      {/* Top Forecast & Contributing Factor Breakdown */}
      {activePrediction && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-7 rp-glass rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="caption-5 uppercase tracking-wider text-teal-300">
                  Priority #{activePrediction.priorityRank} · {activePrediction.zone}
                </p>
                <h2 className="title-2 text-white mt-0.5">
                  {activePrediction.roadSegmentName}
                </h2>
                <p className="caption-4 text-slate-400 mt-1">
                  {activePrediction.recommendedAction}
                </p>
              </div>
              <Link
                to={`/twin?autostart=1&road=${activePrediction.roadSegmentId}`}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 bg-teal-400/18 border border-teal-300/35 text-teal-100 caption-5 shrink-0"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Inspect in 3D</span>
              </Link>
            </div>

            <div className="h-[235px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={projectionChartData} margin={{ top: 10, right: 16, left: -14, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
                  <XAxis dataKey="horizon" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Line
                    type="monotone"
                    dataKey="health"
                    name="Projected Health Score"
                    stroke="#f97316"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#f97316', stroke: '#ffffff', strokeWidth: 1.5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-white/10 caption-5">
              <div>
                <span className="text-slate-500 block">Current Health</span>
                <span className="rp-mono text-white text-base font-semibold">
                  {activePrediction.currentHealthScore}/100
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">90-Day Forecast</span>
                <span className="rp-mono text-orange-300 text-base font-semibold">
                  {activePrediction.projected90dHealth}/100
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Monthly Decay</span>
                <span className="rp-mono text-red-400 text-base font-semibold">
                  −{activePrediction.deteriorationRatePerMonth} pts/mo
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Est. Service Life</span>
                <span className="rp-mono text-teal-200 text-base font-semibold">
                  {activePrediction.remainingServiceMonths} months
                </span>
              </div>
            </div>
          </div>

          {/* Contributing Factors Breakdown */}
          <div className="xl:col-span-5 rp-glass rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="title-3 text-white">Contributing Factor Weights</h2>
                <p className="caption-4 text-slate-400">
                  Explicit breakdown driving this segment&apos;s risk score
                </p>
              </div>
              <TrendingDown className="w-5 h-5 text-orange-400" aria-hidden="true" />
            </div>

            <div className="space-y-4">
              {activePrediction.contributingFactors.map((f) => (
                <div key={f.factor} className="space-y-1.5">
                  <div className="flex items-center justify-between caption-4">
                    <span className="text-slate-100 font-medium">{f.factor}</span>
                    <span className="rp-mono text-teal-300">{f.weightPct}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-teal-400 to-cyan-300"
                      style={{ width: `${Math.min(100, f.weightPct)}%` }}
                    />
                  </div>
                  <p className="caption-5 text-slate-400">{f.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Priority Ranking Table */}
      <div className="rp-glass rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <h2 className="title-3 text-white">Corridor Risk Priority Ranking</h2>
            <p className="caption-4 text-slate-400">
              Select any row to inspect its 180-day forecast curve and factor weights above.
            </p>
          </div>
          <AlertTriangle className="w-4 h-4 text-amber-300" aria-hidden="true" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/[0.03] border-b border-white/10 caption-5 text-slate-400">
                <th className="py-3 px-4">Rank</th>
                <th className="py-3 px-3">Road Segment</th>
                <th className="py-3 px-3">Risk</th>
                <th className="py-3 px-3">Now → 30d → 90d → 180d</th>
                <th className="py-3 px-3">Remaining Life</th>
                <th className="py-3 px-4">Recommended Maintenance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8 caption-4">
              {predictions.map((p) => {
                const isSelected = p.roadSegmentId === activePrediction?.roadSegmentId;
                return (
                  <tr
                    key={p.roadSegmentId}
                    onClick={() => setSelectedRoadId(p.roadSegmentId)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-teal-400/10' : 'hover:bg-white/[0.02]'
                    }`}
                  >
                    <td className="py-3 px-4 rp-mono text-teal-200 font-semibold">
                      #{p.priorityRank}
                    </td>
                    <td className="py-3 px-3">
                      <p className="text-white font-medium">{p.roadSegmentName}</p>
                      <p className="caption-5 text-slate-500">
                        {p.zone} · IRI {p.currentIri.toFixed(1)}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`uppercase caption-5 font-semibold ${
                          p.riskLevel === 'critical'
                            ? 'text-red-400'
                            : p.riskLevel === 'high'
                              ? 'text-orange-400'
                              : p.riskLevel === 'moderate'
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                        }`}
                      >
                        {p.riskLevel}
                      </span>
                    </td>
                    <td className="py-3 px-3 rp-mono text-slate-200 caption-5">
                      {p.currentHealthScore} → {p.projected30dHealth} →{' '}
                      <span className="text-amber-300">{p.projected90dHealth}</span> →{' '}
                      <span className="text-red-300">{p.projected180dHealth}</span>
                    </td>
                    <td className="py-3 px-3 rp-mono text-slate-200">
                      {p.remainingServiceMonths} mo
                    </td>
                    <td className="py-3 px-4 caption-5 text-slate-300 max-w-xs">
                      {p.recommendedAction}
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
