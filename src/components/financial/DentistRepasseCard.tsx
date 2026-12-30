import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  DollarSign,
  Layers,
  Loader2,
  Printer,
  SlidersHorizontal,
  TrendingUp,
  User,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import { CommissionMode, Dentist, SplitCategory } from '../../types';
import { CommissionReportItem } from '../print/templates/CommissionReportPrint';
import {
  REPASSE_MODES,
  PaidRepasseAmounts,
  calculateDentistPoolInfo,
  calculateDentistRepasseSummary,
  clampPercent,
  formatBRL,
  formatPercentLabel,
  getDentistDistributionPercentage,
  getRepasseModeOption,
  parseLocaleDecimal,
  roundCurrency,
} from '../../utils/repasseUtils';

export interface DentistProductionEntry {
  items: CommissionReportItem[];
  totalGross: number;
  totalFees: number;
  totalLab: number;
  totalBase: number;
  totalCommission: number;
  pendingCommission: number;
}

type EditableDentistField = 'commissionPercentage' | 'fixedAmount' | 'distributionPercentage';

interface DentistRepasseCardProps {
  dentists: Dentist[];
  commissionMode: CommissionMode;
  onChangeCommissionMode: (mode: CommissionMode) => void;
  dentistProductionMap: Record<string, DentistProductionEntry | undefined>;
  splits: SplitCategory[];
  totalIncome: number;
  paidRepasseByDentist: Record<string, PaidRepasseAmounts | undefined>;
  onUpdateDentistField: (
    dentistId: string,
    field: EditableDentistField,
    value: number,
    persistImmediately?: boolean
  ) => void;
  onAdjustDistributionTo100: (dentistId: string) => void;
  onPrintRepasse: (dentist: Dentist) => void;
  onSettleRepasse: (dentist: Dentist) => void;
  settlingDentistId: string | null;
}

function getModeIcon(mode: CommissionMode, className = 'w-4 h-4') {
  switch (mode) {
    case 'production':
      return <TrendingUp className={className} />;
    case 'fixed':
      return <DollarSign className={className} />;
    case 'mixed':
      return <Layers className={className} />;
    case 'global_split':
      return <Users className={className} />;
    case 'percentage_split':
      return <SlidersHorizontal className={className} />;
  }
}

export const DentistRepasseCard: React.FC<DentistRepasseCardProps> = ({
  dentists,
  commissionMode,
  onChangeCommissionMode,
  dentistProductionMap,
  splits,
  totalIncome,
  paidRepasseByDentist,
  onUpdateDentistField,
  onAdjustDistributionTo100,
  onPrintRepasse,
  onSettleRepasse,
  settlingDentistId,
}) => {
  const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [openUpward, setOpenUpward] = useState(false);
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!isModeMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (!isMobileViewport && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsModeMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsModeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isModeMenuOpen, isMobileViewport]);

  const handleToggleModeMenu = () => {
    setIsModeMenuOpen(prev => {
      const next = !prev;
      if (next && !isMobileViewport && menuRef.current) {
        const rect = menuRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        setOpenUpward(spaceBelow < 340 && rect.top > 300);
      }
      return next;
    });
  };

  const activeModeMeta = getRepasseModeOption(commissionMode);
  const poolInfo = calculateDentistPoolInfo(totalIncome, splits);
  const totalDistributionPercentage = roundCurrency(
    dentists.reduce((acc, d) => acc + getDentistDistributionPercentage(d), 0)
  );
  const isDistributionComplete = Math.abs(totalDistributionPercentage - 100) < 0.01;

  const formatNumberForInput = (val: number, isCurrency = false) => {
    if (isCurrency) {
      return val.toFixed(2).replace('.', ',');
    }
    return roundCurrency(val).toString().replace('.', ',');
  };

  const getDraftKey = (dentistId: string, field: EditableDentistField) => `${dentistId}:${field}`;

  const handleDecimalFocus = (
    dentistId: string,
    field: EditableDentistField,
    currentVal: number
  ) => {
    const key = getDraftKey(dentistId, field);
    setDraftInputs(prev => ({
      ...prev,
      [key]: currentVal > 0 ? roundCurrency(currentVal).toString().replace('.', ',') : '',
    }));
  };

  const handleDecimalChange = (
    dentistId: string,
    field: EditableDentistField,
    rawValue: string
  ) => {
    const key = getDraftKey(dentistId, field);
    setDraftInputs(prev => ({ ...prev, [key]: rawValue }));

    const parsed = parseLocaleDecimal(rawValue);
    const sanitized =
      field === 'fixedAmount' ? roundCurrency(parsed) : clampPercent(parsed);
    onUpdateDentistField(dentistId, field, sanitized, false);
  };

  const handleDecimalBlur = (
    dentistId: string,
    field: EditableDentistField,
    fallbackVal: number
  ) => {
    const key = getDraftKey(dentistId, field);
    const raw = draftInputs[key];
    const parsed = raw !== undefined ? parseLocaleDecimal(raw) : fallbackVal;
    const sanitized =
      field === 'fixedAmount' ? roundCurrency(parsed) : clampPercent(parsed);

    setDraftInputs(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    onUpdateDentistField(dentistId, field, sanitized, true);
  };

  const handleRangeChange = (
    dentistId: string,
    field: 'commissionPercentage' | 'distributionPercentage',
    val: number,
    persistImmediately = false
  ) => {
    const key = getDraftKey(dentistId, field);
    setDraftInputs(prev => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    onUpdateDentistField(dentistId, field, clampPercent(val), persistImmediately);
  };

  const summariesByDentist = dentists.map(dentist => {
    const prod = dentistProductionMap[dentist.id];
    const paid = paidRepasseByDentist[dentist.id];
    const summary = calculateDentistRepasseSummary({
      dentist,
      dentistsCount: dentists.length,
      mode: commissionMode,
      productionTotalCommission: prod?.totalCommission || 0,
      productionPendingCommission: prod?.pendingCommission || 0,
      poolAmount: poolInfo.poolAmount,
      paidFixed: paid?.paidFixed || 0,
      paidPool: paid?.paidPool || 0,
    });
    return { dentist, prod, summary };
  });

  const totalMonthAllDentists = roundCurrency(
    summariesByDentist.reduce((acc, item) => acc + item.summary.totalMonth, 0)
  );
  const equalSharePercent = dentists.length > 0 ? roundCurrency(100 / dentists.length) : 0;

  const renderModeOptions = () => (
    <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
      {REPASSE_MODES.map(option => {
        const isSelected = option.id === commissionMode;
        return (
          <button
            key={option.id}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => {
              onChangeCommissionMode(option.id);
              setIsModeMenuOpen(false);
            }}
            className={`w-full text-left px-4 py-3 md:px-3.5 md:py-2.5 flex items-start gap-3 transition-colors cursor-pointer ${
              isSelected
                ? 'bg-indigo-50/70 dark:bg-indigo-500/10'
                : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
            }`}
          >
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                isSelected
                  ? 'bg-indigo-600 text-white'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-text-secondary'
              }`}
            >
              {getModeIcon(option.id)}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-semibold ${
                    isSelected
                      ? 'text-indigo-700 dark:text-indigo-300'
                      : 'text-text-primary'
                  }`}
                >
                  {option.label}
                </span>
                {isSelected && (
                  <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                )}
              </div>
              <p className="text-[11px] text-text-secondary leading-snug mt-0.5">
                {option.description}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="bg-surface rounded-[28px] sm:rounded-[32px] shadow-sm border border-zinc-200 dark:border-zinc-800 p-5 sm:p-6 lg:p-8 h-fit w-full overflow-visible">
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
            <User className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-text-primary tracking-tight">
              Repasse a Dentistas
            </h3>
            <p className="text-[10px] text-text-secondary font-bold uppercase tracking-normal truncate">
              {activeModeMeta.shortSubtitle}
            </p>
          </div>
        </div>
      </div>

      {/* Mode Switcher Button + Dropdown / Mobile Bottom Sheet */}
      <div className="relative mb-6" ref={menuRef}>
        <button
          type="button"
          onClick={handleToggleModeMenu}
          aria-haspopup="listbox"
          aria-expanded={isModeMenuOpen}
          className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-zinc-100/90 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-800 transition-colors text-left cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              {getModeIcon(commissionMode)}
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary block">
                Modelo de Repasse
              </span>
              <span className="text-xs font-semibold text-text-primary truncate block">
                {activeModeMeta.label}
              </span>
            </div>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-text-secondary shrink-0 transition-transform ${
              isModeMenuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {isModeMenuOpen && !isMobileViewport && (
          <div
            role="listbox"
            aria-label="Selecionar modelo de repasse"
            className={`absolute left-0 right-0 ${
              openUpward ? 'bottom-full mb-2' : 'top-full mt-2'
            } bg-surface border border-zinc-200 dark:border-zinc-700 rounded-2xl shadow-xl z-[80] py-2 max-h-[380px] overflow-y-auto`}
          >
            <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-text-secondary border-b border-zinc-100 dark:border-zinc-800">
              Escolha como calcular o repasse
            </div>
            {renderModeOptions()}
          </div>
        )}

        {isModeMenuOpen &&
          isMobileViewport &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[110] flex items-end justify-center bg-black/45 backdrop-blur-xs"
              onClick={() => setIsModeMenuOpen(false)}
            >
              <div
                role="listbox"
                aria-label="Selecionar modelo de repasse"
                onClick={e => e.stopPropagation()}
                className="w-full max-w-lg bg-surface border-t border-zinc-200 dark:border-zinc-800 rounded-t-3xl shadow-2xl overflow-hidden max-h-[82dvh] flex flex-col pb-[max(1rem,env(safe-area-inset-bottom))]"
              >
                <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-2.5 mb-1 shrink-0" />
                <div className="px-4 py-2.5 flex items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary block">
                      Modelo de Repasse
                    </span>
                    <span className="text-sm font-semibold text-text-primary">
                      Escolha como calcular o repasse
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsModeMenuOpen(false)}
                    className="p-2 rounded-full bg-zinc-100 dark:bg-zinc-800 text-text-secondary hover:text-text-primary cursor-pointer"
                    aria-label="Fechar"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="overflow-y-auto flex-1">{renderModeOptions()}</div>
              </div>
            </div>,
            document.body
          )}
      </div>

      {/* Pool info banner for Global & Percentage distributions */}
      {(commissionMode === 'global_split' || commissionMode === 'percentage_split') && (
        <div className="mb-5 p-3.5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
              {poolInfo.hasDedicatedSplit
                ? `Fundo "${poolInfo.splitName}" (${formatPercentLabel(poolInfo.poolPercent)})`
                : 'Base (100% da receita paga)'}
            </span>
            <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
              {formatBRL(poolInfo.poolAmount)}
            </span>
          </div>
          <p className="text-[11px] text-text-secondary">
            {commissionMode === 'global_split'
              ? dentists.length > 0
                ? `Dividido igualmente entre ${dentists.length} dentista(s) (${formatPercentLabel(
                    equalSharePercent
                  )} cada)`
                : 'Cadastre dentistas para aplicar a divisão igualitária'
              : 'Distribuído em porcentagens editáveis entre os dentistas'}
          </p>
        </div>
      )}

      <div className="space-y-4 w-full">
        {dentists.length === 0 ? (
          <p className="text-sm text-text-secondary text-center py-4">
            Nenhum dentista cadastrado.
          </p>
        ) : (
          summariesByDentist.map(({ dentist, prod, summary }) => {
            const isSettling = settlingDentistId === dentist.id;
            const commPctKey = getDraftKey(dentist.id, 'commissionPercentage');
            const fixedKey = getDraftKey(dentist.id, 'fixedAmount');
            const distPctKey = getDraftKey(dentist.id, 'distributionPercentage');

            const commPctDisplay =
              draftInputs[commPctKey] ?? formatNumberForInput(summary.commissionPercent);
            const fixedDisplay =
              draftInputs[fixedKey] ?? formatNumberForInput(summary.fixedAmount, true);
            const distPctDisplay =
              draftInputs[distPctKey] ?? formatNumberForInput(summary.sharePercent);

            return (
              <div
                key={dentist.id}
                className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200/70 dark:border-zinc-800 space-y-3"
              >
                {/* Top header row of each dentist card */}
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-text-primary uppercase tracking-wider block truncate">
                      {dentist.name}
                    </span>

                    {(commissionMode === 'production' || commissionMode === 'mixed') && (
                      <span className="text-[11px] text-text-secondary block">
                        {prod?.items.length || 0} recebimento(s) · Base{' '}
                        {formatBRL(prod?.totalBase || 0)}
                      </span>
                    )}

                    {commissionMode === 'fixed' && (
                      <span className="text-[11px] text-text-secondary block">
                        Repasse fixo mensal
                      </span>
                    )}

                    {(commissionMode === 'global_split' ||
                      commissionMode === 'percentage_split') && (
                      <span className="text-base font-semibold text-text-primary tracking-tight block mt-0.5 tabular-nums">
                        {formatBRL(summary.totalMonth)}
                      </span>
                    )}
                  </div>

                  {/* Right side controls: % or badge */}
                  {(commissionMode === 'production' || commissionMode === 'mixed') && (
                    <div className="flex items-center gap-1 bg-indigo-500/10 px-2 py-1 rounded-lg border border-indigo-500/15 shrink-0">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Porcentagem de comissão de ${dentist.name}`}
                        value={commPctDisplay}
                        onFocus={() =>
                          handleDecimalFocus(
                            dentist.id,
                            'commissionPercentage',
                            summary.commissionPercent
                          )
                        }
                        onChange={e =>
                          handleDecimalChange(
                            dentist.id,
                            'commissionPercentage',
                            e.target.value
                          )
                        }
                        onBlur={() =>
                          handleDecimalBlur(
                            dentist.id,
                            'commissionPercentage',
                            summary.commissionPercent
                          )
                        }
                        onKeyDown={e => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                        className="w-11 bg-transparent text-right text-xs font-semibold text-indigo-600 dark:text-indigo-400 outline-none tabular-nums"
                      />
                      <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                        %
                      </span>
                    </div>
                  )}

                  {commissionMode === 'global_split' && (
                    <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-2.5 py-1 rounded-xl shrink-0 tabular-nums">
                      {formatPercentLabel(summary.sharePercent)}
                    </span>
                  )}

                  {commissionMode === 'percentage_split' && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="flex items-center gap-1 bg-indigo-500/10 px-2 py-1 rounded-lg border border-indigo-500/15">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Porcentagem de distribuição de ${dentist.name}`}
                          value={distPctDisplay}
                          onFocus={() =>
                            handleDecimalFocus(
                              dentist.id,
                              'distributionPercentage',
                              summary.sharePercent
                            )
                          }
                          onChange={e =>
                            handleDecimalChange(
                              dentist.id,
                              'distributionPercentage',
                              e.target.value
                            )
                          }
                          onBlur={() =>
                            handleDecimalBlur(
                              dentist.id,
                              'distributionPercentage',
                              summary.sharePercent
                            )
                          }
                          onKeyDown={e => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          }}
                          className="w-11 bg-transparent text-right text-xs font-semibold text-indigo-600 dark:text-indigo-400 outline-none tabular-nums"
                        />
                        <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                          %
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAdjustDistributionTo100(dentist.id)}
                        className="p-1.5 text-text-secondary hover:text-indigo-600 hover:bg-indigo-500/10 rounded-lg transition-colors active:scale-90 border border-zinc-200 dark:border-zinc-800"
                        title="Ajustar para completar 100%"
                      >
                        <Zap className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Commission percentage slider for production & mixed */}
                {(commissionMode === 'production' || commissionMode === 'mixed') && (
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={Math.round(summary.commissionPercent)}
                    onChange={e =>
                      handleRangeChange(
                        dentist.id,
                        'commissionPercentage',
                        parseInt(e.target.value, 10),
                        false
                      )
                    }
                    onMouseUp={e =>
                      handleRangeChange(
                        dentist.id,
                        'commissionPercentage',
                        parseInt((e.target as HTMLInputElement).value, 10),
                        true
                      )
                    }
                    onTouchEnd={e =>
                      handleRangeChange(
                        dentist.id,
                        'commissionPercentage',
                        parseInt((e.target as HTMLInputElement).value, 10),
                        true
                      )
                    }
                    onKeyUp={e =>
                      handleRangeChange(
                        dentist.id,
                        'commissionPercentage',
                        parseInt((e.target as HTMLInputElement).value, 10),
                        true
                      )
                    }
                    className="w-full accent-indigo-600 cursor-pointer"
                  />
                )}

                {/* Fixed value input for fixed & mixed */}
                {(commissionMode === 'fixed' || commissionMode === 'mixed') && (
                  <div className="flex items-center justify-between gap-3 bg-surface border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2">
                    <label
                      htmlFor={`fixed-repasse-${dentist.id}`}
                      className="text-[11px] font-semibold text-text-secondary whitespace-nowrap"
                    >
                      Valor Fixo
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-text-secondary">R$</span>
                      <input
                        id={`fixed-repasse-${dentist.id}`}
                        type="text"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={fixedDisplay}
                        onFocus={() =>
                          handleDecimalFocus(dentist.id, 'fixedAmount', summary.fixedAmount)
                        }
                        onChange={e =>
                          handleDecimalChange(dentist.id, 'fixedAmount', e.target.value)
                        }
                        onBlur={() =>
                          handleDecimalBlur(dentist.id, 'fixedAmount', summary.fixedAmount)
                        }
                        onKeyDown={e => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                        className="w-28 bg-transparent text-right text-sm font-semibold text-text-primary outline-none tabular-nums"
                      />
                    </div>
                  </div>
                )}

                {/* Mixed mode breakdown pills */}
                {commissionMode === 'mixed' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary bg-surface/70 dark:bg-zinc-950/30 rounded-xl px-3 py-1.5 border border-zinc-200/60 dark:border-zinc-800/80">
                    <span>Fixo: {formatBRL(summary.fixedAmount)}</span>
                    <span>
                      Comissão ({formatPercentLabel(summary.commissionPercent)}):{' '}
                      {formatBRL(summary.productionCommission)}
                    </span>
                  </div>
                )}

                {/* Progress bar for global_split (read-only equal) & percentage_split (interactive) */}
                {commissionMode === 'global_split' && (
                  <div className="relative h-2 bg-zinc-200/80 dark:bg-zinc-800 rounded-full overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(100, summary.sharePercent)}%` }}
                      className="absolute inset-y-0 left-0 rounded-full bg-accent"
                    />
                  </div>
                )}

                {commissionMode === 'percentage_split' && (
                  <div className="relative h-2 bg-zinc-200/80 dark:bg-zinc-800 rounded-full overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(100, summary.sharePercent)}%` }}
                      className="absolute inset-y-0 left-0 rounded-full bg-accent"
                    />
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={Math.round(summary.sharePercent)}
                      onChange={e =>
                        handleRangeChange(
                          dentist.id,
                          'distributionPercentage',
                          parseInt(e.target.value, 10),
                          false
                        )
                      }
                      onMouseUp={e =>
                        handleRangeChange(
                          dentist.id,
                          'distributionPercentage',
                          parseInt((e.target as HTMLInputElement).value, 10),
                          true
                        )
                      }
                      onTouchEnd={e =>
                        handleRangeChange(
                          dentist.id,
                          'distributionPercentage',
                          parseInt((e.target as HTMLInputElement).value, 10),
                          true
                        )
                      }
                      onKeyUp={e =>
                        handleRangeChange(
                          dentist.id,
                          'distributionPercentage',
                          parseInt((e.target as HTMLInputElement).value, 10),
                          true
                        )
                      }
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    />
                  </div>
                )}

                {/* Bottom summary + actions row */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase font-bold text-text-secondary block">
                      {summary.pendingAmount > 0
                        ? 'Em aberto a pagar'
                        : summary.totalMonth > 0 && summary.alreadyPaidAmount > 0
                        ? 'Quitado no mês'
                        : 'Total do mês'}
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatBRL(
                          summary.pendingAmount > 0
                            ? summary.pendingAmount
                            : summary.totalMonth
                        )}
                      </span>
                      {summary.pendingAmount === 0 &&
                        summary.totalMonth > 0 &&
                        summary.alreadyPaidAmount > 0 && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                            <Check className="w-3 h-3" />
                            Pago
                          </span>
                        )}
                    </div>
                    {summary.pendingAmount > 0 && summary.alreadyPaidAmount > 0 && (
                      <span className="text-[10px] text-text-secondary block">
                        Total: {formatBRL(summary.totalMonth)} · Pago:{' '}
                        {formatBRL(summary.alreadyPaidAmount)}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPrintRepasse(dentist)}
                      className="p-2 rounded-xl bg-surface border border-zinc-200 dark:border-zinc-700 text-text-secondary hover:text-indigo-600 transition-colors"
                      title="Imprimir Extrato de Repasse"
                    >
                      <Printer className="w-3.5 h-3.5" />
                    </button>
                    {summary.pendingAmount > 0 && (
                      <button
                        type="button"
                        disabled={isSettling}
                        onClick={() => onSettleRepasse(dentist)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 transition-colors disabled:opacity-60"
                      >
                        {isSettling ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Wallet className="w-3 h-3" />
                        )}
                        Pagar Repasse
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* Mode-specific footer status / total bar */}
        {dentists.length > 0 && commissionMode === 'percentage_split' && (
          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <div
              className={`flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl text-xs font-medium tabular-nums transition-colors ${
                isDistributionComplete
                  ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                  : 'bg-red-500/10 text-red-600 border border-red-500/20'
              }`}
            >
              {isDistributionComplete ? (
                <Check className="w-4 h-4" />
              ) : (
                <AlertTriangle className="w-4 h-4" />
              )}
              Total: {formatPercentLabel(totalDistributionPercentage)}
              {!isDistributionComplete && (
                <span className="ml-1 opacity-70">(Ajuste para 100%)</span>
              )}
            </div>
          </div>
        )}

        {dentists.length > 0 && commissionMode === 'global_split' && (
          <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-medium tabular-nums bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
              <Check className="w-4 h-4 shrink-0" />
              <span>
                Divisão igualitária: {dentists.length}x {formatPercentLabel(equalSharePercent)} (
                {formatBRL(totalMonthAllDentists)})
              </span>
            </div>
          </div>
        )}

        {dentists.length > 0 &&
          (commissionMode === 'production' ||
            commissionMode === 'fixed' ||
            commissionMode === 'mixed') && (
            <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
                Total repasses do mês
              </span>
              <span className="text-sm font-bold text-text-primary tabular-nums">
                {formatBRL(totalMonthAllDentists)}
              </span>
            </div>
          )}
      </div>
    </div>
  );
};
