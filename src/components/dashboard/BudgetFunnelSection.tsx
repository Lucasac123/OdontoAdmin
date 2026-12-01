import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Briefcase,
  CheckCircle,
  Clock,
  MessageCircle,
  XCircle,
} from 'lucide-react';
import { CRMDeal, Patient } from '../../types';
import {
  computeBudgetFunnelSummary,
  formatCurrency,
  parseSafeDate,
} from '../../utils/dashboardMetrics';
import { normalizeWhatsAppPhone } from '../../data/marketingTemplates';

interface BudgetFunnelSectionProps {
  deals: CRMDeal[];
  patientsMap: Map<string, Patient>;
  hideFinancialValues: boolean;
  updatingDealId: string | null;
  onOpenPatient: (patientId: string) => void;
  onUpdateDealStatus: (deal: CRMDeal, status: CRMDeal['status']) => void;
  onSendBudgetWhatsApp: (deal: CRMDeal, patient: Patient) => void;
}

type FunnelStage = CRMDeal['status'];

export const BudgetFunnelSection: React.FC<BudgetFunnelSectionProps> = ({
  deals,
  patientsMap,
  hideFinancialValues,
  updatingDealId,
  onOpenPatient,
  onUpdateDealStatus,
  onSendBudgetWhatsApp,
}) => {
  const [mobileStage, setMobileStage] = useState<FunnelStage>('negotiation');
  const summary = useMemo(() => computeBudgetFunnelSummary(deals), [deals]);

  const columns: {
    key: FunnelStage;
    title: string;
    items: CRMDeal[];
    totalValue: number;
    icon: React.ReactNode;
    titleClass: string;
    badgeClass: string;
  }[] = [
    {
      key: 'negotiation',
      title: 'Em Negociação',
      items: summary.negotiation,
      totalValue: summary.negotiationValue,
      icon: <Clock className="w-4 h-4" />,
      titleClass: 'text-yellow-800 dark:text-yellow-400',
      badgeClass:
        'bg-yellow-100 dark:bg-yellow-500/15 text-yellow-700 dark:text-yellow-400',
    },
    {
      key: 'approved',
      title: 'Aprovados',
      items: summary.approved,
      totalValue: summary.approvedValue,
      icon: <CheckCircle className="w-4 h-4" />,
      titleClass: 'text-emerald-800 dark:text-emerald-400',
      badgeClass:
        'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
    },
    {
      key: 'rejected',
      title: 'Recusados',
      items: summary.rejected,
      totalValue: summary.rejectedValue,
      icon: <XCircle className="w-4 h-4" />,
      titleClass: 'text-red-800 dark:text-red-400',
      badgeClass:
        'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-400',
    },
  ];

  const renderDealCard = (deal: CRMDeal) => {
    const patient = patientsMap.get(deal.patientId);
    const hasPhone = Boolean(patient && normalizeWhatsAppPhone(patient.phone));
    const dateObj = parseSafeDate(deal.updatedAt || deal.createdAt);
    const isUpdating = updatingDealId === deal.id;

    return (
      <motion.div
        whileHover={{ scale: 1.015 }}
        key={deal.id}
        onClick={() => onOpenPatient(deal.patientId)}
        className="bg-surface p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm cursor-pointer hover:border-indigo-500/50 transition-all group"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-bold text-sm text-text-primary group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate">
              {deal.patientName}
            </p>
            <p className="text-xs text-text-secondary mt-1 line-clamp-1">
              {deal.title}
            </p>
          </div>

          {deal.status === 'negotiation' && (
            <div
              className="flex items-center gap-1 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              {hasPhone && patient && (
                <button
                  type="button"
                  onClick={() => onSendBudgetWhatsApp(deal, patient)}
                  className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                  title="Acompanhar orçamento via WhatsApp"
                  aria-label="Acompanhar orçamento via WhatsApp"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => onUpdateDealStatus(deal, 'approved')}
                className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                title="Marcar orçamento como aprovado"
                aria-label="Aprovar orçamento"
              >
                <CheckCircle className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => onUpdateDealStatus(deal, 'rejected')}
                className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                title="Marcar orçamento como recusado"
                aria-label="Recusar orçamento"
              >
                <XCircle className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex justify-between items-center mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
            {formatCurrency(Number(deal.value) || 0, hideFinancialValues)}
          </span>
          <span className="text-[10px] font-medium text-text-secondary">
            {dateObj ? dateObj.toLocaleDateString('pt-BR') : '--'}
          </span>
        </div>
      </motion.div>
    );
  };

  return (
    <div className="premium-card p-6 sm:p-8 !translate-y-0 hover:!shadow-premium">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="font-display text-xl font-bold text-text-primary flex items-center gap-2">
            <Briefcase className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
            Controle de Orçamentos
          </h2>
          <p className="text-sm text-text-secondary mt-1">
            Acompanhe o funil de negociações e aprove ou faça follow-up com um clique
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-3 py-1.5 rounded-xl bg-yellow-500/10 border border-yellow-500/20 text-xs font-bold text-yellow-700 dark:text-yellow-400">
            Negociando: {formatCurrency(summary.negotiationValue, hideFinancialValues)}
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs font-bold text-emerald-700 dark:text-emerald-400">
            Aprovados: {formatCurrency(summary.approvedValue, hideFinancialValues)}
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs font-bold text-indigo-600 dark:text-indigo-400">
            Conversão: {summary.conversionRatePercent}%
          </div>
        </div>
      </div>

      {/* Mobile Stage Tabs */}
      <div className="flex md:hidden items-center gap-1.5 mb-4 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-border-subtle">
        {columns.map((col) => {
          const active = mobileStage === col.key;
          return (
            <button
              key={col.key}
              type="button"
              onClick={() => setMobileStage(col.key)}
              className={`flex-1 py-2 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                active
                  ? 'bg-surface text-text-primary shadow-sm'
                  : 'text-text-secondary'
              }`}
            >
              {col.title.replace('Em ', '')} ({col.items.length})
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {columns.map((col) => (
          <div
            key={col.key}
            className={`${
              mobileStage === col.key ? 'block' : 'hidden md:block'
            } bg-zinc-50/60 dark:bg-zinc-800/25 rounded-3xl p-5 border border-zinc-100 dark:border-zinc-800`}
          >
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3
                className={`font-display font-semibold flex items-center gap-2 uppercase text-[10px] tracking-widest ${col.titleClass}`}
              >
                {col.icon}
                {col.title}
              </h3>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-text-secondary">
                  {formatCurrency(col.totalValue, hideFinancialValues)}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${col.badgeClass}`}
                >
                  {col.items.length}
                </span>
              </div>
            </div>

            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1 hide-scrollbar">
              {col.items.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-xs text-text-secondary italic">
                    Nenhum orçamento.
                  </p>
                </div>
              ) : (
                col.items.map(renderDealCard)
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
