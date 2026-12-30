import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale/pt-BR';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Bot,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Inbox,
  KeyRound,
  Loader2,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings,
  ShieldCheck,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import { MarketingSegmentedSwitch } from './MarketingSegmentedSwitch';
import { auth, db } from '../../firebase';
import {
  Appointment,
  Dentist,
  MarketingContactLog,
  Patient,
  WhatsAppBotBookingMode,
  WhatsAppBotConfig,
  WhatsAppConversation,
  WhatsAppConversationMessage,
  WhatsAppConversationStatus,
  WhatsAppProviderType,
} from '../../types';
import { StudioVerbalIdentity } from '../../types/marketingStudio';
import { ClinicProfile } from '../../hooks/useClinicProfile';
import {
  AutomationCandidate,
  DEFAULT_WHATSAPP_AUTOMATIONS_CONFIG,
  DEFAULT_WHATSAPP_REMINDERS_CONFIG,
  getAppointmentsEligibleForReminder,
  mergeWhatsAppBotConfig,
  selectAutomationCandidates,
  WEEKDAY_LABELS,
  WeekdayKey,
} from '../../utils/whatsappScheduling';
import { runWhatsAppBotSimulationTurn } from '../../services/whatsappBotSimulator';
import { MarketingIntegrationsWizard } from './MarketingIntegrationsWizard';
import { QuickChannelConnectCard } from './QuickChannelConnectCard';

interface WhatsAppBotTabProps {
  userId: string;
  clinicProfile: ClinicProfile;
  config: WhatsAppBotConfig;
  dentists: Dentist[];
  patients: Patient[];
  appointments: Appointment[];
  onSaveConfig: (next: WhatsAppBotConfig) => Promise<void>;
  onAppointmentCreated?: (appt: Appointment, newPatient?: Patient) => void;
  onAppointmentCancelled?: (id: string) => void;
  onAppointmentRescheduled?: (id: string, date: string) => void;
  verbalIdentity?: StudioVerbalIdentity;
  recentLogs?: MarketingContactLog[];
  onReviewAutomationQueue?: (candidates: AutomationCandidate[]) => void;
}

const QUICK_SIMULATION_PROMPTS = [
  'Oi! Quais horários vocês têm disponíveis esta semana?',
  'Quero agendar uma limpeza para amanhã de manhã',
  'Sim, confirmo minha consulta',
  'Estou com muita dor de dente e inchaço',
];

type BotSubView = 'inbox' | 'behavior' | 'simulator' | 'connections';

export const WhatsAppBotTab: React.FC<WhatsAppBotTabProps> = ({
  userId,
  clinicProfile,
  config,
  dentists,
  patients,
  appointments,
  onSaveConfig,
  onAppointmentCreated,
  onAppointmentCancelled,
  onAppointmentRescheduled,
  verbalIdentity,
  recentLogs = [],
  onReviewAutomationQueue,
}) => {
  const [subView, setSubView] = useState<BotSubView>(() => {
    if (typeof window !== 'undefined') {
      const focus = new URLSearchParams(window.location.search).get('focus');
      if (focus === 'reminders') return 'behavior';
    }
    return config.enabled ? 'inbox' : 'behavior';
  });

  // Config draft state
  const [draft, setDraft] = useState<WhatsAppBotConfig>(() =>
    mergeWhatsAppBotConfig(config)
  );
  const [highlightRemindersSection, setHighlightRemindersSection] =
    useState(false);
  const remindersSectionRef = useRef<HTMLDivElement>(null);
  const [newKeyword, setNewKeyword] = useState('');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configFeedback, setConfigFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedCronUrl, setCopiedCronUrl] = useState(false);
  const [showCronPanel, setShowCronPanel] = useState(false);

  // Live connection test state
  const [testPhone, setTestPhone] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Manual 24h reminders dispatch state
  const [isRunningReminders, setIsRunningReminders] = useState(false);
  const [reminderFeedback, setReminderFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Server health check
  const [serverHealth, setServerHealth] = useState<{
    loading: boolean;
    firestoreAdminReady?: boolean;
    geminiReady?: boolean;
    providers?: {
      evolutionReady: boolean;
      metaReady: boolean;
      zapiReady: boolean;
    };
    cronSecretConfigured?: boolean;
  }>({ loading: false });

  // Simulator state
  const [simPatientName, setSimPatientName] = useState('Carlos Eduardo');
  const [simPatientPhone, setSimPatientPhone] = useState('11999887766');
  const [simPersistReal, setSimPersistReal] = useState(false);
  const [simMessages, setSimMessages] = useState<WhatsAppConversationMessage[]>(
    () => [
      {
        id: 'sim_welcome',
        role: 'assistant',
        text: config.welcomeMessage,
        timestamp: new Date().toISOString(),
      },
    ]
  );
  const [simInput, setSimInput] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [simHandoff, setSimHandoff] = useState(false);
  const [simStatusNote, setSimStatusNote] = useState<string | null>(null);
  const simEndRef = useRef<HTMLDivElement>(null);

  // Inbox state
  const [conversations, setConversations] = useState<WhatsAppConversation[]>(
    []
  );
  const [inboxFilter, setInboxFilter] = useState<
    'all' | WhatsAppConversationStatus
  >('all');
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [mobileInboxThreadOpen, setMobileInboxThreadOpen] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [updatingConvId, setUpdatingConvId] = useState<string | null>(null);
  const [manualReplyText, setManualReplyText] = useState('');
  const [isSendingManualReply, setIsSendingManualReply] = useState(false);
  const [manualReplyError, setManualReplyError] = useState<string | null>(null);
  const inboxEndRef = useRef<HTMLDivElement>(null);

  const activeFreeProvider: WhatsAppProviderType =
    draft.provider === 'meta'
      ? 'meta'
      : draft.provider === 'zapi'
        ? 'zapi'
        : 'evolution';
  const remindersDraft = draft.reminders || DEFAULT_WHATSAPP_REMINDERS_CONFIG;
  const automationsDraft = draft.automations || DEFAULT_WHATSAPP_AUTOMATIONS_CONFIG;

  const todayAutomationCandidates = useMemo(() => {
    const cooldownMs = 15 * 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const recentIds = new Set<string>();
    for (const log of recentLogs) {
      const ms = new Date(log.sentAt).getTime();
      if (Number.isFinite(ms) && nowMs - ms <= cooldownMs && log.patientId) {
        recentIds.add(log.patientId);
      }
    }

    const combined: AutomationCandidate[] = [];
    const seen = new Set<string>(recentIds);
    const rules: ('birthdays' | 'postop' | 'cancelled' | 'preventive')[] = [];
    if (automationsDraft.birthdaysEnabled) rules.push('birthdays');
    if (automationsDraft.postOpEnabled) rules.push('postop');
    if (automationsDraft.rescheduleEnabled) rules.push('cancelled');
    if (automationsDraft.preventiveEnabled) rules.push('preventive');

    for (const rule of rules) {
      const list = selectAutomationCandidates({
        rule,
        patients,
        appointments,
        preventiveMonths: automationsDraft.preventiveMonths,
        recentlyContactedPatientIds: seen,
      });
      for (const c of list) {
        if (seen.has(c.patient.id)) continue;
        seen.add(c.patient.id);
        combined.push(c);
      }
    }
    return combined;
  }, [
    patients,
    appointments,
    recentLogs,
    automationsDraft.birthdaysEnabled,
    automationsDraft.postOpEnabled,
    automationsDraft.rescheduleEnabled,
    automationsDraft.preventiveEnabled,
    automationsDraft.preventiveMonths,
  ]);

  const eligibleReminders = useMemo(
    () =>
      getAppointmentsEligibleForReminder(
        appointments,
        remindersDraft.hoursBefore || 24
      ),
    [appointments, remindersDraft.hoursBefore]
  );

  useEffect(() => {
    setDraft(mergeWhatsAppBotConfig(config));
  }, [config]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const focus = new URLSearchParams(window.location.search).get('focus');
    if (focus === 'reminders') {
      setSubView('behavior');
      setHighlightRemindersSection(true);
      const scrollTimer = window.setTimeout(() => {
        remindersSectionRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }, 150);
      const clearTimer = window.setTimeout(() => {
        setHighlightRemindersSection(false);
      }, 2600);
      return () => {
        window.clearTimeout(scrollTimer);
        window.clearTimeout(clearTimer);
      };
    }
  }, []);

  useEffect(() => {
    simEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [simMessages, simLoading]);

  const checkWebhookHealth = async () => {
    setServerHealth((prev) => ({ ...prev, loading: true }));
    try {
      const queryParams = new URLSearchParams({ health: '1' });
      if (userId) queryParams.set('dentistId', userId);
      const res = await fetch(`/api/whatsapp-webhook?${queryParams.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setServerHealth({
          loading: false,
          firestoreAdminReady: Boolean(data.firestoreAdminReady),
          geminiReady: Boolean(data.geminiReady),
          providers: data.providers,
          cronSecretConfigured: Boolean(data.cronSecretConfigured),
        });
      } else {
        setServerHealth({ loading: false });
      }
    } catch {
      setServerHealth({ loading: false });
    }
  };

  useEffect(() => {
    void checkWebhookHealth();
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const q = query(
      collection(db, 'whatsapp_conversations'),
      where('dentistId', '==', userId)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() } as WhatsAppConversation)
        );
        list.sort(
          (a, b) =>
            new Date(b.lastMessageAt).getTime() -
            new Date(a.lastMessageAt).getTime()
        );
        setConversations(list);
        setInboxError(null);
      },
      (err) => {
        console.warn('Erro ao ler whatsapp_conversations:', err);
        setInboxError(
          'Ainda não há conversas sincronizadas ou as regras do Firestore precisam estar publicadas.'
        );
      }
    );
    return () => unsubscribe();
  }, [userId]);

  const cronReminderUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://seu-dominio.vercel.app';
    const secretValue = draft.webhookSecret?.trim() || 'SEU_SEGREDO_AQUI';
    return `${origin}/api/whatsapp-reminders?dentistId=${encodeURIComponent(
      userId
    )}&secret=${encodeURIComponent(secretValue)}`;
  }, [userId, draft.webhookSecret]);

  const handleCopyCronUrl = async () => {
    try {
      await navigator.clipboard.writeText(cronReminderUrl);
      setCopiedCronUrl(true);
      setTimeout(() => setCopiedCronUrl(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSendLiveTest = async () => {
    const digits = testPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      setTestFeedback({
        type: 'error',
        text: 'Digite um número com DDD (ex: 11999887766) para enviar o teste',
      });
      return;
    }
    setIsSendingTest(true);
    setTestFeedback(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setTestFeedback({
          type: 'error',
          text: 'Sessão expirada. Faça login novamente para testar o envio',
        });
        return;
      }

      const res = await fetch('/api/whatsapp-reminders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'test',
          phone: digits,
          provider: activeFreeProvider,
          clinicName: clinicProfile.clinicName,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        setTestFeedback({
          type: 'success',
          text: 'Mensagem de teste entregue. Confira o WhatsApp no número informado',
        });
      } else {
        setTestFeedback({
          type: 'error',
          text:
            data?.error ||
            'Não foi possível enviar. Confira as variáveis do provedor',
        });
      }
    } catch (error) {
      setTestFeedback({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Erro de rede ao testar o envio',
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleRunRemindersNow = async () => {
    setIsRunningReminders(true);
    setReminderFeedback(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setReminderFeedback({
          type: 'error',
          text: 'Sessão expirada. Faça login novamente',
        });
        return;
      }

      const res = await fetch('/api/whatsapp-reminders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ action: 'dispatch' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        const sent = Number(data.sentCount || 0);
        const skipped = Number(data.skippedCount || 0);
        const errors = Number(data.errorCount || 0);
        if (sent === 0 && skipped === 0 && errors === 0) {
          setReminderFeedback({
            type: 'success',
            text: 'Nenhuma consulta pendente na janela selecionada no momento',
          });
        } else {
          setReminderFeedback({
            type: errors > 0 && sent === 0 ? 'error' : 'success',
            text: `Disparo concluído: ${sent} enviado(s) · ${skipped} ignorado(s) · ${errors} erro(s)`,
          });
        }
      } else {
        setReminderFeedback({
          type: 'error',
          text:
            data?.error ||
            'Não foi possível disparar os lembretes. Verifique a conexão na aba Conexões',
        });
      }
    } catch (error) {
      setReminderFeedback({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Erro de conexão ao disparar lembretes',
      });
    } finally {
      setIsRunningReminders(false);
    }
  };

  const handleDayChange = (
    day: WeekdayKey,
    patch: Partial<WhatsAppBotConfig['workingHours'][WeekdayKey]>
  ) => {
    setDraft((prev) => ({
      ...prev,
      workingHours: {
        ...prev.workingHours,
        [day]: {
          ...prev.workingHours[day],
          ...patch,
        },
      },
    }));
  };

  const handleAddKeyword = () => {
    const clean = newKeyword.trim().toLowerCase();
    if (!clean) return;
    if (!draft.handoffKeywords.includes(clean)) {
      setDraft((prev) => ({
        ...prev,
        handoffKeywords: [...prev.handoffKeywords, clean],
      }));
    }
    setNewKeyword('');
  };

  const handleRemoveKeyword = (kw: string) => {
    setDraft((prev) => ({
      ...prev,
      handoffKeywords: prev.handoffKeywords.filter((k) => k !== kw),
    }));
  };

  const handleSave = async () => {
    setIsSavingConfig(true);
    setConfigFeedback(null);
    try {
      await onSaveConfig({
        ...draft,
        updatedAt: new Date().toISOString(),
      });
      setConfigFeedback({
        type: 'success',
        text: 'Configurações do Atendente IA salvas',
      });
    } catch (error) {
      console.error(error);
      setConfigFeedback({
        type: 'error',
        text: 'Erro ao salvar configurações. Tente novamente',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Simulator handlers
  const handleResetSimulation = () => {
    setSimMessages([
      {
        id: `sim_welcome_${Date.now()}`,
        role: 'assistant',
        text: draft.welcomeMessage,
        timestamp: new Date().toISOString(),
      },
    ]);
    setSimHandoff(false);
    setSimStatusNote(null);
  };

  const handleSendSimulation = async (overrideText?: string) => {
    const text = (overrideText ?? simInput).trim();
    if (!text || simLoading) return;

    const userMsg: WhatsAppConversationMessage = {
      id: `sim_u_${Date.now()}`,
      role: 'patient',
      text,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...simMessages, userMsg];
    setSimMessages(nextHistory);
    if (!overrideText) setSimInput('');
    setSimStatusNote(null);
    setSimLoading(true);

    try {
      const result = await runWhatsAppBotSimulationTurn({
        dentistId: userId,
        clinicProfile,
        config: draft,
        patientName: simPatientName.trim() || 'Paciente Teste',
        patientPhone: simPatientPhone.trim() || '11999887766',
        userText: text,
        history: simMessages,
        patients,
        appointments,
        persistToFirestore: simPersistReal,
        verbalIdentity,
      });

      const botMsg: WhatsAppConversationMessage = {
        id: `sim_b_${Date.now()}`,
        role: 'assistant',
        text: result.replyText,
        timestamp: new Date().toISOString(),
        toolUsed: result.toolUsed,
      };
      setSimMessages([...nextHistory, botMsg]);

      if (result.handoffTriggered) {
        setSimHandoff(true);
        setSimStatusNote(
          'Conversa transferida para atendimento humano'
        );
      } else if (result.scheduledNow && result.simulatedAppointment) {
        if (simPersistReal) {
          onAppointmentCreated?.(
            result.simulatedAppointment,
            result.simulatedPatient
          );
          setSimStatusNote('Consulta gravada na sua Agenda real');
        } else {
          setSimStatusNote(
            'Simulação: horário validado na agenda (sem gravação)'
          );
        }
      } else if (result.confirmedAppointmentId) {
        setSimStatusNote(
          simPersistReal
            ? 'Presença confirmada na Agenda real'
            : 'Simulação: presença validada'
        );
      } else if (result.cancelledAppointmentId && simPersistReal) {
        onAppointmentCancelled?.(result.cancelledAppointmentId);
        setSimStatusNote('Consulta cancelada na Agenda real');
      } else if (result.rescheduledAppointment && simPersistReal) {
        onAppointmentRescheduled?.(
          result.rescheduledAppointment.id,
          result.rescheduledAppointment.date
        );
        setSimStatusNote('Consulta remarcada na Agenda real');
      }
    } catch (error) {
      setSimMessages([
        ...nextHistory,
        {
          id: `sim_err_${Date.now()}`,
          role: 'assistant',
          text: `Erro no simulador: ${
            error instanceof Error
              ? error.message
              : 'verifique sua chave de IA nas configurações'
          }`,
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setSimLoading(false);
    }
  };

  // Inbox handlers
  const filteredConversations = useMemo(() => {
    if (inboxFilter === 'all') return conversations;
    return conversations.filter((c) => c.status === inboxFilter);
  }, [conversations, inboxFilter]);

  const activeConversation = useMemo(
    () =>
      conversations.find((c) => c.id === selectedConvId) ||
      filteredConversations[0] ||
      null,
    [conversations, filteredConversations, selectedConvId]
  );

  const handleToggleConversationStatus = async (
    conv: WhatsAppConversation,
    nextStatus: WhatsAppConversationStatus
  ) => {
    setUpdatingConvId(conv.id);
    try {
      await updateDoc(doc(db, 'whatsapp_conversations', conv.id), {
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Erro ao atualizar status da conversa:', error);
    } finally {
      setUpdatingConvId(null);
    }
  };

  useEffect(() => {
    setManualReplyError(null);
  }, [activeConversation?.id]);

  useEffect(() => {
    inboxEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.id, activeConversation?.messages?.length]);

  const handleSendManualReply = async () => {
    if (!activeConversation || isSendingManualReply) return;
    const text = manualReplyText.trim();
    if (!text) return;

    setIsSendingManualReply(true);
    setManualReplyError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setManualReplyError('Sessão expirada. Faça login novamente para enviar.');
        return;
      }

      const res = await fetch('/api/whatsapp-reminders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'manual_reply',
          conversationId: activeConversation.id,
          text,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setManualReplyError(
          data?.error ||
            'Não foi possível enviar a mensagem. Verifique a conexão na aba Conexões.'
        );
        return;
      }
      setManualReplyText('');
    } catch (err) {
      setManualReplyError(
        err instanceof Error ? err.message : 'Erro de rede ao enviar resposta.'
      );
    } finally {
      setIsSendingManualReply(false);
    }
  };

  const handoffCount = conversations.filter(
    (c) => c.status === 'human_handoff'
  ).length;

  const providerReady =
    activeFreeProvider === 'meta'
      ? Boolean(serverHealth.providers?.metaReady)
      : activeFreeProvider === 'zapi'
        ? Boolean(serverHealth.providers?.zapiReady)
        : Boolean(serverHealth.providers?.evolutionReady);

  return (
    <div className="space-y-5">
      {/* High-Contrast Segmented Navigation + Quiet Inline Status */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <MarketingSegmentedSwitch
          variant="segmented"
          mobileGrid2
          ariaLabel="Seções do Atendente IA"
          value={subView}
          onChange={setSubView}
          options={[
            {
              id: 'inbox',
              label: 'Conversas',
              icon: Inbox,
              badge: handoffCount > 0 ? handoffCount : undefined,
              badgeTone: 'warning',
            },
            {
              id: 'behavior',
              label: 'Atendimento e horários',
              icon: Settings,
            },
            { id: 'simulator', label: 'Simulador', icon: Wand2 },
            { id: 'connections', label: 'Conexões', icon: KeyRound },
          ]}
        />

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-text-secondary">
          <span
            className={`inline-flex items-center gap-1.5 font-medium ${
              draft.enabled
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-text-secondary'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                draft.enabled ? 'bg-emerald-500' : 'bg-text-muted'
              }`}
            />
            {draft.enabled ? 'Atendente ativo' : 'Atendente pausado'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {remindersDraft.enabled
              ? `Lembretes ${remindersDraft.hoursBefore}h`
              : 'Lembretes pausados'}
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={
              serverHealth.firestoreAdminReady && providerReady
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }
          >
            {serverHealth.firestoreAdminReady && providerReady
              ? 'Servidor pronto'
              : 'Conexão pendente'}
          </span>
          <button
            type="button"
            onClick={() => void checkWebhookHealth()}
            className="p-1 rounded-md hover:bg-surface-raised text-text-muted hover:text-text-primary transition-colors cursor-pointer"
            title="Atualizar diagnóstico"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                serverHealth.loading ? 'animate-spin' : ''
              }`}
              strokeWidth={1.5}
            />
          </button>
        </div>
      </div>

      {/* VIEW 1: REAL INBOX */}
      {subView === 'inbox' && (
        <div className="space-y-4">
          {inboxError && (
            <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs font-medium text-amber-700 dark:text-amber-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              {inboxError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Conversation List (hidden on mobile when a thread is open) */}
            <div
              className={`${
                mobileInboxThreadOpen && activeConversation ? 'hidden lg:flex' : 'flex'
              } lg:col-span-4 bg-surface rounded-xl border border-border-subtle overflow-hidden flex-col max-h-[600px]`}
            >
              <div className="p-3 border-b border-border-subtle bg-bg/50 flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'Todas' },
                    { id: 'human_handoff', label: 'Humano' },
                    { id: 'ai_active', label: 'IA ativa' },
                    { id: 'scheduled', label: 'Agendados' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setInboxFilter(f.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      inboxFilter === f.id
                        ? 'bg-accent text-white'
                        : 'bg-surface text-text-secondary border border-border-subtle hover:text-text-primary'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
                {filteredConversations.length === 0 ? (
                  <div className="py-12 px-4 text-center text-xs text-text-secondary">
                    Nenhuma conversa recebida pelo webhook ainda
                  </div>
                ) : (
                  filteredConversations.map((conv) => {
                    const isSelected = activeConversation?.id === conv.id;
                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => {
                          setSelectedConvId(conv.id);
                          setMobileInboxThreadOpen(true);
                        }}
                        className={`w-full text-left p-4 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-accent/8 border-l-2 border-l-accent'
                            : 'hover:bg-bg/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-text-primary truncate">
                            {conv.patientName}
                          </span>
                          <span
                            className={`text-[11px] font-medium shrink-0 ${
                              conv.status === 'human_handoff'
                                ? 'text-amber-600 dark:text-amber-400'
                                : conv.status === 'scheduled'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-text-secondary'
                            }`}
                          >
                            {conv.status === 'human_handoff'
                              ? 'Humano'
                              : conv.status === 'scheduled'
                                ? 'Agendado'
                                : 'IA ativa'}
                          </span>
                        </div>
                        <p className="text-xs text-text-secondary truncate mt-1">
                          {conv.lastMessageText}
                        </p>
                        <p className="text-[11px] text-text-muted tabular-nums mt-1 flex items-center justify-between gap-2">
                          <span>{conv.phone}</span>
                          {conv.origin && conv.origin !== 'organic' && (
                            <span className="text-[10px] text-accent">
                              {conv.origin === 'studio'
                                ? 'Origem: Estúdio'
                                : conv.origin === 'campaign'
                                  ? 'Origem: Campanha'
                                  : 'Origem: Automação'}
                            </span>
                          )}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Thread View (full width on mobile when a conversation is opened) */}
            <div
              className={`${
                mobileInboxThreadOpen && activeConversation ? 'flex' : 'hidden lg:flex'
              } lg:col-span-8 bg-surface rounded-xl border border-border-subtle overflow-hidden flex-col h-[560px] lg:h-[600px]`}
            >
              {activeConversation ? (
                <>
                  <div className="p-3.5 sm:p-4 border-b border-border-subtle bg-bg/50 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setMobileInboxThreadOpen(false)}
                        className="lg:hidden p-1.5 -ml-1 rounded-lg bg-surface border border-border-subtle text-text-secondary hover:text-text-primary cursor-pointer shrink-0"
                        aria-label="Voltar para lista de conversas"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div className="min-w-0">
                        <h3 className="text-sm font-medium text-text-primary truncate">
                          {activeConversation.patientName}
                        </h3>
                        <p className="text-xs text-text-secondary tabular-nums truncate">
                          {activeConversation.phone.startsWith('ig_')
                            ? `Instagram Direct (${activeConversation.phone.slice(3)})`
                            : `+${activeConversation.phone}`}
                          {activeConversation.handoffReason
                            ? ` · ${activeConversation.handoffReason}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {activeConversation.lastAppointmentId && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          <CalendarCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Consulta criada
                        </span>
                      )}

                      {activeConversation.status === 'human_handoff' ? (
                        <button
                          type="button"
                          disabled={updatingConvId === activeConversation.id}
                          onClick={() =>
                            void handleToggleConversationStatus(
                              activeConversation,
                              'ai_active'
                            )
                          }
                          className="h-8 px-3 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer"
                        >
                          <PlayCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Reativar IA
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={updatingConvId === activeConversation.id}
                          onClick={() =>
                            void handleToggleConversationStatus(
                              activeConversation,
                              'human_handoff'
                            )
                          }
                          className="h-8 px-3 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white flex items-center gap-1.5 cursor-pointer"
                        >
                          <PauseCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Assumir atendimento
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-bg/30">
                    {(activeConversation.messages || []).map((msg) => {
                      const isPatient = msg.role === 'patient';
                      const isHumanStaff = msg.role === 'human';
                      const formattedTime = (() => {
                        try {
                          return format(new Date(msg.timestamp), 'dd/MM HH:mm', {
                            locale: ptBR,
                          });
                        } catch {
                          return '';
                        }
                      })();
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${
                            isPatient ? 'items-start' : 'items-end'
                          }`}
                        >
                          <div
                            className={`max-w-[85%] sm:max-w-[80%] px-4 py-2.5 rounded-xl text-xs md:text-sm ${
                              isPatient
                                ? 'bg-surface text-text-primary border border-border-subtle'
                                : isHumanStaff
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-accent text-white'
                            }`}
                          >
                            <p className="whitespace-pre-wrap">{msg.text}</p>
                            <div className="flex items-center justify-between gap-3 mt-1 text-[11px] opacity-80 tabular-nums">
                              <span>
                                {isPatient
                                  ? 'Paciente'
                                  : isHumanStaff
                                    ? 'Equipe (manual)'
                                    : 'Atendente IA'}
                              </span>
                              <span>{formattedTime}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={inboxEndRef} />
                  </div>

                  {/* Real Manual Reply Composer */}
                  <div className="p-3 border-t border-border-subtle bg-surface space-y-1.5">
                    {manualReplyError && (
                      <p className="text-[11px] text-red-600 dark:text-red-400">
                        {manualReplyError}
                      </p>
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSendManualReply();
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={manualReplyText}
                        disabled={isSendingManualReply}
                        onChange={(e) => setManualReplyText(e.target.value)}
                        placeholder={
                          activeConversation.status === 'human_handoff'
                            ? 'Responder ao paciente agora pelo WhatsApp...'
                            : 'Enviar resposta manual (pausa a IA nesta conversa)...'
                        }
                        className="flex-1 h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs md:text-sm text-text-primary outline-none focus:border-accent disabled:opacity-50"
                      />
                      <button
                        type="submit"
                        disabled={isSendingManualReply || !manualReplyText.trim()}
                        className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
                      >
                        {isSendingManualReply ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                        )}
                        <span className="hidden sm:inline">Enviar</span>
                      </button>
                    </form>
                  </div>
                </>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <MessageSquare
                    className="w-8 h-8 text-text-muted mb-3"
                    strokeWidth={1.5}
                  />
                  <p className="text-sm font-medium text-text-primary">
                    Nenhuma conversa selecionada
                  </p>
                  <p className="text-xs text-text-secondary mt-1 max-w-md">
                    As conversas recebidas pelo WhatsApp aparecem aqui em tempo real para acompanhar ou assumir com 1 clique
                  </p>
                  <button
                    type="button"
                    onClick={() => setSubView('simulator')}
                    className="mt-4 inline-flex items-center gap-1.5 text-xs text-accent font-medium hover:underline cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4" strokeWidth={1.5} />
                    Abrir simulador para testar respostas
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: BEHAVIOR, REMINDERS & SCHEDULE */}
      {subView === 'behavior' && (
        <div className="space-y-5">
          {/* Quick Activation + Save Bar */}
          <div className="bg-surface px-5 py-3.5 rounded-xl border border-border-subtle flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, enabled: e.target.checked }))
                }
                className="w-4 h-4 rounded accent-accent border-border-subtle"
              />
              <div>
                <span className="text-sm font-medium text-text-primary block">
                  Atendente IA ativo no WhatsApp
                </span>
                <span className="text-xs text-text-secondary block">
                  Responde pacientes e agenda conforme as regras abaixo
                </span>
              </div>
            </label>

            <div className="flex items-center gap-3">
              {configFeedback && (
                <span
                  className={`text-xs font-medium ${
                    configFeedback.type === 'success'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {configFeedback.text}
                </span>
              )}
              <button
                type="button"
                disabled={isSavingConfig}
                onClick={() => void handleSave()}
                className="h-9 px-4 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isSavingConfig ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                ) : (
                  <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
                )}
                {isSavingConfig ? 'Salvando...' : 'Salvar alterações'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Behavior + 24h Reminders */}
            <div className="lg:col-span-7 space-y-5">
              <section className="bg-surface p-5 rounded-xl border border-border-subtle space-y-4">
                <h3 className="text-sm font-medium text-text-primary flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                  Autonomia, saudação e ética (CFO)
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-text-secondary mb-1.5">
                      Modo de agendamento
                    </label>
                    <select
                      value={draft.bookingMode}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          bookingMode: e.target.value as WhatsAppBotBookingMode,
                        }))
                      }
                      className="w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                    >
                      <option value="auto_schedule">
                        Gravar consulta direto na Agenda
                      </option>
                      <option value="pending_confirmation">
                        Criar como pré-agendamento
                      </option>
                      <option value="info_only">
                        Apenas responder e transferir
                      </option>
                    </select>
                    <p className="text-[11px] text-text-muted mt-1.5 leading-relaxed">
                      Config central da IA: horário de funcionamento, duração e textos da clínica vêm do perfil da clínica e valem igual no app e no WhatsApp. Cancelar só acontece após confirmação explícita do paciente na conversa. As ações possíveis são as mesmas do Atendente IA: agendar, confirmar presença, remarcar e cancelar.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-text-secondary mb-1.5">
                      Dentista padrão na Agenda
                    </label>
                    <select
                      value={draft.defaultDentistId || ''}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          defaultDentistId: e.target.value,
                        }))
                      }
                      className="w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                    >
                      <option value="">
                        {clinicProfile.dentistName} (Titular da conta)
                      </option>
                      {dentists.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                          {d.specialty ? ` — ${d.specialty}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-secondary mb-1.5">
                    Mensagem de boas-vindas
                  </label>
                  <textarea
                    value={draft.welcomeMessage}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        welcomeMessage: e.target.value,
                      }))
                    }
                    className="w-full h-20 p-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent resize-none leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-secondary mb-1.5">
                    Informações da clínica (endereço, convênios, estacionamento)
                  </label>
                  <textarea
                    value={draft.clinicInfo}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        clinicInfo: e.target.value,
                      }))
                    }
                    placeholder="Ex: Rua das Flores, 120 - Centro. Convênios aceitos: Amil e Bradesco"
                    className="w-full h-24 p-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent resize-none leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-secondary mb-1.5">
                    Palavras-chave que transferem para atendimento humano
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {draft.handoffKeywords.map((kw) => (
                      <span
                        key={kw}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-bg text-text-primary border border-border-subtle"
                      >
                        {kw}
                        <button
                          type="button"
                          onClick={() => handleRemoveKeyword(kw)}
                          className="text-text-muted hover:text-red-500 cursor-pointer"
                          aria-label={`Remover ${kw}`}
                        >
                          <X className="w-3 h-3" strokeWidth={1.5} />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newKeyword}
                      onChange={(e) => setNewKeyword(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddKeyword();
                        }
                      }}
                      placeholder="Adicionar palavra-chave (ex: implante, reclamação)"
                      className="flex-1 h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                    />
                    <button
                      type="button"
                      onClick={handleAddKeyword}
                      className="h-9 px-3 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised text-text-primary border border-border-subtle inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                      Adicionar
                    </button>
                  </div>
                </div>
              </section>

              {/* AUTOMATED 24H REMINDERS */}
              <section
                id="whatsapp-reminders-section"
                ref={remindersSectionRef}
                className={`bg-surface p-5 rounded-xl border space-y-4 transition-colors ${
                  highlightRemindersSection
                    ? 'border-accent bg-accent/5'
                    : 'border-border-subtle'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-medium text-text-primary">
                      Confirmação automática antes da consulta
                    </h3>
                    <p className="text-xs text-text-secondary mt-0.5">
                      Envia lembretes via WhatsApp e atualiza a Agenda quando o paciente responde
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0">
                    <input
                      type="checkbox"
                      checked={remindersDraft.enabled}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          reminders: {
                            ...remindersDraft,
                            enabled: e.target.checked,
                          },
                        }))
                      }
                      className="w-4 h-4 rounded accent-accent border-border-subtle"
                    />
                    <span className="text-xs font-medium text-text-primary whitespace-nowrap">
                      Ativar lembretes
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-text-secondary mb-1.5">
                      Antecedência do envio
                    </label>
                    <select
                      value={remindersDraft.hoursBefore}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          reminders: {
                            ...remindersDraft,
                            hoursBefore: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs font-mono tabular-nums text-text-primary outline-none focus:border-accent"
                    >
                      <option value={12}>12 horas antes</option>
                      <option value={24}>24 horas antes (recomendado)</option>
                      <option value={48}>48 horas antes</option>
                    </select>
                  </div>

                  {activeFreeProvider === 'meta' && (
                    <div>
                      <label className="block text-xs font-medium text-text-secondary mb-1.5">
                        Nome do template Meta (opcional)
                      </label>
                      <input
                        type="text"
                        value={remindersDraft.metaTemplateName || ''}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            reminders: {
                              ...remindersDraft,
                              metaTemplateName: e.target.value,
                            },
                          }))
                        }
                        placeholder="Ex: lembrete_consulta_24h"
                        className="w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-text-secondary mb-1">
                    Mensagem de confirmação ({'{paciente}'}, {'{data}'}, {'{hora}'}, {'{dentista}'}, {'{clinica}'})
                  </label>
                  <p className="text-[11px] text-text-muted mb-1.5">
                    Sincronizada com a aba Agenda
                  </p>
                  <textarea
                    value={remindersDraft.messageTemplate}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        reminders: {
                          ...remindersDraft,
                          messageTemplate: e.target.value,
                        },
                      }))
                    }
                    className="w-full h-24 p-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent resize-none leading-relaxed"
                  />
                </div>

                <div className="pt-3 border-t border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-text-secondary tabular-nums">
                    <span className="font-mono font-medium text-text-primary">
                      {eligibleReminders.length}
                    </span>{' '}
                    {eligibleReminders.length === 1
                      ? `consulta nas próximas ${remindersDraft.hoursBefore}h aguardando lembrete`
                      : `consultas nas próximas ${remindersDraft.hoursBefore}h aguardando lembrete`}
                  </div>

                  <button
                    type="button"
                    disabled={isRunningReminders}
                    onClick={() => void handleRunRemindersNow()}
                    className="h-9 px-3.5 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised text-text-primary border border-border-subtle disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    {isRunningReminders ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <Bell className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                    )}
                    {isRunningReminders
                      ? 'Disparando...'
                      : 'Disparar lembretes agora'}
                  </button>
                </div>

                {reminderFeedback && (
                  <p
                    className={`text-xs font-medium ${
                      reminderFeedback.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {reminderFeedback.text}
                  </p>
                )}
              </section>

              {/* Continuous Relationship Automations */}
              <section className="bg-surface p-5 rounded-xl border border-border-subtle space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-text-primary flex items-center gap-2">
                      <CalendarCheck className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                      Automações de relacionamento contínuo
                    </h3>
                    <p className="text-xs text-text-secondary mt-0.5">
                      Monitoramento automático com trava anti-spam de 15 dias e respeito ao opt-out
                    </p>
                  </div>

                  <select
                    aria-label="Modo de aprovação das automações"
                    value={automationsDraft.approvalMode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        automations: {
                          ...automationsDraft,
                          approvalMode: e.target.value as 'review_queue' | 'auto_send',
                        },
                      }))
                    }
                    className="h-8 px-2.5 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary focus:border-accent outline-none"
                  >
                    <option value="review_queue">Aprovar fila em 1 clique</option>
                    <option value="auto_send">Envio automático diário (Cron)</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <label className="flex items-center justify-between gap-2 p-3 rounded-lg bg-bg border border-border-subtle cursor-pointer">
                    <span className="text-text-primary">Aniversariantes do dia</span>
                    <input
                      type="checkbox"
                      checked={automationsDraft.birthdaysEnabled}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          automations: {
                            ...automationsDraft,
                            birthdaysEnabled: e.target.checked,
                          },
                        }))
                      }
                      className="accent-accent"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-bg border border-border-subtle">
                    <label className="flex items-center gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={automationsDraft.preventiveEnabled}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            automations: {
                              ...automationsDraft,
                              preventiveEnabled: e.target.checked,
                            },
                          }))
                        }
                        className="accent-accent"
                      />
                      <span className="text-text-primary">Retorno preventivo</span>
                    </label>
                    <select
                      aria-label="Meses para retorno preventivo"
                      value={automationsDraft.preventiveMonths}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          automations: {
                            ...automationsDraft,
                            preventiveMonths: Number(e.target.value) as 4 | 6 | 12,
                          },
                        }))
                      }
                      className="h-7 px-2 bg-surface border border-border-subtle rounded text-[11px] text-text-secondary"
                    >
                      <option value={4}>4m+</option>
                      <option value={6}>6m+</option>
                      <option value={12}>12m+</option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between gap-2 p-3 rounded-lg bg-bg border border-border-subtle cursor-pointer">
                    <span className="text-text-primary">Pós-atendimento 24h</span>
                    <input
                      type="checkbox"
                      checked={automationsDraft.postOpEnabled}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          automations: {
                            ...automationsDraft,
                            postOpEnabled: e.target.checked,
                          },
                        }))
                      }
                      className="accent-accent"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 p-3 rounded-lg bg-bg border border-border-subtle cursor-pointer">
                    <span className="text-text-primary">Recuperar cancelamentos</span>
                    <input
                      type="checkbox"
                      checked={automationsDraft.rescheduleEnabled}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          automations: {
                            ...automationsDraft,
                            rescheduleEnabled: e.target.checked,
                          },
                        }))
                      }
                      className="accent-accent"
                    />
                  </label>
                </div>

                <div className="pt-3 border-t border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-text-secondary tabular-nums">
                    <span className="font-mono font-medium text-text-primary">
                      {todayAutomationCandidates.length}
                    </span>{' '}
                    {todayAutomationCandidates.length === 1
                      ? 'paciente elegível na fila de hoje'
                      : 'pacientes elegíveis na fila de hoje'}
                  </div>

                  {onReviewAutomationQueue && (
                    <button
                      type="button"
                      disabled={todayAutomationCandidates.length === 0}
                      onClick={() => onReviewAutomationQueue(todayAutomationCandidates)}
                      className="h-9 px-3.5 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-40 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Aprovar fila do dia ({todayAutomationCandidates.length})
                    </button>
                  )}
                </div>
              </section>
            </div>

            {/* Right: Working Hours Table */}
            <section className="lg:col-span-5 bg-surface p-5 rounded-xl border border-border-subtle space-y-4">
              <h3 className="text-sm font-medium text-text-primary flex items-center gap-2">
                <Clock className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                Grade de horários da agenda
              </h3>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-text-secondary mb-1">
                    Duração
                  </label>
                  <select
                    value={draft.appointmentDurationMinutes}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        appointmentDurationMinutes: Number(e.target.value),
                      }))
                    }
                    className="w-full h-9 px-2.5 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary tabular-nums"
                  >
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                    <option value={60}>60 min</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-text-secondary mb-1">
                    Intervalo
                  </label>
                  <select
                    value={draft.slotIntervalMinutes}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        slotIntervalMinutes: Number(e.target.value),
                      }))
                    }
                    className="w-full h-9 px-2.5 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary tabular-nums"
                  >
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={60}>60 min</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-text-secondary mb-1">
                    Antecedência
                  </label>
                  <select
                    value={draft.advanceBookingDays}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        advanceBookingDays: Number(e.target.value),
                      }))
                    }
                    className="w-full h-9 px-2.5 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary tabular-nums"
                  >
                    <option value={7}>7 dias</option>
                    <option value={14}>14 dias</option>
                    <option value={30}>30 dias</option>
                  </select>
                </div>
              </div>

              <div className="divide-y divide-border-subtle border-t border-border-subtle">
                {(['1', '2', '3', '4', '5', '6', '0'] as WeekdayKey[]).map(
                  (dayKey) => {
                    const dayCfg = draft.workingHours[dayKey];
                    return (
                      <div
                        key={dayKey}
                        className={`py-2.5 space-y-2 ${
                          dayCfg.enabled ? '' : 'opacity-55'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={dayCfg.enabled}
                              onChange={(e) =>
                                handleDayChange(dayKey, {
                                  enabled: e.target.checked,
                                })
                              }
                              className="w-4 h-4 rounded accent-accent"
                            />
                            <span className="text-xs font-medium text-text-primary">
                              {WEEKDAY_LABELS[dayKey]}
                            </span>
                          </label>

                          {dayCfg.enabled ? (
                            <div className="flex items-center gap-1.5 text-xs tabular-nums">
                              <input
                                type="time"
                                value={dayCfg.start}
                                onChange={(e) =>
                                  handleDayChange(dayKey, {
                                    start: e.target.value,
                                  })
                                }
                                className="px-2 py-1 rounded-md bg-bg border border-border-subtle text-xs font-mono text-text-primary"
                              />
                              <span className="text-text-muted">–</span>
                              <input
                                type="time"
                                value={dayCfg.end}
                                onChange={(e) =>
                                  handleDayChange(dayKey, {
                                    end: e.target.value,
                                  })
                                }
                                className="px-2 py-1 rounded-md bg-bg border border-border-subtle text-xs font-mono text-text-primary"
                              />
                            </div>
                          ) : (
                            <span className="text-xs text-text-muted">Fechado</span>
                          )}
                        </div>

                        {dayCfg.enabled && (
                          <div className="pl-6 flex items-center justify-between gap-2 text-[11px] text-text-secondary">
                            <span>Almoço</span>
                            <div className="flex items-center gap-1.5 tabular-nums">
                              <input
                                type="time"
                                value={dayCfg.lunchStart || ''}
                                onChange={(e) =>
                                  handleDayChange(dayKey, {
                                    lunchStart: e.target.value,
                                  })
                                }
                                className="px-1.5 py-0.5 rounded bg-bg border border-border-subtle text-[11px] font-mono text-text-primary"
                              />
                              <span className="text-text-muted">–</span>
                              <input
                                type="time"
                                value={dayCfg.lunchEnd || ''}
                                onChange={(e) =>
                                  handleDayChange(dayKey, {
                                    lunchEnd: e.target.value,
                                  })
                                }
                                className="px-1.5 py-0.5 rounded bg-bg border border-border-subtle text-[11px] font-mono text-text-primary"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  }
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* VIEW 3: LIVE SIMULATOR */}
      {subView === 'simulator' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4">
            <div className="bg-surface p-5 rounded-xl border border-border-subtle space-y-4">
              <div>
                <h3 className="text-sm font-medium text-text-primary">
                  Cenário do teste
                </h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Consulta os horários reais da sua Agenda e aplica as regras configuradas
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">
                  Nome do paciente simulado
                </label>
                <input
                  type="text"
                  value={simPatientName}
                  onChange={(e) => setSimPatientName(e.target.value)}
                  className="w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">
                  Telefone simulado
                </label>
                <input
                  type="text"
                  value={simPatientPhone}
                  onChange={(e) => setSimPatientPhone(e.target.value)}
                  className="w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs font-mono tabular-nums text-text-primary outline-none focus:border-accent"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-bg border border-border-subtle cursor-pointer">
                <input
                  type="checkbox"
                  checked={simPersistReal}
                  onChange={(e) => setSimPersistReal(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-accent"
                />
                <div>
                  <span className="text-xs font-medium text-text-primary block">
                    Gravar na Agenda real ao agendar
                  </span>
                  <span className="text-[11px] text-text-secondary block mt-0.5">
                    Desmarcado = apenas valida disponibilidade sem gravar
                  </span>
                </div>
              </label>

              <div className="space-y-1.5 pt-2 border-t border-border-subtle">
                <span className="text-xs font-medium text-text-secondary block">
                  Testes rápidos
                </span>
                {QUICK_SIMULATION_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={simLoading || simHandoff}
                    onClick={() => void handleSendSimulation(q)}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs bg-bg hover:bg-surface-raised border border-border-subtle text-text-primary transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    "{q}"
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleResetSimulation}
                className="w-full h-9 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised text-text-secondary hover:text-text-primary border border-border-subtle flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                Reiniciar conversa
              </button>
            </div>
          </div>

          <div className="lg:col-span-8">
            <div className="bg-surface rounded-xl border border-border-subtle overflow-hidden flex flex-col h-[580px]">
              <div className="px-5 py-3.5 border-b border-border-subtle bg-bg/50 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-bg border border-border-subtle text-text-secondary flex items-center justify-center">
                    <Bot className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-text-primary">
                      {clinicProfile.clinicName} · WhatsApp IA
                    </p>
                    <p className="text-[11px] text-text-secondary">
                      {simPersistReal
                        ? 'Modo real (grava na Agenda)'
                        : 'Simulação segura'}
                    </p>
                  </div>
                </div>
                {simHandoff && (
                  <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                    Transferido para humano
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-3 bg-bg/40">
                {simMessages.map((msg) => {
                  const isPatient = msg.role === 'patient';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        isPatient ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[82%] px-4 py-2.5 rounded-xl text-xs md:text-sm leading-relaxed ${
                          isPatient
                            ? 'bg-accent text-white'
                            : 'bg-surface text-text-primary border border-border-subtle'
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                        {msg.toolUsed && (
                          <span className="mt-1.5 inline-block px-2 py-0.5 rounded text-[11px] font-mono bg-bg text-text-secondary border border-border-subtle">
                            {msg.toolUsed}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}

                {simLoading && (
                  <div className="flex items-center gap-2 text-xs text-text-secondary">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" strokeWidth={1.5} />
                    Consultando agenda e gerando resposta...
                  </div>
                )}

                {simStatusNote && (
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                    {simStatusNote}
                  </div>
                )}
                <div ref={simEndRef} />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendSimulation();
                }}
                className="p-3.5 border-t border-border-subtle bg-surface flex items-center gap-2"
              >
                <input
                  type="text"
                  value={simInput}
                  disabled={simLoading || simHandoff}
                  onChange={(e) => setSimInput(e.target.value)}
                  placeholder={
                    simHandoff
                      ? 'Conversa transferida — clique em Reiniciar para testar novamente'
                      : 'Digite como se fosse o paciente no WhatsApp'
                  }
                  className="flex-1 h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs md:text-sm text-text-primary outline-none focus:border-accent disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={simLoading || simHandoff || !simInput.trim()}
                  className="h-9 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white font-medium text-xs flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Enviar
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 4: CONNECTIONS & TECHNICAL DIAGNOSTICS */}
      {subView === 'connections' && (
        <div className="space-y-5">
          <QuickChannelConnectCard
            userId={userId}
            botEnabled={draft.enabled}
            remindersEnabled={remindersDraft.enabled}
            onToggleBotEnabled={(enabled) => {
              const next = { ...draft, enabled };
              setDraft(next);
              void onSaveConfig(next);
            }}
            onToggleRemindersEnabled={(enabled) => {
              const next = {
                ...draft,
                reminders: { ...remindersDraft, enabled },
              };
              setDraft(next);
              void onSaveConfig(next);
            }}
            onConnectedChannel={(channel) => {
              const nextProvider: WhatsAppProviderType =
                channel === 'meta' ? 'meta' : 'evolution';
              const next: WhatsAppBotConfig = {
                ...draft,
                provider: nextProvider,
                enabled: true,
                updatedAt: new Date().toISOString(),
              };
              setDraft(next);
              void onSaveConfig(next);
              void checkWebhookHealth();
            }}
          />

          <details className="bg-surface border border-border-subtle rounded-xl">
            <summary className="px-4 py-3 text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer select-none flex items-center justify-between">
              <span>Configuração técnica / manual (webhooks, tokens e provedores avançados)</span>
              <span className="text-[11px] text-text-muted">Expandir</span>
            </summary>
            <div className="p-4 pt-0 border-t border-border-subtle">
              <div className="pt-4">
                <MarketingIntegrationsWizard
                  userId={userId}
                  activeProvider={activeFreeProvider}
                  enabled={draft.enabled}
                  webhookSecretDraft={draft.webhookSecret || ''}
                  onChangeProvider={(provider) =>
                    setDraft((prev) => ({ ...prev, provider }))
                  }
                  onToggleEnabled={(enabled) =>
                    setDraft((prev) => ({ ...prev, enabled }))
                  }
                  onChangeWebhookSecret={(webhookSecret) =>
                    setDraft((prev) => ({ ...prev, webhookSecret }))
                  }
                  onHealthUpdate={(h) =>
                    setServerHealth({
                      loading: false,
                      firestoreAdminReady: h.firestoreAdminReady,
                      geminiReady: h.geminiReady,
                      providers: {
                        evolutionReady: h.evolutionReady,
                        metaReady: h.metaReady,
                        zapiReady: h.zapiReady,
                      },
                      cronSecretConfigured: h.cronSecretConfigured,
                    })
                  }
                />
              </div>
            </div>
          </details>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* LIVE WHATSAPP SEND TEST */}
            <section className="bg-surface p-5 rounded-xl border border-border-subtle space-y-3">
              <div>
                <h3 className="text-sm font-medium text-text-primary">
                  Teste de envio real no celular
                </h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Valide a entrega via{' '}
                  {activeFreeProvider === 'meta'
                    ? 'Meta Cloud API'
                    : activeFreeProvider === 'zapi'
                      ? 'Z-API'
                      : 'Evolution API'}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="tel"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="DDD + número (ex: 11999887766)"
                  className="flex-1 h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs font-mono tabular-nums text-text-primary outline-none focus:border-accent"
                />
                <button
                  type="button"
                  disabled={isSendingTest}
                  onClick={() => void handleSendLiveTest()}
                  className="h-9 px-4 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  {isSendingTest ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                  {isSendingTest ? 'Enviando...' : 'Testar envio'}
                </button>
              </div>

              {testFeedback && (
                <p
                  className={`text-xs font-medium ${
                    testFeedback.type === 'success'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {testFeedback.text}
                </p>
              )}
            </section>

            {/* Collapsible Cron Automation Card */}
            <section className="bg-surface p-5 rounded-xl border border-border-subtle space-y-3">
              <button
                type="button"
                onClick={() => setShowCronPanel((s) => !s)}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div>
                  <h3 className="text-sm font-medium text-text-primary">
                    Automação externa de lembretes (Cron)
                  </h3>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Opcional para disparo de hora em hora via cron-job.org além do disparo diário da Vercel
                  </p>
                </div>
                {showCronPanel ? (
                  <ChevronUp className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
                ) : (
                  <ChevronDown className="w-4 h-4 text-text-muted shrink-0" strokeWidth={1.5} />
                )}
              </button>

              {showCronPanel && (
                <div className="pt-2 border-t border-border-subtle flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={cronReminderUrl}
                    className="flex-1 h-9 px-3 bg-bg border border-border-subtle rounded-lg text-xs font-mono tabular-nums text-text-secondary outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyCronUrl}
                    className="h-9 px-3 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised text-text-primary border border-border-subtle flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    {copiedCronUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-text-muted" strokeWidth={1.5} />
                        Copiar URL
                      </>
                    )}
                  </button>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
