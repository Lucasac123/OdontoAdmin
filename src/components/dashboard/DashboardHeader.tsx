import React from 'react';
import { Calendar, Eye, EyeOff, Plus, Users } from 'lucide-react';
import { getGreetingByHour } from '../../utils/dashboardMetrics';

interface DashboardHeaderProps {
  clinicName: string;
  dentistName: string;
  hideFinancialValues: boolean;
  onTogglePrivacy: () => void;
  onNavigateAgenda: () => void;
  onNavigatePatients: () => void;
}

export const DashboardHeader: React.FC<DashboardHeaderProps> = ({
  clinicName,
  dentistName,
  hideFinancialValues,
  onTogglePrivacy,
  onNavigateAgenda,
  onNavigatePatients,
}) => {
  const greeting = getGreetingByHour();
  const firstName = dentistName?.trim().split(/\s+/)[0] || dentistName;

  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-2xl md:text-3xl font-bold text-text-primary tracking-tight">
            {greeting}, {firstName}
          </h1>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-accent/10 text-accent border border-accent/15">
            {clinicName}
          </span>
        </div>
        <p className="text-sm text-text-secondary mt-1">
          Visão geral clínica, financeira e operacional do seu consultório em tempo real.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 px-3.5 py-2 bg-surface border border-border-subtle rounded-2xl shadow-premium">
          <Calendar className="w-4 h-4 text-accent" />
          <span className="text-xs font-bold text-text-primary uppercase tracking-wide">
            {new Date().toLocaleDateString('pt-BR', {
              weekday: 'short',
              day: '2-digit',
              month: 'short',
            })}
          </span>
        </div>

        <button
          type="button"
          onClick={onTogglePrivacy}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-2xl border text-xs font-bold transition-all cursor-pointer ${
            hideFinancialValues
              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25'
              : 'bg-surface text-text-secondary hover:text-text-primary border-border-subtle shadow-premium'
          }`}
          title={
            hideFinancialValues
              ? 'Mostrar valores financeiros'
              : 'Ocultar valores financeiros (Modo Privacidade)'
          }
          aria-pressed={hideFinancialValues}
          aria-label={
            hideFinancialValues
              ? 'Mostrar valores financeiros'
              : 'Ocultar valores financeiros'
          }
        >
          {hideFinancialValues ? (
            <EyeOff className="w-4 h-4" />
          ) : (
            <Eye className="w-4 h-4" />
          )}
          <span className="hidden sm:inline">
            {hideFinancialValues ? 'Valores ocultos' : 'Privacidade'}
          </span>
        </button>

        <button
          type="button"
          onClick={onNavigatePatients}
          className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-surface border border-border-subtle text-text-primary hover:border-indigo-500/40 text-xs font-bold shadow-premium transition-all cursor-pointer"
        >
          <Users className="w-4 h-4 text-indigo-500" />
          <span>Pacientes</span>
        </button>

        <button
          type="button"
          onClick={onNavigateAgenda}
          className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md dark:shadow-none transition-all active:scale-[0.98] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Agenda</span>
        </button>
      </div>
    </div>
  );
};
