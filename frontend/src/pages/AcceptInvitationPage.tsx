import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { AuthLayout } from '../layouts/AuthLayout';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { usersService } from '../services/users.service';
import type { InvitationDetails } from '../types';

export function AcceptInvitationPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const navigate = useNavigate();
  const { adoptToken } = useAuth();
  const { addToast } = useToast();

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [invitation, setInvitation] = useState<InvitationDetails | null>(null);

  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError('No invitation token was provided in the link.');
      setIsLoading(false);
      return;
    }

    usersService
      .getInvitationDetails(token)
      .then((data) => {
        setInvitation(data);
        setIsLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Invalid or expired invitation token.');
        setIsLoading(false);
      });
  }, [token]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (fullName.trim().length < 2) {
      setFormError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (password.length < 8) {
      setFormError('Password must be at least 8 characters long.');
      return;
    }
    if (!invitation?.accountExists && password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await usersService.acceptInvitation({
        token,
        fullName: fullName.trim(),
        password,
      });
      // The returned token is scoped to the inviting workspace. Signing in again would
      // open the account's first workspace instead.
      await adoptToken(res);

      addToast({
        variant: 'success',
        title: 'Welcome to ShopSync',
        description: `You have successfully joined ${invitation?.tenantName || 'the workspace'}.`,
      });

      navigate('/', { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to accept invitation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <AuthLayout
        title="Validating invitation..."
        subtitle="Please wait while we verify your workspace invitation link."
        footer={<div className="text-center text-xs text-slate-400">ShopSync Workspace Invitation</div>}
      >
        <div className="flex flex-col items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-teal-700" />
          <p className="mt-3 text-xs text-slate-500">Checking token status with the backend...</p>
        </div>
      </AuthLayout>
    );
  }

  if (error || !invitation) {
    return (
      <AuthLayout
        title="Invalid invitation link"
        subtitle="This invitation may have expired, been revoked, or already accepted."
        footer={
          <div className="text-center">
            <Link to="/login" className="font-semibold text-teal-800 hover:text-teal-900">
              Return to sign in
            </Link>
          </div>
        }
      >
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-800">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <div>
              <p className="font-medium text-red-900">Unable to proceed</p>
              <p className="mt-1">{error || 'The invitation link is not valid.'}</p>
            </div>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={`Join ${invitation.tenantName}`}
      subtitle={`You've been invited to join this workspace as a ${invitation.role}.`}
      footer={
        <div className="text-center">
          <span>Already have an account? </span>
          <Link to="/login" className="font-semibold text-teal-800 hover:text-teal-900">
            Sign in
          </Link>
        </div>
      }
    >
      <div className="mb-5 rounded-lg border border-teal-100 bg-teal-50/60 p-3 text-xs text-teal-900">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
          <span>
            Invited as <strong>{invitation.role}</strong> for workspace <strong>{invitation.tenantName}</strong>
          </span>
        </div>
      </div>

      {formError && (
        <div role="alert" className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
          <span>{formError}</span>
        </div>
      )}

      <form onSubmit={handleAccept} noValidate className="space-y-4">
        <div>
          <label htmlFor="inv-email" className="block text-xs font-medium text-slate-700">
            Email address
          </label>
          <input
            id="inv-email"
            type="email"
            disabled
            value={invitation.email}
            className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-500"
          />
        </div>

        <div>
          <label htmlFor="inv-name" className="block text-xs font-medium text-slate-700">
            Full name
          </label>
          <input
            id="inv-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Enter your full name"
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
          />
        </div>

        <div>
          <label htmlFor="inv-password" className="block text-xs font-medium text-slate-700">
            {invitation.accountExists ? 'Your current ShopSync password' : 'Create password'}
          </label>
          <input
            id="inv-password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={invitation.accountExists ? 'Confirm it is you' : 'Minimum 8 characters'}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
          />
        </div>

        {!invitation.accountExists && (
          <div>
            <label htmlFor="inv-conf-password" className="block text-xs font-medium text-slate-700">
              Confirm password
            </label>
            <input
              id="inv-conf-password"
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-2 w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
        >
          {isSubmitting ? (
            <span className="flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Configuring account...
            </span>
          ) : (
            'Accept invitation & join workspace'
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
