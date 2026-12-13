import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarPlus,
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { ClinicProfile } from '../../../hooks/useClinicProfile';
import {
  StudioBrandKit,
  StudioFormat,
  StudioProject,
} from '../../../types/marketingStudio';
import {
  buildCoraCanvaPrompt,
  CANVA_FORMAT_SPECS,
  CoraPromptInput,
  getCanvaFormatDimensions,
  isTrustedCanvaUrl,
} from '../../../utils/canvaCoraPromptBuilder';
import {
  createProjectFromPreset,
  STUDIO_PRESET_TEMPLATES,
} from '../../../utils/marketingStudioUtils';

interface CanvaDesignItem {
  id: string;
  title?: string;
  thumbnail?: { url?: string; width?: number; height?: number };
  urls?: { edit_url?: string; view_url?: string };
  updated_at?: number;
}

interface CanvaStatusResponse {
  configured: boolean;
  connected: boolean;
  displayName: string | null;
  callbackUrl: string;
}

interface StudioCanvaCoraViewProps {
  clinicProfile: ClinicProfile;
  brandKit: StudioBrandKit;
  onSaveProjectToCalendar: (project: StudioProject, openCalendar?: boolean) => Promise<void>;
  onSwitchToLocalEditor?: () => void;
}

const CORA_QUICK_IDEAS: Array<{ label: string; format: StudioFormat; topic: string; objective: CoraPromptInput['objective'] }> = [
  {
    label: 'Carrossel Profilaxia 6 em 6 meses',
    format: 'carousel',
    topic: 'Por que fazer profilaxia e avaliação preventiva a cada 6 meses evita tratamentos complexos',
    objective: 'preventivo',
  },
  {
    label: 'Reels Bastidores do Consultório',
    format: 'reels',
    topic: 'Tour rápido pela esterilização e acolhimento da nossa clínica odontológica',
    objective: 'bastidores',
  },
  {
    label: 'Post Clareamento Seguro',
    format: 'post',
    topic: 'Diferença entre clareamento supervisionado por dentista e receitas caseiras abrasivas',
    objective: 'educativo',
  },
  {
    label: 'Story Agenda da Semana',
    format: 'story',
    topic: 'Horários disponíveis nesta semana para check-up, limpeza e avaliação personalizada',
    objective: 'institucional',
  },
];

export const StudioCanvaCoraView: React.FC<StudioCanvaCoraViewProps> = ({
  clinicProfile,
  brandKit,
  onSaveProjectToCalendar,
  onSwitchToLocalEditor,
}) => {
  const [format, setFormat] = useState<StudioFormat>('post');
  const [objective, setObjective] = useState<CoraPromptInput['objective']>('educativo');
  const [topic, setTopic] = useState('');
  const [slideCount, setSlideCount] = useState(5);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Canva OAuth + Designs state
  const [canvaStatus, setCanvaStatus] = useState<CanvaStatusResponse>({
    configured: false,
    connected: false,
    displayName: null,
    callbackUrl:
      typeof window !== 'undefined' ? `${window.location.origin}/auth/canva/callback` : '',
  });
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [connectingCanva, setConnectingCanva] = useState(false);
  const [canvaError, setCanvaError] = useState<string | null>(null);
  const [designs, setDesigns] = useState<CanvaDesignItem[]>([]);
  const [loadingDesigns, setLoadingDesigns] = useState(false);
  const [creatingDesign, setCreatingDesign] = useState(false);
  const [exportingDesignId, setExportingDesignId] = useState<string | null>(null);
  const [exportDownloadUrl, setExportDownloadUrl] = useState<string | null>(null);

  // Manual Canva design link import (works even without Canva Developer keys)
  const [manualCanvaTitle, setManualCanvaTitle] = useState('');
  const [manualCanvaUrl, setManualCanvaUrl] = useState('');
  const [savingToCalendar, setSavingToCalendar] = useState(false);
  const [calendarFeedback, setCalendarFeedback] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const coraPrompt = useMemo(
    () =>
      buildCoraCanvaPrompt({
        format,
        topic,
        objective,
        clinicName: clinicProfile.clinicName,
        dentistName: clinicProfile.dentistName,
        cro: clinicProfile.cro,
        specialty: clinicProfile.specialty,
        brandKit,
        slideCount,
      }),
    [format, topic, objective, clinicProfile, brandKit, slideCount]
  );

  const stopPopupPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const loadCanvaDesigns = useCallback(async () => {
    setLoadingDesigns(true);
    try {
      const res = await fetch('/api/canva/designs', { credentials: 'include' });
      if (!res.ok) {
        setDesigns([]);
        return;
      }
      const data = await res.json();
      setDesigns(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setDesigns([]);
    } finally {
      setLoadingDesigns(false);
    }
  }, []);

  const refreshCanvaStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/canva/status', { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as CanvaStatusResponse;
        setCanvaStatus(data);
        if (data.connected) {
          void loadCanvaDesigns();
        } else {
          setDesigns([]);
        }
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingStatus(false);
    }
  }, [loadCanvaDesigns]);

  useEffect(() => {
    void refreshCanvaStatus();
  }, [refreshCanvaStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.provider !== 'canva') return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPopupPolling();
        popupRef.current = null;
        setConnectingCanva(false);
        setCanvaError(null);
        void refreshCanvaStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPopupPolling();
        popupRef.current = null;
        setConnectingCanva(false);
        setCanvaError(event.data.error || 'Falha ao conectar conta Canva.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPopupPolling();
    };
  }, [refreshCanvaStatus]);

  const handleConnectCanva = async () => {
    setCanvaError(null);
    setConnectingCanva(true);
    try {
      const res = await fetch('/api/canva/auth/url', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setConnectingCanva(false);
        setCanvaError(
          data.error ||
            'Configure CANVA_CLIENT_ID e CANVA_CLIENT_SECRET nas configurações do servidor para conectar via Canva Connect.'
        );
        return;
      }

      const popup = window.open(data.url, 'canva_oauth_popup', 'width=620,height=740');
      if (!popup) {
        setConnectingCanva(false);
        setCanvaError('Pop-up bloqueado pelo navegador. Libere pop-ups para conectar sua conta Canva.');
        return;
      }

      popupRef.current = popup;
      stopPopupPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPopupPolling();
        popupRef.current = null;
        setConnectingCanva(false);
        await refreshCanvaStatus();
      }, 500);
    } catch (err: any) {
      setConnectingCanva(false);
      setCanvaError(err?.message || 'Não foi possível iniciar a conexão com o Canva.');
    }
  };

  const handleDisconnectCanva = async () => {
    try {
      await fetch('/api/canva/logout', { method: 'POST', credentials: 'include' });
      await refreshCanvaStatus();
    } catch {
      // Ignore
    }
  };

  const handleCopyAndOpenCora = async () => {
    try {
      await navigator.clipboard.writeText(coraPrompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 3000);
    } catch {
      // Clipboard fallback ignored
    }
    window.open('https://www.canva.com/ai', '_blank', 'noopener,noreferrer');
  };

  const handleCreateDesignInCanva = async () => {
    setCanvaError(null);
    setCreatingDesign(true);
    try {
      const dims = getCanvaFormatDimensions(format);
      const title =
        topic.trim().slice(0, 80) ||
        `${CANVA_FORMAT_SPECS[format].label} — ${clinicProfile.clinicName}`;

      const res = await fetch('/api/canva/designs', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          width: dims.width,
          height: dims.height,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Não foi possível criar o design no Canva.');
      }

      const editUrl = data?.design?.urls?.edit_url;
      if (editUrl) {
        window.open(editUrl, '_blank', 'noopener,noreferrer');
      }
      await loadCanvaDesigns();
    } catch (err: any) {
      setCanvaError(err?.message || 'Erro ao criar design no Canva.');
    } finally {
      setCreatingDesign(false);
    }
  };

  const handleExportDesign = async (design: CanvaDesignItem) => {
    setExportingDesignId(design.id);
    setExportDownloadUrl(null);
    setCanvaError(null);
    try {
      const startRes = await fetch('/api/canva/exports', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          designId: design.id,
          format: CANVA_FORMAT_SPECS[format].isVideo ? 'mp4' : 'png',
        }),
      });
      const startData = await startRes.json();
      const jobId = startData?.job?.id;
      if (!startRes.ok || !jobId) {
        throw new Error(startData?.error || 'Não foi possível iniciar a exportação no Canva.');
      }

      for (let i = 0; i < 15; i += 1) {
        await new Promise((r) => setTimeout(r, 1500));
        const pollRes = await fetch(`/api/canva/exports/${encodeURIComponent(jobId)}`, {
          credentials: 'include',
        });
        const pollData = await pollRes.json();
        const status = pollData?.job?.status;
        if (status === 'success' && Array.isArray(pollData?.job?.urls) && pollData.job.urls[0]) {
          setExportDownloadUrl(pollData.job.urls[0]);
          return;
        }
        if (status === 'failed') {
          throw new Error(pollData?.job?.error?.message || 'A exportação no Canva falhou.');
        }
      }
      throw new Error('A exportação está demorando mais que o esperado. Tente novamente em instantes.');
    } catch (err: any) {
      setCanvaError(err?.message || 'Erro ao exportar design do Canva.');
    } finally {
      setExportingDesignId(null);
    }
  };

  const handleSendToPostCalendar = async (params: {
    title: string;
    canvaUrl?: string;
    caption?: string;
    openCalendar?: boolean;
  }) => {
    setSavingToCalendar(true);
    setCalendarFeedback(null);
    try {
      const basePreset =
        STUDIO_PRESET_TEMPLATES.find((p) => p.format === format) ||
        STUDIO_PRESET_TEMPLATES[0];
      const draft = createProjectFromPreset(basePreset);
      const canvaLine = params.canvaUrl ? `\n\nDesign Canva / Cora: ${params.canvaUrl}` : '';
      const nextProject: StudioProject = {
        ...draft,
        title: params.title.trim() || 'Arte criada com Cora (Canva)',
        format,
        instagramCaption: `${params.caption || topic.trim() || params.title}${canvaLine}`.trim(),
        updatedAt: new Date().toISOString(),
      };
      await onSaveProjectToCalendar(nextProject, params.openCalendar);
      setCalendarFeedback('Projeto salvo e pronto para agendamento no Calendário de Posts (Google Calendar).');
      setManualCanvaTitle('');
      setManualCanvaUrl('');
    } catch (err: any) {
      setCanvaError(err?.message || 'Erro ao enviar projeto para o calendário.');
    } finally {
      setSavingToCalendar(false);
    }
  };

  const handleManualLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCanvaUrl.trim()) return;
    if (!isTrustedCanvaUrl(manualCanvaUrl)) {
      setCanvaError('Cole um link HTTPS válido do Canva (ex.: https://www.canva.com/design/...).');
      return;
    }
    setCanvaError(null);
    await handleSendToPostCalendar({
      title: manualCanvaTitle.trim() || topic.trim() || 'Arte Canva / Cora',
      canvaUrl: manualCanvaUrl.trim(),
      openCalendar: true,
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Canva Connect Bar */}
      <div className="bg-surface border border-border-subtle rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-text-muted">
            <span>Estúdio Criativo</span>
            <span aria-hidden="true">·</span>
            <span>Canva &amp; Cora (IA do Canva)</span>
            <span aria-hidden="true">·</span>
            <span className={canvaStatus.connected ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''}>
              {loadingStatus
                ? 'Verificando conexão...'
                : canvaStatus.connected
                  ? `Conectado como ${canvaStatus.displayName || 'Canva'}`
                  : 'Conta Canva não conectada'}
            </span>
          </div>
          <h2 className="text-xl font-bold text-text-primary tracking-tight">
            Crie artes, carrosséis e vídeos com a Cora no Canva
          </h2>
          <p className="text-sm text-text-secondary max-w-2xl">
            Gere o briefing ético (padrão CFO) já com a identidade da clínica, abra direto na Cora (IA do Canva) ou crie e sincronize seus designs da conta Canva para agendar no Google Calendar de Posts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {canvaStatus.connected ? (
            <>
              <button
                type="button"
                onClick={() => void loadCanvaDesigns()}
                disabled={loadingDesigns}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-border-subtle bg-surface-hover text-xs font-semibold text-text-primary hover:bg-surface transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingDesigns ? 'animate-spin' : ''}`} />
                Atualizar designs
              </button>
              <button
                type="button"
                onClick={handleDisconnectCanva}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-border-subtle text-xs font-medium text-text-secondary hover:text-red-600 transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Desconectar Canva
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleConnectCanva}
              disabled={connectingCanva}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-white text-xs font-bold hover:opacity-95 transition-opacity whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {connectingCanva ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {connectingCanva ? 'Conectando...' : 'Conectar conta Canva'}
            </button>
          )}

          {onSwitchToLocalEditor && (
            <button
              type="button"
              onClick={onSwitchToLocalEditor}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary transition-colors whitespace-nowrap cursor-pointer"
            >
              Editor interno legado
            </button>
          )}
        </div>
      </div>

      {canvaError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex flex-col gap-1"
        >
          <span className="font-semibold">{canvaError}</span>
          {!canvaStatus.configured && canvaStatus.callbackUrl && (
            <span className="text-[11px] opacity-85 font-mono break-all">
              Redirect URI para o Canva Developer Portal: {canvaStatus.callbackUrl}
            </span>
          )}
        </div>
      )}

      {calendarFeedback && (
        <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{calendarFeedback}</span>
        </div>
      )}

      {exportDownloadUrl && (
        <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span>Exportação do Canva concluída e pronta para baixar.</span>
          <a
            href={exportDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
          >
            <Download className="w-3.5 h-3.5" />
            Baixar arquivo
          </a>
        </div>
      )}

      {/* Main 2-column grid: Cora Briefing Composer + Canva Designs / Link Import */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Cora Prompt Studio */}
        <section className="xl:col-span-7 bg-surface border border-border-subtle rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
            <div>
              <h3 className="text-base font-bold text-text-primary">
                Briefing guiado para Cora (IA do Canva)
              </h3>
              <p className="text-xs text-text-secondary mt-0.5">
                Escolha o formato e o tema; o prompt já sai formatado com paleta, CRO e diretrizes do CFO.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-text-muted whitespace-nowrap">
              {CANVA_FORMAT_SPECS[format].width}×{CANVA_FORMAT_SPECS[format].height}px
            </span>
          </div>

          {/* Format selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-text-secondary block">
              Formato da arte ou vídeo
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(Object.keys(CANVA_FORMAT_SPECS) as StudioFormat[]).map((fmtKey) => {
                const spec = CANVA_FORMAT_SPECS[fmtKey];
                const active = format === fmtKey;
                return (
                  <button
                    key={fmtKey}
                    type="button"
                    onClick={() => setFormat(fmtKey)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-left text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-accent text-white border-accent'
                        : 'bg-surface-hover/50 text-text-primary border-border-subtle hover:bg-surface-hover'
                    }`}
                  >
                    {spec.isVideo ? (
                      <Film className="w-3.5 h-3.5 shrink-0" />
                    ) : fmtKey === 'carousel' ? (
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">{spec.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick ideas */}
          <div className="space-y-2">
            <span className="text-xs font-semibold text-text-secondary block">
              Sugestões rápidas para odontologia
            </span>
            <div className="flex flex-wrap gap-2">
              {CORA_QUICK_IDEAS.map((idea) => (
                <button
                  key={idea.label}
                  type="button"
                  onClick={() => {
                    setFormat(idea.format);
                    setTopic(idea.topic);
                    setObjective(idea.objective);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-border-subtle bg-surface-hover/40 hover:bg-surface-hover text-xs text-text-primary transition-colors cursor-pointer"
                >
                  {idea.label}
                </button>
              ))}
            </div>
          </div>

          {/* Topic + Objective */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="cora-topic" className="text-xs font-semibold text-text-secondary block">
                O que você quer criar na Cora?
              </label>
              <textarea
                id="cora-topic"
                rows={3}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Ex.: Carrossel explicando os 3 sinais de gengivite e quando procurar o dentista..."
                className="w-full rounded-xl border border-border-subtle bg-bg px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/30 resize-none"
              />
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="cora-objective" className="text-xs font-semibold text-text-secondary block">
                  Tom editorial
                </label>
                <select
                  id="cora-objective"
                  value={objective}
                  onChange={(e) => setObjective(e.target.value as CoraPromptInput['objective'])}
                  className="w-full rounded-xl border border-border-subtle bg-bg px-3 py-2 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent/30"
                >
                  <option value="educativo">Educativo</option>
                  <option value="preventivo">Preventivo</option>
                  <option value="institucional">Institucional</option>
                  <option value="bastidores">Bastidores</option>
                  <option value="depoimento">Experiência do paciente</option>
                </select>
              </div>

              {format === 'carousel' && (
                <div className="space-y-1.5">
                  <label htmlFor="cora-slides" className="text-xs font-semibold text-text-secondary block">
                    Páginas ({slideCount})
                  </label>
                  <input
                    id="cora-slides"
                    type="range"
                    min={3}
                    max={8}
                    value={slideCount}
                    onChange={(e) => setSlideCount(Number(e.target.value))}
                    className="w-full accent-accent"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Generated Cora prompt box */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-secondary">
                Prompt pronto para colar na Cora (Canva AI)
              </span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(coraPrompt);
                    setCopiedPrompt(true);
                    window.setTimeout(() => setCopiedPrompt(false), 2500);
                  } catch {
                    // Ignore
                  }
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline cursor-pointer"
              >
                {copiedPrompt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedPrompt ? 'Copiado!' : 'Copiar prompt'}
              </button>
            </div>
            <pre className="whitespace-pre-wrap rounded-xl border border-border-subtle bg-bg p-3.5 text-xs text-text-secondary leading-relaxed font-sans">
              {coraPrompt}
            </pre>
          </div>

          {/* Primary actions */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleCopyAndOpenCora}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent text-white text-xs font-bold hover:opacity-95 transition-opacity cursor-pointer"
            >
              <Wand2 className="w-4 h-4" />
              Copiar prompt e abrir Cora (Canva AI)
              <ExternalLink className="w-3.5 h-3.5" />
            </button>

            {canvaStatus.connected && (
              <button
                type="button"
                onClick={handleCreateDesignInCanva}
                disabled={creatingDesign}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border-subtle bg-surface-hover text-xs font-semibold text-text-primary hover:bg-bg transition-colors cursor-pointer disabled:opacity-60"
              >
                {creatingDesign ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                Criar canvas {CANVA_FORMAT_SPECS[format].aspectRatio} no Canva
              </button>
            )}

            <button
              type="button"
              disabled={savingToCalendar}
              onClick={() =>
                void handleSendToPostCalendar({
                  title: topic.trim() || `${CANVA_FORMAT_SPECS[format].label} — Cora Canva`,
                  openCalendar: true,
                })
              }
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-border-subtle text-xs font-semibold text-text-primary hover:bg-surface-hover transition-colors cursor-pointer"
            >
              <CalendarPlus className="w-4 h-4" />
              Agendar no Calendário de Posts
            </button>
          </div>
        </section>

        {/* Right: Synced Canva Designs + Quick Link Attach */}
        <section className="xl:col-span-5 space-y-5">
          {/* Quick link from Cora/Canva to Calendar */}
          <form
            onSubmit={handleManualLinkSubmit}
            className="bg-surface border border-border-subtle rounded-2xl p-5 space-y-3.5"
          >
            <div>
              <h3 className="text-sm font-bold text-text-primary">
                Vincular arte/vídeo criado na Cora
              </h3>
              <p className="text-xs text-text-secondary mt-0.5">
                Depois que a Cora gerar sua arte ou vídeo no Canva, cole o link abaixo para salvar no calendário editorial e sincronizar com o Google Calendar de Posts.
              </p>
            </div>
            <div className="space-y-2.5">
              <input
                type="text"
                value={manualCanvaTitle}
                onChange={(e) => setManualCanvaTitle(e.target.value)}
                placeholder="Título do post (ex.: Reels Clareamento Seguro)"
                className="w-full rounded-xl border border-border-subtle bg-bg px-3.5 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/30"
              />
              <div className="flex gap-2">
                <input
                  type="url"
                  value={manualCanvaUrl}
                  onChange={(e) => setManualCanvaUrl(e.target.value)}
                  placeholder="https://www.canva.com/design/..."
                  required
                  className="flex-1 min-w-0 rounded-xl border border-border-subtle bg-bg px-3.5 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-accent/30"
                />
                <button
                  type="submit"
                  disabled={savingToCalendar}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-accent text-white text-xs font-semibold hover:opacity-95 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Vincular
                </button>
              </div>
            </div>
          </form>

          {/* Synced Canva account designs */}
          <div className="bg-surface border border-border-subtle rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-text-primary">
                Meus designs no Canva
              </h3>
              <span className="text-xs text-text-muted tabular-nums">
                {designs.length} {designs.length === 1 ? 'design' : 'designs'}
              </span>
            </div>

            {!canvaStatus.connected ? (
              <div className="rounded-xl border border-dashed border-border-subtle p-5 text-center space-y-2">
                <p className="text-xs text-text-secondary">
                  Conecte sua conta Canva para listar seus designs recentes, abrir para edição e exportar em PNG/MP4 direto do OdontoAdmin.
                </p>
                <button
                  type="button"
                  onClick={handleConnectCanva}
                  disabled={connectingCanva}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-hover text-xs font-semibold text-text-primary hover:bg-bg border border-border-subtle cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  Conectar com Canva
                </button>
              </div>
            ) : loadingDesigns ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-text-muted">
                <Loader2 className="w-4 h-4 animate-spin" />
                Carregando designs da sua conta Canva...
              </div>
            ) : designs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border-subtle p-5 text-center text-xs text-text-secondary">
                Nenhum design encontrado ainda na conta conectada. Crie seu primeiro design usando a Cora ou o botão acima.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                {designs.slice(0, 12).map((design) => (
                  <div
                    key={design.id}
                    className="flex items-center gap-3 p-2.5 rounded-xl border border-border-subtle bg-bg"
                  >
                    {design.thumbnail?.url ? (
                      <img
                        src={design.thumbnail.url}
                        alt={design.title || 'Design Canva'}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-lg object-cover shrink-0 bg-surface-hover"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg bg-surface-hover flex items-center justify-center text-text-muted shrink-0">
                        <ImageIcon className="w-5 h-5" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-text-primary truncate">
                        {design.title || 'Design sem título'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5">
                        {design.urls?.edit_url && (
                          <a
                            href={design.urls.edit_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline"
                          >
                            Abrir no Canva
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleExportDesign(design)}
                          disabled={exportingDesignId === design.id}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary hover:text-text-primary cursor-pointer"
                        >
                          {exportingDesignId === design.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          Exportar
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleSendToPostCalendar({
                              title: design.title || 'Design Canva',
                              canvaUrl: design.urls?.edit_url || design.urls?.view_url,
                              openCalendar: true,
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <CalendarPlus className="w-3 h-3" />
                          Agendar post
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
