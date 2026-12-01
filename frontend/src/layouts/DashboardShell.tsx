import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  FileBarChart2,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  PenSquare,
  ScrollText,
  Settings,
  ShieldCheck,
  Sun,
  UserCircle,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import type { UserRole } from '@/types/auth';

interface NavItem {
  label: string;
  to: string;
  icon: ReactNode;
}

const ADMIN_NAV: NavItem[] = [
  { label: 'Overview', to: '/admin/overview', icon: <LayoutDashboard className="h-4 w-4" /> },
  { label: 'Survey Studio', to: '/admin/surveys', icon: <PenSquare className="h-4 w-4" /> },
  { label: 'Responses', to: '/admin/responses', icon: <ClipboardCheck className="h-4 w-4" /> },
  { label: 'Users', to: '/admin/users', icon: <Users className="h-4 w-4" /> },
  { label: 'Teams', to: '/admin/teams', icon: <UsersRound className="h-4 w-4" /> },
  { label: 'Tasks', to: '/admin/tasks', icon: <CheckSquare className="h-4 w-4" /> },
  { label: 'Live Tracking', to: '/admin/tracking', icon: <MapPin className="h-4 w-4" /> },
  { label: 'Analytics', to: '/admin/analytics', icon: <BarChart3 className="h-4 w-4" /> },
  { label: 'Reports', to: '/admin/reports', icon: <FileSpreadsheet className="h-4 w-4" /> },
  { label: 'Audit Logs', to: '/admin/audit-logs', icon: <ScrollText className="h-4 w-4" /> },
  { label: 'Settings', to: '/admin/settings', icon: <Settings className="h-4 w-4" /> },
];

const SUPERVISOR_NAV: NavItem[] = [
  { label: 'Overview', to: '/supervisor/overview', icon: <LayoutDashboard className="h-4 w-4" /> },
  { label: 'Assigned Surveys', to: '/supervisor/surveys', icon: <ClipboardList className="h-4 w-4" /> },
  { label: 'My Team', to: '/supervisor/team', icon: <UsersRound className="h-4 w-4" /> },
  { label: 'Tasks', to: '/supervisor/tasks', icon: <CheckSquare className="h-4 w-4" /> },
  { label: 'Live Tracking', to: '/supervisor/tracking', icon: <MapPin className="h-4 w-4" /> },
  { label: 'Response Review', to: '/supervisor/reviews', icon: <ShieldCheck className="h-4 w-4" /> },
  { label: 'Reports', to: '/supervisor/reports', icon: <FileBarChart2 className="h-4 w-4" /> },
  { label: 'Settings', to: '/supervisor/settings', icon: <Settings className="h-4 w-4" /> },
];

const WORKER_NAV: NavItem[] = [
  { label: 'Overview', to: '/worker/overview', icon: <LayoutDashboard className="h-4 w-4" /> },
  { label: 'My Tasks', to: '/worker/tasks', icon: <CheckSquare className="h-4 w-4" /> },
  { label: 'Conduct Survey', to: '/worker/conduct', icon: <PenSquare className="h-4 w-4" /> },
  { label: 'Draft Responses', to: '/worker/drafts', icon: <ClipboardList className="h-4 w-4" /> },
  { label: 'Submission History', to: '/worker/submissions', icon: <History className="h-4 w-4" /> },
  { label: 'Notifications', to: '/worker/notifications', icon: <Bell className="h-4 w-4" /> },
  { label: 'Profile', to: '/worker/profile', icon: <UserCircle className="h-4 w-4" /> },
];

function getNavForRole(role: UserRole): NavItem[] {
  if (role === 'admin') return ADMIN_NAV;
  if (role === 'supervisor') return SUPERVISOR_NAV;
  return WORKER_NAV;
}

export function DashboardShell({ role }: { role: UserRole }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = getNavForRole(role);
  const isWorker = role === 'field_worker';

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-[#F2F0E9] dark:bg-[#0B3048] text-[#0B3048] dark:text-[#F2F0E9]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-[#0B3048] text-[#F2F0E9] border-r border-[#F2F0E9]/15">
        <div className="h-16 px-5 flex items-center justify-between border-b border-[#F2F0E9]/15">
          <BrandMark />
        </div>
        <div className="px-4 py-3 border-b border-[#F2F0E9]/10">
          <p className="text-xs uppercase tracking-wider text-[#F2F0E9]/60">Workspace</p>
          <p className="text-sm font-semibold mt-0.5 capitalize">{role.replace('_', ' ')}</p>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-[#B9F12F] text-[#0B3048]'
                    : 'text-[#F2F0E9]/85 hover:bg-[#F2F0E9]/10 hover:text-[#F2F0E9]'
                }`
              }
            >
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="p-4 border-t border-[#F2F0E9]/15 space-y-2">
          <div className="text-xs text-[#F2F0E9]/70 truncate">{user?.full_name}</div>
          <div className="text-xs text-[#F2F0E9]/50 truncate">{user?.email}</div>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#F2F0E9]/20 px-2.5 py-2 text-xs font-medium hover:bg-[#F2F0E9]/10"
            >
              {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F2F0E9]/10 px-2.5 py-2 text-xs font-medium hover:bg-[#B9F12F] hover:text-[#0B3048] transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B3048]/60"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#0B3048] text-[#F2F0E9] flex flex-col">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[#F2F0E9]/15">
              <BrandMark />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
                className="p-2 rounded-lg hover:bg-[#F2F0E9]/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-[#B9F12F] text-[#0B3048]'
                        : 'text-[#F2F0E9]/85 hover:bg-[#F2F0E9]/10'
                    }`
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
            <div className="p-4 border-t border-[#F2F0E9]/15 flex items-center gap-2">
              <button
                type="button"
                onClick={toggleTheme}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#F2F0E9]/20 px-3 py-2 text-xs font-medium"
              >
                {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#B9F12F] text-[#0B3048] px-3 py-2 text-xs font-semibold"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Logout</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-[#F2F0E9] dark:bg-[#0B3048] border-b border-[#0B3048]/15 dark:border-[#F2F0E9]/15 px-4 lg:px-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-lg border border-[#0B3048]/20 dark:border-[#F2F0E9]/20"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="lg:hidden">
              <BrandMark compact />
            </div>
            <span className="hidden sm:inline-block text-sm font-medium text-[#0B3048]/70 dark:text-[#F2F0E9]/70 capitalize">
              {role.replace('_', ' ')} Portal
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex items-center gap-2 rounded-full bg-[#0B3048] dark:bg-[#F2F0E9]/10 text-[#F2F0E9] px-3 py-1 text-xs font-medium">
              <span className="h-2 w-2 rounded-full bg-[#B9F12F]" />
              {user?.full_name}
            </span>
          </div>
        </header>

        <main className={`flex-1 p-4 lg:p-8 ${isWorker ? 'pb-24 lg:pb-8' : ''}`}>
          <Outlet />
        </main>

        {/* Mobile-first quick bar for Field Workers */}
        {isWorker && (
          <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0B3048] text-[#F2F0E9] border-t border-[#F2F0E9]/15 grid grid-cols-4 h-16">
            {WORKER_NAV.slice(0, 4).map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                    isActive ? 'text-[#B9F12F]' : 'text-[#F2F0E9]/80'
                  }`
                }
              >
                {item.icon}
                <span className="truncate max-w-[72px]">{item.label.split(' ')[0]}</span>
              </NavLink>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
