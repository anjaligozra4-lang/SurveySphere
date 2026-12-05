import { Globe } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '@/i18n/translations';

export function LanguageSelector({
  compact = false,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  const { language, setLanguage, t } = useLanguage();

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      <Globe className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
      <select
        aria-label={t('common.language')}
        data-testid="language-selector"
        value={language}
        onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
        className={`rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] font-medium focus:outline-none focus:ring-2 focus:ring-[var(--ss-accent)] ${
          compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-xs'
        }`}
      >
        {SUPPORTED_LANGUAGES.map((opt) => (
          <option key={opt.code} value={opt.code}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
