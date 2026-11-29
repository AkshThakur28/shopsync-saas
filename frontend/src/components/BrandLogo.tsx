interface BrandLogoProps {
  collapsed?: boolean;
  size?: 'sm' | 'md';
}

export function BrandLogo({ collapsed = false, size = 'md' }: BrandLogoProps) {
  const iconSize = size === 'sm' ? 'h-7 w-7' : 'h-8 w-8';

  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`${iconSize} flex shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
          <path
            d="M4.5 8.5L12 4.5L19.5 8.5V15.5L12 19.5L4.5 15.5V8.5Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 11.5L11 14L15.75 9.25"
            stroke="#2DD4BF"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      {!collapsed && (
        <span className="font-[var(--font-display)] text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
          ShopSync
        </span>
      )}
    </div>
  );
}
