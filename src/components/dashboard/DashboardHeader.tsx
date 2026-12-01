import React from 'react';
import { Eye, EyeOff, Plus, Users } from 'lucide-react';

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
  const firstName = dentistName?.trim().split(/\s+/)[0] || dentistName;
  const formattedDate = new Date().toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const dateLabel = formattedDate.charAt(0).toUpperCase() + formattedDate.slice(1);

  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl font-semibold text-text-primary tracking-tight">
          {clinicName || 'Painel clínico'}
        </h1>
        <p className="text-xs text-text-secondary mt-1 tabular-nums">
          {dateLabel}
          {firstName ? ` · Dr(a). ${firstName}` : ''}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onTogglePrivacy}
          className={`h-9 flex items-center gap-2 px-3.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
            hideFinancialValues
              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25'
              : 'bg-surface text-text-secondary hover:text-text-primary border-border-subtle'
          }`}
          title={
            hideFinancialValues
              ? 'Mostrar valores financeiros'
              : 'Ocultar valores financeiros'
          }
          aria-pressed={hideFinancialValues}
          aria-label={
            hideFinancialValues
              ? 'Mostrar valores financeiros'
              : 'Ocultar valores financeiros'
          }
        >
          {hideFinancialValues ? (
            <EyeOff className="w-4 h-4" strokeWidth={1.5} />
          ) : (
            <Eye className="w-4 h-4" strokeWidth={1.5} />
          )}
          <span className="hidden sm:inline">
            {hideFinancialValues ? 'Valores ocultos' : 'Privacidade'}
          </span>
        </button>

        <button
          type="button"
          onClick={onNavigatePatients}
          className="h-9 flex items-center gap-2 px-3.5 rounded-lg bg-surface border border-border-subtle text-text-secondary hover:text-text-primary text-xs font-medium transition-colors cursor-pointer"
        >
          <Users className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
          <span>Pacientes</span>
        </button>

        <button
          type="button"
          onClick={onNavigateAgenda}
          className="h-9 flex items-center gap-2 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium transition-colors active:scale-[0.98] cursor-pointer"
        >
          <Plus className="w-4 h-4" strokeWidth={1.5} />
          <span>Agenda</span>
        </button>
      </div>
    </div>
  );
};
