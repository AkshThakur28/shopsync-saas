import React from 'react';
import { AlertCircle, Archive, Database, RefreshCw } from 'lucide-react';
import { API_BASE_URL } from '../services/config';
import type { ShopifyStore } from '../types';
import { isStoreConnected } from '../utils/syncAvailability';

export function TableSkeleton({ rows = 6, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="divide-y divide-slate-100" role="status" aria-label="Loading records">
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div
          key={rowIdx}
          className="grid items-center gap-4 px-5 py-3.5"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }).map((__, colIdx) => (
            <div
              key={colIdx}
              className={`h-3.5 animate-pulse rounded bg-slate-100 ${
                colIdx === 0 ? 'w-3/4' : 'w-1/2'
              }`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
        {icon}
      </div>
      <h3 className="mt-4 text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-slate-500">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
  onSwitchToSample?: () => void;
}

export function ErrorState({ message, onRetry, onSwitchToSample }: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-white px-6 py-12 text-center"
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-50 text-red-700">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-3.5 text-sm font-semibold text-slate-900">Unable to load data</h3>
      <p className="mt-1.5 max-w-lg text-sm text-slate-600">{message}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Try again
          </button>
        )}
        {onSwitchToSample && (
          <button
            type="button"
            onClick={onSwitchToSample}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            Use sample preview
          </button>
        )}
      </div>
    </div>
  );
}

/** Shown when the selected store is disconnected and its kept records are displayed. */
export function DisconnectedStoreNotice({
  stores,
  storeId,
}: {
  stores: ShopifyStore[] | null;
  storeId: string;
}) {
  const store = stores?.find((s) => s.id === storeId);
  if (!store || isStoreConnected(store)) return null;
  return (
    <div
      role="status"
      className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700"
    >
      <Archive className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
      <span>
        <span className="font-medium text-slate-900">{store.name}</span> is disconnected. These are
        its historical records.
      </span>
    </div>
  );
}

interface SampleModeNoticeProps {
  onSwitchToApi: () => void;
}

export function SampleModeNotice({ onSwitchToApi }: SampleModeNoticeProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/80 bg-amber-50/70 px-4 py-2 text-xs text-amber-950 sm:px-6">
      <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
        <span className="font-semibold">Sample Preview Mode</span>
        <span aria-hidden="true" className="hidden text-amber-700/60 sm:inline">·</span>
        <span className="text-amber-900/90">
          Displaying local sample records only. Sample stores are not live Shopify connections.
        </span>
      </div>
      <button
        type="button"
        onClick={onSwitchToApi}
        className="font-medium text-amber-950 underline decoration-amber-600/60 underline-offset-2 transition-colors hover:text-slate-900 whitespace-nowrap"
      >
        Connect to FastAPI ({API_BASE_URL})
      </button>
    </div>
  );
}
