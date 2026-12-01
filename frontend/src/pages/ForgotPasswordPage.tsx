import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Loader2, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch, ApiError } from '@/api/client';
import { BrandMark } from '@/components/BrandMark';

const schema = z.object({
  email: z.string().email('Enter a valid email address'),
});

export default function ForgotPasswordPage() {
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
        body: JSON.stringify(values),
      });
      setDoneMessage(res.message);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Request failed');
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F0E9] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-8 shadow-xl">
        <BrandMark />
        <h1 className="mt-6 text-2xl font-bold">Reset your password</h1>
        <p className="mt-1 text-sm text-[#F2F0E9]/75">
          Enter your account email and we will send a single-use reset link if an active account exists.
        </p>

        {doneMessage && (
          <div className="mt-5 rounded-lg bg-[#B9F12F] text-[#0B3048] p-4 text-sm font-medium">
            {doneMessage}
          </div>
        )}

        {errorMessage && (
          <div className="mt-5 rounded-lg bg-[#F2F0E9]/10 border border-[#B9F12F]/40 p-3 text-sm">
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="reset-email" className="block text-xs font-semibold uppercase mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-[#0B3048]/60 absolute left-3.5 top-3" />
              <input
                id="reset-email"
                type="email"
                {...register('email')}
                className="w-full rounded-lg bg-[#F2F0E9] text-[#0B3048] pl-10 pr-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#B9F12F]"
                placeholder="name@organization.org"
              />
            </div>
            {errors.email && <p className="mt-1 text-xs text-[#B9F12F]">{errors.email.message}</p>}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#B9F12F] px-4 py-2.5 text-sm font-bold text-[#0B3048] disabled:opacity-60"
          >
            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>Send Reset Link</span>
          </button>
        </form>

        <Link
          to="/login"
          className="mt-6 inline-flex items-center gap-1.5 text-xs font-medium text-[#B9F12F] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Sign In
        </Link>
      </div>
    </div>
  );
}
