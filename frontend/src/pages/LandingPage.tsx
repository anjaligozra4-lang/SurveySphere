import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Compass,
  Layers,
  MapPin,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { BrandMark } from '@/components/BrandMark';
import { HeroOperationsVisual } from '@/components/HeroOperationsVisual';
import { LanguageSelector } from '@/components/LanguageSelector';
import { ThermalBackdrop } from '@/components/ThermalBackdrop';
import { ThemeQuickToggle } from '@/components/ThemeSwitcher';
import { roleHomePath, useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/i18n/LanguageContext';

export default function LandingPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const reduced = useReducedMotion();

  const revealProps = reduced
    ? {}
    : {
        initial: { y: 12 },
        whileInView: { y: 0 },
        viewport: { once: true, amount: 0.1 },
        transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] as const },
      };

  return (
    <div className="relative min-h-screen text-[var(--ss-text-primary)]">
      {/* Top Sticky Navigation */}
      <header className="sticky top-0 z-30 bg-[#0A111C]/90 backdrop-blur-xl text-[#FAF7F2] border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/">
            <BrandMark />
          </Link>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#FAF7F2]/78">
            <a href="#features" className="hover:text-[#2CB8B3] transition-colors">
              {t('landing.nav.studio')}
            </a>
            <a href="#tracking" className="hover:text-[#2CB8B3] transition-colors">
              {t('landing.nav.tracking')}
            </a>
            <a href="#smart-questions" className="hover:text-[#2CB8B3] transition-colors">
              {t('landing.nav.smartQuestions')}
            </a>
            <a href="#analytics" className="hover:text-[#2CB8B3] transition-colors">
              {t('landing.nav.analytics')}
            </a>
            <a href="#how-it-works" className="hover:text-[#2CB8B3] transition-colors">
              {t('landing.nav.workflow')}
            </a>
          </nav>
          <div className="flex items-center gap-2.5">
            <LanguageSelector compact />
            <ThemeQuickToggle onDarkNav />
            <Link
              to={user ? roleHomePath(user.role) : '/login'}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] px-4 py-2 text-sm font-bold text-[#091318] transition-colors"
            >
              <span>{user ? 'Open Dashboard' : t('common.signIn')}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Atmospheric Thermal Hero */}
      <section className="relative overflow-hidden bg-[#0A101B] text-[#FAF7F2] py-16 lg:py-24 border-b border-white/10">
        <ThermalBackdrop intensity="cinematic" />

        {/* Soft directional atmospheric highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/3 h-80 w-80 rounded-full blur-3xl opacity-25"
          style={{ background: 'radial-gradient(circle, #E59E52, transparent 70%)' }}
        />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-12 items-center">
          <motion.div
            initial={reduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduced ? 0 : 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7"
          >
            <span className="inline-flex items-center gap-2 rounded-full border border-[#2CB8B3]/40 bg-[#2CB8B3]/10 px-3.5 py-1 font-mono text-[11px] font-semibold text-[#2CB8B3]">
              Intelligent Survey &amp; Field Operations Platform
            </span>
            <h1 className="mt-5 font-display text-4xl sm:text-5xl lg:text-[3.25rem] font-bold tracking-tight leading-[1.12]">
              {t('landing.hero.title')}
            </h1>
            <p className="mt-5 text-base sm:text-lg text-[#FAF7F2]/78 max-w-2xl leading-relaxed">
              SurveySphere unifies dynamic form authoring, regional geofence planning, offline-safe
              mobile collection, consent-based live workforce tracking, and explainable quality
              auditing in one cohesive operations suite.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to={user ? roleHomePath(user.role) : '/login'}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] px-6 py-3 text-sm font-bold text-[#091318] transition-all shadow-lg shadow-[#2CB8B3]/20"
              >
                <span>{user ? 'Open Dashboard' : t('landing.hero.ctaPrimary')}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#features"
                className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/[0.04] px-6 py-3 text-sm font-semibold text-[#FAF7F2] hover:border-[#2CB8B3] hover:text-[#2CB8B3] transition-colors"
              >
                {t('landing.hero.ctaSecondary')}
              </a>
            </div>
          </motion.div>

          <motion.div
            initial={reduced ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduced ? 0 : 0.45, delay: reduced ? 0 : 0.08 }}
            className="lg:col-span-5"
          >
            <HeroOperationsVisual />
          </motion.div>
        </div>
      </section>

      {/* Core Platform Features */}
      <section id="features" className="py-16 lg:py-20 bg-[var(--ss-bg-page)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <motion.div {...revealProps} className="max-w-2xl">
            <span className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--ss-accent)]">
              Platform Capabilities
            </span>
            <h2 className="mt-2 font-display text-3xl font-bold">
              Built for Complex Field Questionnaires &amp; Teams
            </h2>
            <p className="mt-3 text-[var(--ss-text-muted)]">
              Author structured surveys with conditional skip rules, bulk imports from spreadsheets
              or documents, immutable versioning, and verified field governance.
            </p>
          </motion.div>

          <div className="mt-10 grid md:grid-cols-3 gap-6">
            <motion.div {...revealProps} className="ss-glass rounded-2xl p-6 space-y-3">
              <div className="h-10 w-10 rounded-xl bg-[var(--ss-accent-soft)] text-[var(--ss-accent)] flex items-center justify-center">
                <ClipboardList className="h-5 w-5" />
              </div>
              <h3 className="font-display text-lg font-bold">Dynamic Survey Studio</h3>
              <p className="text-sm text-[var(--ss-text-muted)] leading-relaxed">
                Three-panel authoring studio with drag-and-drop reordering, conditional logic,
                live mobile/desktop preview, and immutable version locking.
              </p>
            </motion.div>

            <motion.div
              {...revealProps}
              id="tracking"
              className="ss-glass rounded-2xl p-6 space-y-3"
            >
              <div className="h-10 w-10 rounded-xl bg-[#E59E52]/15 text-[#D98A3C] flex items-center justify-center">
                <MapPin className="h-5 w-5" />
              </div>
              <h3 className="font-display text-lg font-bold">Consent-Based Workforce Tracking</h3>
              <p className="text-sm text-[var(--ss-text-muted)] leading-relaxed">
                Monitor active field shifts on interactive maps with circular or polygon survey
                zones, GPS accuracy thresholds, route trails, and stale-signal safeguards.
              </p>
            </motion.div>

            <motion.div
              {...revealProps}
              id="smart-questions"
              className="ss-glass rounded-2xl p-6 space-y-3"
            >
              <div className="h-10 w-10 rounded-xl bg-[#7465A6]/15 text-[var(--ss-violet)] flex items-center justify-center">
                <Sparkles className="h-5 w-5" />
              </div>
              <h3 className="font-display text-lg font-bold">AI Smart Questions</h3>
              <p className="text-sm text-[var(--ss-text-muted)] leading-relaxed">
                Draft relevant questions, refine clarity, detect leading phrasing, and translate
                surveys across English, Hindi, and Punjabi with explicit human approval.
              </p>
            </motion.div>
          </div>

          {/* Product Benefits Strip */}
          <motion.div
            {...revealProps}
            className="mt-8 grid sm:grid-cols-3 gap-4 text-xs"
          >
            {[
              {
                icon: <WifiOff className="h-4 w-4 text-[var(--ss-accent)]" />,
                title: 'Offline Collection Queue',
                desc: 'Capture drafts and responses reliably even in low-connectivity districts.',
              },
              {
                icon: <Compass className="h-4 w-4 text-[#D98A3C]" />,
                title: 'Accuracy-Aware Geofencing',
                desc: 'Evaluates zone boundaries alongside reported GPS accuracy so noisy fixes never trigger unfair alerts.',
              },
              {
                icon: <Layers className="h-4 w-4 text-[var(--ss-violet)]" />,
                title: 'Audit-Ready Governance',
                desc: 'Every role action, consent record, and verification decision is logged with timestamps.',
              },
            ].map((b) => (
              <div
                key={b.title}
                className="rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] p-4 flex items-start gap-3"
              >
                <div className="mt-0.5 shrink-0">{b.icon}</div>
                <div>
                  <p className="font-bold text-sm">{b.title}</p>
                  <p className="mt-1 text-[var(--ss-text-muted)]">{b.desc}</p>
                </div>
              </div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* Analytics & Verification Section */}
      <section
        id="analytics"
        className="py-16 bg-[#0D1420] text-[#FAF7F2] border-y border-white/10"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid md:grid-cols-2 gap-10 items-center">
          <motion.div {...revealProps}>
            <span className="inline-block rounded-full bg-[#2CB8B3]/15 border border-[#2CB8B3]/40 px-3 py-1 font-mono text-[11px] font-semibold text-[#2CB8B3]">
              Analytics &amp; Verification
            </span>
            <h2 className="mt-4 font-display text-3xl font-bold">
              Verified Field Data You Can Act On Immediately
            </h2>
            <p className="mt-3 text-[#FAF7F2]/75">
              Submissions pass deterministic rule checks and statistical outlier screening before
              entering operational dashboards and exports.
            </p>
            <ul className="mt-6 space-y-3 text-sm">
              {[
                'Explainable quality scores with clear rule & statistical flags',
                'Direct correction-request workflow back to assigned field workers',
                'Geographic coverage visualization filtered by team and survey',
                'CSV, Excel, and PDF reports scoped strictly by role permissions',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-[#2CB8B3] shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </motion.div>

          <motion.div
            {...revealProps}
            className="rounded-3xl border border-white/12 bg-white/[0.04] p-7 space-y-4"
          >
            <div className="flex items-center justify-between">
              <BarChart3 className="h-7 w-7 text-[#E59E52]" />
              <span className="font-mono text-[11px] text-[#FAF7F2]/60">
                Role-Isolated Dashboards
              </span>
            </div>
            <h3 className="font-display text-xl font-bold">Three Tailored Operational Portals</h3>
            <div className="space-y-3 text-sm">
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                <span className="font-bold text-[#2CB8B3]">Admin Control Center:</span>{' '}
                Organization metrics, user &amp; team management, Survey Studio, tracking
                oversight, and audit trails.
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                <span className="font-bold text-[#E59E52]">Supervisor Hub:</span> Team workload
                balancing, smart task recommendations, live map oversight, and response verification.
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                <span className="font-bold text-[#9586CA]">Field Worker Companion:</span>{' '}
                Smartphone-first task queue, offline survey form, consent-gated GPS banner, and sync
                status.
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Role-Based Workflow */}
      <section id="how-it-works" className="py-16 lg:py-20 bg-[var(--ss-bg-page)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <motion.div {...revealProps} className="text-center max-w-2xl mx-auto">
            <h2 className="font-display text-3xl font-bold">How SurveySphere Works</h2>
            <p className="mt-2 text-[var(--ss-text-muted)]">
              From survey authoring to verified operational reports in four structured steps.
            </p>
          </motion.div>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              [
                '01',
                'Design & Publish',
                'Author forms in the 3-panel Studio, import existing questionnaires, and publish immutable versions.',
              ],
              [
                '02',
                'Assign Teams & Zones',
                'Allocate surveys to supervisors and dispatch geo-located tasks with clear instructions.',
              ],
              [
                '03',
                'Collect Online or Offline',
                'Field workers submit structured responses and consent-gated GPS updates reliably anywhere.',
              ],
              [
                '04',
                'Verify & Export',
                'Review quality alerts, approve verified entries, and generate CSV, Excel, or PDF reports.',
              ],
            ].map(([step, title, desc]) => (
              <motion.div
                key={step}
                {...revealProps}
                className="ss-glass rounded-2xl p-6 space-y-3"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0D1B2A] font-mono text-xs font-bold text-[#2CB8B3]">
                  {step}
                </span>
                <h3 className="font-display font-bold text-lg">{title}</h3>
                <p className="text-sm text-[var(--ss-text-muted)] leading-relaxed">{desc}</p>
              </motion.div>
            ))}
          </div>

          <motion.div
            {...revealProps}
            className="mt-14 rounded-3xl bg-[#0D1420] text-[#FAF7F2] border border-white/10 p-8 lg:p-10 flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl"
          >
            <div>
              <h3 className="font-display text-2xl font-bold">
                Ready to launch your field operations?
              </h3>
              <p className="mt-1 text-sm text-[#FAF7F2]/72">
                Sign in with your organization credentials to open your role workspace.
              </p>
            </div>
            <Link
              to={user ? roleHomePath(user.role) : '/login'}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] px-6 py-3 text-sm font-bold text-[#091318] transition-colors shrink-0"
            >
              <span>{user ? 'Open Dashboard' : 'Sign In Now'}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </motion.div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[var(--ss-border)] bg-[var(--ss-bg-base)] py-8 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--ss-text-muted)]">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span className="hidden sm:inline opacity-60">·</span>
            <span className="hidden sm:inline">
              Privacy-first workforce tracking &amp; survey verification
            </span>
          </div>
          <p className="font-mono">© {new Date().getFullYear()} SurveySphere. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
