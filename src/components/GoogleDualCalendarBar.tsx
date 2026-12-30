import React, { useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, ExternalLink, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { googleCalendarService } from '../services/googleCalendarService';
import {
  DualGoogleCalendarIds,
  ODONTO_GOOGLE_CALENDARS,
  OdontoCalendarKind,
} from '../utils/googleCalendarSync';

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
  const [feedback, setFeedback] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setConnected(googleCalendarService.isConnected());
    setCalendars(googleCalendarService.getStoredCalendars());
    return googleCalendarService.subscribe((nextConnected) => {
      setConnected(nextConnected);
      setCalendars(googleCalendarService.getStoredCalendars());
    });
  }, []);

  const hasBothCalendars = Boolean(calendars.clinicalId && calendars.marketingPostsId);
  const activeSpec = ODONTO_GOOGLE_CALENDARS[activeKind];

  const handleSetupDualCalendars = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const result = await googleCalendarService.ensureDualGoogleCalendars();
      if (!result) {
        setFeedback({
          type: 'error',
          text:
            googleCalendarService.getLastError() ||
            'Autorização do Google Agenda cancelada ou indisponível.',
        });
        return;
      }
      setCalendars(result.ids);
      setConnected(true);
      onStatusChanged?.(result.ids);

      const createdLabels: string[] = [];
      if (result.createdClinical) createdLabels.push('Agenda Clínica');
      if (result.createdMarketing) createdLabels.push('Calendário de Posts');

      setFeedback({
        type: 'success',
        text:
          createdLabels.length > 0
            ? `Calendários criados e separados no Google Agenda: ${createdLabels.join(' e ')}.`
            : 'Os 2 calendários distintos estão conectados e sincronizados na sua conta Google.',
      });
    } catch {
      setFeedback({
        type: 'error',
        text:
          googleCalendarService.getLastError() ||
          'Erro ao sincronizar os calendários no Google Agenda.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = () => {
    googleCalendarService.disconnect();
    setConnected(false);
    setFeedback({
      type: 'info',
      text: 'Sessão do Google Agenda desconectada neste navegador. Seus calendários continuam salvos na sua conta Google.',
    });
  };

  return (
    <div className="bg-surface border border-border-subtle rounded-xl px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <CalendarDays className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} />
          <span className="text-xs font-semibold text-text-primary">
            Google Agenda · 2 calendários separados
          </span>
          <span
            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
              connected && hasBothCalendars
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'bg-bg text-text-muted border border-border-subtle'
            }`}
          >
            {connected && hasBothCalendars ? 'Conectado' : 'Sessão inativa'}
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

        {feedback && (
          <p
            className={`text-[11px] pt-0.5 ${
              feedback.type === 'error'
                ? 'text-red-600 dark:text-red-400 font-medium'
                : feedback.type === 'success'
                  ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                  : 'text-text-secondary'
            }`}
          >
            {feedback.text}
          </p>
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
                ? 'Reconectar Google Agenda'
                : 'Conectar Google Agenda'}
            </span>
          </button>
        ) : (
          <>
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
            <button
              type="button"
              onClick={handleDisconnect}
              className="h-8 px-2.5 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              title="Desconectar sessão do Google Agenda"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </>
        )}

        <a
          href="https://calendar.google.com"
          target="_blank"
          rel="noopener noreferrer"
          className="h-8 px-3 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Abrir Google Agenda</span>
        </a>
      </div>
    </div>
  );
};
