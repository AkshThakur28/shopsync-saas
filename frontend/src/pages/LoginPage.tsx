import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { AuthLayout } from '../layouts/AuthLayout';
import { API_BASE_URL } from '../services/config';
import type { DataMode } from '../types';
import { validateLoginForm, type ValidationErrors } from '../utils/validation';

export function LoginPage() {
  const { login, dataMode, sessionExpiredMessage, clearSessionExpiredMessage } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/';

  const [selectedMode, setSelectedMode] = useState<DataMode>(dataMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    clearSessionExpiredMessage();

    const validationErrors = validateLoginForm({ email, password, rememberMe });
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      await login({ email, password, rememberMe }, selectedMode);
      addToast({
        variant: 'success',
        title: 'Welcome back',
        description:
          selectedMode === 'sample'
            ? 'Signed in to Sample Preview Mode.'
            : 'Authenticated with ShopSync backend.',
      });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickPreview = async () => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      await login(
        {
          email: 'claire@kanso-commerce.example',
          password: 'PreviewPassword123',
          rememberMe: false,
        },
        'sample'
      );
      navigate('/', { replace: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in to ShopSync"
      subtitle="Access your multi-store Shopify workspace and synchronization console."
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>New to ShopSync?</span>
          <Link to="/register" className="font-semibold text-teal-800 hover:text-teal-900">
            Register your business
          </Link>
        </div>
      }
    >
      {/* Data Source Mode Selector */}
      <div
        role="group"
        aria-label="Backend connection mode"
        className="mb-6 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
      >
        <button
          type="button"
          onClick={() => {
            setSelectedMode('sample');
            setSubmitError(null);
          }}
          className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:py-1.5 ${
            selectedMode === 'sample'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Sample Preview
        </button>
        <button
          type="button"
          onClick={() => {
            setSelectedMode('api');
            setSubmitError(null);
          }}
          className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:py-1.5 ${
            selectedMode === 'api'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          FastAPI Backend
        </button>
      </div>

      {sessionExpiredMessage && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>{sessionExpiredMessage}</span>
        </div>
      )}

      {submitError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <span>{submitError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-xs font-medium text-slate-700">
            Work email
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (errors.email) setErrors((prev) => ({ ...prev, email: '' }));
            }}
            placeholder="Enter your work email"
            className={`mt-1.5 w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
              errors.email
                ? 'border-red-300 focus:border-red-500 focus:ring-red-100'
                : 'border-slate-300 focus:border-teal-600 focus:ring-teal-100'
            }`}
          />
          {errors.email && (
            <p className="mt-1 text-xs font-medium text-red-700">{errors.email}</p>
          )}
        </div>

        <div>
          <label htmlFor="login-password" className="block text-xs font-medium text-slate-700">
            Password
          </label>
          <div className="relative mt-1.5">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errors.password) setErrors((prev) => ({ ...prev, password: '' }));
              }}
              placeholder="Enter your password"
              className={`w-full rounded-lg border bg-white py-2.5 pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                errors.password
                  ? 'border-red-300 focus:border-red-500 focus:ring-red-100'
                  : 'border-slate-300 focus:border-teal-600 focus:ring-teal-100'
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
          {errors.password && (
            <p className="mt-1 text-xs font-medium text-red-700">{errors.password}</p>
          )}
        </div>

        <div className="flex items-center justify-between pt-0.5">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            Remember me on this device
          </label>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {isSubmitting ? 'Signing in...' : 'Sign in'}
        </button>

        {selectedMode === 'sample' ? (
          <div className="pt-2">
            <button
              type="button"
              onClick={handleQuickPreview}
              disabled={isSubmitting}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
            >
              Enter with Sample Preview workspace
            </button>
          </div>
        ) : (
          <p className="pt-1 text-xs text-slate-500">
            Authenticating against{' '}
            <span className="break-all font-mono text-slate-700">{API_BASE_URL}/auth/login</span>
          </p>
        )}
      </form>
    </AuthLayout>
  );
}
