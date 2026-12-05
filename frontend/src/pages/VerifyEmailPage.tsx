import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { BrandMark } from '@/components/BrandMark';
import { ThermalBackdrop } from '@/components/ThermalBackdrop';
import { ThemeQuickToggle } from '@/components/ThemeSwitcher';

const inFlightVerifications = new Map<string, Promise<{ message: string }>>();

function verifyEmailOnce(token: string): Promise<{ message: string }> {
  const existing = inFlightVerifications.get(token);
  if (existing) return existing;

  const promise = apiFetch<{ message: string }>('/auth/verify-email', {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify({ token }),
  });
  inFlightVerifications.set(token, promise);
  return promise;
}

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token')?.trim() ?? '';
  const [status, setStatus] = useState<'verifying' | 'success' | 'error'>(
    token ? 'verifying' : 'error'
  );
  const [message, setMessage] = useState<string>(
    token ? 'Verifying your email ownership...' : 'Verification token is missing or invalid.'
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    verifyEmailOnce(token)
      .then((res) => {
        if (!active) return;
        setStatus('success');
        setMessage(res.message);
      })
      .catch((err) => {
        if (!active) return;
        setStatus('error');
        setMessage(err instanceof ApiError ? err.message : 'Unable to verify email link.');
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="relative min-h-screen flex items-center justify-center p-6 text-[#FAF7F2]">
      <ThermalBackdrop intensity="cinematic" />
      <div className="w-full max-w-md rounded-3xl bg-[#0D131E]/82 backdrop-blur-2xl border border-white/15 p-8 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-2">
          <Link to="/">
            <BrandMark />
          </Link>
          <ThemeQuickToggle onDarkNav />
        </div>
        <h1 className="font-display text-2xl font-bold">Account Verification</h1>

        {status === 'verifying' && (
          <div className="flex items-center gap-2 text-sm text-[#FAF7F2]/80">
            <Loader2 className="h-4 w-4 animate-spin text-[#2CB8B3]" />
            <span>{message}</span>
          </div>
        )}

        {status === 'success' && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#2CB8B3]/15 border border-[#2CB8B3]/45 p-4 text-sm flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-[#2CB8B3] shrink-0 mt-0.5" />
              <span>{message}</span>
            </div>
            <Link
              to="/login"
              className="block text-center rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] text-[#091318] py-2.5 text-sm font-bold"
            >
              Sign In Now
            </Link>
          </div>
        )}

        {status === 'error' && (
          <div className="space-y-4">
            <div className="rounded-xl bg-[#E06E5B]/15 border border-[#E06E5B]/45 p-4 text-sm flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-[#E06E5B] shrink-0 mt-0.5" />
              <span>{message}</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <Link
                to="/login"
                className="flex-1 text-center rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] text-[#091318] py-2.5 text-sm font-bold"
              >
                Return to Login
              </Link>
              <Link
                to="/register"
                className="flex-1 text-center rounded-xl border border-[#2CB8B3]/50 text-[#2CB8B3] py-2.5 text-sm font-bold"
              >
                Back to Registration
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
