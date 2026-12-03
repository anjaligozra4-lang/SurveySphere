import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, MapPin, Navigation, Radio, ShieldCheck, Users } from 'lucide-react';

/**
 * Illustrative product preview canvas for the landing page hero.
 * Explicitly badged as an illustrative simulation rather than live telemetry.
 */
export function HeroOperationsVisual() {
  const reduced = useReducedMotion();

  return (
    <div
      data-testid="hero-operations-visual"
      className="relative rounded-3xl border border-white/15 bg-[#0D1420]/82 backdrop-blur-2xl text-[#FAF7F2] p-5 shadow-2xl overflow-hidden"
    >
      {/* Top command header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-white/10">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#2CB8B3]" />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#FAF7F2]">
            Illustrative Operations Canvas
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E59E52]/15 border border-[#E59E52]/40 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#E59E52]">
          <Radio className="h-3 w-3" />
          Simulation Preview
        </span>
      </div>

      {/* Stylized vector zone canvas */}
      <div className="relative mt-3.5 rounded-2xl border border-white/10 bg-[#090F18]/90 p-3 overflow-hidden">
        <svg
          viewBox="0 0 420 225"
          role="img"
          aria-label="Illustrative survey operations canvas showing sample survey zone rings and coordinate nodes"
          className="w-full h-auto block"
        >
          <defs>
            <pattern id="ss-hero-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M 24 0 L 0 0 0 24"
                fill="none"
                stroke="#FAF7F2"
                strokeOpacity="0.06"
                strokeWidth="1"
              />
            </pattern>
            <radialGradient id="ss-zone-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#2CB8B3" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#2CB8B3" stopOpacity="0" />
            </radialGradient>
          </defs>

          <rect width="420" height="225" rx="10" fill="url(#ss-hero-grid)" />

          {/* Sample regional boundary contour */}
          <path
            d="M 46 66 L 130 34 L 228 42 L 314 36 L 372 86 L 350 166 L 254 194 L 136 186 L 60 138 Z"
            fill="#FAF7F2"
            fillOpacity="0.03"
            stroke="#7465A6"
            strokeOpacity="0.55"
            strokeWidth="1.5"
          />

          {/* Dispatch route preview */}
          <path
            d="M 122 86 L 224 102 L 306 140 M 224 102 L 298 66"
            fill="none"
            stroke="#2CB8B3"
            strokeOpacity="0.55"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />

          <circle cx="224" cy="102" r="56" fill="url(#ss-zone-glow)" />

          {/* Sample Zone A */}
          <circle
            cx="122"
            cy="86"
            r="28"
            fill="#2CB8B3"
            fillOpacity="0.12"
            stroke="#2CB8B3"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
          {/* Sample Zone B */}
          <circle
            cx="224"
            cy="102"
            r="36"
            fill="#E59E52"
            fillOpacity="0.14"
            stroke="#E59E52"
            strokeWidth="1.5"
          />
          {/* Sample Zone C */}
          <circle
            cx="306"
            cy="140"
            r="24"
            fill="#9586CA"
            fillOpacity="0.16"
            stroke="#9586CA"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />

          {/* Subtle pulse on primary node */}
          {!reduced && (
            <motion.circle
              cx="224"
              cy="102"
              r="14"
              fill="#2CB8B3"
              fillOpacity="0.28"
              animate={{ r: [10, 18, 10], opacity: [0.6, 0.12, 0.6] }}
              transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
            />
          )}
          <circle cx="224" cy="102" r="5.5" fill="#2CB8B3" stroke="#0A101B" strokeWidth="2" />
          <circle cx="122" cy="86" r="5" fill="#E59E52" stroke="#0A101B" strokeWidth="2" />
          <circle cx="306" cy="140" r="5" fill="#9586CA" stroke="#0A101B" strokeWidth="2" />
          <circle cx="298" cy="66" r="4.5" fill="#E06E5B" stroke="#0A101B" strokeWidth="2" />

          <g fontSize="9.5" fontWeight="600" fill="#FAF7F2">
            <text x="88" y="128" fillOpacity="0.85">
              Zone A · Sample
            </text>
            <text x="180" y="152" fillOpacity="0.95">
              Central Grid · Demo
            </text>
            <text x="270" y="178" fillOpacity="0.85">
              Sector 04 · Demo
            </text>
            <text x="260" y="54" fillOpacity="0.72">
              North Node
            </text>
          </g>
        </svg>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#FAF7F2]/70 border-t border-white/10 pt-2">
          <span className="inline-flex items-center gap-1.5">
            <Navigation className="h-3 w-3 text-[#2CB8B3]" />
            Illustrative Geofence Layout
          </span>
          <span className="text-[#E59E52]">Sample Radius: 250m</span>
        </div>
      </div>

      {/* Capabilities snapshot */}
      <div className="mt-3.5 grid grid-cols-3 gap-2.5 text-left">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[#FAF7F2]/65">
            <Users className="h-3.5 w-3.5 text-[#2CB8B3]" />
            <span>Portals</span>
          </div>
          <p className="mt-1 font-display text-sm font-bold">3 Roles</p>
          <p className="text-[10px] text-[#FAF7F2]/60">Admin · Sup · Field</p>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[#FAF7F2]/65">
            <MapPin className="h-3.5 w-3.5 text-[#E59E52]" />
            <span>Telemetry</span>
          </div>
          <p className="mt-1 font-display text-sm font-bold">Consent GPS</p>
          <p className="text-[10px] text-[#FAF7F2]/60">Shift-Scoped Only</p>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[#FAF7F2]/65">
            <ShieldCheck className="h-3.5 w-3.5 text-[#9586CA]" />
            <span>Verification</span>
          </div>
          <p className="mt-1 font-display text-sm font-bold">Explainable</p>
          <p className="text-[10px] text-[#FAF7F2]/60">Audited Scoring</p>
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#2CB8B3]" />
            Quality &amp; Sync Safeguards
          </span>
          <span className="font-mono text-[11px] text-[#E59E52]">Illustrative Metrics</span>
        </div>
        <div className="mt-2 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
          <motion.div
            initial={reduced ? { width: '84%' } : { width: '38%' }}
            animate={{ width: '84%' }}
            transition={{ duration: reduced ? 0 : 0.9, ease: 'easeOut' }}
            className="h-full rounded-full"
            style={{ background: 'linear-gradient(90deg, #2CB8B3, #E59E52)' }}
          />
        </div>
      </div>
    </div>
  );
}
