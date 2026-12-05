import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { z } from 'zod';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MapPin,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '@/api/client';
import { BrandMark } from '@/components/BrandMark';
import { LanguageSelector } from '@/components/LanguageSelector';
import { ThermalBackdrop } from '@/components/ThermalBackdrop';
import { ThemeQuickToggle } from '@/components/ThemeSwitcher';
import { roleHomePath, useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/i18n/LanguageContext';
import type { UserRole } from '@/types/auth';

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; hint: string }> = [
  { value: 'admin', label: 'Admin', hint: 'Organization & Operations' },
  { value: 'supervisor', label: 'Supervisor', hint: 'Regional Team Oversight' },
  { value: 'field_worker', label: 'Field Worker', hint: 'Field Companion' },
];

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const { login } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const reduced = useReducedMotion();
  const navState = (location.state as { registeredEmail?: string; registeredMessage?: string } | null) ?? null;
  const [selectedRole, setSelectedRole] = useState<UserRole>(
    navState?.registeredEmail ? 'field_worker' : 'admin'
  );
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [authenticated, setAuthenticated] = useState(false);

  const selectedRoleLabel =
    ROLE_OPTIONS.find((r) => r.value === selectedRole)?.label ?? 'Admin';

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: navState?.registeredEmail ?? '',
      password: '',
      rememberMe: false,
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const user = await login(
        values.email.trim(),
        values.password,
        values.rememberMe,
        selectedRole
      );
      if (user.role !== selectedRole) {
        setServerError(
          `Role mismatch: this account is not authorized as ${selectedRoleLabel}.`
        );
        return;
      }
      setAuthenticated(true);
      navigate(roleHomePath(user.role), { replace: true });
    } catch (err) {
      setServerError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to sign in. Please try again.'
      );
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 sm:p-6 lg:p-10 text-[#FAF7F2]">
      <ThermalBackdrop intensity="cinematic" />

      <motion.div
        initial={reduced ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: authenticated ? 0.85 : 1, y: 0 }}
        transition={{ duration: reduced ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-5xl grid lg:grid-cols-12 rounded-3xl overflow-hidden border border-white/15 bg-[#0D131E]/78 backdrop-blur-2xl shadow-2xl"
      >
        {/* Left Atmospheric Product Narrative (desktop split) */}
        <div className="hidden lg:flex lg:col-span-5 flex-col justify-between p-8 border-r border-white/10 bg-gradient-to-b from-white/[0.04] to-transparent">
          <div>
            <Link to="/">
              <BrandMark />
            </Link>
            <p className="mt-8 font-mono text-[11px] uppercase tracking-[0.2em] text-[#2CB8B3]">
              Unified Operations Portal
            </p>
            <h2 className="mt-3 font-display text-2xl font-bold leading-snug text-[#FAF7F2]">
              Field intelligence, consent-gated telemetry, and verified survey data.
            </h2>
            <p className="mt-3 text-sm text-[#FAF7F2]/70 leading-relaxed">
              Coordinate dynamic questionnaires, regional workforce zones, and explainable quality
              audits across desktop and mobile teams.
            </p>
          </div>

          <div className="space-y-3 text-xs">
            {[
              {
                icon: <ShieldCheck className="h-4 w-4 text-[#2CB8B3]" />,
                title: 'Role-Isolated Access',
                desc: 'Dedicated Admin, Supervisor, and Field Worker portals with strict RBAC.',
              },
              {
                icon: <MapPin className="h-4 w-4 text-[#E59E52]" />,
                title: 'Consent-First Location',
                desc: 'Live GPS telemetry operates strictly during active authorized work sessions.',
              },
              {
                icon: <Sparkles className="h-4 w-4 text-[#9586CA]" />,
                title: 'Offline-Ready Collection',
                desc: 'IndexedDB sync queue protects field submissions in low-connectivity zones.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5 flex items-start gap-3"
              >
                <div className="mt-0.5 shrink-0">{item.icon}</div>
                <div>
                  <div className="font-semibold text-[#FAF7F2]">{item.title}</div>
                  <div className="text-[#FAF7F2]/65 mt-0.5">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Authentication Form */}
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
          <div className="flex items-center justify-between gap-2">
            <div className="lg:hidden">
              <Link to="/">
                <BrandMark />
              </Link>
            </div>
            <span className="hidden lg:inline-flex font-mono text-[11px] uppercase tracking-widest text-[#FAF7F2]/55">
              Encrypted JWT Session
            </span>
            <div className="flex items-center gap-2">
              <LanguageSelector compact />
              <ThemeQuickToggle onDarkNav />
            </div>
          </div>

          <motion.div
            initial={reduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduced ? 0 : 0.28, delay: reduced ? 0 : 0.06 }}
            className="mt-6"
          >
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#FAF7F2]">
              {t('auth.login.heading')}
            </h1>
            <p className="mt-1.5 text-sm text-[#FAF7F2]/70">
              {t('auth.login.subtitle')}
            </p>
          </motion.div>

          <AnimatePresence mode="wait">
            {navState?.registeredMessage && !serverError && !authenticated && (
              <motion.div
                key="reg-success"
                initial={reduced ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-5 rounded-xl border border-[#2CB8B3]/50 bg-[#2CB8B3]/15 px-4 py-3 text-sm text-[#FAF7F2] flex items-center gap-2"
              >
                <CheckCircle2 className="h-4 w-4 text-[#2CB8B3] shrink-0" />
                <span>{navState.registeredMessage}</span>
              </motion.div>
            )}
            {serverError && (
              <motion.div
                key="auth-error"
                initial={reduced ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.18 }}
                role="alert"
                className="mt-5 rounded-xl border border-[#E06E5B]/50 bg-[#E06E5B]/15 px-4 py-3 text-sm text-[#FAF7F2]"
              >
                {serverError}
              </motion.div>
            )}
            {authenticated && (
              <motion.div
                key="auth-success"
                initial={reduced ? false : { opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.18 }}
                className="mt-5 rounded-xl border border-[#2CB8B3]/50 bg-[#2CB8B3]/15 px-4 py-3 text-sm text-[#FAF7F2] flex items-center gap-2"
              >
                <CheckCircle2 className="h-4 w-4 text-[#2CB8B3]" />
                <span>Authenticated as {selectedRoleLabel}. Opening workspace...</span>
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
            <div>
              <span
                id="login-role-label"
                className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-2"
              >
                Sign In Role
              </span>
              <div
                role="radiogroup"
                aria-labelledby="login-role-label"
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

            <div>
              <label
                htmlFor="email"
                className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-[#141821]/55 absolute left-3.5 top-3" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@organization.org"
                  {...register('email')}
                  className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] pl-10 pr-3.5 py-2.5 text-sm placeholder:text-[#141821]/45 border border-transparent transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
                />
              </div>
              {errors.email && (
                <p className="mt-1.5 text-xs text-[#E59E52] font-medium">{errors.email.message}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-semibold uppercase tracking-wider text-[#FAF7F2]/80 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#141821]/55 absolute left-3.5 top-3" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  {...register('password')}
                  className="w-full rounded-xl bg-[#FAF7F2] text-[#141821] pl-10 pr-10 py-2.5 text-sm placeholder:text-[#141821]/45 border border-transparent transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#2CB8B3]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-2.5 text-[#141821]/65 hover:text-[#141821] transition-colors"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={showPassword ? 'eye-off' : 'eye-on'}
                      initial={reduced ? false : { opacity: 0, scale: 0.85 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={reduced ? undefined : { opacity: 0, scale: 0.85 }}
                      transition={{ duration: 0.14 }}
                      className="inline-flex"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </motion.span>
                  </AnimatePresence>
                </button>
              </div>
              {errors.password && (
                <p className="mt-1.5 text-xs text-[#E59E52] font-medium">
                  {errors.password.message}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between text-xs pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[#FAF7F2]/85">
                <input
                  type="checkbox"
                  {...register('rememberMe')}
                  className="h-4 w-4 rounded accent-[#2CB8B3]"
                />
                <span>{t('auth.login.rememberMe')}</span>
              </label>
              <Link
                to="/forgot-password"
                className="text-[#2CB8B3] hover:text-[#FAF7F2] transition-colors font-medium"
              >
                {t('auth.login.forgotPassword')}
              </Link>
            </div>

            <motion.button
              type="submit"
              disabled={isSubmitting}
              whileHover={reduced ? undefined : { y: -1 }}
              whileTap={reduced ? undefined : { scale: 0.99 }}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 rounded-xl bg-[#2CB8B3] hover:bg-[#38CCC7] px-4 py-3 text-sm font-bold text-[#091318] disabled:opacity-60 transition-colors shadow-lg shadow-[#2CB8B3]/20"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <span>Login as {selectedRoleLabel}</span>
              )}
            </motion.button>

            <div className="pt-3 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
              <span className="text-[#FAF7F2]/70">New field worker joining your team?</span>
              <Link
                to="/register"
                className="w-full sm:w-auto text-center rounded-xl border border-[#2CB8B3]/50 bg-[#2CB8B3]/10 hover:bg-[#2CB8B3]/20 px-4 py-2 font-bold text-[#2CB8B3] transition-colors"
              >
                Create Account
              </Link>
            </div>
          </form>
        </div>
      </motion.div>
    </div>
  );
}
