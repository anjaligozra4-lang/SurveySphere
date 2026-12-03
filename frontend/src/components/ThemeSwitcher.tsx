import { Check, Moon, Sun } from 'lucide-react';
import { THEME_OPTIONS, useTheme } from '@/context/ThemeContext';

export function ThemeQuickToggle({ onDarkNav = false }: { onDarkNav?: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Switch color theme"
      title={`Switch to ${isDark ? 'Light' : 'Dark'} theme`}
      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-all duration-150 active:scale-[0.98] ${
        onDarkNav
          ? 'border-[var(--ss-border-nav)] text-[var(--ss-text-on-nav)] hover:bg-white/10'
          : 'border-[var(--ss-border)] bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] hover:border-[var(--ss-accent)]'
      }`}
    >
      {isDark ? <Sun className="h-3.5 w-3.5 text-[#E59E52]" /> : <Moon className="h-3.5 w-3.5" />}
      <span className="hidden sm:inline">{isDark ? 'Dark' : 'Light'}</span>
    </button>
  );
}

export function ThemeSelectorCards() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="grid sm:grid-cols-2 gap-4">
      {THEME_OPTIONS.map((option) => {
        const active = theme === option.id;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => setTheme(option.id)}
            aria-pressed={active}
            className={`text-left rounded-2xl border-2 p-4 transition-all duration-200 ${
              active
                ? 'border-[var(--ss-accent)] bg-[var(--ss-bg-surface)] shadow-md'
                : 'border-[var(--ss-border)] bg-[var(--ss-bg-surface-alt)] opacity-85 hover:opacity-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-display font-bold text-sm text-[var(--ss-text-primary)]">
                {option.name}
              </span>
              {active && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-2.5 py-0.5 text-[11px] font-bold">
                  <Check className="h-3 w-3" />
                  Active
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs text-[var(--ss-text-muted)]">{option.description}</p>
            <div className="mt-3 flex items-center gap-2 flex-wrap">
              {option.swatches.map((hex) => (
                <span
                  key={hex}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--ss-border)] px-2 py-0.5 text-[10px] font-mono bg-[var(--ss-bg-surface-solid)] text-[var(--ss-text-primary)]"
                >
                  <span
                    className="h-3 w-3 rounded-sm border border-black/15"
                    style={{ backgroundColor: hex }}
                  />
                  {hex}
                </span>
              ))}
            </div>
          </button>
        );
      })}
    </div>
  );
}
