import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Database,
  Globe,
  MapPin,
  Route,
  Wrench,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useRoadPulse } from '../context/RoadPulseContext';
import { CorridorMiniMap } from '../components/shared/CorridorMiniMap';
import { CONDITION_COLORS } from '../utils/geoMath';
import { RP_EASE } from '../utils/motionPresets';

const CATEGORY_LABELS: Record<string, string> = {
  pothole: 'Potholes',
  'surface-crack': 'Surface Cracks',
  'road-depression': 'Depressions',
  'uneven-surface': 'Uneven Surface',
  'surface-deterioration': 'Deterioration',
  other: 'Other',
};

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(6, 15, 27, 0.96)',
  border: '1px solid rgba(148, 226, 213, 0.24)',
  borderRadius: '10px',
  fontSize: '12px',
  color: '#e2e8f0',
};

export function DashboardPage() {
  const { state, activeZone, healthSummary } = useRoadPulse();

  const metrics = useMemo(() => {
    const activeIncidents = state.incidents.filter(
      (i) => i.reviewStatus !== 'rejected' && i.reviewStatus !== 'merged'
    );
    const criticalDefects = activeIncidents.filter(
      (i) => i.severity === 'critical'
    ).length;
    const activeDevices = state.devices.filter(
      (d) => d.status === 'online' || d.status === 'syncing'
    ).length;
    const completedSurveys = state.surveys.filter(
      (s) => s.status === 'completed' || s.status === 'reviewed'
    ).length;
    const pendingMaintenance = state.maintenanceRecords.filter(
      (m) =>
        m.status === 'requested' ||
        m.status === 'scheduled' ||
        m.status === 'in-progress'
    ).length;

    return {
      activeIncidents,
      criticalDefects,
      activeDevices,
      completedSurveys,
      pendingMaintenance,
    };
  }, [state]);

  const conditionChartData = useMemo(() => {
    const counts = {
      healthy: 0,
      moderate: 0,
      severe: 0,
      critical: 0,
      unmonitored: 0,
    };
    for (const r of state.roads) {
      counts[r.condition]++;
    }
    return [
      { name: 'Healthy', count: counts.healthy, color: CONDITION_COLORS.healthy },
      { name: 'Moderate', count: counts.moderate, color: CONDITION_COLORS.moderate },
      { name: 'Severe', count: counts.severe, color: CONDITION_COLORS.severe },
      { name: 'Critical', count: counts.critical, color: CONDITION_COLORS.critical },
      { name: 'Unmonitored', count: counts.unmonitored, color: CONDITION_COLORS.unmonitored },
    ];
  }, [state.roads]);

  const categoryChartData = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const inc of metrics.activeIncidents) {
      const cat = inc.category ?? 'other';
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return Object.entries(CATEGORY_LABELS).map(([key, label]) => ({
      name: label,
      count: counts[key] ?? 0,
    }));
  }, [metrics.activeIncidents]);

  const surveyTrendData = useMemo(() => {
    // Combine monthly historical network health & survey cadence across roads
    const monthBuckets = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return monthBuckets.map((month, idx) => {
      const scores: number[] = [];
      for (const r of state.roads) {
        const pt = r.historicalScores?.[idx];
        if (pt) scores.push(pt.healthScore);
      }
      const avgHealth =
        scores.length > 0
          ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
          : healthSummary.healthIndex;
      const surveyRuns =
        idx === 5
          ? state.surveys.length
          : Math.max(2, Math.round(2 + idx * 0.7));
      return {
        month,
        surveys: surveyRuns,
        healthIndex: avgHealth,
      };
    });
  }, [state.roads, state.surveys.length, healthSummary.healthIndex]);

  const maintenanceChartData = useMemo(() => {
    const buckets = {
      requested: 0,
      scheduled: 0,
      'in-progress': 0,
      completed: 0,
      verified: 0,
    };
    for (const rec of state.maintenanceRecords) {
      buckets[rec.status]++;
    }
    return [
      { stage: 'Requested', count: buckets.requested, color: '#ef4444' },
      { stage: 'Scheduled', count: buckets.scheduled, color: '#f59e0b' },
      { stage: 'In Progress', count: buckets['in-progress'], color: '#38bdf8' },
      { stage: 'Completed', count: buckets.completed, color: '#2ee6c5' },
      { stage: 'Verified', count: buckets.verified, color: '#10b981' },
    ];
  }, [state.maintenanceRecords]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="caption-5 uppercase tracking-[0.14em] text-teal-300/85">
            {activeZone.name} · {activeZone.radiusKm} km radius · Channasandra, Bengaluru
          </p>
          <h1 className="title-1 text-white mt-1">
            Infrastructure Operations Overview
          </h1>
          <p className="body-6 text-slate-400 mt-1">
            Live network condition index, sensor fleet readiness, and maintenance backlog synchronized with the 3D digital twin.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Link
            to="/data-centre"
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-white/[0.04] border border-white/12 text-slate-200 hover:bg-white/[0.08] button-xsm transition-colors"
          >
            <Database className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
            <span>Import Data</span>
          </Link>
          <Link
            to="/twin?autostart=1"
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm transition-colors"
          >
            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open Full-Screen Digital Twin</span>
          </Link>
        </div>
      </div>

      {/* Primary KPI Grid (8 core platform indicators) */}
      <section
        aria-label="Key infrastructure indicators"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3.5"
      >
        <KpiCard
          label="Road Health Index"
          value={`${healthSummary.healthIndex}`}
          suffix="/100"
          sub={`Avg IRI ${healthSummary.avgIri.toFixed(2)} m/km`}
          accent="text-teal-300"
          icon={<Activity className="w-4 h-4 text-teal-300" aria-hidden="true" />}
        />
        <KpiCard
          label="Monitored Distance"
          value={`${healthSummary.monitoredKm.toFixed(1)}`}
          suffix=" km"
          sub={`${healthSummary.healthySharePct}% in healthy condition`}
          accent="text-white"
          icon={<Route className="w-4 h-4 text-cyan-300" aria-hidden="true" />}
        />
        <KpiCard
          label="Registered Segments"
          value={`${state.roads.length}`}
          sub={`${healthSummary.activeCorridors} actively monitored`}
          accent="text-white"
          icon={<MapPin className="w-4 h-4 text-emerald-300" aria-hidden="true" />}
        />
        <KpiCard
          label="Detected Defects"
          value={`${metrics.activeIncidents.length}`}
          sub={`${metrics.criticalDefects} critical · ${healthSummary.severeCount} severe`}
          accent={metrics.criticalDefects > 0 ? 'text-red-400' : 'text-amber-300'}
          icon={<AlertTriangle className="w-4 h-4 text-red-400" aria-hidden="true" />}
        />
        <KpiCard
          label="Critical Defects"
          value={`${metrics.criticalDefects}`}
          sub="Require priority intervention"
          accent="text-red-400"
          icon={<AlertTriangle className="w-4 h-4 text-red-400" aria-hidden="true" />}
        />
        <KpiCard
          label="Active Devices"
          value={`${metrics.activeDevices}`}
          suffix={`/${state.devices.length}`}
          sub={`${state.sensorReadings.length} IMU+GPS readings logged`}
          accent="text-teal-200"
          icon={<Cpu className="w-4 h-4 text-teal-300" aria-hidden="true" />}
        />
        <KpiCard
          label="Completed Surveys"
          value={`${metrics.completedSurveys}`}
          suffix={`/${state.surveys.length}`}
          sub="Routes synced to 3D Twin"
          accent="text-cyan-200"
          icon={<ClipboardList className="w-4 h-4 text-cyan-300" aria-hidden="true" />}
        />
        <KpiCard
          label="Pending Maintenance"
          value={`${metrics.pendingMaintenance}`}
          sub={`${state.maintenanceRecords.filter((m) => m.status === 'verified').length} verified repairs`}
          accent="text-amber-300"
          icon={<Wrench className="w-4 h-4 text-amber-300" aria-hidden="true" />}
        />
      </section>

      {/* Digital Twin Preview + Road Condition Distribution */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rp-glass rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="title-3 text-white">Digital Twin Spatial Preview</h2>
              <p className="caption-4 text-slate-400">
                {state.roads.length} corridors · {metrics.activeIncidents.length} active spatial anomalies
              </p>
            </div>
            <Link
              to="/twin?autostart=1"
              className="inline-flex items-center gap-1 caption-4 text-teal-300 hover:text-teal-200"
            >
              <span>Launch 3D Viewport</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
          <CorridorMiniMap
            roads={state.roads}
            incidents={metrics.activeIncidents}
            heightClass="h-[290px]"
            fullTwinHref="/twin?autostart=1"
            caption={`${activeZone.name} · Real OSM road network`}
          />
        </div>

        <div className="xl:col-span-5 rp-glass rounded-2xl p-4 sm:p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="title-3 text-white">Road Condition Distribution</h2>
              <p className="caption-4 text-slate-400">
                Segments classified by measured IRI and defect load
              </p>
            </div>
            <Link
              to="/roads"
              className="caption-4 text-teal-300 hover:text-teal-200"
            >
              Inventory
            </Link>
          </div>
          <div className="h-[275px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={conditionChartData}
                margin={{ top: 10, right: 12, left: -16, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
                <Bar dataKey="count" name="Road segments" radius={[6, 6, 0, 0]} maxBarSize={42} animationDuration={420}>
                  {conditionChartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Three Interactive Operational Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Defect Categories */}
        <div className="rp-glass rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="title-3 text-white">Defect Categories</h2>
              <p className="caption-4 text-slate-400">Active detections by surface class</p>
            </div>
            <Link to="/incidents" className="caption-4 text-teal-300 hover:text-teal-200">
              Incidents
            </Link>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryChartData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={92} tick={{ fill: '#cbd5e1', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Incidents" fill="#2ee6c5" radius={[0, 5, 5, 0]} barSize={16} animationDuration={420} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Survey Frequency & Network Health */}
        <div className="rp-glass rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="title-3 text-white">Survey Frequency & Health</h2>
              <p className="caption-4 text-slate-400">6-month inspection runs & health index</p>
            </div>
            <Link to="/surveys" className="caption-4 text-teal-300 hover:text-teal-200">
              Surveys
            </Link>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={surveyTrendData}
                margin={{ top: 10, right: 12, left: -18, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="rpHealthArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2ee6c5" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#2ee6c5" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
                <XAxis dataKey="month" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Area
                  type="monotone"
                  dataKey="healthIndex"
                  name="Health Index"
                  stroke="#2ee6c5"
                  strokeWidth={2}
                  fill="url(#rpHealthArea)"
                  animationDuration={420}
                />
                <Area
                  type="monotone"
                  dataKey="surveys"
                  name="Survey Passes"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  fill="none"
                  animationDuration={420}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Maintenance Performance */}
        <div className="rp-glass rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="title-3 text-white">Maintenance Pipeline</h2>
              <p className="caption-4 text-slate-400">Work orders across lifecycle stages</p>
            </div>
            <Link to="/maintenance" className="caption-4 text-teal-300 hover:text-teal-200">
              Work Orders
            </Link>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={maintenanceChartData}
                margin={{ top: 10, right: 8, left: -18, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
                <XAxis dataKey="stage" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Work Orders" radius={[5, 5, 0, 0]} maxBarSize={32} animationDuration={420}>
                  {maintenanceChartData.map((entry) => (
                    <Cell key={entry.stage} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Data Uploads + Recent System Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rp-glass rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="title-3 text-white">Recent Data Uploads</h2>
            <Link to="/data-centre" className="caption-4 text-teal-300 hover:text-teal-200">
              View All ({state.uploads.length})
            </Link>
          </div>
          <div className="divide-y divide-white/8">
            {state.uploads.slice(0, 5).map((upl) => (
              <div key={upl.id} className="py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="body-6 text-white font-medium truncate">
                    {upl.filename}
                  </p>
                  <p className="caption-5 text-slate-400 mt-0.5">
                    {upl.format.toUpperCase()} · {upl.uploadedBy} · {upl.importedIncidentsCount} incidents · {upl.importedReadingsCount} readings
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="inline-flex items-center gap-1 caption-5 text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {upl.status}
                  </span>
                  <p className="caption-5 text-slate-500 rp-mono">
                    {new Date(upl.uploadedAt).toLocaleDateString()}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rp-glass rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="title-3 text-white">Recent System Activity</h2>
            <Link to="/analytics" className="caption-4 text-teal-300 hover:text-teal-200">
              Analytics
            </Link>
          </div>
          <div className="divide-y divide-white/8">
            {state.activityLog.slice(0, 6).map((entry) => (
              <div key={entry.id} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="body-6 text-slate-100 truncate">{entry.title}</p>
                  <p className="caption-5 text-slate-400 mt-0.5 line-clamp-1">
                    {entry.detail}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="caption-5 text-teal-200/80 capitalize">{entry.category}</p>
                  <p className="caption-5 text-slate-500 rp-mono">
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </motion.div>
  );
}

function KpiCard({
  label,
  value,
  suffix,
  sub,
  accent,
  icon,
}: {
  label: string;
  value: string;
  suffix?: string;
  sub: string;
  accent: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rp-glass rounded-2xl p-4 flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="caption-5 text-slate-400">{label}</span>
        {icon}
      </div>
      <div className="flex items-baseline gap-0.5">
        <span className={`text-2xl font-semibold tracking-tight rp-mono ${accent}`}>
          {value}
        </span>
        {suffix && (
          <span className="caption-4 text-slate-500 rp-mono">{suffix}</span>
        )}
      </div>
      <p className="caption-5 text-slate-400 truncate">{sub}</p>
    </div>
  );
}
