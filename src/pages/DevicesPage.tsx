import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Activity,
  BatteryCharging,
  Camera,
  CheckCircle2,
  Cpu,
  Globe,
  KeyRound,
  Navigation,
  Plus,
  Radio,
  Smartphone,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useRoadPulse } from '../context/RoadPulseContext';
import { useAuth } from '../context/AuthContext';
import { buildSmartphoneTelemetryReading } from '../services/apiClient';
import type { SensorReading } from '../types/roadpulse';
import { RP_EASE } from '../utils/motionPresets';

export function DevicesPage() {
  const { state, registerDevice, simulateDeviceTelemetry, ingestTelemetryBatch } = useRoadPulse();
  const { user, isDemoMode } = useAuth();
  const actor = user?.name ?? 'Demo Operator';
  const role = user?.role ?? 'administrator';

  // Register device drawer state
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [devName, setDevName] = useState('');
  const [devUid, setDevUid] = useState('');
  const [devModel, setDevModel] = useState('RoadPulse Edge Cam+IMU v3');
  const [devFirmware, setDevFirmware] = useState('v3.4.2-rrn');
  const [devRouteId, setDevRouteId] = useState(state.roads[0]?.id ?? 'jn-road-north');
  const [devSamplingHz, setDevSamplingHz] = useState('50');

  // Hardware Telemetry Simulator state
  const [simDeviceId, setSimDeviceId] = useState(state.devices[0]?.id ?? '');
  const [simInjectAnomaly, setSimInjectAnomaly] = useState(true);
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<{
    readingsAdded: number;
    peakG: number;
    incidentId: string | null;
    incidentTitle: string | null;
  } | null>(null);

  // Provisioned one-time API key banner (production backend registration)
  const [provisionedKey, setProvisionedKey] = useState<{
    deviceName: string;
    deviceId: string;
    apiKey: string;
  } | null>(null);

  // Smartphone browser sensor testing (GPS + DeviceMotion -> POST /api/telemetry/batch)
  const [phoneActive, setPhoneActive] = useState(false);
  const [phoneStatus, setPhoneStatus] = useState(
    'Ready to stream real smartphone GPS + accelerometer + gyroscope samples.'
  );
  const [phoneSamplesSent, setPhoneSamplesSent] = useState(0);
  const [phoneLiveFix, setPhoneLiveFix] = useState<{
    lat: number;
    lng: number;
    speedKmh: number;
    az: number;
  } | null>(null);
  const phoneBufferRef = useRef<SensorReading[]>([]);
  const phoneGeoWatchRef = useRef<number | null>(null);
  const phoneFlushTimerRef = useRef<number | null>(null);
  const latestMotionRef = useRef({ ax: 0, ay: 0, az: 9.81, alpha: 0, beta: 0, gamma: 0 });

  const stopSmartphoneCapture = async () => {
    setPhoneActive(false);
    if (phoneGeoWatchRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(phoneGeoWatchRef.current);
      phoneGeoWatchRef.current = null;
    }
    if (phoneFlushTimerRef.current !== null) {
      window.clearInterval(phoneFlushTimerRef.current);
      phoneFlushTimerRef.current = null;
    }
    if (phoneBufferRef.current.length > 0) {
      const batch = phoneBufferRef.current.splice(0, phoneBufferRef.current.length);
      const res = await ingestTelemetryBatch(batch, actor, role);
      setPhoneSamplesSent((n) => n + res.accepted);
      setPhoneStatus(`Capture stopped · flushed final ${res.accepted} samples.`);
    } else {
      setPhoneStatus('Smartphone sensor capture stopped.');
    }
  };

  useEffect(() => {
    if (!phoneActive) return;
    const onMotion = (evt: DeviceMotionEvent) => {
      const acc = evt.accelerationIncludingGravity ?? evt.acceleration;
      const rot = evt.rotationRate;
      latestMotionRef.current = {
        ax: acc?.x ?? 0,
        ay: acc?.y ?? 0,
        az: acc?.z ?? 9.81,
        alpha: rot?.alpha ?? 0,
        beta: rot?.beta ?? 0,
        gamma: rot?.gamma ?? 0,
      };
    };
    window.addEventListener('devicemotion', onMotion);
    return () => {
      window.removeEventListener('devicemotion', onMotion);
    };
  }, [phoneActive]);

  useEffect(() => {
    return () => {
      if (phoneGeoWatchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(phoneGeoWatchRef.current);
      }
      if (phoneFlushTimerRef.current !== null) {
        window.clearInterval(phoneFlushTimerRef.current);
      }
    };
  }, []);

  const startSmartphoneCapture = async () => {
    if (!navigator.geolocation) {
      setPhoneStatus('Geolocation API is unavailable in this browser.');
      return;
    }
    // iOS 13+ DeviceMotion explicit permission request when present
    const dmWithPerm = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof dmWithPerm?.requestPermission === 'function') {
      try {
        const perm = await dmWithPerm.requestPermission();
        if (perm !== 'granted') {
          setPhoneStatus('Motion sensor permission denied. Enable Motion & Orientation access.');
          return;
        }
      } catch {
        setPhoneStatus('Unable to request motion sensor permission on this device.');
        return;
      }
    }

    const targetDevId = simDeviceId || state.devices[0]?.id || 'DEV-PHONE-TEST';
    const targetSurveyId = state.surveys[0]?.id ?? 'srv-smartphone-field';
    phoneBufferRef.current = [];
    setPhoneActive(true);
    setPhoneStatus('Acquiring GPS fix & 6-axis motion stream...');

    phoneGeoWatchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const m = latestMotionRef.current;
        const reading = buildSmartphoneTelemetryReading({
          deviceId: targetDevId,
          surveyId: targetSurveyId,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          speedMs: pos.coords.speed,
          accelX: m.ax,
          accelY: m.ay,
          accelZ: m.az,
          gyroAlpha: m.alpha,
          gyroBeta: m.beta,
          gyroGamma: m.gamma,
          timestampMs: pos.timestamp,
        });
        phoneBufferRef.current.push(reading);
        setPhoneLiveFix({
          lat: reading.latitude,
          lng: reading.longitude,
          speedKmh: reading.speed,
          az: reading.accelerationZ,
        });
        setPhoneStatus(
          `Capturing live GPS + IMU (${phoneBufferRef.current.length} buffered, flushing every 4s)...`
        );
      },
      (err) => {
        setPhoneStatus(`GPS permission/signal error: ${err.message}`);
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
    );

    phoneFlushTimerRef.current = window.setInterval(() => {
      if (phoneBufferRef.current.length === 0) return;
      const batch = phoneBufferRef.current.splice(0, phoneBufferRef.current.length);
      ingestTelemetryBatch(batch, actor, role)
        .then((res) => {
          setPhoneSamplesSent((n) => n + res.accepted);
        })
        .catch(() => {
          // Re-buffer unsent samples if offline
          phoneBufferRef.current.unshift(...batch);
        });
    }, 4000);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devName.trim() || !devUid.trim()) return;
    const road = state.roads.find((r) => r.id === devRouteId) ?? state.roads[0];
    const startPt = road.coordinates[0] ?? [77.51838, 12.90179];
    const created = await registerDevice(
      {
        name: devName.trim(),
        uniqueIdentifier: devUid.trim().toUpperCase(),
        model: devModel.trim(),
        status: 'online',
        batteryPct: 96,
        latitude: startPt[1],
        longitude: startPt[0],
        firmwareVersion: devFirmware.trim(),
        sensors: {
          camera: true,
          gps: true,
          accelerometer: true,
          gyroscope: true,
        },
        assignedRouteId: road.id,
        assignedRouteName: road.name,
        samplingHz: Number(devSamplingHz) || 50,
        vehicleSpeedKmh: 0,
        storageUsedPct: 14,
        temperatureC: 36,
      },
      actor,
      role
    );
    if (created.provisionedApiKey) {
      setProvisionedKey({
        deviceName: created.name,
        deviceId: created.id,
        apiKey: created.provisionedApiKey,
      });
    }
    setDevName('');
    setDevUid('');
    setShowRegisterModal(false);
  };

  const handleRunSimulation = async () => {
    const targetId = simDeviceId || state.devices[0]?.id;
    if (!targetId) return;
    setSimRunning(true);
    try {
      const res = await simulateDeviceTelemetry(
        targetId,
        { injectAnomaly: simInjectAnomaly, sampleCount: 12 },
        actor,
        role
      );
      setSimResult({
        readingsAdded: res.readingsAdded,
        peakG: res.peakG,
        incidentId: res.createdIncident?.id ?? null,
        incidentTitle: res.createdIncident?.title ?? null,
      });
    } finally {
      setSimRunning(false);
    }
  };

  const onlineCount = state.devices.filter(
    (d) => d.status === 'online' || d.status === 'syncing'
  ).length;
  const avgBattery =
    state.devices.length > 0
      ? Math.round(
          state.devices.reduce((acc, d) => acc + d.batteryPct, 0) /
            state.devices.length
        )
      : 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="caption-5 uppercase tracking-[0.14em] text-teal-300/85">
            Edge Hardware Fleet
          </p>
          <h1 className="title-1 text-white mt-1">Device Management Hub</h1>
          <p className="body-6 text-slate-400 mt-1">
            Monitor vehicle-mounted camera, GPS, accelerometer, and gyroscope nodes across RR Nagar, or test telemetry ingestion via the built-in hardware simulator.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowRegisterModal(true)}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Register Device</span>
        </button>
      </div>

      {/* Fleet KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Registered Units</p>
          <p className="text-2xl font-semibold text-white rp-mono mt-1">
            {state.devices.length}
          </p>
          <p className="caption-5 text-slate-500 mt-0.5">Hardware-agnostic nodes</p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Active / Syncing</p>
          <p className="text-2xl font-semibold text-emerald-300 rp-mono mt-1">
            {onlineCount}
          </p>
          <p className="caption-5 text-slate-500 mt-0.5">Streaming over LTE/5G mock</p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Fleet Mean Battery</p>
          <p className="text-2xl font-semibold text-teal-200 rp-mono mt-1">
            {avgBattery}%
          </p>
          <p className="caption-5 text-slate-500 mt-0.5">Vehicle 12V + backup cell</p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Telemetry Samples</p>
          <p className="text-2xl font-semibold text-cyan-200 rp-mono mt-1">
            {state.sensorReadings.length}
          </p>
          <p className="caption-5 text-slate-500 mt-0.5">GPS + 6-axis IMU frames</p>
        </div>
      </div>

      {/* Clearly Labelled Hardware Telemetry Simulator */}
      <section className="rp-glass rounded-2xl p-5 border border-teal-300/25">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-300" aria-hidden="true" />
              <h2 className="title-3 text-white">
                Device Telemetry Simulator
              </h2>
              <span className="caption-5 text-amber-300/90">
                · Simulation Mode (Mock Hardware API Adapter)
              </span>
            </div>
            <p className="caption-4 text-slate-400">
              Generates realistic GPS coordinates, 3-axis accelerometer shock impulses, and gyroscope telemetry validated through{' '}
              <code className="rp-mono text-teal-200/90">POST /api/telemetry/batch</code>{' '}
              into the shared platform store.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <select
              aria-label="Select device to simulate"
              value={simDeviceId || state.devices[0]?.id || ''}
              onChange={(e) => setSimDeviceId(e.target.value)}
              className="rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-slate-100"
            >
              {state.devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.uniqueIdentifier})
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 caption-4 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={simInjectAnomaly}
                onChange={(e) => setSimInjectAnomaly(e.target.checked)}
                className="accent-teal-400"
              />
              <span>Inject Pothole Shock (&gt;1.0 G)</span>
            </label>

            <button
              type="button"
              disabled={simRunning}
              onClick={handleRunSimulation}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-teal-400/22 border border-teal-300/45 text-teal-50 hover:bg-teal-400/32 disabled:opacity-50 button-xsm"
            >
              <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{simRunning ? 'Streaming...' : 'Simulate Telemetry Batch'}</span>
            </button>
          </div>
        </div>

        {simResult && (
          <div className="mt-4 pt-3.5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 caption-4 text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
              <span>
                Ingested <strong className="rp-mono">{simResult.readingsAdded}</strong> sensor readings (Peak vertical impulse{' '}
                <strong className="rp-mono">{simResult.peakG} G</strong>).
                {simResult.incidentTitle
                  ? ` Flagged "${simResult.incidentTitle}".`
                  : ' Surface within nominal roughness envelope.'}
              </span>
            </div>
            {simResult.incidentId && (
              <Link
                to={`/twin?autostart=1&incident=${simResult.incidentId}`}
                className="inline-flex items-center gap-1.5 caption-4 text-teal-200 hover:text-teal-100 shrink-0"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>View Anomaly on 3D Twin</span>
              </Link>
            )}
          </div>
        )}
      </section>

      {/* One-time Provisioned Device API Key Notice (when connected to backend) */}
      {provisionedKey && (
        <section className="rounded-2xl p-5 bg-emerald-500/10 border border-emerald-400/40 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-300" aria-hidden="true" />
              <h2 className="title-3 text-white">
                Device API Key Provisioned ({provisionedKey.deviceName})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setProvisionedKey(null)}
              className="caption-5 text-slate-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <p className="caption-4 text-emerald-100/90">
            Save this <code className="rp-mono">X-Device-API-Key</code> now. The backend only stores its SHA-256 hash.
          </p>
          <pre className="rounded-xl bg-[#040911] border border-white/15 px-3.5 py-2.5 caption-4 rp-mono text-teal-200 overflow-x-auto">
            {provisionedKey.apiKey}
          </pre>
        </section>
      )}

      {/* Smartphone Browser Field Sensor Capture (Real GPS + 6-Axis IMU without dedicated hardware) */}
      <section className="rp-glass rounded-2xl p-5 border border-cyan-300/20">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-cyan-300" aria-hidden="true" />
              <h2 className="title-3 text-white">Smartphone Field Sensor Test</h2>
              <span className="caption-5 text-cyan-300/90">
                · Browser GPS + DeviceMotion ({isDemoMode ? 'Local Buffer' : 'Live FastAPI'})
              </span>
            </div>
            <p className="caption-4 text-slate-400">
              Test the hardware-independent ingestion pipeline directly from a phone browser without Raspberry Pi/ESP32 hardware. Captures live WGS84 GPS + 3-axis accelerometer/gyroscope frames into{' '}
              <code className="rp-mono text-teal-200/90">POST /api/telemetry/batch</code>.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {phoneActive ? (
              <button
                type="button"
                onClick={() => void stopSmartphoneCapture()}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-red-500/22 border border-red-400/45 text-red-100 hover:bg-red-500/32 button-xsm"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Stop Sensor Stream</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startSmartphoneCapture()}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-cyan-400/20 border border-cyan-300/45 text-cyan-50 hover:bg-cyan-400/30 button-xsm"
              >
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Start Smartphone Telemetry</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-3.5 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 caption-5 text-slate-300">
          <span>{phoneStatus}</span>
          <div className="flex items-center gap-4 rp-mono text-teal-200">
            <span>Samples sent: {phoneSamplesSent}</span>
            {phoneLiveFix && (
              <span>
                Fix: {phoneLiveFix.lat.toFixed(5)}, {phoneLiveFix.lng.toFixed(5)} · {phoneLiveFix.speedKmh} km/h · Z {phoneLiveFix.az} m/s²
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Fleet Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {state.devices.map((device) => {
          const statusColor =
            device.status === 'online'
              ? 'text-emerald-300'
              : device.status === 'syncing'
                ? 'text-cyan-300'
                : device.status === 'idle'
                  ? 'text-amber-300'
                  : 'text-slate-500';
          return (
            <div
              key={device.id}
              className="rp-glass rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-teal-300/30 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-teal-400/12 border border-teal-300/25 flex items-center justify-center shrink-0">
                    <Cpu className="w-5 h-5 text-teal-300" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="title-3 text-white">{device.name}</h3>
                      <span className={`caption-5 uppercase font-medium ${statusColor}`}>
                        · {device.status}
                      </span>
                    </div>
                    <p className="caption-5 text-slate-400 rp-mono mt-0.5">
                      {device.uniqueIdentifier} · {device.model} · FW {device.firmwareVersion}
                    </p>
                  </div>
                </div>

                <Link
                  to={`/devices/${device.id}`}
                  className="rounded-xl px-3 py-1.5 bg-white/[0.05] border border-white/12 text-teal-200 hover:bg-teal-400/18 hover:border-teal-300/35 caption-4 shrink-0 transition-colors"
                >
                  Inspect Telemetry
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-3 py-3 border-y border-white/8 caption-5">
                <div>
                  <span className="text-slate-500 block">Battery</span>
                  <span className="text-slate-100 rp-mono inline-flex items-center gap-1 mt-0.5">
                    <BatteryCharging className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
                    {device.batteryPct}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">GPS Fix</span>
                  <span className="text-slate-100 rp-mono inline-flex items-center gap-1 mt-0.5">
                    <Navigation className="w-3 h-3 text-cyan-300" aria-hidden="true" />
                    {device.latitude.toFixed(4)}, {device.longitude.toFixed(4)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Sampling / Speed</span>
                  <span className="text-slate-100 rp-mono inline-flex items-center gap-1 mt-0.5">
                    <Activity className="w-3 h-3 text-emerald-300" aria-hidden="true" />
                    {device.samplingHz} Hz · {device.vehicleSpeedKmh} km/h
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 caption-5 text-slate-400">
                <span>
                  Route: <strong className="text-slate-200 font-medium">{device.assignedRouteName}</strong>
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Camera className="w-3.5 h-3.5 text-teal-300/80" aria-hidden="true" />
                  Cam {device.sensors.camera ? 'On' : 'Off'} · GPS {device.sensors.gps ? 'On' : 'Off'} · IMU {device.sensors.accelerometer ? '6-Axis' : 'Off'}
                </span>
              </div>

              {device.activityHistory[0] && (
                <p className="caption-5 text-slate-500 truncate">
                  Last event: {device.activityHistory[0].event} — {device.activityHistory[0].detail}
                </p>
              )}
            </div>
          );
        })}
      </section>

      {/* Register Device Modal */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleRegisterSubmit}
            className="rp-glass rounded-2xl p-6 max-w-lg w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="title-3 text-white">Register Monitoring Device</h3>
                <p className="caption-5 text-slate-400">
                  Provisions node via POST /api/devices/register (mock adapter)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Device Name *</label>
                <input
                  required
                  type="text"
                  value={devName}
                  onChange={(e) => setDevName(e.target.value)}
                  placeholder="RRN Rover Unit 05"
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                />
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Unique Identifier *</label>
                <input
                  required
                  type="text"
                  value={devUid}
                  onChange={(e) => setDevUid(e.target.value)}
                  placeholder="RP-BLR-05"
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                />
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Hardware Model</label>
                <input
                  type="text"
                  value={devModel}
                  onChange={(e) => setDevModel(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                />
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Firmware Version</label>
                <input
                  type="text"
                  value={devFirmware}
                  onChange={(e) => setDevFirmware(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                />
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Assigned Route</label>
                <select
                  value={devRouteId}
                  onChange={(e) => setDevRouteId(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                >
                  {state.roads.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">IMU Sampling Rate (Hz)</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={devSamplingHz}
                  onChange={(e) => setDevSamplingHz(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="rounded-xl px-4 py-2 bg-white/[0.05] text-slate-300 button-xsm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl px-4 py-2 bg-teal-400/25 border border-teal-300/45 text-teal-50 button-xsm"
              >
                Register Node
              </button>
            </div>
          </form>
        </div>
      )}
    </motion.div>
  );
}
