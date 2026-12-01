import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { BrandMark } from '@/components/BrandMark';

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
  const token = params.get('token') ?? '';
  const [showPass, setShowPass] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: z.infer<typeof schema>) => {
    setErrorMsg(null);
    if (!token) {
      setErrorMsg('Missing password reset token.');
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
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to reset password');
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F0E9] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-8 shadow-xl">
        <BrandMark />
        <h1 className="mt-6 text-2xl font-bold">Set a new password</h1>

        {success ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-lg bg-[#B9F12F] text-[#0B3048] p-4 text-sm font-medium">
              {success}
            </div>
            <Link
              to="/login"
              className="block text-center rounded-lg bg-[#F2F0E9] text-[#0B3048] py-2.5 text-sm font-bold"
            >
              Sign In Now
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
            {errorMsg && (
              <div className="rounded-lg bg-[#F2F0E9]/10 border border-[#B9F12F]/40 p-3 text-sm">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold uppercase mb-1.5">New Password</label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  {...register('new_password')}
                  className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3.5 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#B9F12F]"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((prev) => !prev)}
                  className="absolute right-3 top-2.5 text-[#0B3048]/70"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.new_password && (
                <p className="mt-1 text-xs text-[#B9F12F]">{errors.new_password.message}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase mb-1.5">
                Confirm New Password
              </label>
              <input
                type={showPass ? 'text' : 'password'}
                {...register('confirm_password')}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#B9F12F]"
              />
              {errors.confirm_password && (
                <p className="mt-1 text-xs text-[#B9F12F]">{errors.confirm_password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#B9F12F] px-4 py-2.5 text-sm font-bold text-[#0B3048] disabled:opacity-60"
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>Reset Password</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
