import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Camera,
  Cpu,
  Database,
  Globe,
  MapPin,
  Radar,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { MapLibreDigitalTwin } from '../components/MapLibreDigitalTwin';
import { DEFAULT_LAYER_CONTROLS } from '../data/rrNagarData';
import { useRoadPulse } from '../context/RoadPulseContext';
import {
  AnimatedCounter,
  HolographicTextReveal,
} from '../components/motion/MotionPrimitives';
import {
  RP_EASE,
  RP_SPRING_MICRO,
  RP_SPRING_NAV,
} from '../utils/motionPresets';

type SensorTab = 'camera' | 'gps' | 'vibration';

const SENSOR_SPECS: Record<
  SensorTab,
  {
    title: string;
    subtitle: string;
    detail: string;
    metrics: { label: string; value: string }[];
    samplePayload: string;
  }
> = {
  camera: {
    title: 'Optical Road Surface Capture',
    subtitle: 'Downward-angled computer vision frames',
    detail:
      'Vehicle-mounted optical sensors capture road surface frames synchronized with GPS coordinates whenever vibration thresholds trigger, documenting potholes, alligator cracking, and edge delamination.',
    metrics: [
      { label: 'Capture trigger', value: 'IMU threshold + interval' },
      { label: 'Defect classes', value: '6 pavement categories' },
      { label: 'Evidence link', value: 'Anchored to WGS84 pin' },
    ],
    samplePayload:
      'imageUrl: "capture_rrn_0842.jpg" · category: "pothole" · confidence: 97.4%',
  },
  gps: {
    title: 'Precision WGS84 Localization',
    subtitle: 'Corridor snapping and spatial deduplication',
    detail:
      'Continuous GNSS positioning maps every sample onto real OpenStreetMap road alignments around RNSIT, Dr. Vishnuvardhan Road, and Channasandra—while supporting global GPS uploads anywhere on Earth.',
    metrics: [
      { label: 'Coordinate datum', value: 'WGS84 decimal degrees' },
      { label: 'Corridor snapping', value: 'Real OSM road geometry' },
      { label: 'Duplicate guard', value: '18 m spatial radius' },
    ],
    samplePayload:
      'latitude: 12.90179 · longitude: 77.51838 · speed: 31.2 km/h',
  },
  vibration: {
    title: '6-Axis IMU & Roughness Profiling',
    subtitle: 'Accelerometer X/Y/Z and gyroscope telemetry',
    detail:
      'High-frequency 50 Hz accelerometer and gyroscope streams measure vertical axle shock (Z-axis peak G) and chassis pitch deflection to estimate International Roughness Index (IRI) before surface failure becomes hazardous.',
    metrics: [
      { label: 'Sampling rate', value: '25–50 Hz continuous' },
      { label: 'Vertical baseline', value: '9.81 m/s² nominal Z' },
      { label: 'Roughness output', value: 'IRI m/km index' },
    ],
    samplePayload:
      'accZ: 19.42 m/s² · gyroX: 4.2 deg/s · estimatedIRI: 6.8 m/km',
  },
};

const WORKFLOW_STEPS = [
  {
    index: '01',
    title: 'Edge Capture & Simulation',
    detail:
      'Vehicle-mounted RoadPulse nodes (or the built-in device simulator) log synchronized GPS tracks, optical frames, and 6-axis IMU vibrations.',
    route: '/devices',
    cta: 'Explore Device Hub',
  },
  {
    index: '02',
    title: 'Ingestion & Validation',
    detail:
      'Upload CSV or JSON survey files in the Data Centre to map fields, verify WGS84 bounds, catch duplicates, and commit records into IndexedDB.',
    route: '/data-centre',
    cta: 'Open Data Centre',
  },
  {
    index: '03',
    title: 'Holographic 3D Digital Twin',
    detail:
      'Every verified or imported defect immediately renders over real Esri satellite imagery and glowing OpenStreetMap 3D buildings around RNSIT, Channasandra, or any searched location worldwide.',
    route: '/twin?autostart=1',
    cta: 'Launch Digital Twin',
  },
  {
    index: '04',
    title: 'Predictive Maintenance',
    detail:
      'Forecast 30, 90, and 180-day pavement deterioration, dispatch repair crews, track costs, and verify before-and-after road restoration.',
    route: '/predictions',
    cta: 'View Predictions',
  },
];

export function LandingPage() {
  const { state, healthSummary } = useRoadPulse();
  const [activeSensor, setActiveSensor] = useState<SensorTab>('camera');
  const [activeStep, setActiveStep] = useState(0);

  const sensor = SENSOR_SPECS[activeSensor];

  return (
    <div className="min-h-screen w-full bg-[#040911] text-[#e6f1f5] overflow-x-hidden">
      {/* 3-Zone Top Bar Contract */}
      <header className="fixed top-0 inset-x-0 z-40 h-16 px-5 md:px-10 flex items-center justify-between gap-8 bg-[#040911]/75 border-b border-white/10">
        <Link
          to="/"
          className="flex items-center gap-2.5 text-white title-3 tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-teal-300 rounded-lg"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-teal-300 shrink-0"
          >
            <path
              d="M2.5 13h4.2l2.6-6.8 4.4 11.6 2.7-4.8h5.1"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>RoadPulse</span>
        </Link>

        <nav
          aria-label="Landing navigation"
          className="hidden md:flex items-center gap-7 text-sm text-slate-300"
        >
          <a
            href="#sensing"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Sensing
          </a>
          <a
            href="#workflow"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            How it works
          </a>
          <a
            href="#capabilities"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Capabilities
          </a>
          <Link
            to="/twin?autostart=1"
            className="hover:text-teal-200 transition-colors whitespace-nowrap shrink-0"
          >
            Digital Twin
          </Link>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/login"
            className="px-3.5 py-2 rounded-xl button-xsm text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Login
          </Link>
          <motion.div whileTap={{ scale: 0.97 }} transition={RP_SPRING_MICRO}>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm whitespace-nowrap shrink-0 transition-colors"
            >
              <span>Launch Platform</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </motion.div>
        </div>
      </header>

      {/* Hero Section powered by the REAL interactive 3D RR Nagar Digital Twin */}
      <section className="relative min-h-[92vh] w-full flex items-end md:items-center pt-20 pb-16 overflow-hidden">
        {/* Live 3D MapLibre + Three.js background foundation */}
        <div className="absolute inset-0 z-0 pointer-events-none">
          <MapLibreDigitalTwin
            mode="digital-twin"
            roads={state.roads}
            incidents={state.incidents}
            controls={{
              ...DEFAULT_LAYER_CONTROLS,
              fogIntensity: 0.85,
              buildingOutlineIntensity: 1.15,
            }}
            selectedIncident={null}
            onSelectIncident={() => {}}
            flyoverActive={true}
            onStopFlyover={() => {}}
            cameraCommand={null}
            skipIntro={true}
            onIntroUpdate={() => {}}
          />
          {/* Measured dark gradient scrim for crisp 4.5:1 text legibility */}
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(100deg, rgba(4,9,17,0.92) 0%, rgba(4,9,17,0.72) 45%, rgba(4,9,17,0.32) 100%), linear-gradient(180deg, rgba(4,9,17,0.55) 0%, rgba(4,9,17,0.12) 45%, rgba(4,9,17,0.96) 100%)',
            }}
          />
        </div>

        <div className="relative z-10 max-w-[1280px] w-full mx-auto px-5 md:px-10 py-10">
          <div className="max-w-2xl space-y-6">
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: RP_EASE }}
              className="caption-4 rp-mono text-teal-300/90"
            >
              RNSIT · Channasandra, Rajarajeshwari Nagar, Bengaluru · Intelligent Road Monitoring
            </motion.p>

            <HolographicTextReveal
              as="h1"
              text="See beyond the surface."
              delay={0.08}
              stagger={0.07}
              className="heading-3 sm:heading-1 text-white"
            />

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.22, ease: RP_EASE }}
              className="text-base md:text-lg leading-relaxed text-slate-300 max-w-xl"
            >
              RoadPulse unifies vehicle-mounted road sensing, real-time 3D urban
              digital twins, validated survey ingestion, and predictive
              maintenance workflows into one infrastructure intelligence platform.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.3, ease: RP_EASE }}
              className="flex flex-wrap items-center gap-3 pt-2"
            >
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-2 rounded-xl px-5 py-3 bg-teal-400/22 border border-teal-300/45 text-teal-50 hover:bg-teal-400/32 button-sm whitespace-nowrap transition-colors"
              >
                <span>Launch Platform</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <Link
                to="/twin"
                className="inline-flex items-center gap-2 rounded-xl px-5 py-3 rp-glass text-slate-100 hover:border-teal-300/40 button-sm whitespace-nowrap transition-colors"
              >
                <Globe className="w-4 h-4 text-teal-300" aria-hidden="true" />
                <span>Explore 3D Digital Twin</span>
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-slate-300 hover:text-white button-sm whitespace-nowrap transition-colors"
              >
                <span>Demo Login</span>
              </Link>
            </motion.div>

            {/* Live KPI proof strip tied directly to shared store */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.4, ease: RP_EASE }}
              className="grid grid-cols-2 sm:grid-cols-4 gap-5 pt-6 border-t border-white/12 max-w-xl"
            >
              <div>
                <p className="caption-5 text-slate-400">Network Health</p>
                <p className="heading-5 text-teal-200 mt-0.5">
                  <AnimatedCounter value={healthSummary.healthIndex} decimals={1} />
                </p>
              </div>
              <div>
                <p className="caption-5 text-slate-400">Monitored Span</p>
                <p className="heading-5 text-white mt-0.5">
                  <AnimatedCounter
                    value={healthSummary.monitoredKm}
                    decimals={1}
                    suffix=" km"
                  />
                </p>
              </div>
              <div>
                <p className="caption-5 text-slate-400">Active Incidents</p>
                <p className="heading-5 text-white mt-0.5">
                  <AnimatedCounter value={state.incidents.length} />
                </p>
              </div>
              <div>
                <p className="caption-5 text-slate-400">Edge Nodes (Sim)</p>
                <p className="heading-5 text-white mt-0.5">
                  <AnimatedCounter value={state.devices.length} />
                </p>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Section 2: Interactive Camera, GPS & Vibration Sensing Architecture */}
      <section
        id="sensing"
        className="max-w-[1280px] mx-auto px-5 md:px-10 py-20 border-t border-white/10 space-y-10"
      >
        <div className="max-w-2xl space-y-3">
          <p className="caption-4 rp-mono text-teal-300/90">
            Multi-sensor road intelligence
          </p>
          <h2 className="heading-3 text-white">
            Camera, GPS, and vibration sensing working in concert
          </h2>
          <p className="body-6 text-slate-400">
            Inspect how RoadPulse combines visual classification, precision
            geolocalization, and 6-axis motion telemetry to turn everyday vehicle
            passes into quantitative pavement diagnostics.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <LayoutGroup id="landing-sensor-tabs">
            <div className="lg:col-span-4 flex flex-col gap-2.5">
              {(
                [
                  { id: 'camera', label: '01. Optical Camera', sub: 'Surface defect capture', icon: Camera },
                  { id: 'gps', label: '02. Precision GPS', sub: 'WGS84 corridor alignment', icon: MapPin },
                  { id: 'vibration', label: '03. Vibration & Gyroscope', sub: '50 Hz roughness profiling', icon: Activity },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeSensor === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveSensor(tab.id)}
                    className={`relative text-left rounded-2xl p-4 border transition-colors ${
                      active
                        ? 'border-teal-300/40 bg-teal-400/10 text-white'
                        : 'border-white/10 bg-white/[0.02] text-slate-300 hover:bg-white/[0.04]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="landing-sensor-highlight"
                        transition={RP_SPRING_NAV}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-2xl border border-teal-300/45 pointer-events-none"
                      />
                    )}
                    <div className="flex items-start gap-3">
                      <Icon
                        className={`w-5 h-5 mt-0.5 shrink-0 ${
                          active ? 'text-teal-300' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <div>
                        <p className="title-3 text-white">{tab.label}</p>
                        <p className="caption-5 text-slate-400 mt-0.5">
                          {tab.sub}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>

          <div className="lg:col-span-8 rounded-2xl rp-glass p-6 md:p-8 flex flex-col justify-between">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeSensor}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: RP_EASE }}
                className="space-y-6"
              >
                <div className="space-y-2">
                  <p className="caption-4 text-teal-300">{sensor.subtitle}</p>
                  <h3 className="heading-5 text-white">{sensor.title}</h3>
                  <p className="body-6 text-slate-300 leading-relaxed">
                    {sensor.detail}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4 border-y border-white/10">
                  {sensor.metrics.map((m) => (
                    <div key={m.label}>
                      <p className="caption-5 text-slate-400">{m.label}</p>
                      <p className="title-4 text-white mt-1">{m.value}</p>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl bg-[#040911] border border-white/10 px-4 py-3 caption-4 rp-mono text-teal-200/90 overflow-x-auto">
                  {sensor.samplePayload}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </section>

      {/* Section 3: Interactive How RoadPulse Works Pipeline */}
      <section
        id="workflow"
        className="max-w-[1280px] mx-auto px-5 md:px-10 py-20 border-t border-white/10 space-y-10"
      >
        <div className="max-w-2xl space-y-3">
          <p className="caption-4 rp-mono text-teal-300/90">
            End-to-end operational pipeline
          </p>
          <h2 className="heading-3 text-white">How RoadPulse works</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {WORKFLOW_STEPS.map((step, idx) => {
            const active = activeStep === idx;
            return (
              <button
                key={step.index}
                type="button"
                onClick={() => setActiveStep(idx)}
                className={`text-left rounded-2xl p-5 border transition-colors flex flex-col justify-between gap-4 ${
                  active
                    ? 'bg-teal-400/12 border-teal-300/40'
                    : 'bg-white/[0.02] border-white/10 hover:bg-white/[0.04]'
                }`}
              >
                <div className="space-y-2">
                  <span className="caption-4 rp-mono text-teal-300">
                    {step.index}
                  </span>
                  <h3 className="title-3 text-white">{step.title}</h3>
                  <p className="caption-5 text-slate-400 leading-relaxed">
                    {step.detail}
                  </p>
                </div>
                <Link
                  to={step.route}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1.5 caption-4 text-teal-200 hover:text-white"
                >
                  <span>{step.cta}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 4: Asymmetric Platform Capabilities Bento */}
      <section
        id="capabilities"
        className="max-w-[1280px] mx-auto px-5 md:px-10 py-20 border-t border-white/10 space-y-10"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-xl space-y-2">
            <p className="caption-4 rp-mono text-teal-300/90">
              Platform architecture
            </p>
            <h2 className="heading-3 text-white">
              Built for urban infrastructure teams
            </h2>
          </div>
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-2 caption-3 text-teal-200 hover:text-white whitespace-nowrap"
          >
            <span>Open Operations Dashboard</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-7 rounded-2xl rp-glass p-6 space-y-4">
            <Database className="w-5 h-5 text-teal-300" aria-hidden="true" />
            <h3 className="title-2 text-white">
              Data Management Centre with real CSV & JSON validation
            </h3>
            <p className="body-6 text-slate-300 leading-relaxed">
              Drag and drop GPS logs, accelerometer batches, or survey spreadsheets
              through a nine-step mapping and validation workflow. Verified records
              persist in IndexedDB and plot automatically onto the 3D digital twin.
            </p>
            <Link
              to="/data-centre"
              className="inline-flex items-center gap-1.5 caption-4 text-teal-300 hover:text-teal-100"
            >
              <span>Open Data Centre</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="md:col-span-5 rounded-2xl rp-glass p-6 space-y-4">
            <Cpu className="w-5 h-5 text-teal-300" aria-hidden="true" />
            <h3 className="title-2 text-white">Hardware-ready Device Hub</h3>
            <p className="body-6 text-slate-300 leading-relaxed">
              Manage future RoadPulse edge devices, inspect 6-axis IMU charts and
              camera captures, and test ingestion via the built-in telemetry
              simulator.
            </p>
            <Link
              to="/devices"
              className="inline-flex items-center gap-1.5 caption-4 text-teal-300 hover:text-teal-100"
            >
              <span>Inspect Devices</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="md:col-span-5 rounded-2xl rp-glass p-6 space-y-4">
            <Radar className="w-5 h-5 text-teal-300" aria-hidden="true" />
            <h3 className="title-2 text-white">
              Transparent Predictive Maintenance
            </h3>
            <p className="body-6 text-slate-300 leading-relaxed">
              Evaluate 30, 90, and 180-day deterioration projections with explicit
              factor weighting across IRI roughness, defect density, traffic load,
              and vibration pressure.
            </p>
            <Link
              to="/predictions"
              className="inline-flex items-center gap-1.5 caption-4 text-teal-300 hover:text-teal-100"
            >
              <span>View Forecast</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="md:col-span-7 rounded-2xl rp-glass p-6 space-y-4">
            <Wrench className="w-5 h-5 text-teal-300" aria-hidden="true" />
            <h3 className="title-2 text-white">
              Closed-loop Surveys, Incidents, Maintenance & Reporting
            </h3>
            <p className="body-6 text-slate-300 leading-relaxed">
              Dispatch surveys, verify or merge detected defects, track repair
              budgets with before-and-after inspection photos, and export CSV,
              JSON, or printable reports from one unified datastore.
            </p>
            <div className="flex flex-wrap gap-4 pt-1">
              <Link
                to="/incidents"
                className="inline-flex items-center gap-1.5 caption-4 text-teal-300 hover:text-teal-100"
              >
                <span>Incidents</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                to="/maintenance"
                className="inline-flex items-center gap-1.5 caption-4 text-teal-300 hover:text-teal-100"
              >
                <span>Maintenance</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                to="/reports"
                className="inline-flex items-center gap-1.5 caption-4 text-teal-300 hover:text-teal-100"
              >
                <span>Reports</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-white/10 py-10 px-5 md:px-10 max-w-[1280px] mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 caption-5 text-slate-400">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-teal-300/80" aria-hidden="true" />
          <span>
            RoadPulse Infrastructure Platform · RNSIT, Channasandra, Bengaluru ·
            Local IndexedDB Prototype
          </span>
        </div>
        <div className="flex items-center gap-5">
          <Link to="/dashboard" className="hover:text-white transition-colors">
            Dashboard
          </Link>
          <Link to="/twin?autostart=1" className="hover:text-white transition-colors">
            Digital Twin
          </Link>
          <Link to="/login" className="hover:text-white transition-colors">
            Demo Login
          </Link>
        </div>
      </footer>
    </div>
  );
}
