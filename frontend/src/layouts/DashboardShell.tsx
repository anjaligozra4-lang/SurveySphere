import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  BarChart3,
  Bell,
  CheckCheck,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  FileBarChart2,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  PenSquare,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { apiFetch } from '@/api/client';
import { BrandMark } from '@/components/BrandMark';
import { LanguageSelector } from '@/components/LanguageSelector';
import { ThermalBackdrop } from '@/components/ThermalBackdrop';
import { ThemeQuickToggle } from '@/components/ThemeSwitcher';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/i18n/LanguageContext';
import type { TranslationKey } from '@/i18n/translations';
import type { UserRole } from '@/types/auth';

interface NavItem {
  labelKey: TranslationKey;
  to: string;
  icon: ReactNode;
}

interface NotificationEntry {
  id: string;
  type: string;
  title: string;
  body: string;
  is_read: boolean;
  link_url: string | null;
  created_at: string;
}

interface NotificationListResponse {
  items: NotificationEntry[];
  unread_count: number;
}

const ADMIN_NAV: NavItem[] = [
  { labelKey: 'nav.overview', to: '/admin/overview', icon: <LayoutDashboard className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.surveyStudio', to: '/admin/surveys', icon: <PenSquare className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.responses', to: '/admin/responses', icon: <ClipboardCheck className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.users', to: '/admin/users', icon: <Users className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.teams', to: '/admin/teams', icon: <UsersRound className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.tasks', to: '/admin/tasks', icon: <CheckSquare className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.liveTracking', to: '/admin/tracking', icon: <MapPin className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.analytics', to: '/admin/analytics', icon: <BarChart3 className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.reports', to: '/admin/reports', icon: <FileSpreadsheet className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.auditLogs', to: '/admin/audit-logs', icon: <ScrollText className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.settings', to: '/admin/settings', icon: <Settings className="h-4 w-4 shrink-0" /> },
];

const SUPERVISOR_NAV: NavItem[] = [
  { labelKey: 'nav.overview', to: '/supervisor/overview', icon: <LayoutDashboard className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.assignedSurveys', to: '/supervisor/surveys', icon: <ClipboardList className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.myTeam', to: '/supervisor/team', icon: <UsersRound className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.tasks', to: '/supervisor/tasks', icon: <CheckSquare className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.liveTracking', to: '/supervisor/tracking', icon: <MapPin className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.responseReview', to: '/supervisor/reviews', icon: <ShieldCheck className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.reports', to: '/supervisor/reports', icon: <FileBarChart2 className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.settings', to: '/supervisor/settings', icon: <Settings className="h-4 w-4 shrink-0" /> },
];

const WORKER_NAV: NavItem[] = [
  { labelKey: 'nav.overview', to: '/worker/overview', icon: <LayoutDashboard className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.myTasks', to: '/worker/tasks', icon: <CheckSquare className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.conductSurvey', to: '/worker/conduct', icon: <PenSquare className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.draftResponses', to: '/worker/drafts', icon: <ClipboardList className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.submissionHistory', to: '/worker/submissions', icon: <History className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.notifications', to: '/worker/notifications', icon: <Bell className="h-4 w-4 shrink-0" /> },
  { labelKey: 'nav.profile', to: '/worker/profile', icon: <UserCircle className="h-4 w-4 shrink-0" /> },
];

function getNavForRole(role: UserRole): NavItem[] {
  if (role === 'admin') return ADMIN_NAV;
  if (role === 'supervisor') return SUPERVISOR_NAV;
  return WORKER_NAV;
}

export function DashboardShell({ role }: { role: UserRole }) {
  const { user, logout } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const reduced = useReducedMotion();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(
    () => localStorage.getItem('surveysphere_sidebar_collapsed') === 'true'
  );

  const navItems = getNavForRole(role);
  const isWorker = role === 'field_worker';

  const { data: notifPayload } = useQuery({
    queryKey: ['shell-notifications'],
    queryFn: () =>
      apiFetch<NotificationListResponse | NotificationEntry[]>('/notifications').catch(() => ({
        items: [],
        unread_count: 0,
      })),
    refetchInterval: 30_000,
  });

  const notifications = Array.isArray(notifPayload)
    ? notifPayload
    : Array.isArray(notifPayload?.items)
      ? notifPayload.items
      : [];

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shell-notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const unreadCount =
    !Array.isArray(notifPayload) && typeof notifPayload?.unread_count === 'number'
      ? notifPayload.unread_count
      : notifications.filter((n) => !n.is_read).length;

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('surveysphere_sidebar_collapsed', String(next));
      return next;
    });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="relative min-h-screen flex text-[var(--ss-text-primary)]">
      {/* Visible thermal atmospheric layer behind translucent dashboard surfaces */}
      <ThermalBackdrop intensity="subtle" />

      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 bg-[var(--ss-bg-sidebar)] backdrop-blur-xl text-[var(--ss-text-on-nav)] border-r border-[var(--ss-border-nav)] transition-[width] duration-200 ${
          collapsed ? 'lg:w-[74px]' : 'lg:w-64'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--ss-border-nav)]">
          <BrandMark compact={collapsed} />
          <button
            type="button"
            onClick={toggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {!collapsed && (
          <div className="px-4 py-3 border-b border-[var(--ss-border-nav)]">
            <p className="font-mono text-[10px] uppercase tracking-widest opacity-60">Workspace</p>
            <p className="font-display text-sm font-semibold mt-0.5 capitalize">
              {role.replace('_', ' ')}
            </p>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              title={collapsed ? t(item.labelKey) : undefined}
              className={({ isActive }) =>
                `flex items-center ${collapsed ? 'justify-center px-2' : 'gap-3 px-3'} py-2.5 rounded-xl text-sm font-medium transition-all duration-150 ${
                  isActive
                    ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] font-semibold shadow-sm'
                    : 'text-[var(--ss-text-on-nav)] opacity-80 hover:bg-white/10 hover:opacity-100'
                }`
              }
            >
              {item.icon}
              {!collapsed && <span className="truncate">{t(item.labelKey)}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="p-3 border-t border-[var(--ss-border-nav)] space-y-2">
          {!collapsed && (
            <>
              <div className="text-xs opacity-90 truncate font-semibold">{user?.full_name}</div>
              <div className="font-mono text-[11px] opacity-60 truncate">{user?.email}</div>
            </>
          )}
          <div className={`flex items-center gap-2 pt-1 ${collapsed ? 'flex-col' : ''}`}>
            <ThemeQuickToggle onDarkNav />
            <button
              type="button"
              onClick={handleLogout}
              title={t('common.signOut')}
              className={`${collapsed ? 'w-full' : 'flex-1'} inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--ss-accent)] hover:text-[var(--ss-text-on-accent)] transition-colors`}
            >
              <LogOut className="h-3.5 w-3.5" />
              {!collapsed && <span>{t('common.signOut')}</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.18 }}
              className="fixed inset-0 bg-black/55 backdrop-blur-xs"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={reduced ? false : { x: '-100%' }}
              animate={{ x: 0 }}
              exit={reduced ? undefined : { x: '-100%' }}
              transition={{ duration: reduced ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-72 max-w-[85vw] bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] flex flex-col shadow-2xl"
            >
              <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--ss-border-nav)]">
                <BrandMark />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation"
                  className="p-2 rounded-lg hover:bg-white/10"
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
                      `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] font-semibold'
                          : 'opacity-85 hover:bg-white/10'
                      }`
                    }
                  >
                    {item.icon}
                    <span>{t(item.labelKey)}</span>
                  </NavLink>
                ))}
              </nav>
              <div className="p-4 border-t border-[var(--ss-border-nav)] flex items-center gap-2">
                <ThemeQuickToggle onDarkNav />
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-3 py-2 text-xs font-semibold"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{t('common.signOut')}</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Column (translucent shell so thermal layer shows cleanly) */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-[var(--ss-bg-surface)] backdrop-blur-xl border-b border-[var(--ss-border)] px-4 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface-solid)]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="lg:hidden">
              <BrandMark compact />
            </div>
            <span className="hidden sm:inline-block font-mono text-xs uppercase tracking-wider text-[var(--ss-text-muted)]">
              {role.replace('_', ' ')} Portal
            </span>
          </div>

          <div className="flex items-center gap-2.5 relative">
            <LanguageSelector compact />
            <ThemeQuickToggle />

            {/* Notification Center Button */}
            <button
              type="button"
              onClick={() => setNotifOpen((p) => !p)}
              aria-label="Open notifications"
              className="relative p-2 rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface-solid)] hover:border-[var(--ss-accent)] transition-colors"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-[#E06E5B] text-white font-mono text-[10px] font-bold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            <span className="hidden sm:inline-flex items-center gap-2 rounded-full bg-[var(--ss-bg-nav)] text-[var(--ss-text-on-nav)] px-3 py-1.5 text-xs font-medium border border-white/10">
              <span className="h-2 w-2 rounded-full bg-[var(--ss-accent)]" />
              {user?.full_name}
            </span>

            {/* Notification Popover */}
            <AnimatePresence>
              {notifOpen && (
                <motion.div
                  initial={reduced ? false : { opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduced ? undefined : { opacity: 0, y: 6, scale: 0.97 }}
                  transition={{ duration: 0.16 }}
                  className="absolute right-0 top-12 w-80 max-w-[90vw] rounded-2xl border border-[var(--ss-border-strong)] bg-[var(--ss-bg-surface-solid)] shadow-2xl p-4 z-50 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold">{t('common.notifications')}</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-[var(--ss-text-muted)] hover:text-[var(--ss-text-primary)]"
                    >
                      {t('common.close')}
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-[var(--ss-text-muted)] py-4 text-center">
                      No notifications yet.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {notifications.slice(0, 8).map((n) => (
                        <div
                          key={n.id}
                          className={`rounded-xl border p-2.5 text-xs space-y-1 ${
                            n.is_read
                              ? 'border-[var(--ss-border)] opacity-75'
                              : 'border-[var(--ss-accent)] bg-[var(--ss-accent-soft)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-bold">{n.title}</span>
                            {!n.is_read && (
                              <button
                                type="button"
                                onClick={() => markRead.mutate(n.id)}
                                title="Mark as read"
                                className="text-[11px] font-semibold text-[var(--ss-accent)] inline-flex items-center gap-0.5 shrink-0"
                              >
                                <CheckCheck className="h-3 w-3" />
                                Read
                              </button>
                            )}
                          </div>
                          <p className="text-[var(--ss-text-muted)]">{n.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        <main className={`flex-1 p-4 lg:p-8 min-w-0 ${isWorker ? 'pb-24 lg:pb-8' : ''}`}>
          <Outlet />
        </main>

        {/* Mobile-first quick bar for Field Workers */}
        {isWorker && (
          <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--ss-bg-nav)]/95 backdrop-blur-xl text-[var(--ss-text-on-nav)] border-t border-[var(--ss-border-nav)] grid grid-cols-4 h-16">
            {WORKER_NAV.slice(0, 4).map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-1 text-[11px] font-medium ${
                    isActive ? 'text-[var(--ss-accent)] font-bold' : 'opacity-75'
                  }`
                }
              >
                {item.icon}
                <span className="truncate max-w-[72px]">{t(item.labelKey).split(' ')[0]}</span>
              </NavLink>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
