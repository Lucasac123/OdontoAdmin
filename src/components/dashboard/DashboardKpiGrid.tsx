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
  visible: { opacity: 1, transition: { staggerChildren: 0.07 } },
};

const cardVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0 },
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

  const renderDeltaBadge = (delta: number | null, fallbackLabel: string, fallbackClass: string) => {
    if (delta === null) {
      return (
        <span className={`text-[10px] font-black px-2.5 py-1 rounded-lg uppercase tracking-widest ${fallbackClass}`}>
          {fallbackLabel}
        </span>
      );
    }
    const positive = delta >= 0;
    return (
      <span
        className={`inline-flex items-center gap-0.5 text-[10px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wider ${
          positive
            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
            : 'bg-red-500/10 text-red-600 dark:text-red-400'
        }`}
      >
        {positive ? (
          <ArrowUpRight className="w-3 h-3" />
        ) : (
          <ArrowDownRight className="w-3 h-3" />
        )}
        {positive ? `+${delta}%` : `${delta}%`}
      </span>
    );
  };

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6"
    >
      {/* Consultas Hoje */}
      <motion.div
        variants={cardVariants}
        whileHover={{ y: -5 }}
        whileTap={{ scale: 0.98 }}
        role="button"
        tabIndex={0}
        onClick={() => onNavigate('/agenda')}
        onKeyDown={(e) => handleKeyDown(e, '/agenda')}
        className="premium-card p-6 relative overflow-hidden group cursor-pointer text-left"
      >
        <div className="absolute top-0 right-0 w-32 h-32 bg-accent/5 rounded-bl-full -mr-12 -mt-12 transition-all group-hover:bg-accent/10 duration-500" />
        <div className="flex items-center justify-between mb-4">
          <div className="w-12 h-12 rounded-2xl bg-accent/10 flex items-center justify-center text-accent">
            <Calendar className="w-6 h-6" />
          </div>
          <span className="text-[10px] font-black text-accent bg-accent/10 px-2.5 py-1 rounded-lg uppercase tracking-widest">
            Hoje
          </span>
        </div>
        <p className="text-sm font-semibold text-text-secondary">Consultas Hoje</p>
        <p className="font-display text-2xl sm:text-3xl xl:text-4xl font-bold text-text-primary mt-1 tracking-tight truncate">
          {kpis.todayTotal}
        </p>
        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-text-secondary font-medium">
            <span>{kpis.todayCompleted} concluídas</span>
            <span>{kpis.next7DaysCount} na semana</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-accent transition-all duration-500"
              style={{ width: `${kpis.todayProgressPercent}%` }}
            />
          </div>
        </div>
      </motion.div>

      {/* Receita do Mês */}
      <motion.div
        variants={cardVariants}
        whileHover={{ y: -5 }}
        whileTap={{ scale: 0.98 }}
        role="button"
        tabIndex={0}
        onClick={() => onNavigate('/financial')}
        onKeyDown={(e) => handleKeyDown(e, '/financial')}
        className="premium-card p-6 relative overflow-hidden group cursor-pointer text-left"
      >
        <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-bl-full -mr-12 -mt-12 transition-all group-hover:bg-emerald-500/10 duration-500" />
        <div className="flex items-center justify-between mb-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 flex items-center justify-center text-emerald-500">
            <TrendingUp className="w-6 h-6" />
          </div>
          {renderDeltaBadge(
            kpis.incomeDeltaPercent,
            'Mês',
            'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
          )}
        </div>
        <p className="text-sm font-semibold text-text-secondary">Receita do Mês</p>
        <p className="font-display text-2xl sm:text-3xl xl:text-4xl font-bold text-text-primary mt-1 tracking-tight truncate">
          {formatCurrency(kpis.monthlyIncome, hideFinancialValues)}
        </p>
        <p className="mt-3 text-[11px] font-medium text-text-secondary truncate">
          {kpis.pendingReceivablesTotal > 0 ? (
            <span className="text-amber-600 dark:text-amber-400 font-semibold">
              A receber: {formatCurrency(kpis.pendingReceivablesTotal, hideFinancialValues)} ({kpis.pendingReceivablesCount})
            </span>
          ) : (
            <span>Tudo recebido até o momento</span>
          )}
        </p>
      </motion.div>

      {/* Resultado Líquido */}
      <motion.div
        variants={cardVariants}
        whileHover={{ y: -5 }}
        whileTap={{ scale: 0.98 }}
        role="button"
        tabIndex={0}
        onClick={() => onNavigate('/financial')}
        onKeyDown={(e) => handleKeyDown(e, '/financial')}
        className="premium-card p-6 relative overflow-hidden group cursor-pointer text-left"
      >
        <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/5 rounded-bl-full -mr-12 -mt-12 transition-all group-hover:bg-blue-500/10 duration-500" />
        <div className="flex items-center justify-between mb-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-500/10 flex items-center justify-center text-blue-500">
            <DollarSign className="w-6 h-6" />
          </div>
          <span
            className={`text-[10px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wider ${
              kpis.monthlyBalance < 0
                ? 'text-red-600 dark:text-red-400 bg-red-500/10'
                : 'text-blue-600 dark:text-blue-400 bg-blue-500/10'
            }`}
          >
            {kpis.monthlyIncome > 0
              ? `Margem ${kpis.profitMarginPercent}%`
              : 'Saldo'}
          </span>
        </div>
        <p className="text-sm font-semibold text-text-secondary">Resultado Líquido</p>
        <p
          className={`font-display text-2xl sm:text-3xl xl:text-4xl font-bold mt-1 tracking-tight truncate ${
            !hideFinancialValues && kpis.monthlyBalance < 0
              ? 'text-red-600 dark:text-red-400'
              : 'text-text-primary'
          }`}
        >
          {formatCurrency(kpis.monthlyBalance, hideFinancialValues)}
        </p>
        <p className="mt-3 text-[11px] font-medium text-text-secondary truncate">
          Despesas no mês: {formatCurrency(kpis.monthlyExpense, hideFinancialValues)}
        </p>
      </motion.div>

      {/* Pacientes */}
      <motion.div
        variants={cardVariants}
        whileHover={{ y: -5 }}
        whileTap={{ scale: 0.98 }}
        role="button"
        tabIndex={0}
        onClick={() => onNavigate('/patients')}
        onKeyDown={(e) => handleKeyDown(e, '/patients')}
        className="premium-card p-6 relative overflow-hidden group cursor-pointer text-left"
      >
        <div className="absolute top-0 right-0 w-32 h-32 bg-purple-500/5 rounded-bl-full -mr-12 -mt-12 transition-all group-hover:bg-purple-500/10 duration-500" />
        <div className="flex items-center justify-between mb-4">
          <div className="w-12 h-12 rounded-2xl bg-purple-500/10 flex items-center justify-center text-purple-500">
            <Users className="w-6 h-6" />
          </div>
          <span className="text-[10px] font-black text-purple-600 dark:text-purple-400 bg-purple-500/10 px-2.5 py-1 rounded-lg uppercase tracking-widest">
            {kpis.newPatientsThisMonth > 0
              ? `+${kpis.newPatientsThisMonth} mês`
              : 'Total'}
          </span>
        </div>
        <p className="text-sm font-semibold text-text-secondary">Pacientes</p>
        <p className="font-display text-2xl sm:text-3xl xl:text-4xl font-bold text-text-primary mt-1 tracking-tight truncate">
          {kpis.totalPatients}
        </p>
        <p className="mt-3 text-[11px] font-medium text-text-secondary truncate">
          {kpis.inTreatmentPatients} em tratamento · {kpis.controlledPatients} controlados
        </p>
      </motion.div>
    </motion.div>
  );
};
