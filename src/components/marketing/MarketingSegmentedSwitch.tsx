import React from 'react';
import type { LucideIcon } from 'lucide-react';

export interface MarketingSwitchOption<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  badge?: number | string;
  badgeTone?: 'default' | 'warning';
  statusDot?: boolean;
  statusTitle?: string;
}

interface MarketingSegmentedSwitchProps<T extends string> {
  options: readonly MarketingSwitchOption<NoInfer<T>>[];
  value: T;
  onChange: (id: NoInfer<T>) => void;
  ariaLabel: string;
  variant?: 'header-bar' | 'segmented' | 'compact';
  fullWidth?: boolean;
  wrapOnMobile?: boolean;
  className?: string;
}

const VARIANT_CLASSES = {
  'header-bar': {
    track:
      'grid grid-cols-2 gap-1.5 sm:inline-flex sm:items-center sm:gap-0 p-1.5 rounded-xl bg-surface border border-zinc-300 dark:border-zinc-700 shadow-xs w-full sm:w-auto',
    button:
      'px-2.5 sm:px-3.5 py-2 rounded-lg text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap min-w-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    inactiveBg: 'bg-surface-raised/65 sm:bg-transparent',
    inactiveHover: 'hover:bg-surface-raised',
    icon: 'w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0',
    divider: 'hidden sm:block w-px h-5 bg-zinc-300/80 dark:bg-zinc-700 shrink-0 mx-0.5',
  },
  segmented: {
    track:
      'inline-flex items-center p-1 rounded-xl bg-surface-raised border border-zinc-300/90 dark:border-zinc-700 shadow-[inset_0_1px_2px_rgba(28,25,23,0.06)] max-w-full',
    button:
      'h-8 px-3 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    inactiveBg: '',
    inactiveHover: 'hover:bg-surface/85',
    icon: 'w-3.5 h-3.5 shrink-0',
    divider: 'w-px h-4 bg-zinc-300/85 dark:bg-zinc-600/80 shrink-0 mx-0.5',
  },
  compact: {
    track:
      'inline-flex items-center p-0.5 rounded-lg bg-surface-raised border border-zinc-300/90 dark:border-zinc-700 shadow-[inset_0_1px_2px_rgba(28,25,23,0.06)] max-w-full',
    button:
      'h-7 px-2.5 rounded-md text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    inactiveBg: '',
    inactiveHover: 'hover:bg-surface/85',
    icon: 'w-3.5 h-3.5 shrink-0',
    divider: 'w-px h-3.5 bg-zinc-300/85 dark:bg-zinc-600/80 shrink-0 mx-0.5',
  },
} as const;

/**
 * Shared high-contrast switch/tablist with explicit outer border, recessed track,
 * subtle dividers between adjacent inactive segments, and accent active state.
 */
export function MarketingSegmentedSwitch<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  variant = 'segmented',
  fullWidth = false,
  wrapOnMobile = false,
  className = '',
}: MarketingSegmentedSwitchProps<T>) {
  const styles = VARIANT_CLASSES[variant];
  const overflowClass =
    variant === 'header-bar'
      ? ''
      : wrapOnMobile
        ? 'flex-wrap gap-y-0.5 sm:flex-nowrap'
        : 'overflow-x-auto hide-scrollbar';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${styles.track} ${overflowClass} ${fullWidth ? 'flex w-full' : ''} ${className}`.trim()}
    >
      {options.map((opt, index) => {
        const isActive = opt.id === value;
        const nextOpt = options[index + 1];
        const showDivider = Boolean(nextOpt && !isActive && nextOpt.id !== value);
        const Icon = opt.icon;

        const badgeClass = isActive
          ? 'bg-white/20 text-white'
          : opt.badgeTone === 'warning'
            ? 'bg-amber-100 text-amber-800 border border-amber-300/70 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700/60'
            : 'bg-surface text-text-primary border border-zinc-300/80 dark:border-zinc-700';

        return (
          <React.Fragment key={opt.id}>
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(opt.id)}
              className={`${styles.button} ${fullWidth ? 'flex-1' : ''} ${
                isActive
                  ? 'bg-accent text-white font-semibold shadow-xs'
                  : `text-text-secondary hover:text-text-primary ${styles.inactiveBg} ${styles.inactiveHover} font-medium`
              }`}
            >
              {Icon && (
                <Icon
                  className={`${styles.icon} ${isActive ? 'text-white' : 'text-text-secondary'}`}
                  strokeWidth={isActive ? 2 : 1.75}
                />
              )}
              <span className="truncate">{opt.label}</span>
              {opt.statusDot && (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isActive ? 'bg-emerald-300 ring-2 ring-white/30' : 'bg-emerald-500'
                  }`}
                  title={opt.statusTitle}
                />
              )}
              {opt.badge !== undefined && opt.badge !== null && (
                <span
                  className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-full leading-none shrink-0 ${badgeClass}`}
                >
                  {opt.badge}
                </span>
              )}
            </button>
            {showDivider && (
              <span
                aria-hidden="true"
                className={`${styles.divider} ${wrapOnMobile ? 'hidden sm:block' : ''}`}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
