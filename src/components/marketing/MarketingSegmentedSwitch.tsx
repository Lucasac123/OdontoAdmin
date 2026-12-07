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
  className?: string;
}

const VARIANT_CLASSES = {
  'header-bar': {
    track:
      'grid grid-cols-2 gap-1 sm:inline-flex sm:items-center sm:gap-0 p-1 rounded-xl bg-surface border border-black/10 dark:border-white/10 shadow-xs w-full sm:w-auto',
    button:
      'h-9 px-3 sm:px-4 rounded-lg text-xs sm:text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap min-w-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    active: 'bg-accent text-white font-medium shadow-xs',
    inactive:
      'bg-surface-raised/60 sm:bg-transparent text-text-secondary hover:text-text-primary hover:bg-surface-raised font-normal',
    iconActive: 'text-white/90',
    iconInactive: 'text-text-muted',
    badgeActive: 'text-white/80',
    badgeInactive: 'text-text-muted',
    divider: 'hidden sm:block w-px h-4 bg-black/10 dark:bg-white/10 shrink-0 mx-1',
  },
  segmented: {
    track:
      'inline-flex w-fit max-w-full items-center p-1 rounded-xl bg-surface-raised dark:bg-bg border border-black/10 dark:border-white/10 overflow-x-auto hide-scrollbar',
    button:
      'h-8 px-3 rounded-lg text-xs inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    active:
      'bg-surface dark:bg-surface-raised text-text-primary font-medium shadow-xs ring-1 ring-black/8 dark:ring-white/12',
    inactive:
      'text-text-secondary hover:text-text-primary hover:bg-black/[0.04] dark:hover:bg-white/[0.05] font-normal',
    iconActive: 'text-text-primary',
    iconInactive: 'text-text-muted',
    badgeActive: 'text-text-secondary',
    badgeInactive: 'text-text-muted',
    divider: 'w-px h-4 bg-black/10 dark:bg-white/10 shrink-0 mx-0.5',
  },
  compact: {
    track:
      'inline-flex w-fit max-w-full items-center p-1 rounded-xl bg-surface-raised dark:bg-bg border border-black/10 dark:border-white/10 overflow-x-auto hide-scrollbar',
    button:
      'h-7 px-2.5 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    active:
      'bg-surface dark:bg-surface-raised text-text-primary font-medium shadow-xs ring-1 ring-black/8 dark:ring-white/12',
    inactive:
      'text-text-secondary hover:text-text-primary hover:bg-black/[0.04] dark:hover:bg-white/[0.05] font-normal',
    iconActive: 'text-text-primary',
    iconInactive: 'text-text-muted',
    badgeActive: 'text-text-secondary',
    badgeInactive: 'text-text-muted',
    divider: 'w-px h-3.5 bg-black/10 dark:bg-white/10 shrink-0 mx-0.5',
  },
} as const;

/**
 * Quiet-chrome switch/tablist following unslop principles: 4px scale, nested radii,
 * uniform 16px icons, quiet tabular counts, and clear stepped contrast.
 */
export function MarketingSegmentedSwitch<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  variant = 'segmented',
  className = '',
}: MarketingSegmentedSwitchProps<T>) {
  const styles = VARIANT_CLASSES[variant];

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${styles.track} ${className}`.trim()}
    >
      {options.map((opt, index) => {
        const isActive = opt.id === value;
        const nextOpt = options[index + 1];
        const showDivider = Boolean(nextOpt && !isActive && nextOpt.id !== value);
        const Icon = opt.icon;

        const badgeColorClass = isActive
          ? opt.badgeTone === 'warning' && variant !== 'header-bar'
            ? 'text-amber-600 dark:text-amber-400'
            : styles.badgeActive
          : opt.badgeTone === 'warning'
            ? 'text-amber-600 dark:text-amber-400'
            : styles.badgeInactive;

        return (
          <React.Fragment key={opt.id}>
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(opt.id)}
              className={`${styles.button} ${isActive ? styles.active : styles.inactive}`}
            >
              {Icon && (
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? styles.iconActive : styles.iconInactive
                  }`}
                  strokeWidth={1.5}
                />
              )}
              <span className="truncate">{opt.label}</span>
              {opt.statusDot && (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isActive && variant === 'header-bar'
                      ? 'bg-emerald-300 ring-2 ring-white/30'
                      : 'bg-emerald-500'
                  }`}
                  title={opt.statusTitle}
                />
              )}
              {opt.badge !== undefined && opt.badge !== null && (
                <span
                  className={`font-mono text-[11px] tabular-nums leading-none shrink-0 ${badgeColorClass}`}
                >
                  {opt.badge}
                </span>
              )}
            </button>
            {showDivider && <span aria-hidden="true" className={styles.divider} />}
          </React.Fragment>
        );
      })}
    </div>
  );
}
