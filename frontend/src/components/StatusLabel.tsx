import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  MinusCircle,
  RefreshCw,
} from 'lucide-react';

type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'running';

const TONE_MAP: Record<string, { label: string; tone: StatusTone }> = {
  CONNECTED: { label: 'Connected', tone: 'success' },
  SYNCING: { label: 'Syncing', tone: 'running' },
  ERROR: { label: 'Attention needed', tone: 'danger' },
  DISCONNECTED: { label: 'Disconnected', tone: 'neutral' },

  ACTIVE: { label: 'Active', tone: 'success' },
  DRAFT: { label: 'Draft', tone: 'neutral' },
  ARCHIVED: { label: 'Archived', tone: 'neutral' },

  PAID: { label: 'Paid', tone: 'success' },
  PENDING: { label: 'Pending', tone: 'warning' },
  PARTIALLY_REFUNDED: { label: 'Partially refunded', tone: 'warning' },
  REFUNDED: { label: 'Refunded', tone: 'danger' },
  VOIDED: { label: 'Voided', tone: 'neutral' },
  AUTHORIZED: { label: 'Authorized', tone: 'warning' },
  PARTIALLY_PAID: { label: 'Partially paid', tone: 'warning' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },

  FULFILLED: { label: 'Fulfilled', tone: 'success' },
  UNFULFILLED: { label: 'Unfulfilled', tone: 'warning' },
  PARTIAL: { label: 'Partial', tone: 'warning' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },

  SUCCEEDED: { label: 'Succeeded', tone: 'success' },
  RUNNING: { label: 'Running', tone: 'running' },
  HISTORICAL: { label: 'Historical', tone: 'neutral' },
  FAILED: { label: 'Failed', tone: 'danger' },

  INVITED: { label: 'Invited', tone: 'warning' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
};

const TONE_TEXT_CLASS: Record<StatusTone, string> = {
  success: 'text-emerald-700',
  warning: 'text-amber-700',
  danger: 'text-red-700',
  neutral: 'text-slate-500',
  running: 'text-teal-700',
};

interface StatusLabelProps {
  status: string;
  customLabel?: string;
}

/**
 * Unboxed semantic status label pairing explicit text with an accessible icon
 * (no color-only signaling, no pill badge clutter).
 */
export function StatusLabel({ status, customLabel }: StatusLabelProps) {
  const entry = TONE_MAP[status] || {
    label: status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' '),
    tone: 'neutral' as StatusTone,
  };
  const label = customLabel ?? entry.label;
  const colorClass = TONE_TEXT_CLASS[entry.tone];

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${colorClass}`}>
      {entry.tone === 'success' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {entry.tone === 'warning' && <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {entry.tone === 'danger' && <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {entry.tone === 'neutral' && <MinusCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {entry.tone === 'running' && (
        <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}
