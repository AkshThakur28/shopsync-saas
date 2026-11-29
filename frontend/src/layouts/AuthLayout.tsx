import React from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}

const HIGHLIGHTS = [
  'Connect multiple Shopify storefronts under a single business workspace.',
  'Track synchronized products, orders, and customers with full audit history.',
  'Role-based access controls for Owners, Admins, and Operations Members.',
  'Backend-managed Shopify OAuth with encrypted credentials kept off the browser.',
];

export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-12">
      {/* Left Form Column */}
      <div className="flex flex-col justify-between px-4 py-6 sm:px-10 sm:py-8 lg:col-span-7 lg:px-16">
        <div className="flex items-center justify-between">
          <Link to="/login" aria-label="ShopSync">
            <BrandLogo />
          </Link>
        </div>

        <div className="mx-auto my-8 w-full max-w-md sm:my-10">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
          <p className="mt-2 text-sm text-slate-600">{subtitle}</p>
          <div className="mt-6 sm:mt-8">{children}</div>
        </div>

        <div className="mx-auto w-full max-w-md border-t border-slate-100 pt-5 text-xs text-slate-500 sm:pt-6">
          {footer}
        </div>
      </div>

      {/* Right Context Panel */}
      <aside className="hidden flex-col justify-between border-l border-slate-200 bg-[#F4F6F8] p-12 lg:col-span-5 lg:flex">
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-wide text-teal-800">
            Multi-Store Commerce Operations
          </p>
          <h2 className="text-2xl font-bold leading-snug tracking-tight text-slate-900">
            Unified Shopify synchronization built for multi-brand teams.
          </h2>
          <p className="pt-2 text-sm leading-relaxed text-slate-600">
            ShopSync gives operations leaders a single operational ledger across regional Shopify
            stores—with transparent sync pipelines, granular status visibility, and FastAPI
            GraphQL reliability.
          </p>
        </div>

        <div className="space-y-4">
          <ul className="space-y-3.5">
            {HIGHLIGHTS.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm text-slate-700">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-700/10 text-teal-800">
                  <Check className="h-3 w-3" aria-hidden="true" />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-slate-200/80 pt-5 text-xs text-slate-500">
          ShopSync Frontend · Configured for FastAPI REST integration under{' '}
          <span className="font-mono text-slate-700">/api/v1</span>
        </div>
      </aside>
    </div>
  );
}
