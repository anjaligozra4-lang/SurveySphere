import { motion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  MapPin,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { BrandMark } from '@/components/BrandMark';
import { roleHomePath, useAuth } from '@/context/AuthContext';

export default function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-[#F2F0E9] text-[#0B3048]">
      {/* Navigation Bar */}
      <header className="sticky top-0 z-30 bg-[#0B3048] text-[#F2F0E9] border-b border-[#F2F0E9]/15">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/">
            <BrandMark />
          </Link>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#F2F0E9]/85">
            <a href="#features" className="hover:text-[#B9F12F] transition-colors">
              Survey Studio
            </a>
            <a href="#tracking" className="hover:text-[#B9F12F] transition-colors">
              Field Tracking
            </a>
            <a href="#smart-questions" className="hover:text-[#B9F12F] transition-colors">
              Smart Questions
            </a>
            <a href="#analytics" className="hover:text-[#B9F12F] transition-colors">
              Analytics
            </a>
            <a href="#how-it-works" className="hover:text-[#B9F12F] transition-colors">
              How It Works
            </a>
          </nav>
          <Link
            to={user ? roleHomePath(user.role) : '/login'}
            className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] px-4 py-2 text-sm font-semibold text-[#0B3048] hover:opacity-95 transition-opacity"
          >
            <span>{user ? 'Open Dashboard' : 'Sign In'}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <section className="bg-[#0B3048] text-[#F2F0E9] py-20 lg:py-28">
        <div className="max-w-7xl mx-auto px-6 grid lg:grid-cols-12 gap-12 items-center">
          <motion.div
            initial={{ opacity: 1, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="lg:col-span-7"
          >
            <span className="inline-flex items-center gap-2 rounded-full border border-[#B9F12F]/40 bg-[#B9F12F]/10 px-3.5 py-1 text-xs font-semibold text-[#B9F12F]">
              Intelligent Survey Management & Field Operations
            </span>
            <h1 className="mt-5 text-4xl sm:text-5xl font-bold tracking-tight leading-tight">
              Design Smarter Surveys. Coordinate Field Teams in Real Time.
            </h1>
            <p className="mt-5 text-lg text-[#F2F0E9]/80 max-w-2xl leading-relaxed">
              SurveySphere brings dynamic form building, AI-assisted question design, offline-ready
              mobile data collection, consent-based live workforce tracking, and explainable quality
              verification into one unified operations platform.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to={user ? roleHomePath(user.role) : '/login'}
                className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] px-6 py-3 text-sm font-semibold text-[#0B3048] hover:opacity-95"
              >
                <span>{user ? 'Go to Workspace' : 'Access Your Portal'}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#how-it-works"
                className="inline-flex items-center gap-2 rounded-lg border border-[#F2F0E9]/30 px-6 py-3 text-sm font-medium text-[#F2F0E9] hover:border-[#B9F12F] hover:text-[#B9F12F] transition-colors"
              >
                See How It Works
              </a>
            </div>
          </motion.div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-[#F2F0E9] text-[#0B3048] p-6 shadow-xl border border-[#0B3048]/10 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#0B3048]/10 pb-3">
                <span className="text-sm font-bold">Operational Command Snapshot</span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-xs font-semibold bg-[#B9F12F] px-2.5 py-0.5 rounded-full">
                  Live Ready
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#0B3048]/10 p-3.5">
                  <p className="text-xs text-[#0B3048]/70">Question Types</p>
                  <p className="text-2xl font-bold mt-1">16+</p>
                </div>
                <div className="rounded-xl border border-[#0B3048]/10 p-3.5">
                  <p className="text-xs text-[#0B3048]/70">Role Portals</p>
                  <p className="text-2xl font-bold mt-1">3 Roles</p>
                </div>
                <div className="rounded-xl border border-[#0B3048]/10 p-3.5">
                  <p className="text-xs text-[#0B3048]/70">Offline Collection</p>
                  <p className="text-sm font-semibold mt-1 flex items-center gap-1.5">
                    <WifiOff className="h-4 w-4" /> Auto-Sync
                  </p>
                </div>
                <div className="rounded-xl border border-[#0B3048]/10 p-3.5">
                  <p className="text-xs text-[#0B3048]/70">Quality Assurance</p>
                  <p className="text-sm font-semibold mt-1 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" /> Verified
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Survey Management Features */}
      <section id="features" className="py-16 lg:py-20 max-w-7xl mx-auto px-6">
        <div className="max-w-2xl">
          <span className="text-xs font-bold uppercase tracking-wider text-[#0B3048]/70">
            Survey Management
          </span>
          <h2 className="mt-2 text-3xl font-bold">Built for Complex Field Questionnaires</h2>
          <p className="mt-3 text-[#0B3048]/80">
            Author structured surveys with conditional skip logic, strict validation, bulk imports
            from spreadsheets or documents, and immutable version control.
          </p>
        </div>

        <div className="mt-10 grid md:grid-cols-3 gap-6">
          <div className="rounded-2xl bg-[#F2F0E9] border border-[#0B3048]/15 p-6 shadow-sm">
            <ClipboardList className="h-6 w-6 text-[#0B3048]" />
            <h3 className="mt-4 text-lg font-bold">Dynamic Survey Studio</h3>
            <p className="mt-2 text-sm text-[#0B3048]/80">
              Drag-and-drop sections, 16 field-ready question types, conditional visibility, and
              live desktop or mobile previews before publishing.
            </p>
          </div>
          <div id="tracking" className="rounded-2xl bg-[#F2F0E9] border border-[#0B3048]/15 p-6 shadow-sm">
            <MapPin className="h-6 w-6 text-[#0B3048]" />
            <h3 className="mt-4 text-lg font-bold">Consent-Based Workforce Tracking</h3>
            <p className="mt-2 text-sm text-[#0B3048]/80">
              Monitor authorized work sessions on live interactive maps, configure survey zone
              boundaries, and receive timely geofence alerts.
            </p>
          </div>
          <div id="smart-questions" className="rounded-2xl bg-[#F2F0E9] border border-[#0B3048]/15 p-6 shadow-sm">
            <Sparkles className="h-6 w-6 text-[#0B3048]" />
            <h3 className="mt-4 text-lg font-bold">AI Smart Questions</h3>
            <p className="mt-2 text-sm text-[#0B3048]/80">
              Generate tailored questions, simplify phrasing, detect bias, and translate surveys
              across English, Hindi, and Punjabi with human approval.
            </p>
          </div>
        </div>
      </section>

      {/* Analytics & Quality Section */}
      <section id="analytics" className="py-16 bg-[#0B3048] text-[#F2F0E9]">
        <div className="max-w-7xl mx-auto px-6 grid md:grid-cols-2 gap-10 items-center">
          <div>
            <span className="inline-block rounded-full bg-[#B9F12F] px-3 py-1 text-xs font-bold text-[#0B3048]">
              Analytics & Verification
            </span>
            <h2 className="mt-4 text-3xl font-bold">
              Verified Field Data You Can Act On Immediately
            </h2>
            <p className="mt-3 text-[#F2F0E9]/80">
              Every submission passes explainable quality checks before entering executive reports
              and exports. Supervisors review flagged items with full audit trails.
            </p>
            <ul className="mt-6 space-y-3 text-sm">
              {[
                'Explainable quality scores with deterministic & anomaly flags',
                'Correction request workflow directly back to field workers',
                'Grounded AI executive summaries tied strictly to real counts',
                'CSV, Excel, and PDF exports filtered by survey, team, and date',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-[#B9F12F] shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-[#F2F0E9]/20 bg-[#F2F0E9]/5 p-8">
            <BarChart3 className="h-8 w-8 text-[#B9F12F]" />
            <h3 className="mt-4 text-xl font-bold">Three Tailored Operational Dashboards</h3>
            <div className="mt-5 space-y-3 text-sm">
              <div className="rounded-xl bg-[#F2F0E9]/10 p-4">
                <span className="font-bold text-[#B9F12F]">Admin:</span> Organization governance,
                user & team management, Survey Studio, tracking oversight, and audit logs.
              </div>
              <div className="rounded-xl bg-[#F2F0E9]/10 p-4">
                <span className="font-bold text-[#B9F12F]">Supervisor:</span> Team coordination,
                smart task recommendations, live map monitoring, and response verification.
              </div>
              <div className="rounded-xl bg-[#F2F0E9]/10 p-4">
                <span className="font-bold text-[#B9F12F]">Field Worker:</span> Mobile-first task
                queue, offline form collection, consent tracking control, and sync status.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="py-16 lg:py-20 max-w-7xl mx-auto px-6">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-3xl font-bold">How SurveySphere Works</h2>
          <p className="mt-2 text-[#0B3048]/80">
            From questionnaire design to verified field insights in four structured steps.
          </p>
        </div>
        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            ['01', 'Design & Publish', 'Build forms manually, import spreadsheets, or use AI Smart Questions, then lock immutable versions.'],
            ['02', 'Assign Teams & Tasks', 'Allocate surveys to supervisors and dispatch geo-located tasks with priority deadlines.'],
            ['03', 'Collect Online or Offline', 'Field workers capture responses, media, and GPS coordinates reliably even in low-connectivity zones.'],
            ['04', 'Verify & Report', 'Review flagged entries, request corrections when needed, and export executive reports.'],
          ].map(([step, title, desc]) => (
            <div key={step} className="rounded-2xl border border-[#0B3048]/15 p-6 bg-[#F2F0E9]">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0B3048] text-xs font-bold text-[#B9F12F]">
                {step}
              </span>
              <h3 className="mt-4 font-bold text-lg">{title}</h3>
              <p className="mt-2 text-sm text-[#0B3048]/80">{desc}</p>
            </div>
          ))}
        </div>

        <div className="mt-14 rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-8 lg:p-10 flex flex-col md:flex-row items-center justify-between gap-6">
          <div>
            <h3 className="text-2xl font-bold">Ready to launch your field operations?</h3>
            <p className="mt-1 text-sm text-[#F2F0E9]/80">
              Sign in with your organization credentials to access your role dashboard.
            </p>
          </div>
          <Link
            to={user ? roleHomePath(user.role) : '/login'}
            className="inline-flex items-center gap-2 rounded-lg bg-[#B9F12F] px-6 py-3 text-sm font-bold text-[#0B3048]"
          >
            <span>{user ? 'Open Dashboard' : 'Sign In Now'}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#0B3048]/15 py-8 px-6 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#0B3048]/70">
        <BrandMark />
        <p>© {new Date().getFullYear()} SurveySphere. All rights reserved.</p>
      </footer>
    </div>
  );
}
