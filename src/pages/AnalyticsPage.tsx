import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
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

const CATEGORY_LABELS: Record<string, string> = {
  pothole: 'Potholes',
  'surface-crack': 'Cracks',
  'road-depression': 'Depressions',
  'uneven-surface': 'Uneven',
  'surface-deterioration': 'Deterioration',
  other: 'Other',
};

export function AnalyticsPage() {
  const { state, predictions } = useRoadPulse();
  const [dateRange, setDateRange] = useState<'30d' | '90d' | '6m'>('6m');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [roadFilter, setRoadFilter] = useState<string>('all');

  const zones = useMemo(
    () => Array.from(new Set(state.roads.map((r) => r.zone))),
    [state.roads]
  );

  const filteredRoads = useMemo(
    () =>
      state.roads.filter((r) => {
        if (areaFilter !== 'all' && r.zone !== areaFilter) return false;
        if (roadFilter !== 'all' && r.id !== roadFilter) return false;
        return true;
      }),
    [state.roads, areaFilter, roadFilter]
  );

  const filteredRoadIds = useMemo(
    () => new Set(filteredRoads.map((r) => r.id)),
    [filteredRoads]
  );

  const filteredIncidents = useMemo(
    () =>
      state.incidents.filter(
        (i) =>
          i.reviewStatus !== 'rejected' &&
          i.reviewStatus !== 'merged' &&
          filteredRoadIds.has(i.corridorId)
      ),
    [state.incidents, filteredRoadIds]
  );

  // 1. Road health trend over time
  const healthTrendData = useMemo(() => {
    const months =
      dateRange === '30d'
        ? ['Nov', 'Dec']
        : dateRange === '90d'
          ? ['Oct', 'Nov', 'Dec']
          : ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const offset = 6 - months.length;
    return months.map((m, idx) => {
      const targetIdx = offset + idx;
      const pts = filteredRoads
        .map((r) => r.historicalScores?.[targetIdx])
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      const avgHealth =
        pts.length > 0
          ? Math.round(pts.reduce((s, p) => s + p.healthScore, 0) / pts.length)
          : 68;
      const avgIri =
        pts.length > 0
          ? Number((pts.reduce((s, p) => s + p.iri, 0) / pts.length).toFixed(2))
          : 3.4;
      return { month: m, health: avgHealth, iri: avgIri };
    });
  }, [filteredRoads, dateRange]);

  // 2. Severity distribution
  const severityData = useMemo(() => {
    const counts = { critical: 0, severe: 0, moderate: 0 };
    for (const i of filteredIncidents) counts[i.severity]++;
    return [
      { severity: 'Critical', count: counts.critical, color: '#ef4444' },
      { severity: 'Severe', count: counts.severe, color: '#f97316' },
      { severity: 'Moderate', count: counts.moderate, color: '#f59e0b' },
    ];
  }, [filteredIncidents]);

  // 3. Defects by category
  const categoryData = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const i of filteredIncidents) {
      const c = i.category ?? 'other';
      counts[c] = (counts[c] ?? 0) + 1;
    }
    return Object.entries(CATEGORY_LABELS).map(([k, label]) => ({
      category: label,
      count: counts[k] ?? 0,
    }));
  }, [filteredIncidents]);

  // 4. Area-wise road quality
  const areaQualityData = useMemo(() => {
    const byZone: Record<string, { sum: number; count: number }> = {};
    for (const r of state.roads) {
      if (r.condition === 'unmonitored') continue;
      if (!byZone[r.zone]) byZone[r.zone] = { sum: 0, count: 0 };
      byZone[r.zone].sum += r.healthScore ?? 65;
      byZone[r.zone].count += 1;
    }
    return Object.entries(byZone).map(([zone, v]) => ({
      zone: zone.replace('Rajarajeshwari Nagar ', 'RRN ').slice(0, 16),
      healthScore: Math.round(v.sum / v.count),
    }));
  }, [state.roads]);

  // 5. Sensor vibration trend
  const vibrationTrendData = useMemo(() => {
    const slice = state.sensorReadings.slice(0, 24).reverse();
    return slice.map((r, i) => ({
      idx: `T${i + 1}`,
      shockG: Number((Math.abs(r.accelerationZ - 9.81) / 9.81).toFixed(2)),
      speed: r.speed,
    }));
  }, [state.sensorReadings]);

  // 6. Deterioration rates from predictive engine
  const deteriorationData = useMemo(
    () =>
      predictions
        .filter((p) => filteredRoadIds.has(p.roadSegmentId))
        .slice(0, 6)
        .map((p) => ({
          road: p.roadSegmentName.split(' ').slice(0, 2).join(' '),
          lossPerMonth: p.deteriorationRatePerMonth,
        })),
    [predictions, filteredRoadIds]
  );

  // 7. Device performance & survey coverage
  const devicePerfData = useMemo(
    () =>
      state.devices.map((d) => ({
        name: d.uniqueIdentifier,
        samples: state.sensorReadings.filter((r) => r.deviceId === d.id).length,
        battery: d.batteryPct,
      })),
    [state.devices, state.sensorReadings]
  );

  // 8. Maintenance resolution metrics
  const maintStats = useMemo(() => {
    const total = state.maintenanceRecords.length;
    const resolved = state.maintenanceRecords.filter(
      (m) => m.status === 'completed' || m.status === 'verified'
    ).length;
    const ratePct = total > 0 ? Math.round((resolved / total) * 100) : 0;
    const totalSurveyKm = state.surveys
      .filter((s) => s.status === 'completed' || s.status === 'reviewed')
      .reduce((acc, s) => acc + s.distanceKm, 0);
    return { total, resolved, ratePct, totalSurveyKm };
  }, [state.maintenanceRecords, state.surveys]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      {/* Header & Global Analytics Filters */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="caption-5 uppercase tracking-[0.14em] text-teal-300/85">
            Network Intelligence
          </p>
          <h1 className="title-1 text-white mt-1">Infrastructure Analytics</h1>
          <p className="body-6 text-slate-400 mt-1">
            Live metrics computed directly from monitored road segments, validated incidents, IMU telemetry streams, and completed work orders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Date range"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as typeof dateRange)}
            className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-100"
          >
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
            <option value="6m">Last 6 Months</option>
          </select>
          <select
            aria-label="Filter by area"
            value={areaFilter}
            onChange={(e) => {
              setAreaFilter(e.target.value);
              setRoadFilter('all');
            }}
            className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-100"
          >
            <option value="all">All RR Nagar Zones</option>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by road segment"
            value={roadFilter}
            onChange={(e) => setRoadFilter(e.target.value)}
            className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-100"
          >
            <option value="all">All Road Segments</option>
            {state.roads
              .filter((r) => areaFilter === 'all' || r.zone === areaFilter)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Filtered Corridors</p>
          <p className="text-2xl font-semibold text-white rp-mono mt-1">
            {filteredRoads.length}
          </p>
          <p className="caption-5 text-slate-500">
            {filteredRoads.reduce((s, r) => s + r.lengthKm, 0).toFixed(1)} km total
          </p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Filtered Incidents</p>
          <p className="text-2xl font-semibold text-amber-300 rp-mono mt-1">
            {filteredIncidents.length}
          </p>
          <p className="caption-5 text-slate-500">Active surface anomalies</p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Survey Coverage</p>
          <p className="text-2xl font-semibold text-teal-300 rp-mono mt-1">
            {maintStats.totalSurveyKm.toFixed(1)} km
          </p>
          <p className="caption-5 text-slate-500">Completed inspection passes</p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Maintenance Resolution</p>
          <p className="text-2xl font-semibold text-emerald-300 rp-mono mt-1">
            {maintStats.ratePct}%
          </p>
          <p className="caption-5 text-slate-500">
            {maintStats.resolved}/{maintStats.total} orders completed or verified
          </p>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <ChartCard
          title="Road Health & Roughness Trends"
          subtitle="Mean network health score vs International Roughness Index (IRI)"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={healthTrendData} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
              <XAxis dataKey="month" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="left" domain={[0, 100]} tick={{ fill: '#2ee6c5', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="right" orientation="right" domain={[0, 8]} tick={{ fill: '#f59e0b', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Line yAxisId="left" type="monotone" dataKey="health" name="Health Score" stroke="#2ee6c5" strokeWidth={2.2} />
              <Line yAxisId="right" type="monotone" dataKey="iri" name="Mean IRI (m/km)" stroke="#f59e0b" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Sensor Vibration Impulse Signature"
          subtitle="Vertical acceleration deviation (G) from 9.81 m/s² gravity across recent IMU frames"
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={vibrationTrendData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
              <defs>
                <linearGradient id="rpVibFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.38} />
                  <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
              <XAxis dataKey="idx" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Area type="monotone" dataKey="shockG" name="Vertical Shock (G)" stroke="#38bdf8" strokeWidth={2} fill="url(#rpVibFill)" />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Incident Severity & Defect Categories"
          subtitle="Active anomalies segmented by urgency and surface failure class"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 h-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severityData} margin={{ top: 8, right: 8, left: -20, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
                <XAxis dataKey="severity" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Incidents" radius={[5, 5, 0, 0]} maxBarSize={36}>
                  {severityData.map((s) => (
                    <Cell key={s.severity} fill={s.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryData} margin={{ top: 8, right: 8, left: -20, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
                <XAxis dataKey="category" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Defects" fill="#2ee6c5" radius={[5, 5, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title="Area-Wise Road Quality (RR Nagar Zones)"
          subtitle="Mean segment health score across sub-localities"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={areaQualityData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
              <XAxis dataKey="zone" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis domain={[0, 100]} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="healthScore" name="Health Score" fill="#10b981" radius={[5, 5, 0, 0]} maxBarSize={38} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Estimated Deterioration Rates"
          subtitle="Projected monthly health score decline (pts/month) across highest-stress segments"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={deteriorationData}
              layout="vertical"
              margin={{ top: 6, right: 16, left: 16, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" horizontal={false} />
              <XAxis type="number" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="road" width={104} tick={{ fill: '#cbd5e1', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Bar dataKey="lossPerMonth" name="Pts / Month" fill="#f97316" radius={[0, 5, 5, 0]} barSize={16} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Device Fleet Telemetry Throughput"
          subtitle="Logged IMU+GPS frames and battery charge (%) by edge unit"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={devicePerfData} margin={{ top: 8, right: 12, left: -14, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
              <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar dataKey="samples" name="Logged Frames" fill="#2ee6c5" radius={[4, 4, 0, 0]} />
              <Bar dataKey="battery" name="Battery %" fill="#38bdf8" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </motion.div>
  );
}

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rp-glass rounded-2xl p-5 flex flex-col gap-3">
      <div>
        <h2 className="title-3 text-white">{title}</h2>
        <p className="caption-4 text-slate-400">{subtitle}</p>
      </div>
      <div className="h-[240px] w-full">{children}</div>
    </div>
  );
}
