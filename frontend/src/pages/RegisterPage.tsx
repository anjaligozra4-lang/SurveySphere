import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion, useReducedMotion } from 'framer-motion';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { BrandMark } from '@/components/BrandMark';
import { LanguageSelector } from '@/components/LanguageSelector';
import { ThermalBackdrop } from '@/components/ThermalBackdrop';
import { ThemeQuickToggle } from '@/components/ThemeSwitcher';
import { useLanguage } from '@/i18n/LanguageContext';
import type { UserRole } from '@/types/auth';

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; hint: string }> = [
  { value: 'admin', label: 'Admin', hint: 'Invitation / Auth Required' },
  { value: 'supervisor', label: 'Supervisor', hint: 'Admin Approval Required' },
  { value: 'field_worker', label: 'Field Worker', hint: 'Immediate Activation' },
];

const registerSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Full name is required'),
    email: z.string().trim().email('Please enter a valid email address'),
    phone: z.string().trim().max(30).optional(),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirm_password: z.string().min(8, 'Confirm your password'),
  })
  .refine((d) => d.password === d.confirm_password, {
    message: 'Passwords do not match',
    path: ['confirm_password'],
  });

type RegisterValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  const [selectedRole, setSelectedRole] = useState<UserRole>('field_worker');
  const [showPass, setShowPass] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState<string>('');
  const [showResend, setShowResend] = useState(false);
  const [resendEmail, setResendEmail] = useState('');
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (!successMsg) return;
    const timer = window.setTimeout(() => {
      navigate('/login', { replace: true });
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [successMsg, navigate]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      full_name: '',
      email: '',
      phone: '',
      password: '',
      confirm_password: '',
    },
  });

  const restrictedRole = selectedRole === 'admin' || selectedRole === 'supervisor';

  const onSubmit = async (values: RegisterValues) => {
    setServerError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ message: string; email_sent: boolean }>('/auth/register', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          role: selectedRole,
          full_name: values.full_name.trim(),
          email: values.email.trim().toLowerCase(),
          phone: values.phone?.trim() || null,
          password: values.password,
        }),
      });
      setRegisteredEmail(values.email.trim().toLowerCase());
      setSuccessMsg(res.message);
      navigate('/login', {
        replace: true,
        state: {
          registeredEmail: values.email.trim().toLowerCase(),
          registeredMessage: res.message,
        },
      });
    } catch (err) {
      setServerError(
        err instanceof ApiError ? err.message : 'Unable to complete registration.'
      );
    }
  };

  const handleResend = async () => {
    const targetEmail = (resendEmail || registeredEmail).trim().toLowerCase();
    if (!targetEmail) return;
    setResending(true);
    setResendMsg(null);
    try {
      const res = await apiFetch<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email: targetEmail }),
      });
      setResendMsg(res.message);
    } catch (err) {
      setResendMsg(err instanceof ApiError ? err.message : 'Unable to resend verification email.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 sm:p-6 lg:p-10 text-[#FAF7F2]">
      <ThermalBackdrop intensity="cinematic" />

      <motion.div
        initial={reduced ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduced ? 0 : 0.35 }}
        className="w-full max-w-xl rounded-3xl overflow-hidden border border-white/15 bg-[#0D131E]/82 backdrop-blur-2xl shadow-2xl p-6 sm:p-9"
      >
        <div className="flex items-center justify-between gap-2">
          <Link to="/">
            <BrandMark />
          </Link>
          <div className="flex items-center gap-2">
            <LanguageSelector compact />
            <ThemeQuickToggle onDarkNav />
          </div>
        </div>

        <h1 className="mt-6 font-display text-2xl sm:text-3xl font-bold text-[#FAF7F2]">
          {t('auth.register.heading')}
        </h1>
        <p className="mt-1.5 text-sm text-[#FAF7F2]/70">
          {t('auth.register.subtitle')}
        </p>

        {serverError && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-[#E06E5B]/50 bg-[#E06E5B]/15 px-4 py-3 text-sm text-[#FAF7F2]"
          >
            {serverError}
          </div>
        )}

        {successMsg ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-[#2CB8B3]/50 bg-[#2CB8B3]/15 p-4 text-sm flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-[#2CB8B3] shrink-0 mt-0.5" />
              <div>
                <p>{successMsg}</p>
                <p className="text-xs text-[#FAF7F2]/70 mt-1">
                  Redirecting to Login page...
                </p>
              </div>
            </div>
            <Link
              to="/login"
              className="block text-center rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] text-[#091318] py-2.5 text-sm font-bold transition-colors"
            >
              Go to Login Now
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
            <div>
              <span
                id="register-role-label"
                className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-2"
              >
                Account Role
              </span>
              <div
                role="radiogroup"
                aria-labelledby="register-role-label"
                className="grid grid-cols-3 gap-2 rounded-2xl bg-[#091019]/80 p-1.5 border border-white/15"
              >
                {ROLE_OPTIONS.map((opt) => {
                  const active = selectedRole === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setSelectedRole(opt.value);
                        setServerError(null);
                      }}
                      className={`rounded-xl px-2.5 py-2.5 text-center transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#2CB8B3] ${
                        active
                          ? 'bg-[#2CB8B3] text-[#091318] shadow-md shadow-[#2CB8B3]/25 font-bold'
                          : 'bg-transparent text-[#FAF7F2]/75 hover:bg-white/10 hover:text-[#FAF7F2] font-medium'
                      }`}
                    >
                      <span className="block text-xs sm:text-sm leading-tight">{opt.label}</span>
                      <span
                        className={`hidden sm:block text-[10px] mt-0.5 ${
                          active ? 'text-[#091318]/80' : 'text-[#FAF7F2]/55'
                        }`}
                      >
                        {opt.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {restrictedRole && (
              <div
                role="note"
                className="rounded-xl border border-[#E59E52]/45 bg-[#E59E52]/12 px-4 py-3 text-xs text-[#FAF7F2] flex items-start gap-2.5"
              >
                <AlertTriangle className="h-4 w-4 text-[#E59E52] shrink-0 mt-0.5" />
                <span>
                  {selectedRole === 'admin'
                    ? 'Admin accounts cannot be self-registered publicly. An existing Administrator must provision or authorize Admin access.'
                    : 'Supervisor accounts require an Administrator invitation or approval before activation.'}
                </span>
              </div>
            )}

            <div>
              <label
                htmlFor="reg-full-name"
                className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5"
              >
                Full Name
              </label>
              <div className="relative">
                <User className="h-4 w-4 text-[#141821]/55 absolute left-3.5 top-3" />
                <input
                  id="reg-full-name"
                  {...register('full_name')}
                  placeholder="Gurpreet Singh"
                  className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
                />
              </div>
              {errors.full_name && (
                <p className="mt-1 text-xs text-[#E59E52]">{errors.full_name.message}</p>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="reg-email"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5"
                >
                  Original Email Address
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-[#141821]/55 absolute left-3.5 top-3" />
                  <input
                    id="reg-email"
                    type="email"
                    {...register('email')}
                    placeholder="worker@gmail.com"
                    className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
                  />
                </div>
                {errors.email && (
                  <p className="mt-1 text-xs text-[#E59E52]">{errors.email.message}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-phone"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5"
                >
                  Phone Number
                </label>
                <div className="relative">
                  <Phone className="h-4 w-4 text-[#141821]/55 absolute left-3.5 top-3" />
                  <input
                    id="reg-phone"
                    {...register('phone')}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
                  />
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="reg-password"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-[#141821]/55 absolute left-3.5 top-3" />
                  <input
                    id="reg-password"
                    type={showPass ? 'text' : 'password'}
                    {...register('password')}
                    placeholder="At least 8 characters"
                    className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] pl-10 pr-10 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
                  />
                  <button
                    type="button"
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPass((p) => !p)}
                    className="absolute right-3 top-2.5 text-[#141821]/65"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.password && (
                  <p className="mt-1 text-xs text-[#E59E52]">{errors.password.message}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-confirm-password"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <ShieldCheck className="h-4 w-4 text-[#141821]/55 absolute left-3.5 top-3" />
                  <input
                    id="reg-confirm-password"
                    type={showPass ? 'text' : 'password'}
                    {...register('confirm_password')}
                    placeholder="Repeat password"
                    className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
                  />
                </div>
                {errors.confirm_password && (
                  <p className="mt-1 text-xs text-[#E59E52]">{errors.confirm_password.message}</p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] px-4 py-3 text-sm font-bold text-[#091318] disabled:opacity-60 transition-colors shadow-lg shadow-[#2CB8B3]/20"
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>
                Create {ROLE_OPTIONS.find((r) => r.value === selectedRole)?.label} Account
              </span>
            </button>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 font-medium text-[#2CB8B3] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Already have an account? Sign In
            </Link>
            <button
              type="button"
              onClick={() => setShowResend((p) => !p)}
              className="inline-flex items-center gap-1 font-medium text-[#FAF7F2]/80 hover:text-[#2CB8B3]"
            >
              <RefreshCw className="h-3 w-3" />
              Resend Verification Email
            </button>
          </div>

          {showResend && (
            <div className="rounded-xl border border-white/15 bg-[#091019]/75 p-3 space-y-2 text-xs">
              <div className="flex gap-2">
                <input
                  type="email"
                  value={resendEmail}
                  onChange={(e) => setResendEmail(e.target.value)}
                  placeholder="Enter your registered email..."
                  className="flex-1 rounded-lg bg-[#FAF7F2] text-[#141821] px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={resending || !resendEmail.trim()}
                  onClick={() => void handleResend()}
                  className="rounded-lg bg-[#2CB8B3] text-[#091318] px-3 py-1.5 font-bold disabled:opacity-50"
                >
                  {resending ? 'Sending...' : 'Send'}
                </button>
              </div>
              {resendMsg && <p className="text-[#2CB8B3]">{resendMsg}</p>}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
