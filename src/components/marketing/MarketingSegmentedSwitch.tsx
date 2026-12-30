import React from 'react';
import type { LucideIcon } from 'lucide-react';

export interface MarketingSwitchOption<T extends string> {
  id: T;
  label: string;
  shortLabel?: string;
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
  mobileGrid2?: boolean;
  mobileGridCols?: 2 | 3;
  className?: string;
}

const VARIANT_CLASSES = {
  'header-bar': {
    track:
      'grid grid-cols-2 gap-1 sm:inline-flex sm:items-center sm:gap-0 p-1 rounded-xl bg-surface border border-black/10 dark:border-white/10 shadow-xs w-full sm:w-auto',
    button:
      'h-9 px-2.5 sm:px-4 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap min-w-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    active: 'bg-accent text-white shadow-xs',
    inactive:
      'bg-surface-raised/60 sm:bg-transparent text-text-secondary hover:text-text-primary hover:bg-surface-raised',
    iconActive: 'text-white/90',
    iconInactive: 'text-text-muted',
    badgeActive: 'text-white/80',
    badgeInactive: 'text-text-muted',
    divider: 'hidden sm:block w-px h-4 bg-black/10 dark:bg-white/10 shrink-0 mx-1 transition-opacity',
  },
  segmented: {
    track:
      'p-1 rounded-xl bg-surface-raised dark:bg-bg border border-black/10 dark:border-white/10',
    button:
      'h-8 px-2.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-medium inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    active:
      'bg-surface dark:bg-surface-raised text-text-primary shadow-xs ring-1 ring-black/8 dark:ring-white/12',
    inactive:
      'text-text-secondary hover:text-text-primary hover:bg-black/[0.04] dark:hover:bg-white/[0.05]',
    iconActive: 'text-text-primary',
    iconInactive: 'text-text-muted',
    badgeActive: 'text-text-secondary',
    badgeInactive: 'text-text-muted',
    divider: 'w-px h-4 bg-black/10 dark:bg-white/10 shrink-0 mx-0.5 transition-opacity',
  },
  compact: {
    track:
      'p-1 rounded-xl bg-surface-raised dark:bg-bg border border-black/10 dark:border-white/10',
    button:
      'rounded-lg font-medium inline-flex items-center justify-center whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    active:
      'bg-surface dark:bg-surface-raised text-text-primary shadow-xs ring-1 ring-black/8 dark:ring-white/12',
    inactive:
      'text-text-secondary hover:text-text-primary hover:bg-black/[0.04] dark:hover:bg-white/[0.05]',
    iconActive: 'text-text-primary',
    iconInactive: 'text-text-muted',
    badgeActive: 'text-text-secondary',
    badgeInactive: 'text-text-muted',
    divider: 'w-px h-3.5 bg-black/10 dark:bg-white/10 shrink-0 mx-0.5 transition-opacity',
  },
} as const;

/**
 * Dimensionally locked switch/tablist: constant font-weight and persistent divider slots
 * ensure options never resize or shift horizontally when selection changes.
 */
export function MarketingSegmentedSwitch<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  variant = 'segmented',
  mobileGrid2 = false,
  mobileGridCols,
  className = '',
}: MarketingSegmentedSwitchProps<T>) {
  const styles = VARIANT_CLASSES[variant];
  const isHeaderBar = variant === 'header-bar';
  const resolvedMobileCols = mobileGridCols ?? (mobileGrid2 ? 2 : undefined);

  const trackLayoutClass = isHeaderBar
    ? ''
    : resolvedMobileCols === 3
      ? 'grid grid-cols-3 gap-1 w-full sm:w-fit sm:max-w-full sm:inline-flex sm:items-center sm:gap-0 sm:overflow-x-auto sm:hide-scrollbar'
      : resolvedMobileCols === 2
        ? 'grid grid-cols-2 gap-1 w-full sm:w-fit sm:max-w-full sm:inline-flex sm:items-center sm:gap-0 sm:overflow-x-auto sm:hide-scrollbar'
        : 'inline-flex w-fit max-w-full items-center overflow-x-auto hide-scrollbar';

  const compactDefaultSizeClass =
    variant === 'compact' && !resolvedMobileCols
      ? 'h-7 px-2.5 text-xs gap-1.5 shrink-0'
      : variant === 'compact' && resolvedMobileCols === 2
        ? 'h-7 text-xs'
        : '';

  const mobileCellClass =
    !isHeaderBar && resolvedMobileCols === 3
      ? 'min-w-0 shrink sm:shrink-0 h-8 sm:h-7 px-1.5 sm:px-2.5 text-[11px] sm:text-xs gap-1 sm:gap-1.5'
      : !isHeaderBar && resolvedMobileCols === 2
        ? 'min-w-0 shrink sm:shrink-0 px-2 sm:px-3 gap-1 sm:gap-2'
        : '';

  const mobileInactiveCellBg =
    !isHeaderBar && Boolean(resolvedMobileCols)
      ? 'bg-surface/45 sm:bg-transparent'
      : '';

  const dividerResponsiveClass =
    !isHeaderBar && Boolean(resolvedMobileCols) ? 'hidden sm:block' : '';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`${styles.track} ${trackLayoutClass} ${className}`.trim()}
    >
      {options.map((opt, index) => {
        const isActive = opt.id === value;
        const nextOpt = options[index + 1];
        const hasNext = index < options.length - 1;
        const showDivider = Boolean(nextOpt && !isActive && nextOpt.id !== value);
        const Icon = opt.icon;

        const badgeColorClass = isActive
          ? opt.badgeTone === 'warning' && !isHeaderBar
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
              className={`${styles.button} ${compactDefaultSizeClass} ${mobileCellClass} ${
                isActive ? styles.active : `${mobileInactiveCellBg} ${styles.inactive}`
              }`.trim()}
            >
              {Icon && (
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? styles.iconActive : styles.iconInactive
                  }`}
                  strokeWidth={1.5}
                />
              )}
              {opt.shortLabel ? (
                <>
                  <span className="truncate sm:hidden">{opt.shortLabel}</span>
                  <span className="truncate hidden sm:inline">{opt.label}</span>
                </>
              ) : (
                <span className="truncate">{opt.label}</span>
              )}
              {opt.statusDot && (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isActive && isHeaderBar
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
            {hasNext && (
              <span
                aria-hidden="true"
                className={`${styles.divider} ${dividerResponsiveClass} ${
                  showDivider ? 'opacity-100' : 'opacity-0'
                }`.trim()}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
