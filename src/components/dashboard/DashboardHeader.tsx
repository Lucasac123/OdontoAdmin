import React from 'react';
import { Eye, EyeOff, Plus, Users } from 'lucide-react';
import { getGreetingByHour } from '../../utils/dashboardMetrics';

interface DashboardHeaderProps {
  clinicName: string;
  dentistName: string;
  hideFinancialValues: boolean;
  onTogglePrivacy: () => void;
  onNavigateAgenda: () => void;
  onNavigatePatients: () => void;
}

function formatDentistGreetingName(dentistName: string): string {
  const rawName = (dentistName || '').trim();
  if (!rawName || rawName === 'Cirurgião(ã)-Dentista') {
    return 'Doutor(a)';
  }
  const tokens = rawName.split(/\s+/);
  if (/^(dr\.?|dra\.?|dr\(a\)\.?)$/i.test(tokens[0]) && tokens[1]) {
    return `${tokens[0]} ${tokens[1]}`;
  }
  return `Dr(a). ${tokens[0]}`;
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
  const greetingName = formatDentistGreetingName(dentistName);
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
        <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight">
          <span className="brand-gradient-text">
            {greeting}, {greetingName}
          </span>
        </h1>
        <div className="flex flex-wrap items-center gap-2 mt-1.5">
          {clinicName && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-accent/10 text-accent border border-accent/20 text-[11px] font-medium">
              {clinicName}
            </span>
          )}
          <p className="text-xs text-text-secondary tabular-nums">
            {dateLabel}
          </p>
        </div>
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
