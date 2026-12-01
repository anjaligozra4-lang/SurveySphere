export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0B3048] border border-[#F2F0E9]/20">
        <span className="h-3.5 w-3.5 rounded-full border-2 border-[#F2F0E9] flex items-center justify-center">
          <span className="h-1.5 w-1.5 rounded-full bg-[#B9F12F]" />
        </span>
      </span>
      {!compact && (
        <span className="text-lg font-bold tracking-tight">
          Survey<span className="text-[#B9F12F] bg-[#0B3048] px-1.5 py-0.5 rounded ml-0.5">Sphere</span>
        </span>
      )}
    </div>
  );
}
