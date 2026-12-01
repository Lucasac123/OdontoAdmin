import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  DollarSign,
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
      <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <p className="text-xs font-semibold">
            Operação em dia: sem alertas críticos de estoque, laboratório ou recebimentos pendentes.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
      {hasLowStock && (
        <button
          type="button"
          onClick={() => onNavigate('/inventory')}
          className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 hover:border-amber-500/50 transition-all text-left group cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-text-primary flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                {alerts.lowStockItems.length}{' '}
                {alerts.lowStockItems.length === 1
                  ? 'item em estoque crítico'
                  : 'itens em estoque crítico'}
              </p>
              <p className="text-[11px] text-text-secondary truncate mt-0.5">
                {alerts.lowStockItems
                  .slice(0, 2)
                  .map((i) => i.name)
                  .join(', ')}
                {alerts.lowStockItems.length > 2 ? '…' : ''}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-text-secondary group-hover:translate-x-0.5 transition-transform shrink-0" />
        </button>
      )}

      {hasLabAlerts && (
        <button
          type="button"
          onClick={() => onNavigate('/laboratory')}
          className={`flex items-center justify-between gap-3 p-4 rounded-2xl border transition-all text-left group cursor-pointer ${
            alerts.overdueLabJobs.length > 0
              ? 'bg-red-500/10 border-red-500/25 hover:border-red-500/50'
              : 'bg-cyan-500/10 border-cyan-500/25 hover:border-cyan-500/50'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                alerts.overdueLabJobs.length > 0
                  ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                  : 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
              }`}
            >
              <Microscope className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-text-primary">
                Laboratório & Próteses
              </p>
              <p className="text-[11px] text-text-secondary truncate mt-0.5">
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
          <ChevronRight className="w-4 h-4 text-text-secondary group-hover:translate-x-0.5 transition-transform shrink-0" />
        </button>
      )}

      {hasPendingFinances && (
        <button
          type="button"
          onClick={() => onNavigate('/financial')}
          className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-orange-500/10 border border-orange-500/25 hover:border-orange-500/50 transition-all text-left group cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-orange-500/15 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-text-primary flex items-center gap-1">
                <DollarSign className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                {alerts.pendingFinancesCount}{' '}
                {alerts.pendingFinancesCount === 1
                  ? 'recebimento pendente'
                  : 'recebimentos pendentes'}
              </p>
              <p className="text-[11px] text-text-secondary truncate mt-0.5">
                Total: {formatCurrency(alerts.pendingFinancesTotal, hideFinancialValues)}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-text-secondary group-hover:translate-x-0.5 transition-transform shrink-0" />
        </button>
      )}

      {hasTodayBirthdays && (
        <div className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-pink-500/10 border border-pink-500/25">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-pink-500/15 text-pink-600 dark:text-pink-400 flex items-center justify-center shrink-0">
              <Gift className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-text-primary truncate">
                {alerts.todayBirthdays.length === 1
                  ? `Aniversário hoje: ${alerts.todayBirthdays[0].name.split(' ')[0]}`
                  : `${alerts.todayBirthdays.length} aniversariantes hoje`}
              </p>
              <p className="text-[11px] text-text-secondary truncate mt-0.5">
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
              className="p-2 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 transition-colors shrink-0 cursor-pointer"
              title="Enviar parabéns no WhatsApp"
              aria-label="Enviar parabéns no WhatsApp"
            >
              <MessageCircle className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('/marketing')}
              className="p-2 rounded-xl bg-pink-500/15 text-pink-600 dark:text-pink-400 hover:bg-pink-500/25 transition-colors shrink-0 cursor-pointer"
              title="Ver no Marketing"
              aria-label="Ver aniversariantes no Marketing"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
