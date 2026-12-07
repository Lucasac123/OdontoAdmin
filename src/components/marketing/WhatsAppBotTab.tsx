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
import { ptBR } from 'date-fns/locale';
import {
  AlertCircle,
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
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { auth, db } from '../../firebase';
import {
  Appointment,
  Dentist,
  Patient,
  WhatsAppBotBookingMode,
  WhatsAppBotConfig,
  WhatsAppConversation,
  WhatsAppConversationMessage,
  WhatsAppConversationStatus,
  WhatsAppProviderType,
} from '../../types';
import { ClinicProfile } from '../../hooks/useClinicProfile';
import {
  DEFAULT_WHATSAPP_REMINDERS_CONFIG,
  getAppointmentsEligibleForReminder,
  mergeWhatsAppBotConfig,
  WEEKDAY_LABELS,
  WeekdayKey,
} from '../../utils/whatsappScheduling';
import { runWhatsAppBotSimulationTurn } from '../../services/whatsappBotSimulator';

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
}

type FreeProviderKey = 'evolution' | 'meta';

const FREE_PROVIDER_DETAILS: Record<
  FreeProviderKey,
  {
    label: string;
    subtitle: string;
    costNote: string;
    description: string;
    envVars: string[];
    steps: string[];
  }
> = {
  evolution: {
    label: 'Evolution API (QR Code)',
    subtitle: 'Recomendado · 100% grátis + celular ativo',
    costNote: 'R$ 0/mês em Oracle Cloud Always Free ou Render · Lembretes 24h sem taxa por mensagem',
    description:
      'Conecta o WhatsApp Business do seu celular por QR Code (você continua respondendo no celular normalmente) e envia lembretes automáticos 24h antes sem taxa por disparo.',
    envVars: [
      'FIREBASE_SERVICE_ACCOUNT_JSON',
      'EVOLUTION_API_URL',
      'EVOLUTION_API_KEY',
      'EVOLUTION_INSTANCE',
    ],
    steps: [
      'Suba a Evolution API gratuitamente na Oracle Cloud Always Free (VPS 24h) ou no Render (com Supabase gratuito para manter a sessão).',
      'Crie uma instância na Evolution API e escaneie o QR Code com o WhatsApp Business da clínica.',
      'Na aba Webhook da instância na Evolution, cole a URL do Webhook abaixo e marque o evento MESSAGES_UPSERT.',
      'Na Vercel (Settings → Environment Variables), adicione FIREBASE_SERVICE_ACCOUNT_JSON + EVOLUTION_API_URL, EVOLUTION_API_KEY e EVOLUTION_INSTANCE e faça Redeploy.',
    ],
  },
  meta: {
    label: 'Meta Cloud API (Oficial)',
    subtitle: 'Sem servidor extra · Oficial da Meta',
    costNote: 'Até 1.000 respostas/mês grátis na janela de 24h · Lembrete fora das 24h exige Template',
    description:
      'API oficial da Meta conectada direto na sua Vercel sem precisar manter servidor externo. Ideal se quiser estabilidade oficial; lembretes 24h fora da janela usam um Template aprovado na Meta.',
    envVars: [
      'FIREBASE_SERVICE_ACCOUNT_JSON',
      'WHATSAPP_VERIFY_TOKEN',
      'WHATSAPP_PHONE_NUMBER_ID',
      'WHATSAPP_ACCESS_TOKEN',
    ],
    steps: [
      'Crie um app gratuito do tipo Business em developers.facebook.com e adicione o produto WhatsApp.',
      'Em WhatsApp → Configuração, cole a URL do Webhook abaixo e informe o mesmo WHATSAPP_VERIFY_TOKEN definido na Vercel; assine o campo "messages".',
      'Na Vercel (Settings → Environment Variables), adicione FIREBASE_SERVICE_ACCOUNT_JSON + WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN e WHATSAPP_VERIFY_TOKEN e faça Redeploy.',
      'Opcional para lembretes fora das 24h: crie um Template de Utilidade na Meta com 3 variáveis ({{1}} nome, {{2}} data, {{3}} horário) e informe o nome dele no Passo 3.',
    ],
  },
};

const QUICK_SIMULATION_PROMPTS = [
  'Oi! Quais horários vocês têm disponíveis esta semana?',
  'Quero agendar uma limpeza para amanhã de manhã',
  'Sim, confirmo minha consulta!',
  'Estou com muita dor de dente e inchaço',
];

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
}) => {
  const [subView, setSubView] = useState<'config' | 'simulator' | 'inbox'>(
    'config'
  );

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
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedCronUrl, setCopiedCronUrl] = useState(false);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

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
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [updatingConvId, setUpdatingConvId] = useState<string | null>(null);

  const activeFreeProvider: FreeProviderKey =
    draft.provider === 'meta' ? 'meta' : 'evolution';
  const remindersDraft = draft.reminders || DEFAULT_WHATSAPP_REMINDERS_CONFIG;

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
      setSubView('config');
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

  // Check backend webhook readiness
  const checkWebhookHealth = async () => {
    setServerHealth((prev) => ({ ...prev, loading: true }));
    try {
      const res = await fetch('/api/whatsapp-webhook?health=1');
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
  }, []);

  // Subscribe to real WhatsApp conversations in Firestore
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

  const webhookUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://seu-dominio.vercel.app';
    const secretParam = draft.webhookSecret?.trim()
      ? `&secret=${encodeURIComponent(draft.webhookSecret.trim())}`
      : '';
    return `${origin}/api/whatsapp-webhook?dentistId=${encodeURIComponent(
      userId
    )}&provider=${activeFreeProvider}${secretParam}`;
  }, [userId, activeFreeProvider, draft.webhookSecret]);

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

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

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
        text: 'Digite um número com DDD (ex: 11999887766) para enviar o teste.',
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
          text: 'Sessão expirada. Faça login novamente para testar o envio.',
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
          text: 'Mensagem de teste entregue! Confira o WhatsApp no número informado.',
        });
      } else {
        setTestFeedback({
          type: 'error',
          text:
            data?.error ||
            'Não foi possível enviar. Confira se as variáveis do provedor estão salvas na Vercel.',
        });
      }
    } catch (error) {
      setTestFeedback({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Erro de rede ao testar o envio.',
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
          text: 'Sessão expirada. Faça login novamente.',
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
            text: 'Nenhuma consulta pendente na janela selecionada no momento.',
          });
        } else {
          setReminderFeedback({
            type: errors > 0 && sent === 0 ? 'error' : 'success',
            text: `Disparo concluído: ${sent} enviado(s) · ${skipped} ignorado(s) · ${errors} erro(s).`,
          });
        }
      } else {
        setReminderFeedback({
          type: 'error',
          text:
            data?.error ||
            'Não foi possível disparar os lembretes. Verifique o diagnóstico no Passo 2.',
        });
      }
    } catch (error) {
      setReminderFeedback({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Erro de conexão ao disparar lembretes.',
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
        text: 'Configurações do Atendente IA salvas com sucesso!',
      });
    } catch (error) {
      console.error(error);
      setConfigFeedback({
        type: 'error',
        text: 'Erro ao salvar configurações. Tente novamente.',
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
          'Conversa transferida para atendimento humano (a IA pausaria aqui no WhatsApp real).'
        );
      } else if (result.scheduledNow && result.simulatedAppointment) {
        if (simPersistReal) {
          onAppointmentCreated?.(
            result.simulatedAppointment,
            result.simulatedPatient
          );
          setSimStatusNote(
            'Consulta gravada na sua Agenda real! Confira na aba Agenda.'
          );
        } else {
          setSimStatusNote(
            'Modo Simulação: horário validado na sua agenda real (nenhum registro gravado no banco).'
          );
        }
      } else if (result.confirmedAppointmentId) {
        setSimStatusNote(
          simPersistReal
            ? 'Presença confirmada na Agenda real! O status já foi atualizado.'
            : 'Modo Simulação: presença validada e marcada como confirmada.'
        );
      } else if (result.cancelledAppointmentId && simPersistReal) {
        onAppointmentCancelled?.(result.cancelledAppointmentId);
        setSimStatusNote('Consulta cancelada na Agenda real.');
      } else if (result.rescheduledAppointment && simPersistReal) {
        onAppointmentRescheduled?.(
          result.rescheduledAppointment.id,
          result.rescheduledAppointment.date
        );
        setSimStatusNote('Consulta remarcada na Agenda real.');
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
              : 'verifique sua chave de IA nas configurações.'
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

  const handoffCount = conversations.filter(
    (c) => c.status === 'human_handoff'
  ).length;

  const providerReady =
    activeFreeProvider === 'meta'
      ? Boolean(serverHealth.providers?.metaReady)
      : Boolean(serverHealth.providers?.evolutionReady);

  return (
    <div className="space-y-6">
      {/* Sub-navigation + Clean Typographic Status */}
      <div className="bg-surface p-4 md:p-5 rounded-2xl border border-border-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-bg rounded-xl border border-border-subtle overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubView('config')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subView === 'config'
                ? 'bg-surface text-text-primary shadow-xs border border-border-subtle'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Configuração Guiada
          </button>
          <button
            type="button"
            onClick={() => setSubView('simulator')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subView === 'simulator'
                ? 'bg-surface text-text-primary shadow-xs border border-border-subtle'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Testar Simulador
          </button>
          <button
            type="button"
            onClick={() => setSubView('inbox')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subView === 'inbox'
                ? 'bg-surface text-text-primary shadow-xs border border-border-subtle'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            Caixa de Conversas
            {handoffCount > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-amber-600 dark:text-amber-400">
                ({handoffCount})
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-text-secondary">
          <span
            className={`font-semibold ${
              draft.enabled
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-text-secondary'
            }`}
          >
            {draft.enabled ? 'Atendente ativo' : 'Atendente pausado'}
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={
              remindersDraft.enabled
                ? 'text-text-primary font-medium'
                : 'text-text-muted'
            }
          >
            {remindersDraft.enabled
              ? `Lembretes ${remindersDraft.hoursBefore}h ativos`
              : 'Lembretes pausados'}
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={
              serverHealth.firestoreAdminReady && providerReady
                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                : 'text-amber-600 dark:text-amber-400 font-medium'
            }
          >
            {serverHealth.firestoreAdminReady && providerReady
              ? 'Servidor pronto'
              : 'Configuração pendente na Vercel'}
          </span>
          <button
            type="button"
            onClick={() => void checkWebhookHealth()}
            className="p-1.5 rounded-lg hover:bg-bg text-text-secondary transition-colors"
            title="Atualizar diagnóstico do servidor"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                serverHealth.loading ? 'animate-spin' : ''
              }`}
            />
          </button>
        </div>
      </div>

      {/* VIEW 1: GUIDED 3-STEP CONFIGURATION */}
      {subView === 'config' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: 3 Guided Steps */}
          <div className="lg:col-span-7 space-y-6">
            {/* STEP 01: FREE WHATSAPP CONNECTION */}
            <div className="bg-surface p-6 rounded-2xl border border-border-subtle space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-text-primary">
                    01. Conexão Gratuita com o WhatsApp
                  </h3>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Escolha a ponte gratuita da clínica e cole o link abaixo no painel do provedor.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, enabled: e.target.checked }))
                    }
                    className="w-4 h-4 rounded text-accent border-border-subtle"
                  />
                  <span className="text-xs font-semibold text-text-primary whitespace-nowrap">
                    Ativar Atendente
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(['evolution', 'meta'] as FreeProviderKey[]).map((key) => {
                  const info = FREE_PROVIDER_DETAILS[key];
                  const selected = activeFreeProvider === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, provider: key }))
                      }
                      className={`text-left p-4 rounded-xl border transition-colors ${
                        selected
                          ? 'border-accent bg-accent/5'
                          : 'border-border-subtle bg-bg/50 hover:border-accent/40'
                      }`}
                    >
                      <p className="text-sm font-bold text-text-primary">
                        {info.label}
                      </p>
                      <p className="text-xs font-medium text-accent mt-1">
                        {info.subtitle}
                      </p>
                      <p className="text-[11px] text-text-secondary mt-1.5 leading-relaxed">
                        {info.costNote}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-border-subtle space-y-4">
                <p className="text-xs text-text-secondary leading-relaxed">
                  {FREE_PROVIDER_DETAILS[activeFreeProvider].description}
                </p>

                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1.5">
                    URL do Webhook (cole no painel da{' '}
                    {activeFreeProvider === 'evolution'
                      ? 'Evolution API'
                      : 'Meta Cloud API'}
                    )
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={webhookUrl}
                      className="flex-1 px-3 py-2 bg-bg border border-border-subtle rounded-xl text-xs font-mono tabular-nums text-text-primary outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleCopyWebhook}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-bg hover:bg-accent/10 text-text-primary border border-border-subtle flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      {copiedWebhook ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copiar URL
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-text-secondary mb-1">
                      Segredo do Webhook / Cron (opcional)
                    </label>
                    <input
                      type="text"
                      value={draft.webhookSecret || ''}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          webhookSecret: e.target.value,
                        }))
                      }
                      placeholder="Ex: clinica_segredo_2026"
                      className="w-full px-3 py-2 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-text-secondary mb-1">
                      Variáveis necessárias na Vercel
                    </label>
                    <p
                      className="text-[11px] font-mono tabular-nums text-text-secondary bg-bg px-3 py-2 rounded-xl border border-border-subtle truncate"
                      title={FREE_PROVIDER_DETAILS[activeFreeProvider].envVars.join(', ')}
                    >
                      {FREE_PROVIDER_DETAILS[activeFreeProvider].envVars.join(' · ')}
                    </p>
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowSetupGuide((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
                  >
                    {showSetupGuide ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    {showSetupGuide
                      ? 'Ocultar passo a passo de configuração'
                      : `Ver passo a passo rápido (${FREE_PROVIDER_DETAILS[activeFreeProvider].label})`}
                  </button>

                  {showSetupGuide && (
                    <ol className="mt-3 space-y-2 pl-4 list-decimal text-xs text-text-secondary leading-relaxed">
                      {FREE_PROVIDER_DETAILS[activeFreeProvider].steps.map(
                        (step, idx) => (
                          <li key={idx}>{step}</li>
                        )
                      )}
                    </ol>
                  )}
                </div>
              </div>
            </div>

            {/* STEP 02: SERVER DIAGNOSTICS & LIVE TEST */}
            <div className="bg-surface p-6 rounded-2xl border border-border-subtle space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-text-primary">
                    02. Diagnóstico do Servidor e Teste Real
                  </h3>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Confirme se as variáveis da Vercel estão ativas e envie uma mensagem real para o seu celular.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void checkWebhookHealth()}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-text-secondary hover:text-text-primary border border-border-subtle flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      serverHealth.loading ? 'animate-spin' : ''
                    }`}
                  />
                  Verificar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-3 border-y border-border-subtle">
                <div>
                  <p className="text-[11px] font-medium text-text-muted">
                    IA Gemini
                  </p>
                  <p
                    className={`text-xs font-semibold mt-1 flex items-center gap-1.5 ${
                      serverHealth.geminiReady
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {serverHealth.geminiReady ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {serverHealth.geminiReady
                      ? 'Conectada'
                      : 'GEMINI_API_KEY pendente'}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-text-muted">
                    Agenda Firebase
                  </p>
                  <p
                    className={`text-xs font-semibold mt-1 flex items-center gap-1.5 ${
                      serverHealth.firestoreAdminReady
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {serverHealth.firestoreAdminReady ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {serverHealth.firestoreAdminReady
                      ? 'Conectada'
                      : 'JSON Admin pendente'}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-text-muted">
                    {activeFreeProvider === 'evolution'
                      ? 'Evolution API'
                      : 'Meta Cloud API'}
                  </p>
                  <p
                    className={`text-xs font-semibold mt-1 flex items-center gap-1.5 ${
                      providerReady
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {providerReady ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {providerReady
                      ? 'Pronta para envio'
                      : 'Variáveis pendentes'}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-semibold text-text-secondary">
                  Enviar mensagem de teste para o seu WhatsApp
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="tel"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    placeholder="DDD + número (ex: 11999887766)"
                    className="flex-1 px-3 py-2 bg-bg border border-border-subtle rounded-xl text-xs font-mono tabular-nums text-text-primary outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    disabled={isSendingTest}
                    onClick={() => void handleSendLiveTest()}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-accent hover:bg-accent-hover text-white disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {isSendingTest ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    {isSendingTest ? 'Enviando...' : 'Testar envio real'}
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
              </div>
            </div>

            {/* STEP 03: AUTOMATED 24H REMINDERS & AUTONOMY */}
            <div
              id="whatsapp-reminders-section"
              ref={remindersSectionRef}
              className={`bg-surface p-6 rounded-2xl border space-y-5 transition-all ${
                highlightRemindersSection
                  ? 'border-accent ring-2 ring-accent/25 shadow-md'
                  : 'border-border-subtle'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-text-primary">
                    03. Confirmação Automática 24h Antes
                  </h3>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Dispara lembretes automáticos via API do WhatsApp e atualiza a Agenda quando o paciente responde “Sim”, pede para remarcar ou cancelar.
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
                    className="w-4 h-4 rounded text-accent border-border-subtle"
                  />
                  <span className="text-xs font-semibold text-text-primary whitespace-nowrap">
                    Ativar Lembretes
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1.5">
                    Enviar com antecedência de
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
                    className="w-full px-3.5 py-2 bg-bg border border-border-subtle rounded-xl text-xs font-mono tabular-nums text-text-primary outline-none focus:border-accent"
                  >
                    <option value={12}>12 horas antes</option>
                    <option value={24}>24 horas antes (recomendado)</option>
                    <option value={48}>48 horas antes</option>
                  </select>
                </div>

                {activeFreeProvider === 'meta' && (
                  <div>
                    <label className="block text-xs font-semibold text-text-secondary mb-1.5">
                      Nome do Template Meta (opcional)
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
                      className="w-full px-3 py-2 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-secondary mb-1">
                  Mensagem de confirmação ({'{paciente}'}, {'{data}'}, {'{hora}'}, {'{dentista}'}, {'{clinica}'})
                </label>
                <p className="text-[11px] text-text-muted mb-1.5">
                  Sincronizada com a aba Agenda — o mesmo texto é usado no envio manual e por E-mail (Gmail).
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
                  className="w-full h-24 p-3 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent resize-none leading-relaxed"
                />
              </div>

              <div className="pt-4 border-t border-border-subtle space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-text-secondary">
                    <span className="font-mono tabular-nums font-bold text-text-primary">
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
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-bg hover:bg-accent/10 text-text-primary border border-border-subtle disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {isRunningReminders ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Bell className="w-3.5 h-3.5 text-accent" />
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

                <div>
                  <label className="block text-[11px] font-medium text-text-muted mb-1">
                    Automação de hora em hora gratuita (cole no cron-job.org — além do disparo diário nativo da Vercel)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={cronReminderUrl}
                      className="flex-1 px-3 py-2 bg-bg border border-border-subtle rounded-xl text-[11px] font-mono tabular-nums text-text-secondary outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleCopyCronUrl}
                      className="px-3 py-2 rounded-xl text-xs font-semibold bg-bg hover:bg-accent/10 text-text-primary border border-border-subtle flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      {copiedCronUrl ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copiar Cron
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Behavior & Clinic Context */}
            <div className="bg-surface p-6 rounded-2xl border border-border-subtle space-y-5">
              <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-accent" />
                Autonomia, Saudação e Ética (CFO)
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1.5">
                    Modo de Agendamento
                  </label>
                  <select
                    value={draft.bookingMode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        bookingMode: e.target.value as WhatsAppBotBookingMode,
                      }))
                    }
                    className="w-full px-3.5 py-2.5 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                  >
                    <option value="auto_schedule">
                      Gravar consulta direto na Agenda
                    </option>
                    <option value="pending_confirmation">
                      Criar como Pré-agendamento (confirmar depois)
                    </option>
                    <option value="info_only">
                      Apenas responder e transferir para recepção
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1.5">
                    Dentista Padrão na Agenda
                  </label>
                  <select
                    value={draft.defaultDentistId || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        defaultDentistId: e.target.value,
                      }))
                    }
                    className="w-full px-3.5 py-2.5 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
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
                <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1.5">
                  Mensagem de Boas-vindas / Saudação
                </label>
                <textarea
                  value={draft.welcomeMessage}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      welcomeMessage: e.target.value,
                    }))
                  }
                  className="w-full h-20 p-3 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1.5">
                  Informações da Clínica (endereço, convênios, estacionamento, especialidades)
                </label>
                <textarea
                  value={draft.clinicInfo}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      clinicInfo: e.target.value,
                    }))
                  }
                  placeholder="Ex: Rua das Flores, 120 - Centro. Convênios aceitos: Amil e Bradesco. Estacionamento conveniado ao lado."
                  className="w-full h-24 p-3 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-secondary uppercase tracking-wider mb-1.5">
                  Palavras-chave que transferem imediatamente para humano
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {draft.handoffKeywords.map((kw) => (
                    <span
                      key={kw}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20"
                    >
                      {kw}
                      <button
                        type="button"
                        onClick={() => handleRemoveKeyword(kw)}
                        className="hover:text-red-500"
                        aria-label={`Remover ${kw}`}
                      >
                        <X className="w-3 h-3" />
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
                    placeholder="Adicionar palavra-chave (ex: implante, reclamação)..."
                    className="flex-1 px-3 py-2 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={handleAddKeyword}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-bg hover:bg-accent/10 text-accent border border-border-subtle flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Working Hours & Slot Rules */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-surface p-6 rounded-2xl border border-border-subtle shadow-sm space-y-5">
              <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                <Clock className="w-4.5 h-4.5 text-accent" />
                Grade de Horários da Agenda
              </h3>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-text-secondary uppercase mb-1">
                    Duração (min)
                  </label>
                  <select
                    value={draft.appointmentDurationMinutes}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        appointmentDurationMinutes: Number(e.target.value),
                      }))
                    }
                    className="w-full px-2.5 py-2 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary"
                  >
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                    <option value={60}>60 min</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-secondary uppercase mb-1">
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
                    className="w-full px-2.5 py-2 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary"
                  >
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={60}>60 min</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-text-secondary uppercase mb-1">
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
                    className="w-full px-2.5 py-2 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary"
                  >
                    <option value={7}>7 dias</option>
                    <option value={14}>14 dias</option>
                    <option value={30}>30 dias</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2.5">
                {(['1', '2', '3', '4', '5', '6', '0'] as WeekdayKey[]).map(
                  (dayKey) => {
                    const dayCfg = draft.workingHours[dayKey];
                    return (
                      <div
                        key={dayKey}
                        className={`p-3 rounded-xl border transition-colors ${
                          dayCfg.enabled
                            ? 'bg-bg border-border-subtle'
                            : 'bg-bg/40 border-border-subtle/50 opacity-60'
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
                              className="w-4 h-4 rounded text-accent"
                            />
                            <span className="text-xs font-bold text-text-primary">
                              {WEEKDAY_LABELS[dayKey]}
                            </span>
                          </label>

                          {dayCfg.enabled && (
                            <div className="flex items-center gap-1.5 text-xs">
                              <input
                                type="time"
                                value={dayCfg.start}
                                onChange={(e) =>
                                  handleDayChange(dayKey, {
                                    start: e.target.value,
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary"
                              />
                              <span className="text-text-secondary">às</span>
                              <input
                                type="time"
                                value={dayCfg.end}
                                onChange={(e) =>
                                  handleDayChange(dayKey, {
                                    end: e.target.value,
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary"
                              />
                            </div>
                          )}
                        </div>

                        {dayCfg.enabled && (
                          <div className="mt-2 pt-2 border-t border-border-subtle/60 flex items-center justify-between gap-2 text-[11px] text-text-secondary">
                            <span>Intervalo almoço:</span>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="time"
                                value={dayCfg.lunchStart || ''}
                                onChange={(e) =>
                                  handleDayChange(dayKey, {
                                    lunchStart: e.target.value,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-surface border border-border-subtle text-[11px] text-text-primary"
                              />
                              <span>-</span>
                              <input
                                type="time"
                                value={dayCfg.lunchEnd || ''}
                                onChange={(e) =>
                                  handleDayChange(dayKey, {
                                    lunchEnd: e.target.value,
                                  })
                                }
                                className="px-2 py-0.5 rounded bg-surface border border-border-subtle text-[11px] text-text-primary"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  }
                )}
              </div>

              {configFeedback && (
                <div
                  className={`px-4 py-3 rounded-xl text-xs font-semibold border ${
                    configFeedback.type === 'success'
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                      : 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20'
                  }`}
                >
                  {configFeedback.text}
                </div>
              )}

              <button
                type="button"
                disabled={isSavingConfig}
                onClick={() => void handleSave()}
                className="w-full py-3.5 rounded-2xl text-sm font-bold bg-accent hover:bg-accent-hover text-white shadow-md disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
              >
                {isSavingConfig ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {isSavingConfig
                  ? 'Salvando...'
                  : 'Salvar Configurações do Atendente IA'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: LIVE SIMULATOR */}
      {subView === 'simulator' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-surface p-5 rounded-2xl border border-border-subtle shadow-sm space-y-4">
              <div>
                <h3 className="text-sm font-bold text-text-primary">
                  Cenário do Teste
                </h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  O simulador consulta os horários reais da sua Agenda e aplica suas regras atuais.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-text-secondary uppercase mb-1">
                  Nome do paciente simulado
                </label>
                <input
                  type="text"
                  value={simPatientName}
                  onChange={(e) => setSimPatientName(e.target.value)}
                  className="w-full px-3 py-2 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-text-secondary uppercase mb-1">
                  Telefone simulado
                </label>
                <input
                  type="text"
                  value={simPatientPhone}
                  onChange={(e) => setSimPatientPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-bg border border-border-subtle rounded-xl text-xs text-text-primary outline-none focus:border-accent"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-bg border border-border-subtle cursor-pointer">
                <input
                  type="checkbox"
                  checked={simPersistReal}
                  onChange={(e) => setSimPersistReal(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-accent"
                />
                <div>
                  <span className="text-xs font-bold text-text-primary block">
                    Gravar na Agenda Real ao agendar
                  </span>
                  <span className="text-[11px] text-text-secondary block mt-0.5">
                    Desmarcado = simulação segura (apenas valida disponibilidade sem gravar).
                  </span>
                </div>
              </label>

              <div className="space-y-1.5 pt-2 border-t border-border-subtle">
                <span className="text-[11px] font-bold text-text-secondary uppercase block">
                  Testes rápidos (1 clique):
                </span>
                {QUICK_SIMULATION_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={simLoading || simHandoff}
                    onClick={() => void handleSendSimulation(q)}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs bg-bg hover:bg-accent/10 hover:text-accent border border-border-subtle transition-colors disabled:opacity-40"
                  >
                    "{q}"
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleResetSimulation}
                className="w-full py-2.5 rounded-xl text-xs font-bold bg-bg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-text-secondary border border-border-subtle flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reiniciar conversa de teste
              </button>
            </div>
          </div>

          <div className="lg:col-span-8">
            <div className="bg-surface rounded-2xl border border-border-subtle shadow-sm overflow-hidden flex flex-col h-[580px]">
              <div className="px-5 py-3.5 border-b border-border-subtle bg-bg/60 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-primary">
                      {clinicProfile.clinicName} — WhatsApp IA
                    </p>
                    <p className="text-[11px] text-text-secondary">
                      {simPersistReal
                        ? 'Modo Real (grava na Agenda)'
                        : 'Modo Simulação Segura'}
                    </p>
                  </div>
                </div>
                {simHandoff && (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                    Transferido para Humano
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
                        className={`max-w-[82%] px-4 py-2.5 rounded-2xl text-xs md:text-sm leading-relaxed shadow-sm ${
                          isPatient
                            ? 'bg-accent text-white rounded-br-sm'
                            : 'bg-surface text-text-primary border border-border-subtle rounded-bl-sm'
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{msg.text}</p>
                        {msg.toolUsed && (
                          <span className="mt-1.5 inline-block px-2 py-0.5 rounded-md text-[10px] font-bold bg-accent/10 text-accent">
                            Ação executada: {msg.toolUsed}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}

                {simLoading && (
                  <div className="flex items-center gap-2 text-xs text-text-secondary">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                    Consultando agenda e gerando resposta...
                  </div>
                )}

                {simStatusNote && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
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
                className="p-3.5 border-t border-border-subtle bg-surface flex items-center gap-2.5"
              >
                <input
                  type="text"
                  value={simInput}
                  disabled={simLoading || simHandoff}
                  onChange={(e) => setSimInput(e.target.value)}
                  placeholder={
                    simHandoff
                      ? 'Conversa transferida para humano — clique em Reiniciar para testar novamente.'
                      : 'Digite como se fosse o paciente no WhatsApp...'
                  }
                  className="flex-1 px-4 py-2.5 bg-bg border border-border-subtle rounded-xl text-xs md:text-sm text-text-primary outline-none focus:border-accent disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={simLoading || simHandoff || !simInput.trim()}
                  className="px-4 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white font-bold text-xs flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                  Enviar
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: REAL INBOX */}
      {subView === 'inbox' && (
        <div className="space-y-4">
          {inboxError && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {inboxError}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Conversation List */}
            <div className="lg:col-span-4 bg-surface rounded-2xl border border-border-subtle shadow-sm overflow-hidden flex flex-col max-h-[600px]">
              <div className="p-3.5 border-b border-border-subtle bg-bg/50 flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'Todas' },
                    { id: 'human_handoff', label: 'Aguardando Humano' },
                    { id: 'ai_active', label: 'IA Ativa' },
                    { id: 'scheduled', label: 'Agendados' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setInboxFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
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
                    Nenhuma conversa recebida pelo webhook do WhatsApp ainda.
                  </div>
                ) : (
                  filteredConversations.map((conv) => {
                    const isSelected = activeConversation?.id === conv.id;
                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => setSelectedConvId(conv.id)}
                        className={`w-full text-left p-4 transition-colors ${
                          isSelected
                            ? 'bg-accent/10 border-l-4 border-l-accent'
                            : 'hover:bg-bg/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-text-primary truncate">
                            {conv.patientName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              conv.status === 'human_handoff'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : conv.status === 'scheduled'
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {conv.status === 'human_handoff'
                              ? 'Humano'
                              : conv.status === 'scheduled'
                                ? 'Agendado'
                                : 'IA Ativa'}
                          </span>
                        </div>
                        <p className="text-xs text-text-secondary truncate mt-1">
                          {conv.lastMessageText}
                        </p>
                        <p className="text-[10px] text-text-secondary/80 mt-1">
                          {conv.phone}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Thread View */}
            <div className="lg:col-span-8 bg-surface rounded-2xl border border-border-subtle shadow-sm overflow-hidden flex flex-col h-[600px]">
              {activeConversation ? (
                <>
                  <div className="p-4 border-b border-border-subtle bg-bg/50 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-text-primary">
                        {activeConversation.patientName}
                      </h3>
                      <p className="text-xs text-text-secondary">
                        +{activeConversation.phone}
                        {activeConversation.handoffReason
                          ? ` • ${activeConversation.handoffReason}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {activeConversation.lastAppointmentId && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          <CalendarCheck className="w-3.5 h-3.5" />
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
                          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                        >
                          <PlayCircle className="w-3.5 h-3.5" />
                          Reativar IA nesta conversa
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
                          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white flex items-center gap-1.5"
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                          Assumir Atendimento (Pausar IA)
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-bg/30">
                    {(activeConversation.messages || []).map((msg) => {
                      const isPatient = msg.role === 'patient';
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
                            className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-xs md:text-sm shadow-sm ${
                              isPatient
                                ? 'bg-surface text-text-primary border border-border-subtle rounded-bl-sm'
                                : 'bg-accent text-white rounded-br-sm'
                            }`}
                          >
                            <p className="whitespace-pre-wrap">{msg.text}</p>
                            <div className="flex items-center justify-between gap-2 mt-1 text-[10px] opacity-75">
                              <span>
                                {isPatient ? 'Paciente' : 'Atendente IA'}
                              </span>
                              <span>{formattedTime}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <MessageSquare className="w-10 h-10 text-text-secondary/40 mb-3" />
                  <p className="text-sm font-semibold text-text-primary">
                    Selecione uma conversa ou conecte seu Webhook
                  </p>
                  <p className="text-xs text-text-secondary mt-1 max-w-md">
                    As conversas recebidas pelo WhatsApp aparecerão aqui em tempo real para você acompanhar ou assumir o atendimento com 1 clique.
                  </p>
                  <div className="mt-4 flex items-center gap-2 text-xs text-accent font-semibold">
                    <UserCheck className="w-4 h-4" />
                    Enquanto isso, use a aba "Testar Simulador ao Vivo"!
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
