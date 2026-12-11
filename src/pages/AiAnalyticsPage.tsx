import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ShieldAlert, Sparkles } from 'lucide-react';
import { useVision } from '../context/VisionContext';

const TOOLTIP_STYLE = {
  backgroundColor: '#07111e',
  border: '1px solid rgba(148, 226, 213, 0.25)',
  borderRadius: '10px',
  fontSize: '12px',
  color: '#e6f1f5',
};

export function AiAnalyticsPage() {
  const { state, analytics } = useVision();

  const kpis = [
    {
      label: 'Total Detections',
      value: String(analytics.totalDetections),
      sub: `${analytics.pendingReview} pending · ${analytics.unlocatedCount} unlocated`,
      accent: 'text-white',
    },
    {
      label: 'Verified Potholes',
      value: String(analytics.verifiedOrPublished),
      sub: 'Accepted or published to Digital Twin',
      accent: 'text-teal-200',
    },
    {
      label: 'Rejected False Positives',
      value: String(analytics.rejectedCount),
      sub: 'Filtered out during engineer review',
      accent: 'text-amber-200',
    },
    {
      label: 'Duplicate Merge Rate',
      value: `${analytics.duplicateRatePct}%`,
      sub: `${analytics.mergedDuplicatesCount} merged duplicate records`,
      accent: 'text-sky-200',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="caption-5 uppercase tracking-[0.16em] text-teal-300">
            Computer Vision Telemetry & Audit
          </p>
          <h2 className="title-1 text-white">AI Detection Analytics</h2>
          <p className="body-5 text-slate-400 max-w-2xl">
            Operational breakdown of YOLOv8 detections, engineer verification outcomes, confidence distributions, and spatial survey coverage across RNSIT & Channasandra.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Link
            to="/ai-lab"
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-teal-400/18 border border-teal-300/35 text-teal-100 hover:bg-teal-400/26 button-xsm"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Open AI Detection Lab</span>
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-2xl rp-glass p-5 border border-white/10 space-y-1">
            <p className="caption-5 text-slate-400">{k.label}</p>
            <p className={`title-1 rp-mono ${k.accent}`}>{k.value}</p>
            <p className="caption-5 text-slate-400">{k.sub}</p>
          </div>
        ))}
      </div>

      {/* Charts Row 1: Confidence Distribution & Detection Frequency */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-2xl rp-glass p-5 border border-white/10 space-y-3">
          <div>
            <h3 className="title-3 text-white">Confidence Score Distribution</h3>
            <p className="caption-5 text-slate-400">
              Model confidence percentages across stored detections (distinct from physical severity).
            </p>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.confidenceBins} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="range" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Detections" fill="#2dd4bf" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl rp-glass p-5 border border-white/10 space-y-3">
          <div>
            <h3 className="title-3 text-white">Detection Frequency Over Time</h3>
            <p className="caption-5 text-slate-400">
              Daily total detections compared against engineer-verified defects.
            </p>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={analytics.detectionsOverTime} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Line
                  type="monotone"
                  dataKey="detections"
                  name="Total Detections"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  dot={{ r: 3.5 }}
                />
                <Line
                  type="monotone"
                  dataKey="verified"
                  name="Verified"
                  stroke="#2dd4bf"
                  strokeWidth={2}
                  dot={{ r: 3.5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2: Detections by Road Segment & Detections by Survey */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-2xl rp-glass p-5 border border-white/10 space-y-3">
          <div>
            <h3 className="title-3 text-white">Detections by Road Segment</h3>
            <p className="caption-5 text-slate-400">
              Corridor breakdown across RNSIT campus and surrounding Bengaluru roads.
            </p>
          </div>
          <div className="h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.detectionsByRoad}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis type="number" stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="label"
                  stroke="#cbd5e1"
                  fontSize={11}
                  width={145}
                />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Detections" fill="#38bdf8" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl rp-glass p-5 border border-white/10 space-y-3">
          <div>
            <h3 className="title-3 text-white">Detections by Survey</h3>
            <p className="caption-5 text-slate-400">
              Count of visual detections linked to road survey runs vs unassigned uploads.
            </p>
          </div>
          <div className="h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.detectionsBySurvey}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis type="number" stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="label"
                  stroke="#cbd5e1"
                  fontSize={11}
                  width={145}
                />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Detections" fill="#f59e0b" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Honest Inference Performance & Validation Dataset Gate */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-2xl rp-glass p-5 border border-white/10 space-y-3">
          <h3 className="title-3 text-white">Inference Performance Telemetry</h3>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-white/[0.03] border border-white/8 p-3.5">
              <p className="caption-5 text-slate-400">Connected Live Model Avg Latency</p>
              <p className="title-3 rp-mono text-teal-200 mt-1">
                {analytics.realInferenceAvgMs !== null
                  ? `${analytics.realInferenceAvgMs} ms`
                  : 'No live model runs yet'}
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/8 p-3.5">
              <p className="caption-5 text-slate-400">Video & Batch Jobs Logged</p>
              <p className="title-3 rp-mono text-white mt-1">
                {state.videoJobs.length} video · {state.batchJobs.length} batch
              </p>
            </div>
          </div>
          <p className="caption-5 text-slate-400">
            Demonstration mode runs intentionally record <span className="rp-mono">null</span> inference latency so simulated timings are never mixed into real hardware benchmarks.
          </p>
        </div>

        <div className="rounded-2xl rp-glass p-5 border border-amber-300/25 bg-amber-400/[0.04] space-y-2.5">
          <div className="flex items-center gap-2 text-amber-200">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <h3 className="title-3 text-amber-100">Model Accuracy Evaluation Gate</h3>
          </div>
          <p className="caption-4 text-slate-300 leading-relaxed">
            Precision, Recall, mAP50, and mAP50-95 are intentionally withheld until a trained YOLOv8 model is evaluated against a labelled ground-truth validation dataset on your FastAPI server. Operational accept/reject counts above reflect human review workflow activity only.
          </p>
          <div className="pt-1">
            <Link
              to="/ai-models"
              className="caption-4 text-teal-200 hover:text-teal-100 underline"
            >
              Configure FastAPI validation endpoint in Model Management
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
