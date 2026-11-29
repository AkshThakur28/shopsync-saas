import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, KeyRound, Link2, ShieldCheck, UserCircle } from 'lucide-react';
import { StatusLabel } from '../components/StatusLabel';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useAsyncData } from '../hooks/useAsyncData';
import { API_BASE_URL, AUTH_STRATEGY } from '../services/config';
import { storesService } from '../services/stores.service';
import { usersService } from '../services/users.service';
import { getRoleCapabilities } from '../utils/permissions';

type SettingsTab = 'business' | 'profile' | 'account' | 'integrations' | 'security';

const TABS: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'business', label: 'Business information', icon: Building2 },
  { id: 'profile', label: 'Profile', icon: UserCircle },
  { id: 'account', label: 'Account & API', icon: KeyRound },
  { id: 'integrations', label: 'Connected integrations', icon: Link2 },
  { id: 'security', label: 'Security', icon: ShieldCheck },
];

export function SettingsPage() {
  const {
    user,
    business,
    dataMode,
    setDataMode,
    updateLocalBusiness,
    updateLocalUser,
    logout,
  } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const capabilities = getRoleCapabilities(user?.role || 'MEMBER');
  const [activeTab, setActiveTab] = useState<SettingsTab>('business');

  // Business form state
  const [businessName, setBusinessName] = useState(business?.name || '');
  const [contactEmail, setContactEmail] = useState(business?.contactEmail || '');
  const [currency, setCurrency] = useState(business?.currency || 'USD');
  const [timezone, setTimezone] = useState(business?.timezone || 'America/Los_Angeles');
  const [website, setWebsite] = useState(business?.website || '');
  const [savingBusiness, setSavingBusiness] = useState(false);

  // Profile form state
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [jobTitle, setJobTitle] = useState(user?.jobTitle || '');
  const [userTimezone, setUserTimezone] = useState(user?.timezone || 'America/Los_Angeles');
  const [savingProfile, setSavingProfile] = useState(false);

  // The backend does not persist workspace metadata or profile extras, so those
  // fields are editable only in sample mode.
  const isSample = dataMode === 'sample';
  const canEditBusiness = capabilities.canEditBusinessSettings && isSample;

  const { data: stores } = useAsyncData(() => storesService.listStores(dataMode), [dataMode]);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim()) return;
    setSavingBusiness(true);
    try {
      const updated = await usersService.updateBusinessSettings(
        {
          name: businessName.trim(),
          contactEmail: contactEmail.trim(),
          currency,
          timezone,
          website: website.trim(),
        },
        dataMode
      );
      updateLocalBusiness(updated);
      addToast({
        variant: 'success',
        title: 'Business settings saved',
        description: `Updated details for ${updated.name}.`,
      });
    } catch (err) {
      addToast({
        variant: 'error',
        title: 'Unable to save settings',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    } finally {
      setSavingBusiness(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    if (!fullName.trim()) {
      setProfileError('Full name cannot be empty.');
      return;
    }
    if (!email.trim()) {
      setProfileError('Email address cannot be empty.');
      return;
    }
    if (newPassword) {
      if (!currentPassword) {
        setProfileError('Current password is required to change your password.');
        return;
      }
      if (newPassword.length < 8) {
        setProfileError('New password must be at least 8 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setProfileError('New passwords do not match.');
        return;
      }
    }

    setSavingProfile(true);
    try {
      const updated = await usersService.updateProfile(
        {
          fullName: fullName.trim(),
          email: email.trim(),
          currentPassword: currentPassword || undefined,
          newPassword: newPassword || undefined,
          jobTitle: jobTitle.trim(),
          timezone: userTimezone,
        },
        dataMode
      );
      updateLocalUser(updated);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      addToast({
        variant: 'success',
        title: 'Profile updated',
        description: 'Your account profile changes have been saved.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed.';
      setProfileError(msg);
      addToast({
        variant: 'error',
        title: 'Unable to update profile',
        description: msg,
      });
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Configure workspace information, personal profile, integrations, and security preferences.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-12">
        {/* Left Vertical Tab Navigation */}
        <nav aria-label="Settings sections" className="min-w-0 lg:col-span-3">
          <div className="flex flex-row gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 sm:p-2 lg:flex-col">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap sm:gap-2.5 ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${isActive ? 'text-teal-300' : 'text-slate-400'}`}
                    aria-hidden="true"
                  />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Right Panel */}
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 lg:col-span-9">
          {activeTab === 'business' && (
            <form onSubmit={handleSaveBusiness} className="max-w-xl space-y-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Business information</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Tenant-level organization metadata shared across your workspace.
                </p>
              </div>

              <div>
                <label htmlFor="biz-name" className="block text-xs font-medium text-slate-700">
                  Business name
                </label>
                <input
                  id="biz-name"
                  type="text"
                  disabled={!canEditBusiness}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Enter your business name"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              {isSample && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="biz-email" className="block text-xs font-medium text-slate-700">
                      Operations contact email
                    </label>
                    <input
                      id="biz-email"
                      type="email"
                      disabled={!canEditBusiness}
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="Enter your work email"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label htmlFor="biz-currency" className="block text-xs font-medium text-slate-700">
                      Reporting currency
                    </label>
                    <select
                      id="biz-currency"
                      disabled={!canEditBusiness}
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
                    >
                      <option value="USD">USD — US Dollar</option>
                      <option value="EUR">EUR — Euro</option>
                      <option value="GBP">GBP — British Pound</option>
                      <option value="CAD">CAD — Canadian Dollar</option>
                    </select>
                  </div>
                </div>

              )}

              {isSample && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="biz-tz" className="block text-xs font-medium text-slate-700">
                      Workspace timezone
                    </label>
                    <select
                      id="biz-tz"
                      disabled={!canEditBusiness}
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
                    >
                      <option value="America/Los_Angeles">America/Los_Angeles (PT)</option>
                      <option value="America/New_York">America/New_York (ET)</option>
                      <option value="Europe/London">Europe/London (GMT)</option>
                      <option value="Europe/Copenhagen">Europe/Copenhagen (CET)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="biz-web" className="block text-xs font-medium text-slate-700">
                      Primary website
                    </label>
                    <input
                      id="biz-web"
                      type="url"
                      disabled={!canEditBusiness}
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder="Enter your website URL"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none disabled:bg-slate-50"
                    />
                  </div>
                </div>

              )}

              {canEditBusiness ? (
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingBusiness}
                    className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 sm:w-auto sm:py-2"
                  >
                    {savingBusiness ? 'Saving...' : 'Save business changes'}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  {isSample
                    ? 'Only Owners and Admins can modify business settings.'
                    : 'Workspace details are read-only in this release.'}
                </p>
              )}
            </form>
          )}

          {activeTab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="max-w-xl space-y-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Profile settings</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Personal display details and account credentials.
                </p>
              </div>

              {profileError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  {profileError}
                </div>
              )}

              <div>
                <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700">
                  Full name
                </label>
                <input
                  id="prof-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="prof-email" className="block text-xs font-medium text-slate-700">
                  Email address
                </label>
                <input
                  id="prof-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email address"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="border-t border-slate-200 pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Change Password (Optional)
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Leave blank if you do not want to change your password.
                </p>

                <div className="mt-3 space-y-3">
                  <div>
                    <label htmlFor="prof-curr-pw" className="block text-xs font-medium text-slate-700">
                      Current password
                    </label>
                    <input
                      id="prof-curr-pw"
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Required to change password"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="prof-new-pw" className="block text-xs font-medium text-slate-700">
                        New password
                      </label>
                      <input
                        id="prof-new-pw"
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 8 characters"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="prof-conf-pw" className="block text-xs font-medium text-slate-700">
                        Confirm new password
                      </label>
                      <input
                        id="prof-conf-pw"
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {isSample && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="prof-title" className="block text-xs font-medium text-slate-700">
                      Role / Title
                    </label>
                    <input
                      id="prof-title"
                      type="text"
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="Enter your role or job title"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-tz" className="block text-xs font-medium text-slate-700">
                      Preferred timezone
                    </label>
                    <select
                      id="prof-tz"
                      value={userTimezone}
                      onChange={(e) => setUserTimezone(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="America/Los_Angeles">America/Los_Angeles</option>
                      <option value="America/New_York">America/New_York</option>
                      <option value="Europe/London">Europe/London</option>
                      <option value="UTC">UTC</option>
                    </select>
                  </div>
                </div>

              )}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 sm:w-auto sm:py-2"
                >
                  {savingProfile ? 'Saving...' : 'Save profile'}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'account' && (
            <div className="max-w-2xl space-y-6">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Account & Backend Mode</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Switch between local Sample Preview data and the live FastAPI backend.
                </p>
              </div>

              <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
                <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <dt className="shrink-0 text-slate-500">Configured API Base URL</dt>
                  <dd className="break-all font-mono text-slate-900 sm:text-right">{API_BASE_URL}</dd>
                </div>
                <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <dt className="shrink-0 text-slate-500">Authentication Transport</dt>
                  <dd className="font-mono text-slate-900 sm:text-right">
                    {AUTH_STRATEGY === 'cookie' ? 'HttpOnly Cookie' : 'JWT Bearer Header'}
                  </dd>
                </div>
                <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <dt className="shrink-0 text-slate-500">Active Data Mode</dt>
                  <dd className="font-medium text-slate-900 sm:text-right">
                    {dataMode === 'sample' ? 'Sample Preview Mode' : 'Live FastAPI Backend'}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    const next = dataMode === 'sample' ? 'api' : 'sample';
                    await setDataMode(next);
                    if (next === 'api') {
                      navigate('/login');
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 sm:w-auto sm:py-2"
                >
                  {dataMode === 'sample'
                    ? 'Switch to Live FastAPI Backend'
                    : 'Switch back to Sample Preview'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    navigate('/login', { replace: true });
                  }}
                  className="w-full rounded-lg border border-red-200 bg-white px-4 py-2.5 text-xs font-medium text-red-700 hover:bg-red-50 sm:w-auto sm:py-2"
                >
                  Sign out of session
                </button>
              </div>
            </div>
          )}

          {activeTab === 'integrations' && (
            <div className="space-y-5">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Connected integrations</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Shopify Admin GraphQL connections authorized via backend OAuth.
                  </p>
                </div>
                <Link
                  to="/stores"
                  className="w-full rounded-lg bg-slate-900 px-3.5 py-2.5 text-center text-xs font-medium text-white hover:bg-slate-800 sm:w-auto sm:py-2"
                >
                  Manage stores
                </Link>
              </div>

              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {(stores || []).map((store) => (
                  <div
                    key={store.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">{store.name}</p>
                      <p className="mt-0.5 break-all font-mono text-slate-500">
                        {store.shopifyDomain}
                      </p>
                    </div>
                    <StatusLabel status={store.status} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="max-w-2xl space-y-6">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Security settings</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Manage authentication safeguards and session controls.
                </p>
              </div>

              <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:items-center">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-slate-900">Two-factor authentication</p>
                    <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                      Disabled in this preview
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Two-factor authentication (TOTP) is currently unavailable for this release.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600">
                <p className="font-semibold text-slate-900">Shopify credential isolation</p>
                <p>
                  Shopify OAuth state validation, HMAC verification, and Admin API access token
                  encryption are handled strictly inside the FastAPI backend. No Shopify access
                  tokens are ever exposed to client-side JavaScript or browser storage.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
