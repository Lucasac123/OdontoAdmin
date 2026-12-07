import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Clock, Cloud, Settings, Sparkles } from 'lucide-react';
import {
  type AIQuotaBucketParams,
  type AIQuotaKeyMode,
  type AIQuotaMode,
  formatQuotaResetCountdown,
  formatQuotaTokenCount,
  getAIQuotaSnapshot,
  subscribeAIQuota,
} from '../utils/aiQuotaTracker';
import { getProviderDisplayName } from '../utils/universalModelCatalog';
import type { ModelTier } from '../../api/_lib/modelClassifier';

interface AIQuotaIndicatorProps {
  keyMode: AIQuotaKeyMode;
  providerId: string;
  apiKey?: string;
  customBaseUrl?: string;
  selectedModel?: string;
  isSynced?: boolean;
  variant?: 'header' | 'mobile-bar';
  onOpenSettings?: () => void;
}

const MODE_LABELS: Record<AIQuotaMode, string> = {
  auto: 'Automático',
  lite: 'Econômico',
  balanced: 'Equilibrado',
  pro: 'Avançado',
};

const TIER_ORDER: readonly ModelTier[] = ['lite', 'balanced', 'pro'];

function getColorClass(percent: number): string {
  if (percent > 50) return 'text-green-600 dark:text-green-500';
  if (percent >= 20) return 'text-amber-500';
  return 'text-rose-500';
}

function getBarColorClass(percent: number): string {
  if (percent > 50) return 'bg-green-600 dark:bg-green-500';
  if (percent >= 20) return 'bg-amber-500';
  return 'bg-rose-500';
}

interface QuotaRingProps {
  percent: number;
  size?: number;
  colorClass: string;
  centerLabel?: string;
}

const QuotaRing: React.FC<QuotaRingProps> = ({
  percent,
  size = 18,
  colorClass,
  centerLabel,
}) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = 7.5;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 20 20" className="w-full h-full" aria-hidden="true">
        <circle
          cx="10"
          cy="10"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          className="text-zinc-200 dark:text-zinc-700/80"
        />
        {clamped > 0 && (
          <circle
            cx="10"
            cy="10"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="butt"
            transform="rotate(-90 10 10)"
            className={`${colorClass} transition-[stroke-dashoffset,color] duration-300`}
          />
        )}
      </svg>
      {centerLabel !== undefined && (
        <span className="absolute inset-0 flex items-center justify-center text-[11px] font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
          {centerLabel}
        </span>
      )}
    </div>
  );
};

export const AIQuotaIndicator: React.FC<AIQuotaIndicatorProps> = ({
  keyMode,
  providerId,
  apiKey,
  customBaseUrl,
  selectedModel,
  isSynced = false,
  variant = 'header',
  onOpenSettings,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [, setRevision] = useState(0);

  const bucketParams: AIQuotaBucketParams = useMemo(
    () => ({
      keyMode,
      providerId,
      ...(apiKey ? { apiKey } : {}),
      ...(customBaseUrl ? { customBaseUrl } : {}),
      ...(selectedModel ? { selectedModel } : {}),
    }),
    [keyMode, providerId, apiKey, customBaseUrl, selectedModel]
  );

  useEffect(() => {
    const unsub = subscribeAIQuota(() => {
      setNowMs(Date.now());
      setRevision((r) => r + 1);
    });
    return unsub;
  }, []);

  const snapshot = getAIQuotaSnapshot(bucketParams, nowMs);
  const msUntilReset = Math.max(0, snapshot.resetAt - nowMs);
  const fastTick =
    isOpen ||
    snapshot.isRateLimited ||
    snapshot.resetWindowKind === 'minute' ||
    msUntilReset < 5 * 60_000;

  useEffect(() => {
    const intervalMs = fastTick ? 1000 : 15_000;
    const timer = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [fastTick]);

  const colorClass = getColorClass(snapshot.remainingPercent);
  const compactCountdown = formatQuotaResetCountdown(msUntilReset, true);
  const detailedCountdown = formatQuotaResetCountdown(msUntilReset, false);

  const localResetClock = useMemo(() => {
    try {
      return new Date(snapshot.resetAt).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '--:--';
    }
  }, [snapshot.resetAt]);

  const providerLabel =
    keyMode === 'native'
      ? 'Google Gemini (Nativo)'
      : getProviderDisplayName(providerId, customBaseUrl);

  const activeModeLabel = MODE_LABELS[snapshot.activeMode];

  const sourceBadge =
    snapshot.source === 'api-rate-limit'
      ? {
          label: 'Limite atingido',
          className:
            'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800',
        }
      : snapshot.source === 'api-headers'
        ? {
            label: 'Tempo real da API',
            className:
              'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
          }
        : {
            label: 'Automático',
            className:
              'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700',
          };

  const showTierBreakdown = snapshot.providerId === 'gemini';

  return (
    <div className="relative">
      {variant === 'header' ? (
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-expanded={isOpen}
          title={`${snapshot.remainingPercent}% de cota restante (${activeModeLabel}) • Renova em ${detailedCountdown}`}
          className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-zinc-100/90 dark:bg-zinc-900 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer select-none"
        >
          <span className="font-mono tabular-nums font-semibold text-zinc-800 dark:text-zinc-200">
            {snapshot.remainingPercent}% restante
          </span>
          <span className="text-zinc-300 dark:text-zinc-700">·</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            <Clock className="w-3 h-3 hidden lg:inline text-zinc-400" />
            {compactCountdown}
          </span>
          <QuotaRing percent={snapshot.remainingPercent} size={18} colorClass={colorClass} />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-expanded={isOpen}
          className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 text-xs transition-colors cursor-pointer select-none"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>
              Renova em{' '}
              <strong className="font-mono tabular-nums text-zinc-700 dark:text-zinc-200">
                {compactCountdown}
              </strong>
            </span>
          </span>
          <span className="inline-flex items-center gap-2 font-mono tabular-nums font-semibold text-zinc-700 dark:text-zinc-200">
            <span>{snapshot.remainingPercent}% restante</span>
            <QuotaRing percent={snapshot.remainingPercent} size={18} colorClass={colorClass} />
          </span>
        </button>
      )}

      <AnimatePresence>
        {isOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.97 }}
              transition={{ duration: 0.16 }}
              className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl z-50 p-4 space-y-3.5 text-left"
            >
              {/* Popover Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                    Cota de Tokens da IA
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                    {providerLabel} · {activeModeLabel}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${sourceBadge.className}`}
                  >
                    {sourceBadge.label}
                  </span>
                  {isSynced && keyMode === 'native' && (
                    <span className="inline-flex items-center gap-1 text-[9px] font-medium text-zinc-400 dark:text-zinc-500">
                      <Cloud className="w-2.5 h-2.5" />
                      Sincronizado
                    </span>
                  )}
                </div>
              </div>

              {/* Hero Percentage & Renewal Row */}
              <div className="flex items-center gap-3.5 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950/70 border border-zinc-200/70 dark:border-zinc-800">
                <QuotaRing
                  percent={snapshot.remainingPercent}
                  size={52}
                  colorClass={colorClass}
                  centerLabel={`${snapshot.remainingPercent}%`}
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                    {snapshot.remainingPercent}% restante
                  </p>
                  <p className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-indigo-500 shrink-0" />
                    <span>
                      Renova em{' '}
                      <strong className="font-mono tabular-nums">{detailedCountdown}</strong>
                    </span>
                  </p>
                  <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
                    Renova às {localResetClock} · {snapshot.resetRuleLabel}
                  </p>
                </div>
              </div>

              {/* Fallback Banner when pinned tier exhausted today */}
              {snapshot.hasFallbackAvailable && (
                <div className="px-2.5 py-2 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 text-[11px] font-medium text-amber-800 dark:text-amber-200 flex items-start gap-1.5 leading-snug">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    Perfil esgotado hoje — fallback automático ativo para outro perfil disponível.
                  </span>
                </div>
              )}

              {/* 3-Tier Automatic Breakdown (Gemini pools) */}
              {showTierBreakdown && (
                <div className="p-2.5 rounded-xl bg-zinc-50/80 dark:bg-zinc-950/50 border border-zinc-200/70 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                    <span>Cota por perfil de modelo</span>
                    <span className="font-mono tabular-nums">
                      {snapshot.rpdUsed}/{snapshot.rpdLimit} req
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {TIER_ORDER.map((tierKey) => {
                      const tierSnap = snapshot.tiers[tierKey];
                      const isActiveTier =
                        snapshot.activeMode === 'auto' || snapshot.activeMode === tierKey;
                      const barColor = getBarColorClass(tierSnap.remainingPercent);

                      return (
                        <div
                          key={tierKey}
                          className={`space-y-1 rounded-lg px-1.5 py-1 transition-colors ${
                            snapshot.activeMode === tierKey
                              ? 'bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800'
                              : isActiveTier
                                ? ''
                                : 'opacity-65'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                                {tierSnap.label}
                              </span>
                              {tierSnap.isCalibrated && (
                                <span className="px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[9px] font-semibold">
                                  Calibrado
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 font-mono tabular-nums text-[10px] shrink-0">
                              <span className="text-zinc-500 dark:text-zinc-400">
                                {tierSnap.requestsToday}/{tierSnap.rpdLimit} req
                              </span>
                              <span className="font-bold text-zinc-800 dark:text-zinc-200 w-7 text-right">
                                {tierSnap.remainingPercent}%
                              </span>
                            </div>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-[width,background-color] duration-300 ${barColor}`}
                              style={{ width: `${tierSnap.remainingPercent}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2-Column Usage Metrics */}
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-zinc-50/80 dark:bg-zinc-950/50 border border-zinc-200/70 dark:border-zinc-800 space-y-0.5">
                  <span className="text-[10px] font-semibold text-zinc-400 dark:text-zinc-500 block">
                    Consumo hoje
                  </span>
                  <span className="text-xs font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 block">
                    {formatQuotaTokenCount(snapshot.usedTokens)} tokens
                  </span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums block">
                    {snapshot.requestsToday} req
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-zinc-50/80 dark:bg-zinc-950/50 border border-zinc-200/70 dark:border-zinc-800 space-y-0.5">
                  <span className="text-[10px] font-semibold text-zinc-400 dark:text-zinc-500 block">
                    Último minuto (TPM)
                  </span>
                  <span className="text-xs font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 block">
                    {formatQuotaTokenCount(snapshot.tokensLastMinute)} /{' '}
                    {formatQuotaTokenCount(snapshot.tpmLimitTokens)}
                  </span>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums block">
                    {snapshot.requestsLastMinute} req/min
                  </span>
                </div>
              </div>

              {snapshot.lastModelUsed && (
                <div className="flex items-center justify-between text-[10px] text-zinc-500 dark:text-zinc-400 px-1">
                  <span>Último modelo</span>
                  <span className="font-mono truncate max-w-[180px] text-zinc-700 dark:text-zinc-300">
                    {snapshot.lastModelUsed}
                  </span>
                </div>
              )}

              {/* Automatic Footer */}
              <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                <p className="text-[10px] text-zinc-400 dark:text-zinc-500 leading-snug">
                  Calibração e renovação automáticas com base no uso real da API.
                </p>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onOpenSettings();
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                  >
                    <Settings className="w-3 h-3" />
                    <span>Ajustes</span>
                  </button>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
