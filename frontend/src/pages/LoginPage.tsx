import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { BrandMark } from '@/components/BrandMark';
import { roleHomePath, useAuth } from '@/context/AuthContext';
import { ApiError } from '@/api/client';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '', rememberMe: false },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const user = await login(values.email, values.password, values.rememberMe);
      navigate(roleHomePath(user.role), { replace: true });
    } catch (err) {
      setServerError(
        err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.'
      );
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F0E9] text-[#0B3048] flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-8 shadow-xl border border-[#0B3048]/15">
        <div className="flex items-center justify-between">
          <Link to="/">
            <BrandMark />
          </Link>
          <span className="text-xs font-medium text-[#B9F12F]">Secure Sign In</span>
        </div>

        <h1 className="mt-6 text-2xl font-bold">Welcome back</h1>
        <p className="mt-1 text-sm text-[#F2F0E9]/75">
          Sign in with your organization account to continue.
        </p>

        {serverError && (
          <div
            role="alert"
            className="mt-5 rounded-lg border border-[#B9F12F]/50 bg-[#F2F0E9]/10 px-4 py-3 text-sm text-[#F2F0E9]"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wide mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-[#F2F0E9]/60 absolute left-3.5 top-3" />
              <input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="name@organization.org"
                {...register('email')}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] pl-10 pr-3.5 py-2.5 text-sm placeholder:text-[#0B3048]/45 focus:outline-none focus:ring-2 focus:ring-[#B9F12F]"
              />
            </div>
            {errors.email && (
              <p className="mt-1 text-xs text-[#B9F12F]">{errors.email.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wide mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-[#F2F0E9]/60 absolute left-3.5 top-3" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter your password"
                {...register('password')}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] pl-10 pr-10 py-2.5 text-sm placeholder:text-[#0B3048]/45 focus:outline-none focus:ring-2 focus:ring-[#B9F12F]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-2.5 text-[#0B3048]/70 hover:text-[#0B3048]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="mt-1 text-xs text-[#B9F12F]">{errors.password.message}</p>
            )}
          </div>

          <div className="flex items-center justify-between text-xs pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                {...register('rememberMe')}
                className="h-4 w-4 rounded accent-[#B9F12F]"
              />
              <span>Remember me</span>
            </label>
            <Link to="/forgot-password" className="text-[#B9F12F] hover:underline font-medium">
              Forgot password?
            </Link>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full mt-2 inline-flex items-center justify-center gap-2 rounded-lg bg-[#B9F12F] px-4 py-2.5 text-sm font-bold text-[#0B3048] hover:opacity-95 disabled:opacity-60 transition-opacity"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Signing in...</span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
