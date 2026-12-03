import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion, useReducedMotion } from 'framer-motion';
import { z } from 'zod';
import { ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { BrandMark } from '@/components/BrandMark';
import { ThermalBackdrop } from '@/components/ThermalBackdrop';
import { ThemeQuickToggle } from '@/components/ThemeSwitcher';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

export default function ForgotPasswordPage() {
  const reduced = useReducedMotion();
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: z.infer<typeof schema>) => {
    setErrorMessage(null);
    try {
      const res = await apiFetch<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email: values.email.trim().toLowerCase() }),
      });
      setDoneMessage(res.message);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Request failed');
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
        <h1 className="mt-6 font-display text-2xl font-bold">Reset your password</h1>
        <p className="mt-1.5 text-sm text-[#FAF7F2]/70">
          Enter your account email and we will issue a single-use expiring reset link if an active
          account exists.
        </p>

        {doneMessage && (
          <div className="mt-5 rounded-xl bg-[#2CB8B3]/15 border border-[#2CB8B3]/45 text-[#FAF7F2] p-4 text-sm flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-[#2CB8B3] shrink-0 mt-0.5" />
            <span>{doneMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="mt-5 rounded-xl bg-[#E06E5B]/15 border border-[#E06E5B]/45 p-3.5 text-sm">
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="reset-email"
              className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-[#141821]/55 absolute left-3.5 top-3" />
              <input
                id="reset-email"
                type="email"
                {...register('email')}
                className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
                placeholder="name@organization.org"
              />
            </div>
            {errors.email && (
              <p className="mt-1.5 text-xs text-[#E59E52]">{errors.email.message}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] px-4 py-2.5 text-sm font-bold text-[#091318] disabled:opacity-60 transition-colors"
          >
            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>Send Reset Link</span>
          </button>
        </form>

        <Link
          to="/login"
          className="mt-6 inline-flex items-center gap-1.5 text-xs font-medium text-[#2CB8B3] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Sign In
        </Link>
      </motion.div>
    </div>
  );
}
