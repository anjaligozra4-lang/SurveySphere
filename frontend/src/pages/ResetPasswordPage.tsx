import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion, useReducedMotion } from 'framer-motion';
import { z } from 'zod';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { BrandMark } from '@/components/BrandMark';
import { ThermalBackdrop } from '@/components/ThermalBackdrop';
import { ThemeQuickToggle } from '@/components/ThemeSwitcher';

const schema = z
  .object({
    new_password: z.string().min(8, 'Password must be at least 8 characters'),
    confirm_password: z.string().min(8, 'Confirm your new password'),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: 'Passwords do not match',
    path: ['confirm_password'],
  });

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const reduced = useReducedMotion();
  const token = params.get('token')?.trim() ?? '';
  const [showPass, setShowPass] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [invalidTokenError, setInvalidTokenError] = useState<boolean>(!token);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: z.infer<typeof schema>) => {
    setErrorMsg(null);
    if (!token) {
      setInvalidTokenError(true);
      setErrorMsg('This password reset link is missing or malformed.');
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ token, new_password: values.new_password }),
      });
      setSuccess(res.message);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to reset password';
      if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('invalid')) {
        setInvalidTokenError(true);
      }
      setErrorMsg(msg);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center p-6 text-[#FAF7F2]">
      <ThermalBackdrop intensity="cinematic" />

      <motion.div
        initial={reduced ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduced ? 0 : 0.3 }}
        className="w-full max-w-md rounded-3xl bg-[#0D131E]/82 backdrop-blur-2xl border border-white/15 p-8 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <Link to="/">
            <BrandMark />
          </Link>
          <ThemeQuickToggle onDarkNav />
        </div>
        <h1 className="mt-6 font-display text-2xl font-bold">Set a new password</h1>

        {success ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl bg-[#2CB8B3]/15 border border-[#2CB8B3]/45 text-[#FAF7F2] p-4 text-sm flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-[#2CB8B3] shrink-0 mt-0.5" />
              <span>{success}</span>
            </div>
            <Link
              to="/login"
              className="block text-center rounded-xl bg-[#2CB8B3] text-[#091318] py-2.5 text-sm font-bold hover:bg-[#38CCC7]"
            >
              Sign In Now
            </Link>
          </div>
        ) : invalidTokenError && !errorMsg ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl bg-[#E06E5B]/15 border border-[#E06E5B]/45 p-4 text-sm flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-[#E06E5B] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Reset link invalid or expired</p>
                <p className="text-xs text-[#FAF7F2]/75 mt-1">
                  Password reset tokens are single-use and expire automatically. Request a fresh link
                  to continue.
                </p>
              </div>
            </div>
            <Link
              to="/forgot-password"
              className="block text-center rounded-xl bg-[#2CB8B3] text-[#091318] py-2.5 text-sm font-bold"
            >
              Request New Reset Link
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
            {errorMsg && (
              <div className="rounded-xl bg-[#E06E5B]/15 border border-[#E06E5B]/45 p-3.5 text-sm space-y-2">
                <p>{errorMsg}</p>
                {invalidTokenError && (
                  <Link
                    to="/forgot-password"
                    className="inline-block text-xs font-bold text-[#2CB8B3] underline"
                  >
                    Request a new reset link
                  </Link>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5">
                New Password
              </label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  {...register('new_password')}
                  className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] px-3.5 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
                />
                <button
                  type="button"
                  aria-label={showPass ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPass((prev) => !prev)}
                  className="absolute right-3 top-2.5 text-[#141821]/65"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.new_password && (
                <p className="mt-1.5 text-xs text-[#E59E52]">{errors.new_password.message}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5">
                Confirm New Password
              </label>
              <input
                type={showPass ? 'text' : 'password'}
                {...register('confirm_password')}
                className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
              />
              {errors.confirm_password && (
                <p className="mt-1.5 text-xs text-[#E59E52]">
                  {errors.confirm_password.message}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] px-4 py-2.5 text-sm font-bold text-[#091318] disabled:opacity-60"
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>Reset Password</span>
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
