import { Link } from 'react-router-dom';
import { AlertTriangle, RefreshCw } from 'lucide-react';

const NOTICE_ID = 'sync-unavailable-notice';

/** Explains why the sync controls are disabled. Renders nothing without a message. */
export function SyncUnavailableNotice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      id={NOTICE_ID}
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-950"
    >
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
      <span>{message}</span>
      <Link to="/stores" className="font-medium underline underline-offset-2">
        Go to Stores
      </Link>
    </div>
  );
}

interface SyncButtonProps {
  label: string;
  available: boolean;
  /** Another action is in progress. */
  busy: boolean;
  spinning: boolean;
  onClick: () => void;
}

export function SyncAllButton({ label, available, busy, spinning, onClick }: SyncButtonProps) {
  return (
    <button
      type="button"
      disabled={busy || !available}
      aria-describedby={available ? undefined : NOTICE_ID}
      onClick={onClick}
      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white transition-colors enabled:hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap sm:w-auto sm:py-2"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${spinning ? 'animate-spin' : ''}`} aria-hidden="true" />
      {label}
    </button>
  );
}

export function ResourceSyncButton({ label, available, busy, spinning, onClick }: SyncButtonProps) {
  return (
    <button
      type="button"
      disabled={busy || !available}
      aria-describedby={available ? undefined : NOTICE_ID}
      onClick={onClick}
      className="inline-flex items-center gap-1.5 py-1 text-xs font-medium text-teal-800 enabled:hover:text-teal-900 disabled:cursor-not-allowed disabled:opacity-50 sm:py-0"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${spinning ? 'animate-spin' : ''}`} aria-hidden="true" />
      {label}
    </button>
  );
}
