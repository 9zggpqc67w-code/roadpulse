import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  FileText,
  Globe,
  LayoutDashboard,
  LineChart,
  LogOut,
  MapPin,
  Menu,
  Route as RouteIcon,
  ScanSearch,
  Settings,
  SlidersHorizontal,
  Wrench,
  X,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { useRoadPulse } from '../../context/RoadPulseContext';
import { useVision } from '../../context/VisionContext';
import { ROLE_METADATA } from '../../services/authService';
import type { UserRole } from '../../types/roadpulse';
import {
  RP_EASE,
  RP_SPRING_MICRO,
  RP_SPRING_NAV,
} from '../../utils/motionPresets';

interface NavEntry {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  badgeCount?: number;
}

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/twin': 'Digital Twin',
  '/ai-lab': 'AI Detection Lab',
  '/ai-models': 'YOLOv8 Model Management',
  '/ai-analytics': 'AI Detection Analytics',
  '/data-centre': 'Data Centre',
  '/devices': 'Device Management Hub',
  '/surveys': 'Survey Management',
  '/roads': 'Road Inventory',
  '/incidents': 'Incident Management',
  '/analytics': 'Analytics',
  '/predictions': 'Predictive Maintenance',
  '/maintenance': 'Maintenance Management',
  '/reports': 'Reports',
  '/settings': 'Account & Platform Settings',
};

export function PlatformShell() {
  const { user, isDemoMode, canSwitchRole, switchRole, logout } = useAuth();
  const { healthSummary, state, activeZone } = useRoadPulse();
  const { analytics: visionAnalytics } = useVision();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const openMaintenanceCount = state.maintenanceRecords.filter(
    (m) => m.status !== 'verified' && m.status !== 'completed'
  ).length;

  const navItems: NavEntry[] = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/twin', label: 'Digital Twin', icon: Globe },
    {
      to: '/ai-lab',
      label: 'AI Detection Lab',
      icon: ScanSearch,
      badgeCount: visionAnalytics.pendingReview,
    },
    { to: '/ai-models', label: 'AI Models', icon: SlidersHorizontal },
    { to: '/ai-analytics', label: 'AI Analytics', icon: LineChart },
    { to: '/data-centre', label: 'Data Centre', icon: Database },
    { to: '/devices', label: 'Devices', icon: Cpu },
    { to: '/surveys', label: 'Surveys', icon: RouteIcon },
    { to: '/roads', label: 'Road Inventory', icon: MapPin },
    {
      to: '/incidents',
      label: 'Incidents',
      icon: AlertTriangle,
      badgeCount: healthSummary.criticalCount,
    },
    { to: '/analytics', label: 'Analytics', icon: BarChart3 },
    { to: '/predictions', label: 'Predictions', icon: Activity },
    {
      to: '/maintenance',
      label: 'Maintenance',
      icon: Wrench,
      badgeCount: openMaintenanceCount,
    },
    { to: '/reports', label: 'Reports', icon: FileText },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  const baseSegment = `/${location.pathname.split('/')[1] ?? 'dashboard'}`;
  const pageTitle = ROUTE_TITLES[baseSegment] ?? 'RoadPulse Platform';

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen w-full bg-[#040911] text-[#e6f1f5] flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        aria-label="Platform navigation"
        className={`no-print hidden lg:flex flex-col shrink-0 border-r border-white/10 bg-[#060c16]/95 transition-[width] duration-300 rp-transition sticky top-0 h-screen z-30 ${
          collapsed ? 'w-[72px]' : 'w-[244px]'
        }`}
      >
        {/* Brand header */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
          <Link
            to="/"
            className="flex items-center gap-2.5 min-w-0 focus-visible:outline-2 focus-visible:outline-teal-300 rounded-lg"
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
            {!collapsed && (
              <span className="title-3 text-white tracking-tight whitespace-nowrap truncate">
                RoadPulse
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors focus-visible:outline-2 focus-visible:outline-teal-300"
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Navigation Links */}
        <LayoutGroup id="rp-sidebar-nav">
          <nav className="flex-1 overflow-y-auto rp-scroll py-3 px-2.5 space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    `relative flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 ${
                      isActive
                        ? 'text-teal-100'
                        : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <motion.span
                          layoutId="rp-sidebar-active"
                          transition={RP_SPRING_NAV}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-xl bg-teal-400/14 border border-teal-300/30"
                        />
                      )}
                      <Icon
                        className={`relative z-10 w-4 h-4 shrink-0 ${
                          isActive ? 'text-teal-300' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      {!collapsed && (
                        <span className="relative z-10 flex-1 truncate whitespace-nowrap">
                          {item.label}
                        </span>
                      )}
                      {!collapsed &&
                      typeof item.badgeCount === 'number' &&
                      item.badgeCount > 0 ? (
                        <span className="relative z-10 caption-5 rp-mono text-slate-300">
                          {item.badgeCount}
                        </span>
                      ) : null}
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </LayoutGroup>

        {/* Bottom Demo User & Quick Role Switch */}
        <div className="p-3 border-t border-white/10 space-y-2.5 shrink-0">
          {!collapsed && user && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-teal-400/16 border border-teal-300/30 flex items-center justify-center caption-3 rp-mono text-teal-200 shrink-0">
                  {user.avatarInitials}
                </div>
                <div className="min-w-0">
                  <p className="caption-3 text-white truncate">{user.name}</p>
                  <p className="caption-5 text-slate-400 truncate">
                    {ROLE_METADATA[user.role].label} · {isDemoMode ? 'Demo' : 'Verified'}
                  </p>
                </div>
              </div>
              {canSwitchRole && (
                <>
                  <label htmlFor="sidebar-role-switch" className="sr-only">
                    Switch demonstration user role
                  </label>
                  <select
                    id="sidebar-role-switch"
                    value={user.role}
                    onChange={(e) => switchRole(e.target.value as UserRole)}
                    className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-2.5 py-1.5 caption-5 text-slate-200 focus:outline-none focus:border-teal-300/45"
                  >
                    <option value="administrator" className="bg-[#08101c]">
                      Role: Administrator (Demo)
                    </option>
                    <option value="field-operator" className="bg-[#08101c]">
                      Role: Field operator (Demo)
                    </option>
                    <option value="maintenance-engineer" className="bg-[#08101c]">
                      Role: Maintenance engineer (Demo)
                    </option>
                    <option value="viewer" className="bg-[#08101c]">
                      Role: Viewer (Demo)
                    </option>
                  </select>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 rounded-lg px-2.5 py-2 caption-4 text-slate-400 hover:text-white hover:bg-white/[0.05] transition-colors focus-visible:outline-2 focus-visible:outline-teal-300"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="no-print fixed inset-0 z-50 lg:hidden bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          >
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.28, ease: RP_EASE }}
              onClick={(e) => e.stopPropagation()}
              className="w-[264px] h-full bg-[#060c16] border-r border-white/10 flex flex-col"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-white/10">
                <span className="title-3 text-white">RoadPulse</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-2 rounded-lg text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium ${
                          isActive
                            ? 'bg-teal-400/14 text-teal-100 border border-teal-300/30'
                            : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Clean Contextual Top Breadcrumb Bar */}
        <header className="no-print sticky top-0 z-20 h-16 px-4 md:px-8 border-b border-white/10 bg-[#050b14]/92 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/8"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                {activeZone.name}
              </span>
              <span aria-hidden="true" className="text-slate-600 hidden sm:inline">
                /
              </span>
              <h1 className="title-3 text-white truncate">{pageTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline caption-5 text-slate-400 whitespace-nowrap">
              {user
                ? `${ROLE_METADATA[user.role].label} · ${isDemoMode ? 'Demo mode' : 'Cloud API'}`
                : isDemoMode
                  ? 'Demo workspace'
                  : 'Cloud workspace'}
            </span>
            <motion.div whileTap={{ scale: 0.97 }} transition={RP_SPRING_MICRO}>
              <Link
                to="/twin?autostart=1"
                className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 bg-teal-400/16 border border-teal-300/35 text-teal-100 hover:bg-teal-400/24 button-xsm whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-teal-300"
              >
                <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Open Digital Twin</span>
              </Link>
            </motion.div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 px-4 py-6 md:px-8 md:py-7 max-w-[1440px] w-full mx-auto">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: RP_EASE }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
    </div>
  );
}
