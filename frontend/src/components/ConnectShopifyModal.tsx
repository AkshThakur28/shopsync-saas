import React, { useState } from 'react';
import { ArrowRight, ExternalLink, Lock, ShieldCheck, Store } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { storesService } from '../services/stores.service';
import { normalizeShopifyDomain } from '../utils/validation';
import { Modal } from './Modal';

interface ConnectShopifyModalProps {
  open: boolean;
  onClose: () => void;
  /** Called after a store was connected without leaving the page (demo sandbox). */
  onConnected?: () => void;
  onSampleRedirect?: (authorizationUrl: string) => void;
}

export function ConnectShopifyModal({
  open,
  onClose,
  onConnected,
  onSampleRedirect,
}: ConnectShopifyModalProps) {
  const { dataMode } = useAuth();
  const [domainInput, setDomainInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const result = normalizeShopifyDomain(domainInput);
    if (!result.valid) {
      setError(result.error || 'Enter a valid Shopify domain.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await storesService.initiateShopifyOAuth(result.normalized, dataMode);
      setDomainInput('');
      if (dataMode === 'sample' && onSampleRedirect) {
        onClose();
        onSampleRedirect(response.authorizationUrl);
        return;
      }
      // In live API mode, redirect the browser to Shopify's authorization URL returned by FastAPI.
      window.location.assign(response.authorizationUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to initiate Shopify OAuth. Verify backend connectivity.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConnectDemo = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      await storesService.connectDemoStore();
      onConnected?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect the demo store.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Connect a Shopify Store"
      description="Authorize read-only catalog, order, and customer synchronization via Shopify OAuth."
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <label
            htmlFor="shopify-domain-input"
            className="block text-sm font-medium text-slate-900"
          >
            Shopify store domain
          </label>
          <p className="mt-0.5 text-xs text-slate-500">
            Enter your store handle or permanent <span className="font-mono">.myshopify.com</span>{' '}
            domain.
          </p>
          <div className="relative mt-2">
            <Store
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="shopify-domain-input"
              type="text"
              value={domainInput}
              onChange={(e) => {
                setDomainInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter your Shopify store domain"
              autoComplete="off"
              className={`w-full rounded-lg border bg-white py-2.5 pl-9 pr-3 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                error
                  ? 'border-red-300 focus:border-red-500 focus:ring-red-100'
                  : 'border-slate-300 focus:border-teal-600 focus:ring-teal-100'
              }`}
            />
          </div>
          {error && (
            <p role="alert" className="mt-1.5 text-xs font-medium text-red-700">
              {error}
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 space-y-2">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
            <p>
              <span className="font-medium text-slate-900">Server-side OAuth security:</span>{' '}
              ShopSync delegates OAuth state, HMAC verification, and token encryption exclusively
              to the FastAPI backend. Access tokens are never stored in your browser.
            </p>
          </div>
          <div className="flex items-start gap-2">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <p>
              Requested scopes: <span className="font-mono text-slate-800">read_products</span>,{' '}
              <span className="font-mono text-slate-800">read_orders</span>,{' '}
              <span className="font-mono text-slate-800">read_customers</span>
            </p>
          </div>
        </div>

        {dataMode === 'sample' && (
          <p className="text-xs text-amber-800">
            Sample Preview Mode is active. Continuing will simulate the OAuth return callback
            locally without connecting to a real Shopify store.
          </p>
        )}

        {dataMode === 'api' && (
          <p className="text-xs text-slate-600">
            No Shopify store at hand?{' '}
            <button
              type="button"
              onClick={handleConnectDemo}
              disabled={isSubmitting}
              className="font-semibold text-teal-800 underline-offset-2 hover:underline disabled:opacity-60"
            >
              Connect the demo sandbox store
            </button>{' '}
            to try synchronization with built-in demo data.
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
          >
            {isSubmitting ? 'Initiating OAuth...' : 'Continue to Shopify'}
            {dataMode === 'api' ? (
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
