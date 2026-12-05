import { useState, type FormEvent } from 'react';
import { Bot, Loader2, MessageSquare, RefreshCw, Send, Trash2, X } from 'lucide-react';
import { apiFetch, ApiError } from '@/api/client';
import { LanguageSelector } from '@/components/LanguageSelector';
import { useLanguage } from '@/i18n/LanguageContext';
import type { SupportedLanguage } from '@/i18n/translations';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

interface SupportChatResponse {
  reply: string;
  language: SupportedLanguage;
  source: 'llm' | 'knowledge_base';
}

export function SupportChatbot() {
  const { language, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `${Date.now()}-u`,
      role: 'user',
      content: trimmed,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setErrorMsg(null);
    setLastFailedPrompt(null);
    setLoading(true);

    try {
      const res = await apiFetch<SupportChatResponse>('/ai/support-chat', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          message: trimmed,
          language,
          history: messages.slice(-10).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-a`,
          role: 'assistant',
          content: res.reply,
        },
      ]);
    } catch (err) {
      setLastFailedPrompt(trimmed);
      setErrorMsg(err instanceof ApiError ? err.message : t('chat.error'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="fixed bottom-4 right-4 z-50">
      {open ? (
        <div
          data-testid="support-chatbot-panel"
          className="w-[min(92vw,370px)] rounded-2xl border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] text-[var(--ss-text-primary)] shadow-2xl flex flex-col overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#0D1B2A] text-white border-b border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              <Bot className="h-4 w-4 text-teal-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">{t('chat.title')}</p>
                <p className="text-[10px] text-white/65 truncate">{t('chat.subtitle')}</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <LanguageSelector compact />
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setMessages([]);
                    setErrorMsg(null);
                  }}
                  aria-label={t('common.clear')}
                  title={t('common.clear')}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-white/80"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t('common.close')}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white/80"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="p-3 h-72 overflow-y-auto space-y-2.5 text-xs bg-[var(--ss-bg-page)]">
            <div className="rounded-xl bg-[var(--ss-bg-surface)] border border-[var(--ss-border)] p-2.5 leading-relaxed">
              {t('chat.welcome')}
            </div>

            {messages.length === 0 && (
              <div className="flex flex-wrap gap-1.5">
                {(['chat.suggestion.tasks', 'chat.suggestion.gps', 'chat.suggestion.offline'] as const).map(
                  (k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => void sendMessage(t(k))}
                      className="text-left rounded-lg border border-[var(--ss-border)] bg-[var(--ss-bg-surface)] px-2.5 py-1.5 text-[11px] hover:border-[var(--ss-accent)] transition-colors"
                    >
                      {t(k)}
                    </button>
                  )
                )}
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl px-3 py-2 leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-6 bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)]'
                    : 'mr-4 bg-[var(--ss-bg-surface)] border border-[var(--ss-border)]'
                }`}
              >
                {m.content}
              </div>
            ))}

            {loading && (
              <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ss-text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t('common.loading')}
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-400 flex items-center justify-between gap-2">
                <span>{errorMsg}</span>
                {lastFailedPrompt && (
                  <button
                    type="button"
                    onClick={() => void sendMessage(lastFailedPrompt)}
                    className="inline-flex items-center gap-1 font-semibold underline shrink-0"
                  >
                    <RefreshCw className="h-3 w-3" />
                    {t('common.retry')}
                  </button>
                )}
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-2.5 border-t border-[var(--ss-border)] bg-[var(--ss-bg-surface)] flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('chat.placeholder')}
              aria-label={t('chat.placeholder')}
              className="flex-1 rounded-xl border border-[var(--ss-border)] bg-[var(--ss-bg-page)] px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--ss-accent)]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label={t('common.send')}
              className="inline-flex items-center justify-center rounded-xl bg-[var(--ss-accent)] text-[var(--ss-text-on-accent)] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          data-testid="support-chatbot-toggle"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 rounded-full bg-[#0D1B2A] text-white border border-teal-400/40 px-4 py-2.5 text-xs font-semibold shadow-xl hover:border-teal-400 transition-colors"
        >
          <MessageSquare className="h-4 w-4 text-teal-400" />
          <span>{t('chat.title')}</span>
        </button>
      )}
    </div>
  );
}
