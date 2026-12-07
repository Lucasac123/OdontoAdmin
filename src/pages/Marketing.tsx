import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Bot,
  Calendar,
  CalendarX,
  Check,
  Clapperboard,
  Copy,
  DollarSign,
  Filter,
  Gift,
  HeartHandshake,
  LineChart,
  Loader2,
  MessageSquare,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings2,
  Wand2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  Appointment,
  CRMDeal,
  Dentist,
  MarketingContactLog,
  MarketingMessageTemplate,
  MarketingSegmentFilter,
  MarketingTemplateCategory,
  Patient,
  WhatsAppBotConfig,
  WhatsAppConversation,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { useClinicProfile } from '../hooks/useClinicProfile';
import {
  checkCfoCompliance,
  DEFAULT_MARKETING_TEMPLATES,
  MARKETING_TEMPLATE_CATEGORIES,
  MARKETING_VARIABLES,
  mergeWithDefaultTemplates,
  normalizeWhatsAppPhone,
  renderMarketingMessage,
} from '../data/marketingTemplates';
import {
  BirthdayScope,
  buildPatientMarketingInsights,
  computeMarketingFunnelByOrigin,
  computeMarketingMetrics,
  computeMarketingOpportunities,
  MarketingOpportunity,
  matchesSmartSegment,
  PreventiveMonths,
} from '../utils/marketingAnalytics';
import {
  generateMarketingVariationsWithAI,
  MARKETING_AI_TONES,
  MarketingAiTone,
} from '../services/marketingAiService';
import { MessageTemplatesModal } from '../components/marketing/MessageTemplatesModal';
import { DispatchQueueModal } from '../components/marketing/DispatchQueueModal';
import { MarketingHistoryTab } from '../components/marketing/MarketingHistoryTab';
import { WhatsAppBotTab } from '../components/marketing/WhatsAppBotTab';
import { MarketingStudioTab } from '../components/marketing/studio/MarketingStudioTab';
import {
  StudioBrandKit,
  StudioClinicMediaItem,
  StudioFormat,
  StudioProject,
} from '../types/marketingStudio';
import {
  DEFAULT_STUDIO_BRAND_KIT,
  hydrateStoredStudioProjects,
  sanitizeStudioBrandKit,
  serializeStudioProjectsForStorage,
} from '../utils/marketingStudioUtils';
import {
  MAX_STUDIO_CLINIC_MEDIA_ITEMS,
  sanitizeStudioClinicMediaItem,
} from '../utils/studioMediaUtils';
import {
  AutomationCandidate,
  mergeWhatsAppBotConfig,
} from '../utils/whatsappScheduling';

const MAX_STORED_LOGS = 400;

const getTemplatesStorageKey = (uid: string) =>
  `odontoadmin_marketing_templates_${uid}`;
const getLogsStorageKey = (uid: string) =>
  `odontoadmin_marketing_logs_${uid}`;
const getBotConfigStorageKey = (uid: string) =>
  `odontoadmin_whatsapp_bot_${uid}`;
const getStudioProjectsStorageKey = (uid: string) =>
  `odontoadmin_marketing_studio_${uid}`;
const getStudioBrandKitStorageKey = (uid: string) =>
  `odontoadmin_marketing_studio_brand_kit_${uid}`;

const SEGMENT_FILTER_TO_CATEGORY: Record<
  MarketingSegmentFilter,
  MarketingTemplateCategory
> = {
  birthdays: 'birthdays',
  preventive: 'preventive',
  inactive: 'inactive',
  budget: 'budget',
  cancelled: 'reschedule',
  postop: 'postop',
};

const SEGMENT_PILLS: {
  id: MarketingSegmentFilter;
  label: string;
  icon: React.FC<{ size?: number; className?: string; strokeWidth?: number }>;
}[] = [
  {
    id: 'birthdays',
    label: 'Aniversariantes',
    icon: Gift,
  },
  {
    id: 'preventive',
    label: 'Preventivo',
    icon: Calendar,
  },
  {
    id: 'inactive',
    label: 'Inativos',
    icon: Filter,
  },
  {
    id: 'budget',
    label: 'Orçamentos',
    icon: DollarSign,
  },
  {
    id: 'cancelled',
    label: 'Faltas / Cancel.',
    icon: CalendarX,
  },
  {
    id: 'postop',
    label: 'Pós-atendimento',
    icon: HeartHandshake,
  },
];

const pad2 = (n: number) => String(n).padStart(2, '0');

const Marketing = () => {
  const { user } = useAuth();
  const { addSyncTask } = useSync();
  const clinicProfile = useClinicProfile();

  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<
    'campaigns' | 'studio' | 'history' | 'whatsapp_bot'
  >(() => {
    const tab = searchParams.get('tab');
    if (tab === 'studio' || tab === 'history' || tab === 'whatsapp_bot') {
      return tab;
    }
    return 'campaigns';
  });

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab === 'studio' || tab === 'history' || tab === 'whatsapp_bot' || tab === 'campaigns') {
      setActiveTab(tab);
    }
  }, [searchParams]);

  // Core data
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [deals, setDeals] = useState<CRMDeal[]>([]);
  const [dentists, setDentists] = useState<Dentist[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & anti-spam / LGPD
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedFilters, setSelectedFilters] = useState<
    MarketingSegmentFilter[]
  >([]);
  const [birthdayScope, setBirthdayScope] = useState<BirthdayScope>('month');
  const [preventiveMonths, setPreventiveMonths] =
    useState<PreventiveMonths>(6);
  const [hideRecentContacts, setHideRecentContacts] = useState(false);
  const [cooldownDays, setCooldownDays] = useState<7 | 15 | 30>(15);
  const [showOptOutPatients, setShowOptOutPatients] = useState(false);

  const [selectedPatients, setSelectedPatients] = useState<string[]>([]);

  // Templates & Logs
  const [templates, setTemplates] = useState<MarketingMessageTemplate[]>(() =>
    DEFAULT_MARKETING_TEMPLATES.map((t) => ({ ...t }))
  );
  const [marketingLogs, setMarketingLogs] = useState<MarketingContactLog[]>([]);
  const [botConfig, setBotConfig] = useState<WhatsAppBotConfig>(() =>
    mergeWhatsAppBotConfig(null)
  );
  const [studioProjects, setStudioProjects] = useState<StudioProject[]>([]);
  const [studioBrandKit, setStudioBrandKit] = useState<StudioBrandKit>(() =>
    sanitizeStudioBrandKit(DEFAULT_STUDIO_BRAND_KIT)
  );
  const [studioClinicMedia, setStudioClinicMedia] = useState<
    StudioClinicMediaItem[]
  >([]);
  const [conversations, setConversations] = useState<WhatsAppConversation[]>([]);
  const [initialStudioSeed, setInitialStudioSeed] = useState<{
    prompt: string;
    format?: StudioFormat;
    nonce: number;
  } | null>(null);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [messageTemplate, setMessageTemplate] = useState('');

  // Modals & UI feedback
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [isDispatchQueueOpen, setIsDispatchQueueOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isUpdatingActiveTemplate, setIsUpdatingActiveTemplate] =
    useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  // AI Composer Assistant
  const [isAiPanelOpen, setIsAiPanelOpen] = useState(false);
  const [aiTone, setAiTone] = useState<MarketingAiTone>('acolhedor');
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiVariations, setAiVariations] = useState<string[]>([]);

  const composerRef = useRef<HTMLTextAreaElement>(null);

  // Fetch patients, appointments, CRM deals, and dentists in parallel
  useEffect(() => {
    if (!user?.uid) {
      setPatients([]);
      setAppointments([]);
      setDeals([]);
      setDentists([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const fetchClinicRecords = async () => {
      try {
        const [patientsSnap, apptsSnap, dealsSnap, dentistsSnap] =
          await Promise.all([
            getDocs(
              query(
                collection(db, 'patients'),
                where('dentistId', '==', user.uid)
              )
            ),
            getDocs(
              query(
                collection(db, 'appointments'),
                where('dentistId', '==', user.uid)
              )
            ),
            getDocs(
              query(
                collection(db, 'crm_deals'),
                where('dentistId', '==', user.uid)
              )
            ),
            getDocs(
              query(
                collection(db, 'dentists'),
                where('dentistId', '==', user.uid)
              )
            ),
          ]);

        if (cancelled) return;

        setPatients(
          patientsSnap.docs.map(
            (docSnap) => ({ id: docSnap.id, ...docSnap.data() } as Patient)
          )
        );
        setAppointments(
          apptsSnap.docs.map(
            (docSnap) => ({ id: docSnap.id, ...docSnap.data() } as Appointment)
          )
        );
        setDeals(
          dealsSnap.docs.map(
            (docSnap) => ({ id: docSnap.id, ...docSnap.data() } as CRMDeal)
          )
        );
        setDentists(
          dentistsSnap.docs.map(
            (docSnap) => ({ id: docSnap.id, ...docSnap.data() } as Dentist)
          )
        );
      } catch (error) {
        if (!cancelled) {
          handleFirestoreError(error, OperationType.LIST, 'patients');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void fetchClinicRecords();

    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  // Hydrate and subscribe to user's saved marketing templates and contact logs
  useEffect(() => {
    if (!user?.uid) return;

    const templatesKey = getTemplatesStorageKey(user.uid);
    const logsKey = getLogsStorageKey(user.uid);
    const botKey = getBotConfigStorageKey(user.uid);
    const studioKey = getStudioProjectsStorageKey(user.uid);
    const brandKitKey = getStudioBrandKitStorageKey(user.uid);

    try {
      const cachedTemplates = window.localStorage.getItem(templatesKey);
      if (cachedTemplates) {
        setTemplates(
          mergeWithDefaultTemplates(
            JSON.parse(cachedTemplates) as MarketingMessageTemplate[]
          )
        );
      }
      const cachedLogs = window.localStorage.getItem(logsKey);
      if (cachedLogs) {
        const parsedLogs = JSON.parse(cachedLogs);
        if (Array.isArray(parsedLogs)) {
          setMarketingLogs(parsedLogs);
        }
      }
      const cachedBot = window.localStorage.getItem(botKey);
      if (cachedBot) {
        setBotConfig(
          mergeWhatsAppBotConfig(JSON.parse(cachedBot) as WhatsAppBotConfig)
        );
      }
      const cachedStudio = window.localStorage.getItem(studioKey);
      if (cachedStudio) {
        setStudioProjects(hydrateStoredStudioProjects(JSON.parse(cachedStudio)));
      }
      const cachedBrandKit = window.localStorage.getItem(brandKitKey);
      if (cachedBrandKit) {
        setStudioBrandKit(sanitizeStudioBrandKit(JSON.parse(cachedBrandKit)));
      }
    } catch {
      // Ignore malformed localStorage entries
    }

    const userRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(
      userRef,
      (snapshot) => {
        if (!snapshot.exists()) return;
        const data = snapshot.data();

        const mergedTemplates = mergeWithDefaultTemplates(
          data?.marketingTemplates as MarketingMessageTemplate[] | undefined
        );
        setTemplates(mergedTemplates);

        const rawLogs = Array.isArray(data?.marketingLogs)
          ? (data.marketingLogs as MarketingContactLog[])
          : [];
        setMarketingLogs(rawLogs);

        const mergedBot = mergeWhatsAppBotConfig(
          data?.whatsappBotConfig as Partial<WhatsAppBotConfig> | undefined
        );
        setBotConfig(mergedBot);

        const hydratedStudio = hydrateStoredStudioProjects(
          data?.marketingStudioProjects
        );
        setStudioProjects(hydratedStudio);

        const hydratedBrandKit = sanitizeStudioBrandKit(
          data?.marketingStudioBrandKit
        );
        setStudioBrandKit(hydratedBrandKit);

        try {
          window.localStorage.setItem(
            templatesKey,
            JSON.stringify(mergedTemplates)
          );
          window.localStorage.setItem(logsKey, JSON.stringify(rawLogs));
          window.localStorage.setItem(botKey, JSON.stringify(mergedBot));
          window.localStorage.setItem(studioKey, JSON.stringify(hydratedStudio));
          window.localStorage.setItem(brandKitKey, JSON.stringify(hydratedBrandKit));
        } catch {
          // Ignore storage quota errors
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
      }
    );

    return () => unsubscribe();
  }, [user?.uid]);

  // Subscribe to WhatsApp conversations for closed-loop funnel attribution
  useEffect(() => {
    if (!user?.uid) {
      setConversations([]);
      return;
    }
    const q = query(
      collection(db, 'whatsapp_conversations'),
      where('dentistId', '==', user.uid),
      limit(250)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setConversations(
          snap.docs.map(
            (d) => ({ id: d.id, ...d.data() } as WhatsAppConversation)
          )
        );
      },
      () => {
        // Non-fatal in offline mode
      }
    );
    return () => unsub();
  }, [user?.uid]);

  // Subscribe to persistent clinic photo library in Firestore (studio_media)
  useEffect(() => {
    if (!user?.uid) {
      setStudioClinicMedia([]);
      return;
    }

    const mediaQuery = query(
      collection(db, 'studio_media'),
      where('dentistId', '==', user.uid),
      limit(MAX_STUDIO_CLINIC_MEDIA_ITEMS)
    );

    const unsubscribe = onSnapshot(
      mediaQuery,
      (snapshot) => {
        const items: StudioClinicMediaItem[] = [];
        snapshot.forEach((docSnap) => {
          const sanitized = sanitizeStudioClinicMediaItem({
            ...docSnap.data(),
            id: docSnap.id,
          });
          if (sanitized) items.push(sanitized);
        });
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setStudioClinicMedia(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'studio_media');
      }
    );

    return () => unsubscribe();
  }, [user?.uid]);

  const handleSaveTemplates = async (updated: MarketingMessageTemplate[]) => {
    const merged = mergeWithDefaultTemplates(updated);
    setTemplates(merged);

    if (user?.uid) {
      try {
        window.localStorage.setItem(
          getTemplatesStorageKey(user.uid),
          JSON.stringify(merged)
        );
      } catch {
        // Ignore storage quota errors
      }

      const savePromise = setDoc(
        doc(db, 'users', user.uid),
        { marketingTemplates: merged },
        { merge: true }
      );
      addSyncTask(savePromise);
      await savePromise;
    }

    if (activeTemplateId) {
      const refreshed = merged.find((t) => t.id === activeTemplateId);
      if (!refreshed) {
        setActiveTemplateId(null);
      }
    }
  };

  const handleSaveBotConfig = async (next: WhatsAppBotConfig) => {
    const merged = mergeWhatsAppBotConfig({
      ...next,
      updatedAt: new Date().toISOString(),
    });
    setBotConfig(merged);

    if (user?.uid) {
      try {
        window.localStorage.setItem(
          getBotConfigStorageKey(user.uid),
          JSON.stringify(merged)
        );
      } catch {
        // Ignore storage quota errors
      }

      const savePromise = setDoc(
        doc(db, 'users', user.uid),
        { whatsappBotConfig: merged },
        { merge: true }
      );
      addSyncTask(savePromise);
      await savePromise;
    }
  };

  const handleSaveStudioProjects = async (nextProjects: StudioProject[]) => {
    const serialized = serializeStudioProjectsForStorage(nextProjects);
    setStudioProjects(serialized);

    if (user?.uid) {
      try {
        window.localStorage.setItem(
          getStudioProjectsStorageKey(user.uid),
          JSON.stringify(serialized)
        );
      } catch {
        // Ignore storage quota errors
      }

      const savePromise = setDoc(
        doc(db, 'users', user.uid),
        { marketingStudioProjects: serialized },
        { merge: true }
      );
      addSyncTask(savePromise);
      await savePromise;
    }
  };

  const handleSaveStudioBrandKit = async (nextKit: StudioBrandKit) => {
    const sanitized = sanitizeStudioBrandKit({
      ...nextKit,
      updatedAt: new Date().toISOString(),
    });
    setStudioBrandKit(sanitized);

    if (user?.uid) {
      try {
        window.localStorage.setItem(
          getStudioBrandKitStorageKey(user.uid),
          JSON.stringify(sanitized)
        );
      } catch {
        // Ignore storage quota errors
      }

      const savePromise = setDoc(
        doc(db, 'users', user.uid),
        { marketingStudioBrandKit: sanitized },
        { merge: true }
      );
      addSyncTask(savePromise);
      await savePromise;
    }
  };

  const handleAddClinicMedia = async (item: StudioClinicMediaItem) => {
    const sanitized = sanitizeStudioClinicMediaItem({
      ...item,
      dentistId: user?.uid || 'local',
    });
    if (!sanitized) {
      throw new Error('Imagem inválida ou acima do limite permitido.');
    }

    setStudioClinicMedia((prev) => [
      sanitized,
      ...prev.filter((existing) => existing.id !== sanitized.id),
    ].slice(0, MAX_STUDIO_CLINIC_MEDIA_ITEMS));

    if (user?.uid) {
      try {
        const savePromise = setDoc(doc(db, 'studio_media', sanitized.id), {
          ...sanitized,
          dentistId: user.uid,
        });
        addSyncTask(savePromise);
        await savePromise;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `studio_media/${sanitized.id}`);
        throw error;
      }
    }
  };

  const handleUpdateClinicMedia = async (
    id: string,
    patch: Partial<Pick<StudioClinicMediaItem, 'title' | 'category' | 'description' | 'tags' | 'autoUseInAI'>>
  ) => {
    const existing = studioClinicMedia.find((item) => item.id === id);
    if (!existing) return;

    const updatedAt = new Date().toISOString();
    const merged = sanitizeStudioClinicMediaItem({
      ...existing,
      ...patch,
      updatedAt,
    });
    if (!merged) return;

    setStudioClinicMedia((prev) =>
      prev.map((item) => (item.id === id ? merged : item))
    );

    if (user?.uid) {
      try {
        const updatePromise = updateDoc(doc(db, 'studio_media', id), {
          title: merged.title,
          category: merged.category,
          description: merged.description,
          tags: merged.tags,
          autoUseInAI: merged.autoUseInAI,
          updatedAt: merged.updatedAt,
        });
        addSyncTask(updatePromise);
        await updatePromise;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `studio_media/${id}`);
        throw error;
      }
    }
  };

  const handleDeleteClinicMedia = async (id: string) => {
    setStudioClinicMedia((prev) => prev.filter((item) => item.id !== id));

    if (user?.uid) {
      try {
        const delPromise = deleteDoc(doc(db, 'studio_media', id));
        addSyncTask(delPromise);
        await delPromise;
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `studio_media/${id}`);
        throw error;
      }
    }
  };

  const persistLogs = async (nextLogs: MarketingContactLog[]) => {
    const capped = nextLogs.slice(0, MAX_STORED_LOGS);
    setMarketingLogs(capped);

    if (user?.uid) {
      try {
        window.localStorage.setItem(
          getLogsStorageKey(user.uid),
          JSON.stringify(capped)
        );
      } catch {
        // Ignore storage quota errors
      }

      const savePromise = setDoc(
        doc(db, 'users', user.uid),
        { marketingLogs: capped },
        { merge: true }
      );
      addSyncTask(savePromise);
      await savePromise;
    }
  };

  const handleRecordContact = async (
    entry: Omit<MarketingContactLog, 'id'>
  ) => {
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `log_${crypto.randomUUID()}`
        : `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const newLog: MarketingContactLog = { id, ...entry };
    await persistLogs([newLog, ...marketingLogs]);
  };

  const handleDeleteLog = async (id: string) => {
    await persistLogs(marketingLogs.filter((log) => log.id !== id));
  };

  // Insights & Metrics
  const insights = useMemo(
    () =>
      buildPatientMarketingInsights(
        patients,
        appointments,
        deals,
        marketingLogs
      ),
    [patients, appointments, deals, marketingLogs]
  );

  const metrics = useMemo(
    () => computeMarketingMetrics(marketingLogs, appointments, deals),
    [marketingLogs, appointments, deals]
  );

  const funnelRows = useMemo(
    () =>
      computeMarketingFunnelByOrigin({
        logs: marketingLogs,
        conversations,
        appointments,
        deals,
        logOutcomes: metrics.logOutcomes,
      }),
    [marketingLogs, conversations, appointments, deals, metrics.logOutcomes]
  );

  const opportunities = useMemo(
    () =>
      computeMarketingOpportunities({
        patients,
        appointments,
        deals,
        logs: marketingLogs,
        insights,
        botConfig,
      }),
    [patients, appointments, deals, marketingLogs, insights, botConfig]
  );

  const optOutCount = useMemo(
    () => patients.filter((p) => p.marketingOptOut).length,
    [patients]
  );

  const segmentCounts = useMemo(() => {
    const counts: Record<MarketingSegmentFilter, number> = {
      birthdays: 0,
      preventive: 0,
      inactive: 0,
      budget: 0,
      cancelled: 0,
      postop: 0,
    };

    for (const patient of patients) {
      if (patient.marketingOptOut) continue;
      const insight = insights.get(patient.id);
      if (!insight) continue;

      (Object.keys(counts) as MarketingSegmentFilter[]).forEach((key) => {
        if (
          matchesSmartSegment(insight, key, { birthdayScope, preventiveMonths })
        ) {
          counts[key] += 1;
        }
      });
    }

    return counts;
  }, [patients, insights, birthdayScope, preventiveMonths]);

  const filteredPatients = useMemo(() => {
    const lowerSearch = searchTerm.trim().toLowerCase();

    return patients.filter((patient) => {
      if (!showOptOutPatients && patient.marketingOptOut) return false;

      if (lowerSearch && !patient.name.toLowerCase().includes(lowerSearch)) {
        return false;
      }

      const insight = insights.get(patient.id);
      if (!insight) return false;

      if (
        hideRecentContacts &&
        insight.daysSinceLastContact !== null &&
        insight.daysSinceLastContact <= cooldownDays
      ) {
        return false;
      }

      if (selectedFilters.length === 0) return true;

      return selectedFilters.some((filter) =>
        matchesSmartSegment(insight, filter, {
          birthdayScope,
          preventiveMonths,
        })
      );
    });
  }, [
    patients,
    insights,
    showOptOutPatients,
    searchTerm,
    hideRecentContacts,
    cooldownDays,
    selectedFilters,
    birthdayScope,
    preventiveMonths,
  ]);

  const eligibleFilteredIds = useMemo(
    () =>
      filteredPatients
        .filter((p) => !p.marketingOptOut)
        .map((p) => p.id),
    [filteredPatients]
  );

  const selectTemplate = (template: MarketingMessageTemplate) => {
    setActiveTemplateId(template.id);
    setMessageTemplate(template.content);
    setFeedbackBanner(null);
  };

  const toggleFilter = (filter: MarketingSegmentFilter) => {
    setSelectedFilters((prev) => {
      const isSelected = prev.includes(filter);
      const newFilters = isSelected
        ? prev.filter((f) => f !== filter)
        : [...prev, filter];

      const targetFilter = !isSelected
        ? filter
        : newFilters.length > 0
          ? newFilters[newFilters.length - 1]
          : null;

      if (targetFilter) {
        const targetCategory = SEGMENT_FILTER_TO_CATEGORY[targetFilter];
        const matchedTemplate =
          templates.find((t) => t.category === targetCategory) ||
          templates.find((t) => t.id === targetCategory);
        if (matchedTemplate) {
          setActiveTemplateId(matchedTemplate.id);
          setMessageTemplate(matchedTemplate.content);
        }
      } else {
        setActiveTemplateId(null);
        setMessageTemplate('');
      }

      return newFilters;
    });
    setSelectedPatients([]);
    setFeedbackBanner(null);
  };

  const clearFilters = () => {
    setSelectedFilters([]);
    setActiveTemplateId(null);
    setMessageTemplate('');
    setSelectedPatients([]);
    setFeedbackBanner(null);
  };

  const togglePatientSelection = (patient: Patient) => {
    if (patient.marketingOptOut) return;
    setSelectedPatients((prev) =>
      prev.includes(patient.id)
        ? prev.filter((pId) => pId !== patient.id)
        : [...prev, patient.id]
    );
  };

  const selectAll = () => {
    if (
      eligibleFilteredIds.length > 0 &&
      selectedPatients.length === eligibleFilteredIds.length
    ) {
      setSelectedPatients([]);
    } else {
      setSelectedPatients(eligibleFilteredIds);
    }
  };

  const handleInsertVariable = (variableKey: string) => {
    const el = composerRef.current;
    if (!el) {
      setMessageTemplate((prev) => `${prev}${prev ? ' ' : ''}${variableKey}`);
      return;
    }

    const start = el.selectionStart ?? messageTemplate.length;
    const end = el.selectionEnd ?? messageTemplate.length;
    const nextValue =
      messageTemplate.slice(0, start) +
      variableKey +
      messageTemplate.slice(end);
    setMessageTemplate(nextValue);

    requestAnimationFrame(() => {
      el.focus();
      const cursorPos = start + variableKey.length;
      el.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const activeTemplateObj = useMemo(
    () => templates.find((t) => t.id === activeTemplateId) || null,
    [templates, activeTemplateId]
  );

  const effectiveCategory: MarketingTemplateCategory = useMemo(() => {
    if (activeTemplateObj) return activeTemplateObj.category;
    if (selectedFilters.length > 0) {
      return SEGMENT_FILTER_TO_CATEGORY[
        selectedFilters[selectedFilters.length - 1]
      ];
    }
    return 'custom';
  }, [activeTemplateObj, selectedFilters]);

  const hasUnsavedTemplateChanges = Boolean(
    activeTemplateObj && messageTemplate !== activeTemplateObj.content
  );

  const cfoWarnings = useMemo(
    () => checkCfoCompliance(messageTemplate),
    [messageTemplate]
  );

  const handleQuickSaveActiveTemplate = async () => {
    if (!activeTemplateObj || !messageTemplate.trim()) return;
    setIsUpdatingActiveTemplate(true);
    try {
      const updated = templates.map((item) =>
        item.id === activeTemplateObj.id
          ? {
              ...item,
              content: messageTemplate.trim(),
              updatedAt: new Date().toISOString(),
            }
          : item
      );
      await handleSaveTemplates(updated);
      setFeedbackBanner({
        type: 'success',
        text: `Modelo "${activeTemplateObj.name}" atualizado`,
      });
    } catch {
      setFeedbackBanner({
        type: 'error',
        text: 'Não foi possível salvar a alteração no modelo.',
      });
    } finally {
      setIsUpdatingActiveTemplate(false);
    }
  };

  const runAiVariations = async (
    overrideTone?: MarketingAiTone,
    overrideInstruction?: string
  ) => {
    setAiLoading(true);
    setAiError(null);
    try {
      const results = await generateMarketingVariationsWithAI({
        baseText: messageTemplate,
        category: effectiveCategory,
        tone: overrideTone || aiTone,
        customInstruction: overrideInstruction ?? aiInstruction,
        clinicProfile,
        verbalIdentity: studioBrandKit.verbalIdentity,
        brandVoiceNotes: studioBrandKit.brandVoiceNotes,
      });
      setAiVariations(results);
      setIsAiPanelOpen(true);
    } catch (error) {
      setAiError(
        error instanceof Error
          ? error.message
          : 'Erro ao gerar sugestões com IA.'
      );
      setIsAiPanelOpen(true);
    } finally {
      setAiLoading(false);
    }
  };

  const previewPatient = useMemo(() => {
    if (selectedPatients.length > 0) {
      return patients.find((p) => p.id === selectedPatients[0]) || null;
    }
    return null;
  }, [patients, selectedPatients]);

  const renderedPreview = useMemo(
    () =>
      renderMarketingMessage(
        messageTemplate ||
          'Selecione um modelo acima ou escreva sua mensagem para visualizar a prévia.',
        previewPatient,
        clinicProfile
      ),
    [messageTemplate, previewPatient, clinicProfile]
  );

  const selectedPatientObjects = useMemo(() => {
    const idSet = new Set(selectedPatients);
    return patients.filter((p) => idSet.has(p.id) && !p.marketingOptOut);
  }, [patients, selectedPatients]);

  const handleCopyMessage = async () => {
    if (!messageTemplate.trim()) return;
    try {
      await navigator.clipboard.writeText(renderedPreview);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);

      if (selectedPatientObjects.length === 1) {
        const target = selectedPatientObjects[0];
        await handleRecordContact({
          patientId: target.id,
          patientName: target.name,
          templateId: activeTemplateObj?.id,
          templateName: activeTemplateObj?.name,
          category: effectiveCategory,
          channel: 'copy',
          messagePreview: renderedPreview.slice(0, 180),
          sentAt: new Date().toISOString(),
        });
      }
    } catch {
      setFeedbackBanner({
        type: 'error',
        text: 'Não foi possível copiar o texto automaticamente.',
      });
    }
  };

  const handleSendMessages = async () => {
    setFeedbackBanner(null);

    if (selectedPatientObjects.length === 0) {
      setFeedbackBanner({
        type: 'error',
        text: 'Selecione pelo menos um paciente elegível na lista ao lado.',
      });
      return;
    }
    if (!messageTemplate.trim()) {
      setFeedbackBanner({
        type: 'error',
        text: 'A mensagem não pode estar vazia.',
      });
      return;
    }

    if (selectedPatientObjects.length === 1) {
      const patient = selectedPatientObjects[0];
      const normalizedPhone = normalizeWhatsAppPhone(patient.phone);
      if (!normalizedPhone) {
        setFeedbackBanner({
          type: 'error',
          text: 'O paciente selecionado não possui um número de telefone válido com DDD.',
        });
        return;
      }

      const message = renderMarketingMessage(
        messageTemplate,
        patient,
        clinicProfile
      );
      window.open(
        `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`,
        '_blank',
        'noopener,noreferrer'
      );

      await handleRecordContact({
        patientId: patient.id,
        patientName: patient.name,
        templateId: activeTemplateObj?.id,
        templateName: activeTemplateObj?.name,
        category: effectiveCategory,
        channel: 'whatsapp',
        messagePreview: message.slice(0, 180),
        sentAt: new Date().toISOString(),
      });

      setFeedbackBanner({
        type: 'success',
        text: `WhatsApp aberto para ${patient.name} e contato registrado no histórico.`,
      });
      return;
    }

    // Multiple patients -> Open guided 1-by-1 WhatsApp dispatch queue
    setIsDispatchQueueOpen(true);
  };

  const handleTriggerOpportunity = (opp: MarketingOpportunity) => {
    if (opp.studioPrompt) {
      setInitialStudioSeed({
        prompt: opp.studioPrompt,
        format: 'story',
        nonce: Date.now(),
      });
      setActiveTab('studio');
      return;
    }
    if (opp.segmentFilter) {
      setSelectedFilters([opp.segmentFilter]);
      if (opp.segmentFilter === 'birthdays') setBirthdayScope('week');
      if (opp.segmentFilter === 'preventive') setPreventiveMonths(6);
      const matchingTpl = templates.find(
        (t) => t.category === SEGMENT_FILTER_TO_CATEGORY[opp.segmentFilter!]
      );
      if (matchingTpl) {
        setActiveTemplateId(matchingTpl.id);
        setMessageTemplate(matchingTpl.content);
      }
      setActiveTab('campaigns');
    }
  };

  const handleReviewAutomationQueue = (candidates: AutomationCandidate[]) => {
    const ids = candidates.map((c) => c.patient.id);
    if (ids.length === 0) return;
    setSelectedPatients(ids);
    const firstRule = candidates[0]?.rule;
    if (firstRule && SEGMENT_FILTER_TO_CATEGORY[firstRule]) {
      const cat = SEGMENT_FILTER_TO_CATEGORY[firstRule];
      const tpl = templates.find((t) => t.category === cat);
      if (tpl) {
        setActiveTemplateId(tpl.id);
        setMessageTemplate(tpl.content);
      }
    }
    setActiveTab('campaigns');
    setIsDispatchQueueOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Header & Google-style Underline Tabs */}
      <header className="space-y-4 border-b border-border-subtle">
        <div>
          <h1 className="font-display text-2xl font-medium text-text-primary tracking-tight">
            Marketing
          </h1>
          <p className="text-sm text-text-secondary mt-1">
            Campanhas de WhatsApp, estúdio de conteúdo, métricas e atendimento com IA
          </p>
        </div>

        <nav
          role="tablist"
          aria-label="Seções de Marketing"
          className="flex items-center gap-6 overflow-x-auto hide-scrollbar -mb-px"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'campaigns'}
            onClick={() => setActiveTab('campaigns')}
            className={`relative pb-3 text-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'campaigns'
                ? 'text-text-primary font-medium'
                : 'text-text-secondary hover:text-text-primary font-normal'
            }`}
          >
            <MessageSquare className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
            <span>Campanhas</span>
            {activeTab === 'campaigns' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'studio'}
            onClick={() => setActiveTab('studio')}
            className={`relative pb-3 text-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'studio'
                ? 'text-text-primary font-medium'
                : 'text-text-secondary hover:text-text-primary font-normal'
            }`}
          >
            <Clapperboard className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
            <span>Estúdio</span>
            {activeTab === 'studio' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`relative pb-3 text-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'history'
                ? 'text-text-primary font-medium'
                : 'text-text-secondary hover:text-text-primary font-normal'
            }`}
          >
            <LineChart className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
            <span>Histórico e métricas</span>
            {metrics.contactsLast30Days > 0 && (
              <span className="font-mono text-xs tabular-nums text-text-muted">
                {metrics.contactsLast30Days}
              </span>
            )}
            {activeTab === 'history' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'whatsapp_bot'}
            onClick={() => setActiveTab('whatsapp_bot')}
            className={`relative pb-3 text-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'whatsapp_bot'
                ? 'text-text-primary font-medium'
                : 'text-text-secondary hover:text-text-primary font-normal'
            }`}
          >
            <Bot className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
            <span>Atendente IA</span>
            {botConfig.enabled && (
              <span
                className="w-2 h-2 rounded-full bg-emerald-500"
                title="Atendente ativo"
              />
            )}
            {activeTab === 'whatsapp_bot' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full" />
            )}
          </button>
        </nav>
      </header>

      {activeTab === 'studio' ? (
        <MarketingStudioTab
          clinicProfile={clinicProfile}
          savedProjects={studioProjects}
          brandKit={studioBrandKit}
          clinicMedia={studioClinicMedia}
          onSaveProjects={handleSaveStudioProjects}
          onSaveBrandKit={handleSaveStudioBrandKit}
          onAddClinicMedia={handleAddClinicMedia}
          onUpdateClinicMedia={handleUpdateClinicMedia}
          onDeleteClinicMedia={handleDeleteClinicMedia}
          initialStudioSeed={initialStudioSeed}
        />
      ) : activeTab === 'history' ? (
        <MarketingHistoryTab
          logs={marketingLogs}
          metrics={metrics}
          funnelRows={funnelRows}
          onDeleteLog={handleDeleteLog}
        />
      ) : activeTab === 'whatsapp_bot' ? (
        <WhatsAppBotTab
          userId={user?.uid || ''}
          clinicProfile={clinicProfile}
          config={botConfig}
          dentists={dentists}
          patients={patients}
          appointments={appointments}
          onSaveConfig={handleSaveBotConfig}
          verbalIdentity={studioBrandKit.verbalIdentity}
          recentLogs={marketingLogs}
          onReviewAutomationQueue={handleReviewAutomationQueue}
          onAppointmentCreated={(appt, newPatient) => {
            setAppointments((prev) => [...prev, appt]);
            if (newPatient) {
              setPatients((prev) => [...prev, newPatient]);
            }
          }}
          onAppointmentCancelled={(id) => {
            setAppointments((prev) =>
              prev.map((a) => (a.id === id ? { ...a, status: 'cancelled' } : a))
            );
          }}
          onAppointmentRescheduled={(id, date) => {
            setAppointments((prev) =>
              prev.map((a) => (a.id === id ? { ...a, date } : a))
            );
          }}
        />
      ) : (
        <div className="space-y-4">
          {/* Opportunity Radar Strip */}
          {opportunities.length > 0 && (
            <section
              aria-label="Radar de oportunidades da clínica"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
            >
              {opportunities.map((opp) => (
                <div
                  key={opp.id}
                  className="bg-surface border border-border-subtle rounded-xl p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-text-primary truncate">
                        {opp.title}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-accent shrink-0">
                        {opp.metricValue}
                      </span>
                    </div>
                    <p className="text-[11px] text-text-secondary truncate">
                      {opp.detail}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTriggerOpportunity(opp)}
                    className="h-7 px-2.5 rounded-lg bg-bg hover:bg-surface-raised border border-border-subtle text-[11px] font-medium text-text-primary hover:border-accent transition-colors text-left cursor-pointer w-fit"
                  >
                    {opp.ctaLabel} →
                  </button>
                </div>
              ))}
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Smart Filters and Patient List */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-surface p-4 rounded-xl border border-border-subtle space-y-4">
              <div className="relative">
                <Search
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  placeholder="Buscar paciente"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-9 pl-9 pr-3 bg-bg border border-border-subtle rounded-lg focus:border-accent transition-colors outline-none text-sm text-text-primary placeholder:text-text-muted"
                />
              </div>

              {/* Neutral Segment Filters */}
              <div className="flex flex-wrap gap-2">
                {SEGMENT_PILLS.map((pill) => {
                  const Icon = pill.icon;
                  const isActive = selectedFilters.includes(pill.id);
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => toggleFilter(pill.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs transition-colors flex items-center gap-2 border cursor-pointer ${
                        isActive
                          ? 'bg-accent/10 text-accent border-accent/35 font-medium'
                          : 'bg-bg text-text-secondary border-border-subtle hover:bg-surface-raised hover:text-text-primary font-normal'
                      }`}
                    >
                      <Icon size={14} strokeWidth={1.5} className="shrink-0" />
                      <span>{pill.label}</span>
                      <span className="font-mono text-[11px] tabular-nums text-text-muted">
                        {segmentCounts[pill.id]}
                      </span>
                    </button>
                  );
                })}

                {selectedFilters.length > 0 && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-surface-raised transition-colors cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
              </div>

              {/* Contextual Sub-filters (neutral surface) */}
              {selectedFilters.includes('birthdays') && (
                <div className="px-3 py-2 rounded-lg bg-bg border border-border-subtle flex items-center justify-between gap-2">
                  <span className="text-xs text-text-secondary">
                    Período aniversário
                  </span>
                  <div className="inline-flex gap-1">
                    {(
                      [
                        { id: 'today', label: 'Hoje' },
                        { id: 'week', label: 'Semana' },
                        { id: 'month', label: 'Mês' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setBirthdayScope(opt.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          birthdayScope === opt.id
                            ? 'bg-surface text-text-primary border border-border-subtle'
                            : 'text-text-muted hover:text-text-primary'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {selectedFilters.includes('preventive') && (
                <div className="px-3 py-2 rounded-lg bg-bg border border-border-subtle flex items-center justify-between gap-2">
                  <span className="text-xs text-text-secondary">
                    Sem retorno há
                  </span>
                  <div className="inline-flex gap-1">
                    {([4, 6, 12] as const).map((months) => (
                      <button
                        key={months}
                        type="button"
                        onClick={() => setPreventiveMonths(months)}
                        className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                          preventiveMonths === months
                            ? 'bg-surface text-text-primary border border-border-subtle'
                            : 'text-text-muted hover:text-text-primary'
                        }`}
                      >
                        {months}m+
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Anti-Spam & LGPD Opt-Out Bar */}
              <div className="pt-3 border-t border-border-subtle space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hideRecentContacts}
                      onChange={(e) => setHideRecentContacts(e.target.checked)}
                      className="w-4 h-4 rounded accent-accent border-border-subtle"
                    />
                    <span>Ocultar contatados há ≤</span>
                  </label>
                  <select
                    value={cooldownDays}
                    onChange={(e) =>
                      setCooldownDays(Number(e.target.value) as 7 | 15 | 30)
                    }
                    className="px-2 py-1 rounded-md bg-bg border border-border-subtle text-xs font-mono tabular-nums text-text-primary outline-none focus:border-accent"
                  >
                    <option value={7}>7 dias</option>
                    <option value={15}>15 dias</option>
                    <option value={30}>30 dias</option>
                  </select>
                </div>

                {optOutCount > 0 && (
                  <label className="flex items-center gap-2 text-text-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showOptOutPatients}
                      onChange={(e) => setShowOptOutPatients(e.target.checked)}
                      className="w-4 h-4 rounded accent-accent border-border-subtle"
                    />
                    <span>
                      Exibir opt-out LGPD ({optOutCount})
                    </span>
                  </label>
                )}
              </div>
            </div>

            {/* Patient List */}
            <div className="bg-surface rounded-xl border border-border-subtle overflow-hidden flex flex-col max-h-[580px]">
              <div className="px-4 py-3 border-b border-border-subtle flex justify-between items-center bg-bg/50">
                <span className="text-xs font-medium text-text-secondary tabular-nums">
                  {filteredPatients.length} pacientes
                </span>
                <button
                  type="button"
                  onClick={selectAll}
                  className="text-xs text-accent hover:text-accent-hover font-medium cursor-pointer"
                >
                  {selectedPatients.length === eligibleFilteredIds.length &&
                  eligibleFilteredIds.length > 0
                    ? 'Limpar seleção'
                    : 'Selecionar todos'}
                </button>
              </div>

              <div className="overflow-y-auto divide-y divide-border-subtle">
                {loading ? (
                  <div className="text-center py-12 text-text-secondary text-sm">
                    Carregando pacientes...
                  </div>
                ) : filteredPatients.length === 0 ? (
                  <div className="text-center py-12 text-text-secondary text-sm">
                    Nenhum paciente encontrado com estes filtros
                  </div>
                ) : (
                  <div>
                    {filteredPatients.map((patient) => {
                      const insight = insights.get(patient.id);
                      const isOptOut = Boolean(patient.marketingOptOut);
                      const isChecked = selectedPatients.includes(patient.id);

                      const metaParts: string[] = [];
                      if (insight?.birthdayInfo?.isThisMonth) {
                        metaParts.push(
                          insight.birthdayInfo.isToday
                            ? 'Aniversário hoje'
                            : `Aniv. ${pad2(insight.birthdayInfo.day)}/${pad2(
                                insight.birthdayInfo.month
                              )}`
                        );
                      }
                      if (insight?.openDealsTotalValue) {
                        metaParts.push(
                          `Orç. R$ ${insight.openDealsTotalValue.toLocaleString('pt-BR', {
                            maximumFractionDigits: 0,
                          })}`
                        );
                      }
                      if (
                        insight?.daysSinceLastContact !== null &&
                        insight?.daysSinceLastContact !== undefined
                      ) {
                        metaParts.push(
                          insight.daysSinceLastContact === 0
                            ? 'Contatado hoje'
                            : `Contatado há ${insight.daysSinceLastContact}d`
                        );
                      }

                      return (
                        <label
                          key={patient.id}
                          className={`flex items-start gap-3 px-4 py-3 transition-colors ${
                            isOptOut
                              ? 'opacity-55 bg-bg/40 cursor-not-allowed'
                              : isChecked
                                ? 'bg-accent/8 cursor-pointer'
                                : 'hover:bg-bg/60 cursor-pointer'
                          }`}
                        >
                          <div className="relative flex items-center justify-center pt-0.5">
                            <input
                              type="checkbox"
                              disabled={isOptOut}
                              checked={isChecked}
                              onChange={() => togglePatientSelection(patient)}
                              className="w-4 h-4 accent-accent rounded border-border-subtle cursor-pointer disabled:cursor-not-allowed"
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-medium text-text-primary truncate">
                                {patient.name}
                              </p>
                              {isOptOut && (
                                <span className="text-[11px] font-medium text-text-muted shrink-0">
                                  Opt-out LGPD
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-text-secondary truncate tabular-nums mt-0.5">
                              {patient.phone || 'Sem telefone'}
                            </p>
                            {metaParts.length > 0 && (
                              <p className="text-[11px] text-text-muted tabular-nums truncate mt-1">
                                {metaParts.join(' · ')}
                              </p>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Clean Message Composer */}
          <div className="lg:col-span-8">
            <div className="bg-surface rounded-xl border border-border-subtle p-5 md:p-6 space-y-5">
              {/* Composer Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-medium text-text-primary">
                    Compositor de mensagens
                  </h2>
                  <p className="text-xs text-text-secondary mt-0.5">
                    Selecione um modelo ou escreva uma mensagem personalizada
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsConfigModalOpen(true)}
                    className="h-9 inline-flex items-center gap-2 px-3 rounded-lg text-xs font-medium bg-bg hover:bg-surface-raised text-text-secondary hover:text-text-primary border border-border-subtle transition-colors cursor-pointer"
                  >
                    <Settings2 className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                    Gerenciar modelos
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAiPanelOpen((prev) => !prev)}
                    className={`h-9 inline-flex items-center gap-2 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      isAiPanelOpen
                        ? 'bg-accent/10 text-accent border-accent/35'
                        : 'bg-bg hover:bg-surface-raised text-text-primary border-border-subtle'
                    }`}
                  >
                    <Wand2 className="w-4 h-4 text-accent" strokeWidth={1.5} />
                    Refinar com IA
                  </button>
                </div>
              </div>

              {/* Compact Template Selector */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor="campaign-template-select"
                    className="block text-xs font-medium text-text-secondary mb-1.5"
                  >
                    Modelo de mensagem
                  </label>
                  <select
                    id="campaign-template-select"
                    value={activeTemplateId || ''}
                    onChange={(e) => {
                      const id = e.target.value;
                      if (!id) {
                        setActiveTemplateId(null);
                        setMessageTemplate('');
                        setFeedbackBanner(null);
                        return;
                      }
                      const found = templates.find((t) => t.id === id);
                      if (found) selectTemplate(found);
                    }}
                    className="w-full h-9 px-3 bg-bg border border-border-subtle rounded-lg text-sm text-text-primary outline-none focus:border-accent"
                  >
                    <option value="">Escrever do zero</option>
                    {templates.map((template) => {
                      const meta = MARKETING_TEMPLATE_CATEGORIES[template.category];
                      return (
                        <option key={template.id} value={template.id}>
                          {template.name} ({meta.shortLabel})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {hasUnsavedTemplateChanges && activeTemplateObj && (
                  <div className="flex items-center gap-2 sm:pt-5 shrink-0">
                    <button
                      type="button"
                      disabled={isUpdatingActiveTemplate}
                      onClick={handleQuickSaveActiveTemplate}
                      className="h-9 px-3 rounded-lg bg-accent/10 text-accent border border-accent/30 inline-flex items-center gap-1.5 text-xs font-medium hover:bg-accent/15 disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="w-4 h-4" strokeWidth={1.5} />
                      {isUpdatingActiveTemplate ? 'Salvando...' : 'Salvar no modelo'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMessageTemplate(activeTemplateObj.content)}
                      className="h-9 px-2.5 rounded-lg border border-border-subtle inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text-primary cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Reverter
                    </button>
                  </div>
                )}
              </div>

              {/* Inline AI Variation Generator */}
              {isAiPanelOpen && (
                <div className="p-4 rounded-lg bg-bg border border-border-subtle space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-text-primary flex items-center gap-2">
                      <Wand2 className="w-4 h-4 text-accent" strokeWidth={1.5} />
                      Sugestões com IA (padrão ético CFO)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {MARKETING_AI_TONES.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setAiTone(t.id)}
                          title={t.description}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                            aiTone === t.id
                              ? 'bg-accent text-white border-accent'
                              : 'bg-surface text-text-secondary border-border-subtle hover:text-text-primary'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={aiInstruction}
                      onChange={(e) => setAiInstruction(e.target.value)}
                      placeholder="Instrução opcional (ex: foco em limpeza semestral)"
                      className="flex-1 h-9 px-3 bg-surface border border-border-subtle rounded-lg text-xs text-text-primary outline-none focus:border-accent"
                    />
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => void runAiVariations()}
                      className="h-9 px-4 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white disabled:opacity-50 inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                    >
                      {aiLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <Wand2 className="w-4 h-4" strokeWidth={1.5} />
                      )}
                      {aiLoading ? 'Gerando...' : 'Gerar 3 opções'}
                    </button>
                  </div>

                  {aiError && (
                    <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-xs font-medium text-red-600 dark:text-red-400">
                      {aiError}
                    </div>
                  )}

                  {aiVariations.length > 0 && (
                    <div className="grid grid-cols-1 gap-2">
                      {aiVariations.map((variation, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setMessageTemplate(variation);
                            setAiVariations([]);
                          }}
                          className="text-left p-3 rounded-lg bg-surface hover:border-accent border border-border-subtle transition-colors cursor-pointer"
                        >
                          <span className="text-xs font-medium text-accent block mb-1">
                            Opção {idx + 1} · clique para aplicar
                          </span>
                          <p className="text-xs text-text-primary leading-relaxed">
                            {variation}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Message Textarea & Variables */}
              <div className="space-y-2.5">
                <label
                  htmlFor="campaign-message-editor"
                  className="block text-xs font-medium text-text-secondary"
                >
                  Conteúdo da mensagem
                </label>

                <textarea
                  id="campaign-message-editor"
                  ref={composerRef}
                  value={messageTemplate}
                  onChange={(e) => setMessageTemplate(e.target.value)}
                  className="w-full h-40 p-4 bg-bg border border-border-subtle rounded-lg focus:border-accent transition-colors outline-none text-text-primary leading-relaxed resize-none text-sm"
                  placeholder="Escreva sua mensagem ou escolha um modelo acima"
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-text-muted mr-1">
                    Variáveis
                  </span>
                  {MARKETING_VARIABLES.map((variable) => (
                    <button
                      key={variable.key}
                      type="button"
                      onClick={() => handleInsertVariable(variable.key)}
                      className="px-2 py-1 rounded-md text-xs bg-bg hover:bg-surface-raised text-text-secondary hover:text-text-primary border border-border-subtle transition-colors cursor-pointer"
                    >
                      <code className="font-mono text-[11px] text-accent">
                        {variable.key}
                      </code>{' '}
                      <span className="text-[11px]">{variable.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* CFO Ethical Compliance Advisory Banner */}
              {cfoWarnings.length > 0 && (
                <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/20 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-400 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      Atenção ética (CFO-118/2012)
                    </span>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() =>
                        void runAiVariations(
                          'acolhedor',
                          'Reescreva removendo descontos, preços ou promessas de resultado para cumprir integralmente o Código de Ética Odontológica (CFO).'
                        )
                      }
                      className="px-2.5 py-1 rounded-md text-xs font-medium bg-amber-600 text-white hover:bg-amber-700 transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <Wand2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Adequar com IA
                    </button>
                  </div>
                  {cfoWarnings.map((w, idx) => (
                    <p
                      key={idx}
                      className="text-xs text-amber-800/90 dark:text-amber-300/90"
                    >
                      <strong className="font-medium">{w.rule}</strong> ("{w.matched}"): {w.suggestion}
                    </p>
                  ))}
                </div>
              )}

              {/* Live Preview */}
              <div className="bg-bg border border-border-subtle rounded-lg p-4">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-medium text-text-secondary">
                    Prévia ·{' '}
                    {previewPatient ? previewPatient.name : 'Maria Silva (exemplo)'}
                  </span>
                </div>
                <p className="text-sm text-text-primary whitespace-pre-wrap leading-relaxed">
                  {renderedPreview}
                </p>
              </div>

              {feedbackBanner && (
                <div
                  className={`px-4 py-3 rounded-lg text-xs font-medium border ${
                    feedbackBanner.type === 'success'
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                      : feedbackBanner.type === 'error'
                        ? 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20'
                        : 'bg-surface-raised text-text-primary border-border-subtle'
                  }`}
                >
                  {feedbackBanner.text}
                </div>
              )}

              {/* Actions */}
              <div className="pt-4 border-t border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-text-secondary tabular-nums">
                  {selectedPatientObjects.length === 0
                    ? 'Selecione ao menos um paciente na lista para enviar'
                    : selectedPatientObjects.length === 1
                      ? `1 paciente selecionado (${selectedPatientObjects[0].name})`
                      : `${selectedPatientObjects.length} pacientes na fila assistida 1 a 1`}
                </p>
                <div className="w-full sm:w-auto flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleCopyMessage}
                    disabled={!messageTemplate.trim()}
                    className="flex-1 sm:flex-initial h-10 inline-flex items-center justify-center gap-2 px-4 rounded-lg text-sm font-medium bg-bg hover:bg-surface-raised text-text-primary border border-border-subtle transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600" strokeWidth={1.5} />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 text-text-muted" strokeWidth={1.5} />
                        Copiar texto
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleSendMessages}
                    disabled={
                      selectedPatientObjects.length === 0 ||
                      !messageTemplate.trim()
                    }
                    className="flex-1 sm:flex-initial h-10 inline-flex items-center justify-center gap-2 bg-accent text-white px-5 rounded-lg text-sm font-medium hover:bg-accent-hover transition-colors disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98] cursor-pointer"
                  >
                    <Send className="w-4 h-4" strokeWidth={1.5} />
                    {selectedPatientObjects.length > 1
                      ? `Iniciar fila 1 a 1 (${selectedPatientObjects.length})`
                      : 'Enviar WhatsApp'}
                  </button>
                </div>
              </div>
            </div>
          </div>
          </div>
        </div>
      )}

      <MessageTemplatesModal
        isOpen={isConfigModalOpen}
        onClose={() => setIsConfigModalOpen(false)}
        templates={templates}
        initialSelectedId={activeTemplateId}
        clinicProfile={clinicProfile}
        onSaveTemplates={handleSaveTemplates}
        onApplyTemplate={selectTemplate}
      />

      <DispatchQueueModal
        isOpen={isDispatchQueueOpen}
        onClose={() => {
          setIsDispatchQueueOpen(false);
          setSelectedPatients([]);
        }}
        patients={selectedPatientObjects}
        insights={insights}
        templateText={messageTemplate}
        templateMeta={{
          id: activeTemplateObj?.id,
          name: activeTemplateObj?.name,
          category: effectiveCategory,
        }}
        clinicProfile={clinicProfile}
        onRecordContact={handleRecordContact}
      />
    </div>
  );
};

export default Marketing;
