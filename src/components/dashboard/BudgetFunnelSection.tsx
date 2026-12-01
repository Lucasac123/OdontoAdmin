import React, { useMemo, useState } from 'react';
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
    dotClass: string;
  }[] = [
    {
      key: 'negotiation',
      title: 'Em negociação',
      items: summary.negotiation,
      totalValue: summary.negotiationValue,
      icon: <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" strokeWidth={1.5} />,
      dotClass: 'bg-amber-500',
    },
    {
      key: 'approved',
      title: 'Aprovados',
      items: summary.approved,
      totalValue: summary.approvedValue,
      icon: <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />,
      dotClass: 'bg-emerald-500',
    },
    {
      key: 'rejected',
      title: 'Recusados',
      items: summary.rejected,
      totalValue: summary.rejectedValue,
      icon: <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" strokeWidth={1.5} />,
      dotClass: 'bg-red-500',
    },
  ];

  const renderDealCard = (deal: CRMDeal) => {
    const patient = patientsMap.get(deal.patientId);
    const hasPhone = Boolean(patient && normalizeWhatsAppPhone(patient.phone));
    const dateObj = parseSafeDate(deal.updatedAt || deal.createdAt);
    const isUpdating = updatingDealId === deal.id;

    return (
      <div
        key={deal.id}
        onClick={() => onOpenPatient(deal.patientId)}
        className="bg-surface p-3.5 rounded-xl border border-border-subtle cursor-pointer hover:border-accent/40 transition-colors group"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-medium text-sm text-text-primary group-hover:text-accent transition-colors truncate">
              {deal.patientName}
            </p>
            <p className="text-xs text-text-secondary mt-0.5 line-clamp-1">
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
                  className="p-1 rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                  title="Acompanhar orçamento via WhatsApp"
                  aria-label="Acompanhar orçamento via WhatsApp"
                >
                  <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              )}
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => onUpdateDealStatus(deal, 'approved')}
                className="p-1 rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                title="Marcar orçamento como aprovado"
                aria-label="Aprovar orçamento"
              >
                <CheckCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => onUpdateDealStatus(deal, 'rejected')}
                className="p-1 rounded-md text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-40 cursor-pointer"
                title="Marcar orçamento como recusado"
                aria-label="Recusar orçamento"
              >
                <XCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>

        <div className="flex justify-between items-center mt-2.5 pt-2.5 border-t border-border-subtle">
          <span className="font-mono text-xs font-medium text-text-primary tabular-nums">
            {formatCurrency(Number(deal.value) || 0, hideFinancialValues)}
          </span>
          <span className="font-mono text-[11px] text-text-muted tabular-nums">
            {dateObj ? dateObj.toLocaleDateString('pt-BR') : '--'}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="premium-card p-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-text-primary flex items-center gap-2 tracking-tight">
            <Briefcase className="w-[18px] h-[18px] text-text-muted" strokeWidth={1.5} />
            Controle de orçamentos
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            Funil de negociações e aprovações em acompanhamento
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 tabular-nums">
          <span className="px-2.5 py-1 rounded-lg bg-surface-raised border border-border-subtle text-xs text-text-secondary font-mono tabular-nums">
            Negociando: {formatCurrency(summary.negotiationValue, hideFinancialValues)}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-surface-raised border border-border-subtle text-xs text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
            Aprovados: {formatCurrency(summary.approvedValue, hideFinancialValues)}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-accent/10 text-xs text-accent font-mono tabular-nums font-medium">
            Conversão: {summary.conversionRatePercent}%
          </span>
        </div>
      </div>

      {/* Mobile Stage Tabs */}
      <div className="flex md:hidden items-center gap-1 mb-4 p-1 rounded-lg bg-surface-raised border border-border-subtle">
        {columns.map((col) => {
          const active = mobileStage === col.key;
          return (
            <button
              key={col.key}
              type="button"
              onClick={() => setMobileStage(col.key)}
              className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                active
                  ? 'bg-surface text-text-primary shadow-xs'
                  : 'text-text-secondary'
              }`}
            >
              {col.title.replace('Em ', '')} ({col.items.length})
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {columns.map((col) => (
          <div
            key={col.key}
            className={`${
              mobileStage === col.key ? 'block' : 'hidden md:block'
            } bg-surface-raised/50 rounded-xl p-4 border border-border-subtle`}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-medium text-text-primary flex items-center gap-2">
                {col.icon}
                {col.title}
              </h3>
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="text-text-secondary">
                  {formatCurrency(col.totalValue, hideFinancialValues)}
                </span>
                <span className="text-text-muted">({col.items.length})</span>
              </div>
            </div>

            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1 hide-scrollbar">
              {col.items.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-xs text-text-muted">
                    Nenhum orçamento nesta etapa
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
