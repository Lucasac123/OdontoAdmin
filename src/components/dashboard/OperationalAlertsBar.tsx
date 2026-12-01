import React from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Gift,
  MessageCircle,
  Microscope,
  Package,
} from 'lucide-react';
import { Patient } from '../../types';
import { formatCurrency, OperationalAlerts } from '../../utils/dashboardMetrics';
import { normalizeWhatsAppPhone } from '../../data/marketingTemplates';

interface OperationalAlertsBarProps {
  alerts: OperationalAlerts;
  hideFinancialValues: boolean;
  onNavigate: (path: string) => void;
  onSendBirthdayWhatsApp: (patient: Patient) => void;
}

export const OperationalAlertsBar: React.FC<OperationalAlertsBarProps> = ({
  alerts,
  hideFinancialValues,
  onNavigate,
  onSendBirthdayWhatsApp,
}) => {
  const hasLowStock = alerts.lowStockItems.length > 0;
  const hasLabAlerts =
    alerts.overdueLabJobs.length > 0 ||
    alerts.dueTodayLabJobs.length > 0 ||
    alerts.readyLabJobs.length > 0;
  const hasPendingFinances = alerts.pendingFinancesCount > 0;
  const hasTodayBirthdays = alerts.todayBirthdays.length > 0;

  const hasAnyAlert =
    hasLowStock || hasLabAlerts || hasPendingFinances || hasTodayBirthdays;

  if (!hasAnyAlert) {
    return (
      <div className="bg-surface border border-border-subtle rounded-xl px-4 py-3 flex items-center gap-2.5">
        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
        <CheckCircle2 className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
        <p className="text-xs text-text-secondary">
          Operação em dia: sem alertas críticos de estoque, laboratório ou recebimentos pendentes
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
      {hasLowStock && (
        <button
          type="button"
          onClick={() => onNavigate('/inventory')}
          className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-surface border border-border-subtle hover:border-amber-500/35 transition-colors text-left group cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-amber-500/12 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 relative">
              <Package className="w-4 h-4" strokeWidth={1.6} />
              <span className="w-2 h-2 rounded-full bg-amber-500 absolute -top-0.5 -right-0.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-text-primary tabular-nums">
                {alerts.lowStockItems.length}{' '}
                {alerts.lowStockItems.length === 1
                  ? 'item em estoque crítico'
                  : 'itens em estoque crítico'}
              </p>
              <p className="text-xs text-text-muted truncate mt-0.5">
                {alerts.lowStockItems
                  .slice(0, 2)
                  .map((i) => i.name)
                  .join(', ')}
                {alerts.lowStockItems.length > 2 ? '…' : ''}
              </p>
            </div>
          </div>
          <ChevronRight
            className="w-4 h-4 text-text-muted group-hover:text-text-primary transition-colors shrink-0"
            strokeWidth={1.5}
          />
        </button>
      )}

      {hasLabAlerts && (
        <button
          type="button"
          onClick={() => onNavigate('/laboratory')}
          className={`flex items-center justify-between gap-3 p-3.5 rounded-xl bg-surface border border-border-subtle transition-colors text-left group cursor-pointer ${
            alerts.overdueLabJobs.length > 0
              ? 'hover:border-red-500/35'
              : 'hover:border-accent/35'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 relative ${
                alerts.overdueLabJobs.length > 0
                  ? 'bg-red-500/12 border-red-500/20 text-red-600 dark:text-red-400'
                  : 'bg-accent/12 border-accent/20 text-accent'
              }`}
            >
              <Microscope className="w-4 h-4" strokeWidth={1.6} />
              <span
                className={`w-2 h-2 rounded-full absolute -top-0.5 -right-0.5 ${
                  alerts.overdueLabJobs.length > 0 ? 'bg-red-500' : 'bg-accent'
                }`}
              />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-text-primary">
                Laboratório e próteses
              </p>
              <p className="text-xs text-text-muted truncate mt-0.5 tabular-nums">
                {[
                  alerts.overdueLabJobs.length > 0
                    ? `${alerts.overdueLabJobs.length} atrasado(s)`
                    : null,
                  alerts.dueTodayLabJobs.length > 0
                    ? `${alerts.dueTodayLabJobs.length} p/ hoje`
                    : null,
                  alerts.readyLabJobs.length > 0
                    ? `${alerts.readyLabJobs.length} recebido(s)`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
          <ChevronRight
            className="w-4 h-4 text-text-muted group-hover:text-text-primary transition-colors shrink-0"
            strokeWidth={1.5}
          />
        </button>
      )}

      {hasPendingFinances && (
        <button
          type="button"
          onClick={() => onNavigate('/financial')}
          className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-surface border border-border-subtle hover:border-amber-500/35 transition-colors text-left group cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-amber-500/12 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 relative">
              <Clock className="w-4 h-4" strokeWidth={1.6} />
              <span className="w-2 h-2 rounded-full bg-amber-500 absolute -top-0.5 -right-0.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-text-primary tabular-nums">
                {alerts.pendingFinancesCount}{' '}
                {alerts.pendingFinancesCount === 1
                  ? 'recebimento pendente'
                  : 'recebimentos pendentes'}
              </p>
              <p className="text-xs text-text-muted truncate mt-0.5 tabular-nums">
                Total: {formatCurrency(alerts.pendingFinancesTotal, hideFinancialValues)}
              </p>
            </div>
          </div>
          <ChevronRight
            className="w-4 h-4 text-text-muted group-hover:text-text-primary transition-colors shrink-0"
            strokeWidth={1.5}
          />
        </button>
      )}

      {hasTodayBirthdays && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-surface border border-border-subtle">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-accent/12 border border-accent/20 text-accent flex items-center justify-center shrink-0 relative">
              <Gift className="w-4 h-4" strokeWidth={1.6} />
              <span className="w-2 h-2 rounded-full bg-accent absolute -top-0.5 -right-0.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-text-primary truncate tabular-nums">
                {alerts.todayBirthdays.length === 1
                  ? `Aniversário hoje: ${alerts.todayBirthdays[0].name.split(' ')[0]}`
                  : `${alerts.todayBirthdays.length} aniversariantes hoje`}
              </p>
              <p className="text-xs text-text-muted truncate mt-0.5">
                {alerts.todayBirthdays
                  .slice(0, 2)
                  .map((p) => p.name)
                  .join(', ')}
              </p>
            </div>
          </div>

          {alerts.todayBirthdays.length === 1 &&
          normalizeWhatsAppPhone(alerts.todayBirthdays[0].phone) ? (
            <button
              type="button"
              onClick={() => onSendBirthdayWhatsApp(alerts.todayBirthdays[0])}
              className="p-2 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors shrink-0 cursor-pointer"
              title="Enviar parabéns no WhatsApp"
              aria-label="Enviar parabéns no WhatsApp"
            >
              <MessageCircle className="w-4 h-4" strokeWidth={1.5} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('/marketing')}
              className="p-2 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-raised transition-colors shrink-0 cursor-pointer"
              title="Ver no Marketing"
              aria-label="Ver aniversariantes no Marketing"
            >
              <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
