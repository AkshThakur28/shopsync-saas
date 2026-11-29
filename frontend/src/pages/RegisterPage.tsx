import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { AuthLayout } from '../layouts/AuthLayout';
import type { DataMode } from '../types';
import { validateRegisterForm, type ValidationErrors } from '../utils/validation';

export function RegisterPage() {
  const { register, dataMode } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [selectedMode, setSelectedMode] = useState<DataMode>(dataMode);
  const [businessName, setBusinessName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const clearFieldError = (field: string) => {
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const payload = {
      businessName,
      fullName,
      email,
      password,
      confirmPassword,
      acceptedTerms,
    };

    const validationErrors = validateRegisterForm(payload);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      await register(payload, selectedMode);
      addToast({
        variant: 'success',
        title: 'Workspace created',
        description: `${businessName.trim()} is ready. Connect your first Shopify store to begin.`,
      });
      navigate('/', { replace: true });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to register workspace.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create your business workspace"
      subtitle="Set up your ShopSync organization and invite your commerce operations team."
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Already have a ShopSync account?</span>
          <Link to="/login" className="font-semibold text-teal-800 hover:text-teal-900">
            Sign in
          </Link>
        </div>
      }
    >
      <div
        role="group"
        aria-label="Registration mode"
        className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
      >
        <button
          type="button"
          onClick={() => setSelectedMode('sample')}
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
          onClick={() => setSelectedMode('api')}
          className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:py-1.5 ${
            selectedMode === 'api'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          FastAPI Backend
        </button>
      </div>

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
          <label htmlFor="reg-business" className="block text-xs font-medium text-slate-700">
            Business name
          </label>
          <input
            id="reg-business"
            type="text"
            value={businessName}
            onChange={(e) => {
              setBusinessName(e.target.value);
              clearFieldError('businessName');
            }}
            placeholder="Enter your business name"
            className={`mt-1.5 w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
              errors.businessName
                ? 'border-red-300 focus:border-red-500 focus:ring-red-100'
                : 'border-slate-300 focus:border-teal-600 focus:ring-teal-100'
            }`}
          />
          {errors.businessName && (
            <p className="mt-1 text-xs font-medium text-red-700">{errors.businessName}</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700">
              Full name
            </label>
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                clearFieldError('fullName');
              }}
              placeholder="Enter your full name"
              className={`mt-1.5 w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                errors.fullName
                  ? 'border-red-300 focus:border-red-500 focus:ring-red-100'
                  : 'border-slate-300 focus:border-teal-600 focus:ring-teal-100'
              }`}
            />
            {errors.fullName && (
              <p className="mt-1 text-xs font-medium text-red-700">{errors.fullName}</p>
            )}
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700">
              Work email
            </label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFieldError('email');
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
        </div>

        <div>
          <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700">
            Password
          </label>
          <div className="relative mt-1.5">
            <input
              id="reg-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFieldError('password');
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

        <div>
          <label htmlFor="reg-confirm" className="block text-xs font-medium text-slate-700">
            Confirm password
          </label>
          <input
            id="reg-confirm"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              clearFieldError('confirmPassword');
            }}
            placeholder="Re-enter your password"
            className={`mt-1.5 w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
              errors.confirmPassword
                ? 'border-red-300 focus:border-red-500 focus:ring-red-100'
                : 'border-slate-300 focus:border-teal-600 focus:ring-teal-100'
            }`}
          />
          {errors.confirmPassword && (
            <p className="mt-1 text-xs font-medium text-red-700">{errors.confirmPassword}</p>
          )}
        </div>

        <div>
          <label className="flex items-start gap-2.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => {
                setAcceptedTerms(e.target.checked);
                clearFieldError('acceptedTerms');
              }}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>
              I agree to the ShopSync Terms of Service and Data Processing Addendum for multi-tenant
              Shopify synchronization.
            </span>
          </label>
          {errors.acceptedTerms && (
            <p className="mt-1 text-xs font-medium text-red-700">{errors.acceptedTerms}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {isSubmitting ? 'Creating workspace...' : 'Create business account'}
        </button>
      </form>
    </AuthLayout>
  );
}
