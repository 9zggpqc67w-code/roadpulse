import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  BatteryCharging,
  Camera,
  Cpu,
  Gauge,
  HardDrive,
  Radio,
  Thermometer,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useRoadPulse } from '../context/RoadPulseContext';
import { useAuth } from '../context/AuthContext';
import { CorridorMiniMap } from '../components/shared/CorridorMiniMap';
import { RP_EASE } from '../utils/motionPresets';

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(6, 15, 27, 0.96)',
  border: '1px solid rgba(148, 226, 213, 0.24)',
  borderRadius: '10px',
  fontSize: '12px',
  color: '#e2e8f0',
};

export function DeviceDetailPage() {
  const { deviceId } = useParams<{ deviceId: string }>();
  const { state, simulateDeviceTelemetry } = useRoadPulse();
  const { user } = useAuth();
  const [simBusy, setSimBusy] = useState(false);

  const device = useMemo(
    () => state.devices.find((d) => d.id === deviceId) ?? state.devices[0],
    [state.devices, deviceId]
  );

  const deviceReadings = useMemo(() => {
    if (!device) return [];
    return state.sensorReadings
      .filter((r) => r.deviceId === device.id)
      .slice(0, 36)
      .reverse();
  }, [state.sensorReadings, device]);

  const chartData = useMemo(
    () =>
      deviceReadings.map((r, idx) => ({
        sample: `#${idx + 1}`,
        ax: r.accelerationX,
        ay: r.accelerationY,
        az: r.accelerationZ,
        gx: r.gyroscopeX,
        gy: r.gyroscopeY,
        gz: r.gyroscopeZ,
        speed: r.speed,
      })),
    [deviceReadings]
  );

  if (!device) {
    return (
      <div className="rp-glass rounded-2xl p-8 text-center">
        <p className="body-5 text-slate-300">Device not found.</p>
        <Link to="/devices" className="caption-4 text-teal-300 underline mt-2 inline-block">
          Back to Device Hub
        </Link>
      </div>
    );
  }

  const handleQuickSim = async () => {
    setSimBusy(true);
    try {
      await simulateDeviceTelemetry(
        device.id,
        { injectAnomaly: true, sampleCount: 10 },
        user?.name ?? 'Demo Operator',
        user?.role ?? 'administrator'
      );
    } finally {
      setSimBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      {/* Breadcrumb & Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            to="/devices"
            className="inline-flex items-center gap-1.5 caption-4 text-teal-300 hover:text-teal-200 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Device Hub</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="title-1 text-white">{device.name}</h1>
            <span className="rp-mono caption-4 text-teal-200/85">
              · {device.uniqueIdentifier}
            </span>
            <span className="caption-5 uppercase text-emerald-300">
              · {device.status}
            </span>
          </div>
          <p className="body-6 text-slate-400 mt-1">
            {device.model} · Firmware {device.firmwareVersion} · Assigned to {device.assignedRouteName}
          </p>
        </div>

        <button
          type="button"
          disabled={simBusy}
          onClick={handleQuickSim}
          className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 bg-teal-400/22 border border-teal-300/45 text-teal-50 hover:bg-teal-400/32 disabled:opacity-50 button-xsm shrink-0"
        >
          <Radio className="w-4 h-4" aria-hidden="true" />
          <span>{simBusy ? 'Streaming...' : 'Simulate Live Telemetry Burst'}</span>
        </button>
      </div>

      {/* Diagnostic Telemetry Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <DiagCard icon={<Gauge className="w-4 h-4 text-cyan-300" />} label="Vehicle Speed" value={`${device.vehicleSpeedKmh} km/h`} />
        <DiagCard icon={<Activity className="w-4 h-4 text-teal-300" />} label="Sampling Rate" value={`${device.samplingHz} Hz`} />
        <DiagCard icon={<BatteryCharging className="w-4 h-4 text-emerald-300" />} label="Battery" value={`${device.batteryPct}%`} />
        <DiagCard icon={<HardDrive className="w-4 h-4 text-amber-300" />} label="Local Buffer" value={`${device.storageUsedPct}%`} />
        <DiagCard icon={<Thermometer className="w-4 h-4 text-orange-300" />} label="Edge SoC Temp" value={`${device.temperatureC} °C`} />
        <DiagCard icon={<Cpu className="w-4 h-4 text-teal-200" />} label="Logged Frames" value={`${deviceReadings.length}`} />
      </div>

      {/* Accelerometer X/Y/Z + Gyroscope X/Y/Z Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rp-glass rounded-2xl p-5">
          <div className="mb-3">
            <h2 className="title-3 text-white">Accelerometer Telemetry (X / Y / Z)</h2>
            <p className="caption-4 text-slate-400">
              Linear acceleration in m/s² (Z-axis baseline 9.81 m/s²; spikes indicate road shocks)
            </p>
          </div>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: -14, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
                <XAxis dataKey="sample" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line type="monotone" dataKey="ax" name="Accel X" stroke="#38bdf8" strokeWidth={1.8} dot={false} />
                <Line type="monotone" dataKey="ay" name="Accel Y" stroke="#f59e0b" strokeWidth={1.8} dot={false} />
                <Line type="monotone" dataKey="az" name="Accel Z" stroke="#2ee6c5" strokeWidth={2.2} dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rp-glass rounded-2xl p-5">
          <div className="mb-3">
            <h2 className="title-3 text-white">Gyroscope Angular Velocity (X / Y / Z)</h2>
            <p className="caption-4 text-slate-400">
              Vehicle pitch, roll, and yaw rotation in deg/s during road surface traversal
            </p>
          </div>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: -14, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
                <XAxis dataKey="sample" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line type="monotone" dataKey="gx" name="Pitch (X)" stroke="#ef4444" strokeWidth={1.8} dot={false} />
                <Line type="monotone" dataKey="gy" name="Roll (Y)" stroke="#2ee6c5" strokeWidth={1.8} dot={false} />
                <Line type="monotone" dataKey="gz" name="Yaw (Z)" stroke="#94a3b8" strokeWidth={1.6} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* GPS Track + Camera Captures */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-6 rp-glass rounded-2xl p-5 space-y-3">
          <div>
            <h2 className="title-3 text-white">GPS Survey Track</h2>
            <p className="caption-4 text-slate-400">
              {deviceReadings.length} GPS samples plotted along {device.assignedRouteName}
            </p>
          </div>
          <CorridorMiniMap
            roads={state.roads}
            incidents={state.incidents.filter((i) => i.deviceId === device.id)}
            highlightRoadId={device.assignedRouteId}
            gpsTrack={deviceReadings}
            heightClass="h-[270px]"
            caption={`GPS trail · ${device.uniqueIdentifier}`}
          />
        </div>

        <div className="xl:col-span-6 rp-glass rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="title-3 text-white">Camera Inspection Captures</h2>
              <p className="caption-4 text-slate-400">
                Synchronized downward-facing optical frames tagged by edge anomaly trigger
              </p>
            </div>
            <Camera className="w-4 h-4 text-teal-300" aria-hidden="true" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {device.cameraCaptures.map((cap) => (
              <div
                key={cap.id}
                className="rounded-xl overflow-hidden border border-white/10 bg-[#050d18]"
              >
                <img
                  src={cap.imageUrl}
                  alt={cap.caption}
                  className="w-full h-36 object-cover"
                />
                <div className="p-3 space-y-1">
                  <p className="caption-4 text-slate-100 font-medium line-clamp-1">
                    {cap.caption}
                  </p>
                  <p className="caption-5 text-slate-500 rp-mono">
                    {cap.latitude.toFixed(4)} N, {cap.longitude.toFixed(4)} E
                  </p>
                </div>
              </div>
            ))}
            {device.cameraCaptures.length === 0 && (
              <p className="caption-4 text-slate-500 col-span-2 py-8 text-center">
                No optical anomaly captures logged yet. Run a telemetry simulation with shock injection to generate a sample capture.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Transmission Log & Activity History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rp-glass rounded-2xl p-5">
          <h2 className="title-3 text-white mb-3">Data Transmission Log</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left caption-5">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 px-2">Packets</th>
                  <th className="py-2 px-2">Payload</th>
                  <th className="py-2 px-2">Latency</th>
                  <th className="py-2 pl-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 rp-mono">
                {device.transmissionHistory.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2 pr-3 text-slate-300">
                      {new Date(tx.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2 px-2 text-white">{tx.packets}</td>
                    <td className="py-2 px-2 text-slate-300">{tx.sizeKb} KB</td>
                    <td className="py-2 px-2 text-teal-200">{tx.latencyMs} ms</td>
                    <td className="py-2 pl-2 text-right text-emerald-300">
                      {tx.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rp-glass rounded-2xl p-5">
          <h2 className="title-3 text-white mb-3">Diagnostics & Activity History</h2>
          <div className="divide-y divide-white/8">
            {device.activityHistory.map((act) => (
              <div key={act.id} className="py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="caption-4 text-white font-medium">{act.event}</span>
                  <span className="caption-5 text-slate-500 rp-mono">
                    {new Date(act.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <p className="caption-5 text-slate-400 mt-0.5">{act.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function DiagCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rp-glass rounded-xl p-3.5 space-y-1">
      <div className="flex items-center justify-between">
        <span className="caption-5 text-slate-400">{label}</span>
        {icon}
      </div>
      <p className="title-3 text-white rp-mono">{value}</p>
    </div>
  );
}
