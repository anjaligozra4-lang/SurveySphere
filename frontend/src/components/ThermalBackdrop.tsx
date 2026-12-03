import { useEffect, useState } from 'react';
import { useTheme } from '@/context/ThemeContext';

/**
 * GPU-friendly atmospheric thermal background with diffused radial gradients,
 * slow organic drift, subtle grain texture, and automatic pause on tab hide or
 * prefers-reduced-motion.
 */
export function ThermalBackdrop({
  intensity = 'subtle',
}: {
  intensity?: 'cinematic' | 'subtle';
}) {
  const { theme } = useTheme();
  const [hidden, setHidden] = useState(
    typeof document !== 'undefined' ? document.hidden : false
  );

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const isCinematic = intensity === 'cinematic';
  const isDark = theme === 'dark' || isCinematic;

  const baseBg = isCinematic
    ? '#0A101B'
    : theme === 'dark'
      ? '#0C1017'
      : '#F2EDE4';

  const blobOpacity = isCinematic ? 0.58 : isDark ? 0.24 : 0.22;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 overflow-hidden -z-10 ${
        hidden ? 'ss-thermal-paused' : ''
      }`}
      style={{ backgroundColor: baseBg }}
    >
      {/* Top-left Midnight Navy -> Muted Violet */}
      <div
        className="ss-thermal-blob-a absolute -top-[18%] -left-[12%] h-[62vw] w-[62vw] max-h-[680px] max-w-[680px] rounded-full blur-3xl"
        style={{
          opacity: blobOpacity,
          background: isDark
            ? 'radial-gradient(circle at 35% 35%, rgba(116,101,166,0.75), rgba(13,27,42,0.55) 55%, transparent 75%)'
            : 'radial-gradient(circle at 35% 35%, rgba(116,101,166,0.42), rgba(15,139,141,0.28) 58%, transparent 78%)',
        }}
      />

      {/* Bottom-right Atmospheric Amber -> Soft Coral */}
      <div
        className="ss-thermal-blob-b absolute -bottom-[20%] -right-[10%] h-[58vw] w-[58vw] max-h-[640px] max-w-[640px] rounded-full blur-3xl"
        style={{
          opacity: blobOpacity,
          background: isDark
            ? 'radial-gradient(circle at 60% 60%, rgba(229,158,82,0.72), rgba(224,110,91,0.46) 52%, transparent 75%)'
            : 'radial-gradient(circle at 60% 60%, rgba(217,138,60,0.42), rgba(224,110,91,0.3) 55%, transparent 78%)',
        }}
      />

      {/* Center-right Restrained Teal Diffusion */}
      <div
        className="ss-thermal-blob-a absolute top-[22%] right-[18%] h-[44vw] w-[44vw] max-h-[500px] max-w-[500px] rounded-full blur-3xl"
        style={{
          opacity: blobOpacity * 0.72,
          background: isDark
            ? 'radial-gradient(circle, rgba(44,184,179,0.52), transparent 70%)'
            : 'radial-gradient(circle, rgba(15,139,141,0.34), transparent 70%)',
        }}
      />

      {/* Fine SVG noise / film grain overlay */}
      <svg className="absolute inset-0 h-full w-full opacity-[0.045] mix-blend-overlay">
        <filter id="ss-grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.82"
            numOctaves="3"
            stitchTiles="stitch"
          />
        </filter>
        <rect width="100%" height="100%" filter="url(#ss-grain)" />
      </svg>
    </div>
  );
}
