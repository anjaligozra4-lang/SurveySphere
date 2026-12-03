export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className="h-9 w-9 rounded-xl flex items-center justify-center shadow-sm border border-white/15 shrink-0"
        style={{
          background:
            'linear-gradient(135deg, #0D1B2A 0%, #0F8B8D 65%, #E59E52 120%)',
        }}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#FAF7F2]" fill="none">
          <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.8" strokeOpacity="0.85" />
          <path
            d="M12 6.5V12L15.8 14.2"
            stroke="#FAF7F2"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2.2" fill="#E59E52" />
        </svg>
      </div>
      {!compact && (
        <span className="font-display font-bold tracking-tight text-lg whitespace-nowrap">
          <span>Survey</span>
          <span
            className="ml-1 px-1.5 py-0.5 rounded-md text-xs font-semibold align-middle"
            style={{
              backgroundColor: 'var(--ss-accent)',
              color: 'var(--ss-text-on-accent)',
            }}
          >
            Sphere
          </span>
        </span>
      )}
    </div>
  );
}
