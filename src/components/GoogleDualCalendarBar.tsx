import React, { useState } from 'react';
import { CalendarDays, CheckCircle2, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { googleCalendarService } from '../services/googleCalendarService';
import {
  DualGoogleCalendarIds,
  ODONTO_GOOGLE_CALENDARS,
  OdontoCalendarKind,
} from '../utils/googleCalendarSync';
import { confirmDialog } from '../context/ToastContext';

interface GoogleDualCalendarBarProps {
  activeKind: OdontoCalendarKind;
  onStatusChanged?: (ids: DualGoogleCalendarIds) => void;
}

const GoogleGLogo: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44c-.28 1.48-1.12 2.74-2.38 3.58v2.98h3.85c2.25-2.08 3.58-5.14 3.58-8.59z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.85-2.98c-1.07.72-2.44 1.14-4.08 1.14-3.14 0-5.8-2.12-6.75-4.97H1.28v3.08C3.25 21.29 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.25 14.28A7.18 7.18 0 0 1 4.87 12c0-.79.14-1.56.38-2.28V6.64H1.28A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.28 5.36l3.97-3.08z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.71 1.28 6.64l3.97 3.08c.95-2.85 3.61-4.97 6.75-4.97z"
    />
  </svg>
);

export const GoogleDualCalendarBar: React.FC<GoogleDualCalendarBarProps> = ({
  activeKind,
  onStatusChanged,
}) => {
  const [calendars, setCalendars] = useState<DualGoogleCalendarIds>(() =>
    googleCalendarService.getStoredCalendars()
  );
  const [connected, setConnected] = useState<boolean>(() =>
    googleCalendarService.isConnected()
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const hasBothCalendars = Boolean(calendars.clinicalId && calendars.marketingPostsId);
  const activeSpec = ODONTO_GOOGLE_CALENDARS[activeKind];

  const handleSetupDualCalendars = async () => {
    const confirmed = await confirmDialog({
      title: 'Sincronizar 2 calendários distintos no Google Calendar',
      message:
        'O OdontoAdmin vai conectar sua conta Google e localizar (ou criar, se ainda não existirem) dois calendários separados:\n\n• Agenda Clínica — OdontoAdmin (consultas e retornos)\n• Calendário de Posts — OdontoAdmin (postagens do Estúdio)\n\nDeseja continuar?',
      confirmLabel: 'Autorizar e sincronizar',
      cancelLabel: 'Cancelar',
    });
    if (!confirmed) return;

    setBusy(true);
    setMessage(null);
    try {
      const result = await googleCalendarService.ensureDualGoogleCalendars();
      if (!result) {
        setMessage('Autorização do Google Calendar cancelada ou indisponível.');
        return;
      }
      setCalendars(result.ids);
      setConnected(true);
      onStatusChanged?.(result.ids);

      const createdLabels: string[] = [];
      if (result.createdClinical) createdLabels.push('Agenda Clínica');
      if (result.createdMarketing) createdLabels.push('Calendário de Posts');

      setMessage(
        createdLabels.length > 0
          ? `Calendários criados e separados no Google Calendar: ${createdLabels.join(' e ')}.`
          : 'Os 2 calendários distintos já estão vinculados na sua conta Google.'
      );
    } catch {
      setMessage('Erro ao sincronizar os calendários no Google Calendar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-surface border border-border-subtle rounded-xl px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <CalendarDays className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} />
          <span className="text-xs font-semibold text-text-primary">
            Google Calendar · 2 calendários separados
          </span>
          <span className="text-[11px] text-text-muted">
            (ativo aqui: <strong className="text-text-primary font-medium">{activeSpec.shortLabel}</strong>)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0" />
            <span>{calendars.clinicalSummary || ODONTO_GOOGLE_CALENDARS.clinical.summary}</span>
            {calendars.clinicalId && (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            )}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-accent shrink-0" />
            <span>
              {calendars.marketingPostsSummary || ODONTO_GOOGLE_CALENDARS.marketing_posts.summary}
            </span>
            {calendars.marketingPostsId && (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            )}
          </span>
        </div>

        {message && (
          <p className="text-[11px] text-text-secondary pt-0.5">{message}</p>
        )}
      </div>

      <div className="flex items-center gap-2 flex-wrap shrink-0">
        {!connected || !hasBothCalendars ? (
          <button
            type="button"
            onClick={() => void handleSetupDualCalendars()}
            disabled={busy}
            className="h-9 px-3.5 rounded-lg bg-white hover:bg-zinc-50 text-[#1F1F1F] border border-[#DADCE0] text-xs font-medium inline-flex items-center gap-2 shadow-2xs transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin text-zinc-500" />
            ) : (
              <GoogleGLogo />
            )}
            <span>
              {hasBothCalendars
                ? 'Reconectar Google Calendar'
                : 'Conectar e criar os 2 calendários'}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleSetupDualCalendars()}
            disabled={busy}
            className="h-8 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-primary inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-text-muted" />
            )}
            <span>Verificar calendários</span>
          </button>
        )}

        <a
          href="https://calendar.google.com"
          target="_blank"
          rel="noopener noreferrer"
          className="h-8 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Abrir Google Calendar</span>
        </a>
      </div>
    </div>
  );
};
