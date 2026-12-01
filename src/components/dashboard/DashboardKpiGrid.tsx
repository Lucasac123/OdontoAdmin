import React from 'react';
import { motion } from 'motion/react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  DollarSign,
  TrendingUp,
  Users,
} from 'lucide-react';
import { DashboardKpis, formatCurrency } from '../../utils/dashboardMetrics';

interface DashboardKpiGridProps {
  kpis: DashboardKpis;
  hideFinancialValues: boolean;
  onNavigate: (path: string) => void;
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.04 } },
};

const cardVariants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const } },
};

export const DashboardKpiGrid: React.FC<DashboardKpiGridProps> = ({
  kpis,
  hideFinancialValues,
  onNavigate,
}) => {
  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    path: string
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onNavigate(path);
    }
  };

  const renderDelta = (delta: number | null, fallbackLabel: string) => {
    if (delta === null) {
      return (
        <span className="font-mono text-[11px] text-text-muted tabular-nums">
          {fallbackLabel}
        </span>
      );
    }
    const positive = delta >= 0;
    return (
      <span
        className={`inline-flex items-center gap-0.5 font-mono text-[11px] font-medium tabular-nums ${
          positive
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-red-600 dark:text-red-400'
        }`}
      >
        {positive ? (
          <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        ) : (
          <ArrowDownRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        )}
        {positive ? `+${delta}%` : `${delta}%`} vs. mês ant.
      </span>
    );
  };

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4"
    >
      {/* Consultas hoje */}
      <motion.div
        variants={cardVariants}
        role="button"
        tabIndex={0}
        onClick={() => onNavigate('/agenda')}
        onKeyDown={(e) => handleKeyDown(e, '/agenda')}
        className="premium-card p-5 relative overflow-hidden cursor-pointer text-left flex flex-col justify-between"
      >
        <span className="absolute left-0 top-4 bottom-4 w-[3px] rounded-r bg-accent" />
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-accent/12 border border-accent/20 text-accent flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4" strokeWidth={1.6} />
              </div>
              <p className="text-xs font-medium text-text-secondary truncate">Consultas hoje</p>
            </div>
            <span className="font-mono text-[11px] text-accent bg-accent/10 px-2 py-0.5 rounded tabular-nums shrink-0">
              Hoje
            </span>
          </div>
          <p className="font-display text-3xl font-medium text-text-primary mt-2.5 tracking-tight tabular-nums truncate">
            {kpis.todayTotal}
          </p>
        </div>

        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-text-muted tabular-nums">
            <span>{kpis.todayCompleted} concluídas</span>
            <span>{kpis.next7DaysCount} em 7 dias</span>
          </div>
          <div className="w-full h-1 rounded-full bg-surface-raised overflow-hidden">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: `${kpis.todayProgressPercent}%` }}
            />
          </div>
        </div>
      </motion.div>

      {/* Receita do mês */}
      <motion.div
        variants={cardVariants}
        role="button"
        tabIndex={0}
        onClick={() => onNavigate('/financial')}
        onKeyDown={(e) => handleKeyDown(e, '/financial')}
        className="premium-card p-5 cursor-pointer text-left flex flex-col justify-between"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/12 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" strokeWidth={1.6} />
              </div>
              <p className="text-xs font-medium text-text-secondary truncate">Receita no mês</p>
            </div>
            {renderDelta(kpis.incomeDeltaPercent, 'Mês atual')}
          </div>
          <p className="font-display text-3xl font-medium text-text-primary mt-2.5 tracking-tight tabular-nums truncate">
            {formatCurrency(kpis.monthlyIncome, hideFinancialValues)}
          </p>
        </div>

        <p className="mt-3 text-xs text-text-muted tabular-nums truncate">
          {kpis.pendingReceivablesTotal > 0 ? (
            <span className="text-amber-700 dark:text-amber-400">
              A receber: {formatCurrency(kpis.pendingReceivablesTotal, hideFinancialValues)} ({kpis.pendingReceivablesCount})
            </span>
          ) : (
            <span>Tudo recebido até o momento</span>
          )}
        </p>
      </motion.div>

      {/* Resultado líquido */}
      <motion.div
        variants={cardVariants}
        role="button"
        tabIndex={0}
        onClick={() => onNavigate('/financial')}
        onKeyDown={(e) => handleKeyDown(e, '/financial')}
        className="premium-card p-5 cursor-pointer text-left flex flex-col justify-between"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-500/12 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <DollarSign className="w-4 h-4" strokeWidth={1.6} />
              </div>
              <p className="text-xs font-medium text-text-secondary truncate">Resultado líquido</p>
            </div>
            <span
              className={`font-mono text-[11px] tabular-nums shrink-0 ${
                kpis.monthlyBalance < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-text-muted'
              }`}
            >
              {kpis.monthlyIncome > 0
                ? `Margem ${kpis.profitMarginPercent}%`
                : 'Saldo'}
            </span>
          </div>
          <p
            className={`font-display text-3xl font-medium mt-2.5 tracking-tight tabular-nums truncate ${
              !hideFinancialValues && kpis.monthlyBalance < 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-text-primary'
            }`}
          >
            {formatCurrency(kpis.monthlyBalance, hideFinancialValues)}
          </p>
        </div>

        <p className="mt-3 text-xs text-text-muted tabular-nums truncate">
          Despesas: {formatCurrency(kpis.monthlyExpense, hideFinancialValues)}
        </p>
      </motion.div>

      {/* Pacientes */}
      <motion.div
        variants={cardVariants}
        role="button"
        tabIndex={0}
        onClick={() => onNavigate('/patients')}
        onKeyDown={(e) => handleKeyDown(e, '/patients')}
        className="premium-card p-5 cursor-pointer text-left flex flex-col justify-between"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-sky-500/12 border border-sky-500/20 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" strokeWidth={1.6} />
              </div>
              <p className="text-xs font-medium text-text-secondary truncate">Pacientes</p>
            </div>
            <span className="font-mono text-[11px] text-text-muted tabular-nums shrink-0">
              {kpis.newPatientsThisMonth > 0
                ? `+${kpis.newPatientsThisMonth} no mês`
                : 'Base ativa'}
            </span>
          </div>
          <p className="font-display text-3xl font-medium text-text-primary mt-2.5 tracking-tight tabular-nums truncate">
            {kpis.totalPatients}
          </p>
        </div>

        <p className="mt-3 text-xs text-text-muted tabular-nums truncate">
          {kpis.inTreatmentPatients} em tratamento · {kpis.controlledPatients} controlados
        </p>
      </motion.div>
    </motion.div>
  );
};
