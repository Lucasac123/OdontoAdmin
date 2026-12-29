import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence, LayoutGroup, useReducedMotion } from 'motion/react';
import {
  Send,
  Search,
  BrainCircuit,
  Loader2,
  ChevronRight,
  ChevronDown,
  Settings,
  Plus,
  Mic,
  User,
  X,
  Stethoscope,
  FileText,
  Cuboid,
  Globe,
  AlertCircle,
  Square,
  Copy,
  Check,
  Scan,
  RotateCcw,
  WifiOff,
  PanelLeft,
  PanelRight,
  PanelRightClose,
  Paperclip,
  Upload,
  Telescope,
  ArrowUpRight,
  CheckCircle2,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { collection, addDoc, updateDoc, getDocs, query, where, onSnapshot, doc, getDoc } from 'firebase/firestore';
import { findAppointmentConflict, findNextFutureAppointment } from '../utils/appointmentEngine';

import { useAuth } from '../context/AuthContext';
import { useStorage } from '../context/StorageContext';
import { getDataService } from '../services/storageService';
import { db, auth } from '../firebase';
import { checkServerAIHealth, getApiUrl } from '../services/gemini';
import { generateContentRouterStream } from '../services/aiRouter';
import {
  analyzeVisualExamWithAI,
  type ExamAnalysisProgress,
} from '../services/visualDiagnosticService';
import { startAIQuotaFirestoreSync } from '../services/aiQuotaSyncService';
import { Appointment, Patient } from '../types';
import { RadiographicExam } from '../data/radiologyMockData';
import {
  MODELS,
  UNIFIED_ASSISTANT_SYSTEM_PROMPT,
  DEEP_RESEARCH_SYSTEM_PROMPT,
  GEMINI_QUICK_CHIPS,
  ChatMessage,
  ChatSession,
  ResearchStepItem,
} from '../data/aiPresets';
import {
  compressImageForAI,
  createThumbnailDataUrl,
  parseDicomToJpeg,
  analyzeStlBuffer,
  formatFileSize,
} from '../utils/aiFileUtils';
import { getGreetingByHour } from '../utils/dashboardMetrics';
import { formatDentistGreetingName } from '../utils/userGender';
import { useClinicProfile } from '../hooks/useClinicProfile';
import {
  getRememberedAISessionId,
  setRememberedAISession,
  clearRememberedAISession,
  pickSessionToRestore,
} from '../utils/aiSessionMemory';
import {
  AUTO_MODEL_ID,
  normalizeLegacyGeminiModel,
  selectOptimalGeminiModel,
} from '../utils/aiModelOrchestrator';
import {
  type UniversalProviderId,
  detectProviderFromApiKey,
  normalizeCustomApiBaseUrl,
} from '../utils/universalModelCatalog';

import {
  AIAssistantSettings,
  AIKeyMode,
  ResponseLength,
} from '../components/AIAssistantSettings';
import { AIAssistantSidebar } from '../components/AIAssistantSidebar';
import { AIQuotaIndicator } from '../components/AIQuotaIndicator';
import { ClinicalReportModal } from '../components/ClinicalReportModal';
import { TreatmentToRecordModal, ProposedProcedureItem } from '../components/TreatmentToRecordModal';
import {
  RadiologyAIViewer,
  mergeBackgroundRefinedExam,
} from '../components/radiology/RadiologyAIViewer';
import { computeFileSha256 } from '../utils/examAnalysisCache';
import { STLStageViewer } from '../components/radiology/STLStageViewer';
import { useBreakpoint } from '../hooks/useBreakpoint';

const MAX_BINARY_FILE_BYTES = 4 * 1024 * 1024;
const MAX_PERSISTED_SESSIONS = 25;

export const AIAssistant: React.FC = () => {
  const { user } = useAuth();
  const clinicProfile = useClinicProfile();
  const { storageLocation } = useStorage();
  const [searchParams, setSearchParams] = useSearchParams();

  const prefersReducedMotion = useReducedMotion();
  const modePillTransition = prefersReducedMotion
    ? { duration: 0.01 }
    : { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.8 };
  const modePanelTransition = prefersReducedMotion
    ? { duration: 0.14, ease: 'easeOut' as const }
    : { duration: 0.3, ease: [0.22, 1, 0.36, 1] as const };
  const headerActionTransition = prefersReducedMotion
    ? { duration: 0.1 }
    : { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };
  const panelSlideOffset = prefersReducedMotion ? 0 : 24;
  const panelScale = prefersReducedMotion ? 1 : 0.992;

  const [assistantViewMode, setAssistantViewMode] = useState<'chat' | 'visual'>(() => {
    const modeParam = searchParams.get('mode');
    if (
      modeParam === 'visual' ||
      modeParam === 'image_analysis' ||
      modeParam === 'image' ||
      modeParam === 'radiology'
    ) {
      return 'visual';
    }
    return 'chat';
  });

  useEffect(() => {
    const modeParam = searchParams.get('mode');
    if (
      modeParam === 'visual' ||
      modeParam === 'image_analysis' ||
      modeParam === 'image' ||
      modeParam === 'radiology'
    ) {
      setAssistantViewMode('visual');
    } else if (modeParam === 'chat') {
      setAssistantViewMode('chat');
    }
  }, [searchParams]);

  // Shared Visual Exams State (lifted for Diagnóstico Visual + Chat Canvas Cards)
  const [visualExams, setVisualExams] = useState<RadiographicExam[]>([]);
  const [activeVisualExamId, setActiveVisualExamId] = useState<string | null>(null);
  const visualExamsRef = useRef<RadiographicExam[]>([]);
  useEffect(() => {
    visualExamsRef.current = visualExams;
  }, [visualExams]);
  const [visualMobileTab, setVisualMobileTab] = useState<'canvas' | 'inspector'>('canvas');
  const [isVisualInspectorOpen, setIsVisualInspectorOpen] = useState(true);
  const { isDesktop } = useBreakpoint();
  const activeVisualExam =
    visualExams.find((e) => e.id === activeVisualExamId) || visualExams[0] || null;
  const visualFindingsCount = activeVisualExam?.findingsCount ?? 0;

  // UI Toggles
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const [showPatientPickerInPlus, setShowPatientPickerInPlus] = useState(false);
  const [patientSearchQuery, setPatientSearchQuery] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [copiedMsgIdx, setCopiedMsgIdx] = useState<number | null>(null);
  const [expandedResearchIdx, setExpandedResearchIdx] = useState<Record<number, boolean>>({});
  const [toast, setToast] = useState<{ text: string; type: 'info' | 'success' | 'error' } | null>(
    null
  );

  // Deep Research Mode Toggle
  const [isDeepResearchMode, setIsDeepResearchMode] = useState(false);

  // Network & Server Health
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    checkServerAIHealth().then((health) => {
      if (active) {
        setServerGeminiConfigured(health.ok ? health.nativeConfigured || health.geminiConfigured : null);
      }
    });
    return () => {
      active = false;
    };
  }, [isOnline]);

  useEffect(() => {
    return startAIQuotaFirestoreSync(user?.uid);
  }, [user?.uid]);

  // Sessions & Thread State
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const sessionsRef = useRef<ChatSession[]>([]);
  const activeSessionIdRef = useRef<string | null>(null);
  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);
  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  // Input & Streaming State
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [isStreamingActive, setIsStreamingActive] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [visualProgress, setVisualProgress] = useState<ExamAnalysisProgress | null>(null);
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Patient Context
  const [patientsList, setPatientsList] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(
    searchParams.get('patientId') || null
  );
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  useEffect(() => {
    if (!user) {
      setPatientsList([]);
      return;
    }
    const q = query(collection(db, 'patients'), where('dentistId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as Patient);
        list.sort((a, b) => a.name.localeCompare(b.name));
        setPatientsList(list);
      },
      (err) => console.warn('Failed to load patients for AI assistant:', err)
    );
    return () => unsub();
  }, [user]);

  useEffect(() => {
    const pId = searchParams.get('patientId');
    if (pId && pId !== selectedPatientId) {
      setSelectedPatientId(pId);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!selectedPatientId) {
      setSelectedPatient(null);
      return;
    }
    const found = patientsList.find((p) => p.id === selectedPatientId);
    if (found) {
      setSelectedPatient(found);
    } else {
      getDoc(doc(db, 'patients', selectedPatientId))
        .then((snap) => {
          if (snap.exists()) {
            setSelectedPatient({ id: snap.id, ...snap.data() } as Patient);
          }
        })
        .catch((err) => console.warn('Could not fetch selected patient:', err));
    }
  }, [selectedPatientId, patientsList]);

  const filteredPatients = useMemo(() => {
    const q = patientSearchQuery.trim().toLowerCase();
    if (!q) return patientsList;
    return patientsList.filter(
      (p) => p.name.toLowerCase().includes(q) || (p.phone && p.phone.includes(q))
    );
  }, [patientsList, patientSearchQuery]);

  // Settings State (Future-proof token-tier mode + Native/Custom key switch)
  const [selectedModel, setSelectedModel] = useState<string>(() => {
    const saved = localStorage.getItem('odontoadmin_gemini_model');
    const migratedToAuto = localStorage.getItem('odontoadmin_auto_model_v1');
    if (!migratedToAuto) {
      localStorage.setItem('odontoadmin_auto_model_v1', '1');
      if (!saved || saved === 'gemini-2.5-flash') {
        return AUTO_MODEL_ID;
      }
    }
    return normalizeLegacyGeminiModel(saved || AUTO_MODEL_ID);
  });

  const [universalApiKey, setUniversalApiKey] = useState(() => {
    const existingUniversal = localStorage.getItem('odontoadmin_universal_api_key');
    if (existingUniversal !== null) return existingUniversal;
    // Migrate seamlessly from any legacy stored personal key
    const legacyPref = localStorage.getItem('odontoadmin_preferred_provider') || 'gemini';
    const legacyMap: Record<string, string> = {
      gemini: localStorage.getItem('odontoadmin_custom_gemini_api_key') || '',
      openai: localStorage.getItem('odontoadmin_openai_api_key') || '',
      anthropic: localStorage.getItem('odontoadmin_anthropic_api_key') || '',
      groq: localStorage.getItem('odontoadmin_groq_api_key') || '',
      deepseek: localStorage.getItem('odontoadmin_deepseek_api_key') || '',
    };
    return (
      legacyMap[legacyPref] ||
      Object.values(legacyMap).find((k) => Boolean(k.trim())) ||
      ''
    );
  });

  const [customBaseUrl, setCustomBaseUrl] = useState(
    () => localStorage.getItem('odontoadmin_universal_base_url') || ''
  );

  const [keyMode, setKeyMode] = useState<AIKeyMode>(() => {
    const saved = localStorage.getItem('odontoadmin_ai_key_mode');
    if (saved === 'native' || saved === 'custom') return saved;
    const hasLegacyKey = Boolean(
      (localStorage.getItem('odontoadmin_universal_api_key') || '').trim() ||
        (localStorage.getItem('odontoadmin_custom_gemini_api_key') || '').trim() ||
        (localStorage.getItem('odontoadmin_openai_api_key') || '').trim() ||
        (localStorage.getItem('odontoadmin_anthropic_api_key') || '').trim() ||
        (localStorage.getItem('odontoadmin_groq_api_key') || '').trim() ||
        (localStorage.getItem('odontoadmin_deepseek_api_key') || '').trim()
    );
    return hasLegacyKey ? 'custom' : 'native';
  });

  const [detectedProvider, setDetectedProvider] = useState<UniversalProviderId>(() => {
    const savedKey =
      localStorage.getItem('odontoadmin_universal_api_key') ||
      localStorage.getItem('odontoadmin_custom_gemini_api_key') ||
      '';
    const savedUrl = localStorage.getItem('odontoadmin_universal_base_url') || '';
    const instant = detectProviderFromApiKey(savedKey, savedUrl);
    if (instant.confidence === 'high') return instant.providerId;
    const savedProvider = localStorage.getItem('odontoadmin_universal_provider') as
      | UniversalProviderId
      | null;
    return savedProvider || instant.providerId || 'custom';
  });

  const [actionPermission, setActionPermission] = useState<'ask' | 'direct'>('ask');
  const [responseLength, setResponseLength] = useState<ResponseLength>(() => {
    const saved = localStorage.getItem('odontoadmin_response_length');
    return saved === 'curta' || saved === 'media' || saved === 'longa' ? saved : 'media';
  });

  useEffect(() => {
    localStorage.setItem('odontoadmin_gemini_model', selectedModel);
  }, [selectedModel]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_ai_key_mode', keyMode);
  }, [keyMode]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_universal_api_key', universalApiKey);
  }, [universalApiKey]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_universal_provider', detectedProvider);
  }, [detectedProvider]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_universal_base_url', customBaseUrl);
  }, [customBaseUrl]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_response_length', responseLength);
  }, [responseLength]);

  // Keep legacy Gemini custom key synchronized so gemini.ts proxy obeys Native vs Custom cleanly
  useEffect(() => {
    if (keyMode === 'custom' && detectedProvider === 'gemini' && universalApiKey.trim()) {
      localStorage.setItem('odontoadmin_custom_gemini_api_key', universalApiKey.trim());
    } else {
      localStorage.removeItem('odontoadmin_custom_gemini_api_key');
    }
  }, [keyMode, detectedProvider, universalApiKey]);

  const hasCustomKeyReady =
    keyMode === 'custom' &&
    (Boolean(universalApiKey.trim()) ||
      (Boolean(customBaseUrl.trim()) && normalizeCustomApiBaseUrl(customBaseUrl).valid));

  const hasAnyProviderConfigured = serverGeminiConfigured === true || hasCustomKeyReady;

  // Attached File State
  const [chatFilePreview, setChatFilePreview] = useState<string | null>(null);
  const [chatFileBase64, setChatFileBase64] = useState<string | null>(null);
  const [chatFileMimeType, setChatFileMimeType] = useState<string | null>(null);
  const [fileType, setFileType] = useState<'image' | 'dcm' | 'stl' | 'pdf' | 'audio' | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [stlSummary, setStlSummary] = useState<string | null>(null);
  const [isProcessingFile, setIsProcessingFile] = useState(false);

  // Modals
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [selectedReportContent, setSelectedReportContent] = useState('');
  const [reportModeLabel, setReportModeLabel] = useState('Odonto IA');
  const [isTreatmentModalOpen, setIsTreatmentModalOpen] = useState(false);
  const [selectedTreatmentItems, setSelectedTreatmentItems] = useState<ProposedProcedureItem[]>([]);

  // Refs
  const abortControllerRef = useRef<AbortController | null>(null);
  const feedContainerRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isUserNearBottomRef = useRef(true);

  const showToast = useCallback((text: string, type: 'info' | 'success' | 'error' = 'info') => {
    setToast({ text, type });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  useEffect(() => {
    if (!isChatLoading) {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [isChatLoading]);

  const handleFeedScroll = useCallback(() => {
    const el = feedContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isUserNearBottomRef.current = distanceFromBottom < 140;
  }, []);

  useEffect(() => {
    if (isUserNearBottomRef.current) {
      chatEndRef.current?.scrollIntoView({ behavior: isStreamingActive ? 'auto' : 'smooth' });
    }
  }, [chatMessages, isStreamingActive]);

  const extractProceduresFromText = useCallback((text: string): ProposedProcedureItem[] => {
    if (!text) return [];
    const match = text.match(/\[PROPOSE_TREATMENT:\s*(\[[\s\S]*?\])\]/);
    if (match) {
      try {
        const parsed = JSON.parse(match[1]);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }

    const items: ProposedProcedureItem[] = [];
    const lines = text.split('\n');
    const procedureRegex =
      /(restauração|resina|endodontia|canal|exodontia|extração|implante|profilaxia|raspagem|clareamento|coroa|faceta|prótese|gengivoplastia|enxerto|toxina botulínica|preenchimento)/i;
    const toothRegex = /(?:dente|elemento|regi[aã]o|n[oº]?)\s*([1-4][1-8])/i;

    for (const line of lines) {
      const trimmed = line.replace(/^[*\s\-\d.]+/, '').trim();
      if (trimmed.length > 5 && trimmed.length < 120 && procedureRegex.test(trimmed)) {
        const toothMatch = trimmed.match(toothRegex);
        items.push({
          procedure: trimmed.replace(/[*_#]/g, '').trim(),
          tooth: toothMatch ? toothMatch[1] : undefined,
          estimatedCost: 200,
        });
        if (items.length >= 4) break;
      }
    }
    return items;
  }, []);

  // Load Session History
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const loadSessionHistory = async () => {
      const localKey = `odontoadmin_ai_sessions_${user.uid}`;
      let localSessions: ChatSession[] = [];
      try {
        const raw = localStorage.getItem(localKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) localSessions = parsed;
        }
      } catch {}

      let hydratedLocalSessionId: string | null = null;
      let hydratedLocalMsgCount = 0;
      if (localSessions.length > 0) {
        setSessions(localSessions);
        const localMatch = pickSessionToRestore(
          localSessions,
          user.uid,
          activeSessionIdRef.current
        );
        if (localMatch) {
          hydratedLocalSessionId = localMatch.id;
          hydratedLocalMsgCount = localMatch.messages?.length || 0;
          setActiveSessionId(localMatch.id);
          activeSessionIdRef.current = localMatch.id;
          setChatMessages(localMatch.messages || []);
        }
      }

      let remoteSessions: ChatSession[] = [];
      try {
        const service = getDataService(storageLocation);
        const chatData = await service.getData('ai_chat_sessions', user.uid);
        if (Array.isArray(chatData?.sessions)) {
          remoteSessions = chatData.sessions;
        }
      } catch (err) {
        console.warn('Could not load remote AI sessions, using local cache:', err);
      }

      if (cancelled) return;

      const byId = new Map<string, ChatSession>();
      for (const s of [...remoteSessions, ...localSessions]) {
        if (!s?.id) continue;
        const existing = byId.get(s.id);
        if (!existing || (s.messages?.length || 0) >= (existing.messages?.length || 0)) {
          byId.set(s.id, s);
        }
      }

      const merged = Array.from(byId.values())
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, MAX_PERSISTED_SESSIONS);

      setSessions(merged);

      const rememberedId = getRememberedAISessionId(user.uid);
      if (rememberedId) {
        const matched = merged.find((s) => s.id === rememberedId);
        if (matched) {
          if (!activeSessionIdRef.current) {
            setActiveSessionId(matched.id);
            activeSessionIdRef.current = matched.id;
            setChatMessages(matched.messages || []);
          } else if (
            activeSessionIdRef.current === matched.id &&
            hydratedLocalSessionId === matched.id &&
            (matched.messages?.length || 0) > hydratedLocalMsgCount
          ) {
            setChatMessages(matched.messages || []);
          }
        } else if (!activeSessionIdRef.current) {
          clearRememberedAISession();
        }
      }
    };

    loadSessionHistory();
    return () => {
      cancelled = true;
    };
  }, [user, storageLocation]);

  // Persist Sessions Safely
  const persistSessions = useCallback(
    async (updatedMessages: ChatMessage[], modeUsed = 'unified') => {
      if (!user) return;

      const firstUserMsg = updatedMessages.find((m) => m.role === 'user');
      const threadTitle = firstUserMsg
        ? firstUserMsg.text.length > 44
          ? `${firstUserMsg.text.substring(0, 44)}...`
          : firstUserMsg.text
        : 'Nova conversa';

      const currentId = activeSessionIdRef.current;
      let nextSessions = [...sessionsRef.current];

      const sanitizedMessages: ChatMessage[] = await Promise.all(
        updatedMessages.map(async (m) => {
          let smallPreview = m.filePreview || null;
          if (smallPreview && smallPreview.startsWith('data:image/') && smallPreview.length > 40_000) {
            smallPreview = (await createThumbnailDataUrl(smallPreview, 220, 0.65)) || null;
          } else if (smallPreview && smallPreview.startsWith('data:audio/')) {
            smallPreview = null;
          }

          let smallCard = m.visualExamCard;
          if (
            smallCard?.thumbnailUrl &&
            smallCard.thumbnailUrl.startsWith('data:image/') &&
            smallCard.thumbnailUrl.length > 40_000
          ) {
            const thumb = await createThumbnailDataUrl(smallCard.thumbnailUrl, 240, 0.65);
            smallCard = { ...smallCard, thumbnailUrl: thumb };
          }

          const cleanMsg: ChatMessage = {
            role: m.role,
            text: m.text || '',
            ...(m.mode ? { mode: m.mode } : {}),
            ...(m.isError ? { isError: true } : {}),
            ...(m.errorCode ? { errorCode: m.errorCode } : {}),
            ...(m.isDeepResearch ? { isDeepResearch: true } : {}),
            ...(m.researchSteps ? { researchSteps: m.researchSteps } : {}),
            ...(smallCard ? { visualExamCard: smallCard } : {}),
            ...(smallPreview ? { filePreview: smallPreview } : {}),
            ...(m.fileType ? { fileType: m.fileType } : {}),
            ...(m.fileName ? { fileName: m.fileName } : {}),
            ...(m.links && m.links.length > 0 ? { links: m.links } : {}),
            ...(m.proposedTreatments && m.proposedTreatments.length > 0
              ? { proposedTreatments: m.proposedTreatments }
              : {}),
            ...(m.proposedAppointmentActions && m.proposedAppointmentActions.length > 0
              ? { proposedAppointmentActions: m.proposedAppointmentActions }
              : {}),
          };
          return cleanMsg;
        })
      );

      if (!currentId) {
        const generatedId = `session-${Date.now()}`;
        activeSessionIdRef.current = generatedId;
        setActiveSessionId(generatedId);
        setRememberedAISession(user.uid, generatedId);
        nextSessions = [
          {
            id: generatedId,
            title: threadTitle,
            date: new Date().toISOString(),
            messages: sanitizedMessages,
            lastMode: modeUsed,
          },
          ...nextSessions,
        ];
      } else {
        setRememberedAISession(user.uid, currentId);
        const exists = nextSessions.some((s) => s.id === currentId);
        if (exists) {
          nextSessions = nextSessions.map((s) =>
            s.id === currentId
              ? {
                  ...s,
                  title: s.title === 'Nova conversa' ? threadTitle : s.title,
                  date: new Date().toISOString(),
                  messages: sanitizedMessages,
                  lastMode: modeUsed,
                }
              : s
          );
        } else {
          nextSessions = [
            {
              id: currentId,
              title: threadTitle,
              date: new Date().toISOString(),
              messages: sanitizedMessages,
              lastMode: modeUsed,
            },
            ...nextSessions,
          ];
        }
      }

      nextSessions = nextSessions
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, MAX_PERSISTED_SESSIONS);

      sessionsRef.current = nextSessions;
      setSessions(nextSessions);

      try {
        localStorage.setItem(`odontoadmin_ai_sessions_${user.uid}`, JSON.stringify(nextSessions));
      } catch (storageErr) {
        console.warn('localStorage quota exceeded for AI sessions:', storageErr);
      }

      try {
        const service = getDataService(storageLocation);
        await service.saveData('ai_chat_sessions', user.uid, { sessions: nextSessions });
      } catch (err) {
        console.warn('Remote AI session sync skipped/failed:', err);
      }
    },
    [user, storageLocation]
  );

  const handleNewChat = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsChatLoading(false);
    setIsStreamingActive(false);
    setVisualProgress(null);
    clearRememberedAISession();
    setActiveSessionId(null);
    activeSessionIdRef.current = null;
    setChatMessages([]);
    setChatInput('');
    setChatFilePreview(null);
    setChatFileBase64(null);
    setChatFileMimeType(null);
    setFileType(null);
    setFileName(null);
    setStlSummary(null);
  }, []);

  const handleSelectSession = useCallback(
    (id: string) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      setIsChatLoading(false);
      setIsStreamingActive(false);
      setVisualProgress(null);
      const matched = sessionsRef.current.find((s) => s.id === id);
      if (matched) {
        setRememberedAISession(user?.uid, id);
        setActiveSessionId(id);
        activeSessionIdRef.current = id;
        setChatMessages(matched.messages || []);
      }
    },
    [user]
  );

  const handleDeleteSession = useCallback(
    async (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (!user) return;
      const remaining = sessionsRef.current.filter((s) => s.id !== id);
      sessionsRef.current = remaining;
      setSessions(remaining);

      if (activeSessionIdRef.current === id) {
        handleNewChat();
        if (remaining.length > 0) {
          setRememberedAISession(user.uid, remaining[0].id);
          setActiveSessionId(remaining[0].id);
          activeSessionIdRef.current = remaining[0].id;
          setChatMessages(remaining[0].messages || []);
        }
      }

      try {
        localStorage.setItem(`odontoadmin_ai_sessions_${user.uid}`, JSON.stringify(remaining));
      } catch {}

      try {
        const service = getDataService(storageLocation);
        await service.saveData('ai_chat_sessions', user.uid, { sessions: remaining });
      } catch (err) {
        console.warn('Error syncing deleted session:', err);
      }
    },
    [user, storageLocation, handleNewChat]
  );

  // Universal file handler (auto-detects images, DICOM, STL, PDF, Audio)
  const processAttachedFile = useCallback(
    async (file: File) => {
      setIsProcessingFile(true);
      setChatFilePreview(null);
      setChatFileBase64(null);
      setChatFileMimeType(null);
      setFileType(null);
      setFileName(file.name);
      setStlSummary(null);

      const lowerName = file.name.toLowerCase();

      try {
        if (lowerName.endsWith('.stl')) {
          const buf = await file.arrayBuffer();
          const result = analyzeStlBuffer(buf, file.name);
          setFileType('stl');
          setChatFileMimeType('model/stl');
          setChatFileBase64(result.base64);
          setChatFilePreview('modelo_3d.stl');
          setStlSummary(result.metadataSummary);
          showToast(
            `Malha 3D carregada (${result.triangleCount.toLocaleString('pt-BR')} triângulos).`,
            'success'
          );
        } else if (lowerName.endsWith('.dcm')) {
          const buf = await file.arrayBuffer();
          const jpeg = await parseDicomToJpeg(buf);
          setFileType('dcm');
          setChatFileMimeType('image/jpeg');
          setChatFilePreview(jpeg.dataUrl);
          setChatFileBase64(jpeg.base64);
          showToast(`DICOM pronto (${formatFileSize(jpeg.sizeBytes)}).`, 'success');
        } else if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
          if (file.size > MAX_BINARY_FILE_BYTES) {
            showToast(`O PDF (${formatFileSize(file.size)}) excede o limite de 4 MB.`, 'error');
            setFileName(null);
            return;
          }
          const dataUrl: string = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Falha ao ler PDF.'));
            reader.readAsDataURL(file);
          });
          setFileType('pdf');
          setChatFileMimeType('application/pdf');
          setChatFileBase64(dataUrl.split(',')[1] || '');
          setChatFilePreview(file.name);
          showToast(`PDF "${file.name}" anexado — a IA lerá automaticamente.`, 'success');
        } else if (file.type.startsWith('audio/')) {
          if (file.size > MAX_BINARY_FILE_BYTES) {
            showToast(`O áudio (${formatFileSize(file.size)}) excede o limite de 4 MB.`, 'error');
            setFileName(null);
            return;
          }
          const dataUrl: string = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Falha ao ler áudio.'));
            reader.readAsDataURL(file);
          });
          setFileType('audio');
          setChatFileMimeType(file.type);
          setChatFilePreview(dataUrl);
          setChatFileBase64(dataUrl.split(',')[1] || '');
          showToast('Áudio anexado — a IA transcreverá automaticamente.', 'success');
        } else if (
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|bmp|gif)$/i.test(lowerName)
        ) {
          const compressed = await compressImageForAI(file);
          setFileType('image');
          setChatFileMimeType(compressed.mimeType);
          setChatFilePreview(compressed.dataUrl);
          setChatFileBase64(compressed.base64);
          showToast(
            `Imagem pronta (${compressed.width}×${compressed.height}, ${formatFileSize(
              compressed.sizeBytes
            )}).`,
            'success'
          );
        } else {
          showToast('Formato não suportado. Use imagens, PDF, DICOM (.dcm), STL ou áudio.', 'error');
          setFileName(null);
        }
      } catch (err: any) {
        console.error('File processing error:', err);
        showToast(err?.message || 'Erro ao processar arquivo anexado.', 'error');
        setFileName(null);
      } finally {
        setIsProcessingFile(false);
      }
    },
    [showToast]
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) processAttachedFile(file);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          const pastedFile = new File([blob], `captura_${Date.now()}.png`, { type: blob.type });
          processAttachedFile(pastedFile);
          break;
        }
      }
    }
  };

  const removeAttachedFile = () => {
    setChatFilePreview(null);
    setChatFileBase64(null);
    setChatFileMimeType(null);
    setFileType(null);
    setFileName(null);
    setStlSummary(null);
  };

  // Voice Dictation
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const startListening = async () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('Seu navegador não suporta ditado por voz.', 'error');
      return;
    }

    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      showToast('Permissão de microfone negada.', 'error');
      return;
    }

    try {
      const rec = new SpeechRecognition();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = false;
      rec.onstart = () => setIsListening(true);
      rec.onresult = (event: any) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
        if (finalTranscript) {
          setChatInput((prev) => {
            const t = prev ? prev.trim() : '';
            return t ? `${t} ${finalTranscript.trim()}` : finalTranscript.trim();
          });
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {}
    setIsListening(false);
  };

  const buildPatientContextString = useCallback((): string => {
    if (!selectedPatient) return '';
    const age = selectedPatient.dob
      ? Math.floor(
          (Date.now() - new Date(selectedPatient.dob).getTime()) / (365.25 * 24 * 3600 * 1000)
        )
      : 'não informada';
    let anamnesisObj: any = {};
    if (selectedPatient.anamnesis) {
      try {
        anamnesisObj = JSON.parse(selectedPatient.anamnesis);
      } catch {}
    }
    const conditions: string[] = [];
    if (anamnesisObj.hypertension) conditions.push('Hipertensão arterial');
    if (anamnesisObj.diabetes) conditions.push('Diabetes');
    if (anamnesisObj.cardiacIssues) conditions.push('Cardiopatia / Risco de Endocardite');
    if (anamnesisObj.bleedingDisorders) conditions.push('Distúrbio de coagulação');
    if (anamnesisObj.pregnancy) conditions.push('Gestante');
    if (anamnesisObj.asthma) conditions.push('Asma');
    if (anamnesisObj.anesthesiaReaction) conditions.push('Reação prévia a anestésicos');
    if (anamnesisObj.medications) conditions.push(`Medicamentos: ${anamnesisObj.medications}`);

    let ctx =
      `[PACIENTE VINCULADO]:\n` +
      `• Nome: ${selectedPatient.name}\n` +
      `• Idade: ${age} anos | Sexo: ${selectedPatient.sex || 'Não informado'}\n` +
      `• Alergias: ${selectedPatient.allergies || anamnesisObj.allergies || 'Nenhuma conhecida'}\n` +
      `• Condições Sistêmicas: ${conditions.length > 0 ? conditions.join(', ') : 'Nenhuma relatada'}\n` +
      `• Risco ASA: ${selectedPatient.asaScore || 'ASA I'}\n`;

    if (selectedPatient.treatmentProposals) {
      try {
        const proposals = JSON.parse(selectedPatient.treatmentProposals);
        if (Array.isArray(proposals) && proposals.length > 0) {
          ctx +=
            `• Procedimentos Planejados:\n` +
            proposals
              .map(
                (pr: any) =>
                  `  - ${pr.title}: ${pr.procedures
                    ?.map((proc: any) => `${proc.name}${proc.tooth ? ` (dente ${proc.tooth})` : ''}`)
                    .join(', ')}`
              )
              .join('\n') +
            '\n';
        }
      } catch {}
    }
    return ctx + 'Cruze condutas e prescrições com esse histórico e alerte sobre contraindicações.\n';
  }, [selectedPatient]);

  const formatErrorInfo = (error: any): { text: string; code: string } => {
    const msg = error instanceof Error ? error.message : String(error);
    const status = (error as any)?.status;
    const code = (error as any)?.code || '';

    if (code === 'OFFLINE' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return {
        code: 'OFFLINE',
        text: '**Sem conexão:** Conecte-se à internet para consultar a inteligência artificial.',
      };
    }
    if (code === 'UNAUTHORIZED') {
      return {
        code: 'UNAUTHORIZED',
        text: `**Sessão expirada ou não autenticada (401):** ${msg} Saia e entre novamente no aplicativo.`,
      };
    }
    if (code === 'MISSING_API_KEY' || code === 'INVALID_API_KEY' || status === 401 || status === 403) {
      return {
        code: code || 'INVALID_API_KEY',
        text: `**Chave de API inválida ou ausente:** ${msg}`,
      };
    }
    if (status === 413 || code === 'PAYLOAD_TOO_LARGE') {
      return {
        code: 'PAYLOAD_TOO_LARGE',
        text: '**Arquivo muito grande (413):** O anexo excede o limite de 4,5 MB do servidor.',
      };
    }
    if (status === 504 || code === 'TIMEOUT_ERROR' || msg.toLowerCase().includes('timeout')) {
      return {
        code: 'TIMEOUT_ERROR',
        text: '**Tempo de resposta esgotado (504):** Tente novamente ou simplifique a solicitação.',
      };
    }
    if (status === 429 || code === 'RATE_LIMIT' || msg.toLowerCase().includes('quota')) {
      return {
        code: 'RATE_LIMIT',
        text: '**Limite de requisições atingido (429):** Aguarde alguns instantes ou configure sua chave nas Configurações.',
      };
    }
    if (status === 400 || code === 'INVALID_REQUEST') {
      return { code: 'INVALID_REQUEST', text: `**Requisição inválida (400):** ${msg}` };
    }
    return { code: code || 'AI_ERROR', text: `**Erro ao processar consulta:** ${msg}` };
  };

  // Open Visual Exam Bubble in Diagnóstico Visual
  const handleOpenVisualExamBubble = useCallback(
    (card: NonNullable<ChatMessage['visualExamCard']>) => {
      const existsInMemory = visualExams.some((ex) => ex.id === card.examId);
      if (!existsInMemory) {
        const placeholderExam: RadiographicExam = {
          id: card.examId,
          patientId: selectedPatientId || '',
          patientName: selectedPatient?.name || 'Sem paciente vinculado',
          date: new Date().toLocaleDateString('pt-BR'),
          title: card.title,
          modality: 'panoramica',
          modalityLabel: card.modalityLabel,
          imageUrl: card.thumbnailUrl || '',
          isStl: card.isStl,
          isAiAnalyzed: true,
          findingsCount: card.findingsCount,
          criticalAlertsCount: card.criticalCount,
          findings: [],
          clinicalSummary:
            'Exame restaurado do histórico da conversa. Caso deseje nova segmentação em alta resolução, reenvie a imagem no Diagnóstico Visual.',
          qaHistory: [],
        };
        setVisualExams((prev) => [placeholderExam, ...prev]);
      }

      setActiveVisualExamId(card.examId);
      setAssistantViewMode('visual');
      setSearchParams((prev) => {
        const n = new URLSearchParams(prev);
        n.set('mode', 'visual');
        return n;
      });
    },
    [visualExams, selectedPatientId, selectedPatient, setSearchParams]
  );

  // Unified Execution Engine (Flow A: Visual Exam -> Canvas Bubble; Flow B: Deep Research; Flow C: Standard Chat/PDF/Audio)
  const executeInference = useCallback(
    async (baseHistory: ChatMessage[], userMsgObj: ChatMessage, deepResearchFlag: boolean) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const signal = controller.signal;

      isUserNearBottomRef.current = true;
      const isVisualAttachment =
        userMsgObj.fileType === 'image' ||
        userMsgObj.fileType === 'dcm' ||
        userMsgObj.fileType === 'stl';

      const initialSteps: ResearchStepItem[] | undefined = deepResearchFlag
        ? [
            { label: 'Estruturando tópicos de investigação clínica e regulatória...', status: 'running' },
            { label: 'Consultando fontes web, CFO/CRO e evidências...', status: 'running' },
            { label: 'Sintetizando relatório aprofundado...', status: 'running' },
          ]
        : undefined;

      const pendingMsg: ChatMessage = {
        role: 'model',
        text: '',
        isDeepResearch: deepResearchFlag,
        ...(initialSteps ? { researchSteps: initialSteps } : {}),
      };

      const pendingIndex = baseHistory.length + 1;
      if (deepResearchFlag) {
        setExpandedResearchIdx((prev) => ({ ...prev, [pendingIndex]: true }));
      }

      setChatMessages([...baseHistory, userMsgObj, pendingMsg]);
      setIsChatLoading(true);
      setIsStreamingActive(false);

      const patientCtx = buildPatientContextString();

      try {
        // ──────────────────────────────────────────────────────────────────────────
        // FLOW A: Visual Exam attached in Chat -> Brief reply + Canvas-style Bubble
        // ──────────────────────────────────────────────────────────────────────────
        if (isVisualAttachment && userMsgObj.fileBase64) {
          const uploadHash = await computeFileSha256(userMsgObj.fileBase64).catch(() => '');
          const existingVisualDup = uploadHash
            ? visualExamsRef.current.find((ex) => ex.fileHash && ex.fileHash === uploadHash)
            : undefined;

          if (existingVisualDup) {
            setActiveVisualExamId(existingVisualDup.id);
            const dupMsg: ChatMessage = {
              role: 'model',
              text: existingVisualDup.clinicalSummary
                ? `Este exame já estava carregado no Diagnóstico Visual. ${existingVisualDup.clinicalSummary}`
                : 'Este exame já está aberto no Diagnóstico Visual — selecionando a aba existente.',
              visualExamCard: {
                examId: existingVisualDup.id,
                title: existingVisualDup.title,
                modalityLabel: existingVisualDup.modalityLabel,
                findingsCount: existingVisualDup.findingsCount,
                criticalCount: existingVisualDup.criticalAlertsCount,
                thumbnailUrl: existingVisualDup.isStl ? null : existingVisualDup.imageUrl,
                isStl: existingVisualDup.isStl,
              },
            };
            const finalizedDup = [...baseHistory, userMsgObj, dupMsg];
            setChatMessages(finalizedDup);
            setIsChatLoading(false);
            setIsStreamingActive(false);
            setVisualProgress(null);
            abortControllerRef.current = null;
            await persistSessions(finalizedDup, 'visual_card');
            return;
          }

          const { exam, briefChatReply, backgroundRefinement } = await analyzeVisualExamWithAI({
            fileType: userMsgObj.fileType as 'image' | 'dcm' | 'stl',
            dataUrl: userMsgObj.filePreview || '',
            base64: userMsgObj.fileBase64,
            fileName: userMsgObj.fileName || 'Exame Clínico',
            stlSummary: userMsgObj.stlSummary || undefined,
            patientId: selectedPatientId || '',
            patientName: selectedPatient?.name || 'Sem paciente vinculado',
            patientContext: patientCtx,
            userQuestion: userMsgObj.text,
            model: selectedModel,
            signal,
            onProgress: (prog) => {
              if (isMountedRef.current && !signal.aborted) {
                setVisualProgress(prog);
              }
            },
          });

          const examWithHash: RadiographicExam = {
            ...exam,
            fileHash: exam.fileHash || uploadHash || undefined,
          };

          let resolvedExamId = examWithHash.id;
          setVisualExams((prev) => {
            const dup = examWithHash.fileHash
              ? prev.find((e) => e.fileHash === examWithHash.fileHash)
              : undefined;
            if (dup) {
              resolvedExamId = dup.id;
              return prev;
            }
            return [examWithHash, ...prev];
          });
          setActiveVisualExamId(resolvedExamId);

          const modelMsg: ChatMessage = {
            role: 'model',
            text: briefChatReply,
            visualExamCard: {
              examId: resolvedExamId,
              title: examWithHash.title,
              modalityLabel: examWithHash.modalityLabel,
              findingsCount: examWithHash.findingsCount,
              criticalCount: examWithHash.criticalAlertsCount,
              thumbnailUrl: examWithHash.isStl ? null : examWithHash.imageUrl,
              isStl: examWithHash.isStl,
            },
          };

          const finalized = [...baseHistory, userMsgObj, modelMsg];
          setChatMessages(finalized);
          setIsChatLoading(false);
          setIsStreamingActive(false);
          setVisualProgress(null);
          abortControllerRef.current = null;
          await persistSessions(finalized, 'visual_card');

          if (backgroundRefinement) {
            void backgroundRefinement.then((refinedExam) => {
              if (!refinedExam || !isMountedRef.current || signal.aborted) return;
              let mergedFindingsCount = refinedExam.findingsCount;
              let mergedCriticalCount = refinedExam.criticalAlertsCount;
              setVisualExams((prev) =>
                prev.map((ex) => {
                  if (ex.id !== resolvedExamId && ex.id !== refinedExam.id) return ex;
                  const merged = mergeBackgroundRefinedExam(ex, refinedExam);
                  mergedFindingsCount = merged.findingsCount;
                  mergedCriticalCount = merged.criticalAlertsCount;
                  return merged;
                })
              );
              setChatMessages((prev) =>
                prev.map((m) =>
                  m.visualExamCard?.examId === resolvedExamId ||
                  m.visualExamCard?.examId === refinedExam.id
                    ? {
                        ...m,
                        visualExamCard: {
                          ...m.visualExamCard,
                          findingsCount: mergedFindingsCount,
                          criticalCount: mergedCriticalCount,
                        },
                      }
                    : m
                )
              );
            });
          }
          return;
        }

        // ──────────────────────────────────────────────────────────────────────────
        // FLOW B & C: Deep Research OR Standard Chat / PDF / Audio
        // ──────────────────────────────────────────────────────────────────────────
        let systemContext = deepResearchFlag
          ? DEEP_RESEARCH_SYSTEM_PROMPT
          : UNIFIED_ASSISTANT_SYSTEM_PROMPT;

        if (patientCtx) {
          systemContext += `\n\n${patientCtx}`;
        }
        if (actionPermission === 'direct') {
          systemContext += `\n[PERMISSÃO]: Pode sugerir automações diretas de cadastro quando solicitado.`;
        }
        if (!deepResearchFlag) {
          if (responseLength === 'curta') {
            systemContext += `\n[EXTENSÃO]: CURTA e OBJETIVA. Vá direto ao ponto clínico.`;
          } else if (responseLength === 'longa') {
            systemContext += `\n[EXTENSÃO]: LONGA e DETALHADA. Aprofunde diagnósticos diferenciais e condutas.`;
          } else {
            systemContext += `\n[EXTENSÃO]: MÉDIA (Equilibrada e clara).`;
          }
        }

        const searchLinks: { title: string; url: string }[] = [];
        let gatheredResearchContext = '';
        let currentSteps = initialSteps ? [...initialSteps] : undefined;

        const updatePendingSteps = (nextSteps: ResearchStepItem[]) => {
          currentSteps = nextSteps;
          setChatMessages((prev) => {
            const updated = [...prev];
            if (updated[pendingIndex]?.role === 'model') {
              updated[pendingIndex] = { ...updated[pendingIndex], researchSteps: nextSteps };
            }
            return updated;
          });
        };

        // Step 1 & 2 of Deep Research: Run web search API to pre-populate sources
        if (deepResearchFlag) {
          const step1Done: ResearchStepItem[] = [
            { label: 'Tópicos de investigação estruturados', status: 'done' },
            { label: 'Consultando fontes web, CFO/CRO e literatura...', status: 'running' },
            { label: 'Sintetizando relatório aprofundado...', status: 'running' },
          ];
          updatePendingSteps(step1Done);

          try {
            const headers: Record<string, string> = {};
            if (keyMode === 'custom' && detectedProvider === 'gemini' && universalApiKey.trim()) {
              headers['x-gemini-api-key'] = universalApiKey.trim();
            }
            await auth.authStateReady().catch(() => {});
            const idToken = await auth.currentUser?.getIdToken().catch(() => null);
            if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
            const searchRes = await fetch(
              getApiUrl(`/api/search?q=${encodeURIComponent(userMsgObj.text)}`),
              { signal, headers }
            );
            if (searchRes.ok) {
              const sData = await searchRes.json();
              const results = Array.isArray(sData?.results) ? sData.results : [];
              if (results.length > 0) {
                gatheredResearchContext = '\n\n[FONTES RECUPERADAS NA WEB]:\n';
                results.forEach((r: any, idx: number) => {
                  gatheredResearchContext += `${idx + 1}. ${r.title}: ${r.snippet} (${r.url})\n`;
                  if (r.url && r.url.startsWith('http') && !searchLinks.some((l) => l.url === r.url)) {
                    searchLinks.push({ title: r.title || 'Fonte Web', url: r.url });
                  }
                });
              }
            }
          } catch (searchErr: any) {
            if (searchErr?.name === 'AbortError') throw searchErr;
          }

          updatePendingSteps([
            { label: 'Tópicos de investigação estruturados', status: 'done' },
            {
              label: 'Fontes web e diretrizes consultadas',
              status: 'done',
              detail:
                searchLinks.length > 0
                  ? `${searchLinks.length} fonte(s) localizada(s)`
                  : 'Busca via Google Search Grounding',
            },
            { label: 'Sintetizando relatório aprofundado...', status: 'running' },
          ]);
        }

        if (gatheredResearchContext) {
          systemContext += gatheredResearchContext;
        }

        const currentTurnParts: any[] = [
          {
            text:
              userMsgObj.text ||
              (userMsgObj.fileType === 'pdf'
                ? 'Analise o documento PDF anexo e apresente seus pontos principais.'
                : 'Analise e responda ao áudio anexo.'),
          },
        ];

        if (userMsgObj.fileBase64 && userMsgObj.fileMimeType) {
          currentTurnParts.push({
            inlineData: {
              data: userMsgObj.fileBase64,
              mimeType: userMsgObj.fileMimeType,
            },
          });
        }

        const mappedMessages = [
          ...baseHistory
            .filter((m) => !m.isError && m.text.trim() !== '')
            .map((m) => ({
              role: m.role === 'model' ? 'model' : 'user',
              parts: [{ text: m.text }],
            })),
          { role: 'user', parts: currentTurnParts },
        ];

        const routeDecision = selectOptimalGeminiModel({
          requestedModel: selectedModel,
          promptText: userMsgObj.text || '',
          hasAttachment: Boolean(userMsgObj.fileBase64 || userMsgObj.fileType),
          fileType: userMsgObj.fileType,
          deepResearch: deepResearchFlag,
          hasPatientContext: Boolean(patientCtx),
          responseLength,
          historyLength: baseHistory.length,
        });

        const activeCustomKey = keyMode === 'custom' ? universalApiKey.trim() : '';
        const activeCustomUrl = keyMode === 'custom' ? customBaseUrl.trim() : '';
        const effectiveCustomProvider: UniversalProviderId = activeCustomUrl
          ? 'custom'
          : detectedProvider;

        const apiKeys: Record<string, string> = {
          gemini:
            keyMode === 'custom' && effectiveCustomProvider === 'gemini'
              ? activeCustomKey
              : 'default',
          geminiModel: routeDecision.model,
          ...(keyMode === 'custom' && effectiveCustomProvider !== 'gemini'
            ? { [effectiveCustomProvider]: activeCustomKey }
            : {}),
          ...(activeCustomUrl ? { customBaseUrl: activeCustomUrl } : {}),
        };

        const requiresGemini =
          deepResearchFlag ||
          userMsgObj.fileType === 'pdf' ||
          userMsgObj.fileType === 'audio';

        const providersPriority: string[] = [];
        if (
          !requiresGemini &&
          keyMode === 'custom' &&
          effectiveCustomProvider !== 'gemini' &&
          (activeCustomKey || (effectiveCustomProvider === 'custom' && activeCustomUrl))
        ) {
          providersPriority.push(effectiveCustomProvider);
          providersPriority.push('gemini');
        } else if (requiresGemini) {
          providersPriority.push('gemini');
        } else {
          // NATIVO GRÁTIS (servidor): cascata somente gratuita — Gemini (cota free),
          // OpenCode Zen free, Mistral (cota free) e OpenRouter (modelos :free).
          // O nível Econômico/Equilibrado/Avançado vem do modo Auto ou da escolha manual
          // (routeDecision.tier); cada provedor resolve seu modelo gratuito desse nível.
          providersPriority.push('gemini', 'opencode', 'mistral', 'openrouter');
        }

        // Apply orchestrator token-efficiency settings universally across all providers
        const extraConfig: any = {
          modelTier: routeDecision.tier,
          maxHistoryTurns: routeDecision.historyTurns,
          thinkingConfig: { thinkingLevel: routeDecision.thinkingLevel },
        };
        if (routeDecision.useGoogleSearch) {
          extraConfig.tools = [{ googleSearch: {} }];
        }

        let fullRepliedText = '';
        let isFirstTextChunk = true;

        try {
          const stream = generateContentRouterStream(
            providersPriority,
            apiKeys,
            mappedMessages,
            systemContext,
            signal,
            extraConfig
          );

          let notifiedServerFallback = false;
          for await (const chunk of stream) {
            if (signal.aborted) break;

            if (chunk.meta?.usedServerFallback && !notifiedServerFallback) {
              notifiedServerFallback = true;
              showToast(
                'Sua chave pessoal falhou; a resposta foi gerada usando a chave configurada no servidor Vercel.',
                'info'
              );
            }

            if (chunk.groundingMetadata?.groundingChunks) {
              for (const c of chunk.groundingMetadata.groundingChunks) {
                const uri = c?.web?.uri;
                if (uri && !searchLinks.some((sl) => sl.url === uri)) {
                  searchLinks.push({ title: c.web.title || 'Fonte Web', url: uri });
                }
              }
            }

            if (chunk.text) {
              if (isFirstTextChunk) {
                setIsChatLoading(false);
                setIsStreamingActive(true);
                isFirstTextChunk = false;
              }
              fullRepliedText += chunk.text;

              setChatMessages((prev) => {
                const updated = [...prev];
                const lastIdx = updated.length - 1;
                if (lastIdx >= 0 && updated[lastIdx].role === 'model') {
                  updated[lastIdx] = {
                    ...updated[lastIdx],
                    text: fullRepliedText,
                    ...(searchLinks.length > 0 ? { links: [...searchLinks] } : {}),
                  };
                }
                return updated;
              });
            }
          }
        } catch (streamErr: any) {
          if (streamErr?.name !== 'AbortError') throw streamErr;
        } finally {
          setIsChatLoading(false);
          setIsStreamingActive(false);
          abortControllerRef.current = null;
        }

        if (deepResearchFlag && currentSteps) {
          currentSteps = currentSteps.map((st, idx) =>
            idx === 2
              ? { ...st, label: 'Relatório aprofundado concluído', status: 'done' }
              : { ...st, status: 'done' }
          );
          setExpandedResearchIdx((prev) => ({ ...prev, [pendingIndex]: false }));
        }

        let finalBotMessage = fullRepliedText.trim();
        if (!finalBotMessage) {
          finalBotMessage = signal.aborted
            ? '*(Geração interrompida pelo usuário antes de receber resposta.)*'
            : 'Não foi possível gerar uma resposta. Tente novamente.';
        }

        let actionExecutedText = '';
        const patientRegex = /\[ADD_PATIENT:\s*({[\s\S]*?})\]/;
        const patientMatch = finalBotMessage.match(patientRegex);
        if (patientMatch && auth.currentUser) {
          try {
            const patientData = JSON.parse(patientMatch[1]);
            await addDoc(collection(db, 'patients'), {
              dentistId: auth.currentUser.uid,
              name: patientData.name || 'Paciente Sem Nome',
              phone: patientData.phone || null,
              observations:
                patientData.observations || 'Cadastrado via Odonto IA.',
              status: 'Controlado',
              source: 'Odonto IA',
              createdAt: new Date().toISOString(),
            });
            actionExecutedText = `\n\n*(Paciente **${patientData.name}** cadastrado no sistema com sucesso.)*`;
            finalBotMessage = finalBotMessage.replace(patientRegex, '').trim();
          } catch (e) {
            console.error('Erro ao cadastrar paciente via IA:', e);
          }
        }

        const proposedTreatments = extractProceduresFromText(finalBotMessage);
        const treatmentRegex = /\[PROPOSE_TREATMENT:\s*(\[[\s\S]*?\])\]/;
        if (treatmentRegex.test(finalBotMessage)) {
          finalBotMessage = finalBotMessage.replace(treatmentRegex, '').trim();
        }

        // Ações de agenda do registro único: viram cartão para o dentista confirmar
        // (nunca executam direto, exceto cadastro de paciente legado acima).
        const proposedAppointmentActions: import('../data/aiPresets').ProposedAppointmentAction[] = [];
        const parseApptTag = (tag: string) => {
          const re = new RegExp(`\\[${tag}:\\s*({[\\s\\S]*?})\\]`);
          const m = finalBotMessage.match(re);
          if (m) {
            try { return JSON.parse(m[1]); } catch { return null; }
          }
          return null;
        };
        const sched = parseApptTag('SCHEDULE_APPT');
        if (sched?.patientName && sched?.date && sched?.time) {
          proposedAppointmentActions.push({ kind: 'schedule', patientName: String(sched.patientName), date: String(sched.date), time: String(sched.time), duration: Number(sched.duration) || 45, notes: sched.notes ? String(sched.notes) : undefined });
          finalBotMessage = finalBotMessage.replace(/\[SCHEDULE_APPT:\s*{[\s\S]*?}\]/, '').trim();
        }
        const conf = parseApptTag('CONFIRM_APPT');
        if (conf?.patientName) {
          proposedAppointmentActions.push({ kind: 'confirm', patientName: String(conf.patientName) });
          finalBotMessage = finalBotMessage.replace(/\[CONFIRM_APPT:\s*{[\s\S]*?}\]/, '').trim();
        }
        const cancelResched = parseApptTag('CANCEL_OR_RESCHEDULE_APPT');
        if (cancelResched?.patientName) {
          const isResched = String(cancelResched.action || '').toLowerCase() === 'reagendar' || Boolean(cancelResched.novaData);
          proposedAppointmentActions.push({
            kind: isResched ? 'reschedule' : 'cancel',
            patientName: String(cancelResched.patientName),
            novaData: cancelResched.novaData ? String(cancelResched.novaData) : undefined,
            novoHorario: cancelResched.novoHorario ? String(cancelResched.novoHorario) : undefined,
          });
          finalBotMessage = finalBotMessage.replace(/\[CANCEL_OR_RESCHEDULE_APPT:\s*{[\s\S]*?}\]/, '').trim();
        }

        const completedModelMsg: ChatMessage = {
          role: 'model',
          text: finalBotMessage + actionExecutedText,
          isDeepResearch: deepResearchFlag,
          ...(currentSteps ? { researchSteps: currentSteps } : {}),
          ...(searchLinks.length > 0 ? { links: searchLinks } : {}),
          ...(proposedTreatments.length > 0 ? { proposedTreatments } : {}),
          ...(proposedAppointmentActions.length > 0 ? { proposedAppointmentActions } : {}),
        };

        const finalizedHistory = [...baseHistory, userMsgObj, completedModelMsg];
        setChatMessages(finalizedHistory);
        await persistSessions(finalizedHistory, deepResearchFlag ? 'deep_research' : 'unified');
      } catch (err: any) {
        setIsChatLoading(false);
        setIsStreamingActive(false);
        setVisualProgress(null);
        abortControllerRef.current = null;
        if (err?.name === 'AbortError') {
          setChatMessages(baseHistory.length > 0 ? [...baseHistory, userMsgObj] : [userMsgObj]);
          return;
        }

        const errInfo = formatErrorInfo(err);
        const errorMessages: ChatMessage[] = [
          ...baseHistory,
          userMsgObj,
          {
            role: 'model',
            text: errInfo.text,
            isError: true,
            errorCode: errInfo.code,
            isDeepResearch: deepResearchFlag,
          },
        ];
        setChatMessages(errorMessages);
        await persistSessions(errorMessages, 'unified');
      }
    },
    [
      actionPermission,
      buildPatientContextString,
      customBaseUrl,
      detectedProvider,
      extractProceduresFromText,
      keyMode,
      persistSessions,
      responseLength,
      selectedModel,
      selectedPatient,
      selectedPatientId,
      universalApiKey,
    ]
  );

  const handleStopGeneration = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleSubmitMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isChatLoading || isStreamingActive || isProcessingFile) return;
    if (!chatInput.trim() && !chatFileBase64) return;

    const queryText = chatInput.trim();
    setChatInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    const userMsgObj: ChatMessage = {
      role: 'user',
      text: queryText || `Arquivo anexado (${fileName || 'Exame Odontológico'})`,
      filePreview: chatFilePreview,
      fileBase64: chatFileBase64,
      fileMimeType: chatFileMimeType,
      fileType,
      fileName,
      stlSummary,
    };

    const historySnapshot = [...chatMessages];
    const deepFlag = isDeepResearchMode;
    removeAttachedFile();

    await executeInference(historySnapshot, userMsgObj, deepFlag);
  };

  const handleQuickChip = async (prompt: string, useDeep?: boolean) => {
    if (isChatLoading || isStreamingActive) return;
    if (typeof useDeep === 'boolean') {
      setIsDeepResearchMode(useDeep);
    }
    const userMsgObj: ChatMessage = { role: 'user', text: prompt };
    await executeInference([...chatMessages], userMsgObj, Boolean(useDeep));
  };

  const handleRetryAt = async (errorIndex: number) => {
    if (isChatLoading || isStreamingActive) return;
    let userIdx = errorIndex - 1;
    while (userIdx >= 0 && chatMessages[userIdx].role !== 'user') userIdx--;
    if (userIdx < 0) return;
    const userMsg = chatMessages[userIdx];
    const baseHistory = chatMessages.slice(0, userIdx);
    const wasDeep = Boolean(chatMessages[errorIndex]?.isDeepResearch);
    await executeInference(baseHistory, userMsg, wasDeep);
  };

  const handleCopyMessage = (text: string, idx: number) => {
    const clean = text
      .replace(/\[ADD_PATIENT:\s*({[\s\S]*?})\]/g, '')
      .replace(/\[PROPOSE_TREATMENT:\s*(\[[\s\S]*?\])\]/g, '').replace(/\[SCHEDULE_APPT:\s*{[\s\S]*?}\]/g, '').replace(/\[CONFIRM_APPT:\s*{[\s\S]*?}\]/g, '').replace(/\[CANCEL_OR_RESCHEDULE_APPT:\s*{[\s\S]*?}\]/g, '')
      .trim();
    navigator.clipboard.writeText(clean);
    setCopiedMsgIdx(idx);
    setTimeout(() => {
      setCopiedMsgIdx((prev) => (prev === idx ? null : prev));
    }, 2000);
  };

  const handleProposedAppointmentAction = async (msgIdx: number, actionIdx: number, accept: boolean) => {
    const msg = chatMessages[msgIdx];
    const action = msg?.proposedAppointmentActions?.[actionIdx];
    if (!msg || !action) return;
    const withoutAction = (doneText?: string) => {
      const remaining = (msg.proposedAppointmentActions || []).filter((_, i) => i !== actionIdx);
      const updated = chatMessages.map((m, i) =>
        i === msgIdx
          ? {
              ...m,
              text: doneText ? `${m.text}\n\n*(${doneText})*` : m.text,
              ...(remaining.length > 0 ? { proposedAppointmentActions: remaining } : { proposedAppointmentActions: undefined }),
            }
          : m
      );
      setChatMessages(updated);
      void persistSessions(updated, 'unified');
    };
    if (!accept) { withoutAction(`Ação de agenda dispensada: ${action.kind}`); return; }
    const uid = auth.currentUser?.uid || user?.uid;
    if (!uid) { showToast('Faça login para executar a ação de agenda.', 'error'); return; }
    try {
      const normalize = (v: string) => v.trim().toLowerCase();
      let patient = patientsList.find((p) => normalize(p.name) === normalize(action.patientName));
      const apptSnap = await getDocs(query(collection(db, 'appointments'), where('dentistId', '==', uid)));
      const appointments = apptSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Appointment);
      const toIso = (date: string, time: string) => new Date(`${date}T${time}:00`).toISOString();
      if (action.kind === 'schedule') {
        if (!patient) {
          const ref = await addDoc(collection(db, 'patients'), {
            dentistId: uid, responsibleDentistId: uid, name: action.patientName,
            phone: null, observations: 'Cadastrado via Odonto IA (agendamento).',
            status: 'Em Tratamento', source: 'Odonto IA', createdAt: new Date().toISOString(),
          });
          patient = { id: ref.id, name: action.patientName } as Patient;
        }
        const iso = toIso(action.date!, action.time!);
        const conflict = findAppointmentConflict(appointments, iso, action.duration || 45, { dentistId: uid });
        if (conflict) { showToast('Conflito: já existe consulta nesse horário. Dispense e tente outro.', 'error'); return; }
        await addDoc(collection(db, 'appointments'), {
          dentistId: uid, responsibleDentistId: uid, patientId: patient.id, patientName: patient.name,
          date: iso, duration: action.duration || 45,
          notes: action.notes ? `[Agendado via Odonto IA] ${action.notes}` : '[Agendado via Odonto IA]',
          status: 'scheduled', createdAt: new Date().toISOString(),
        });
        showToast(`Consulta de ${patient.name} agendada para ${action.date} às ${action.time}.`, 'success');
        withoutAction(`Consulta agendada: ${action.patientName} em ${action.date} às ${action.time}`);
        return;
      }
      const target = findNextFutureAppointment(appointments, (a) =>
        patient ? a.patientId === patient.id : normalize(a.patientName || '') === normalize(action.patientName)
      );
      if (!target) { showToast('Nenhuma consulta futura encontrada para esse paciente.', 'error'); return; }
      if (action.kind === 'confirm') {
        await updateDoc(doc(db, 'appointments', target.id), { confirmationStatus: 'confirmed', confirmedAt: new Date().toISOString() });
        showToast('Presença confirmada na consulta.', 'success');
        withoutAction('Presença confirmada');
      } else if (action.kind === 'cancel') {
        await updateDoc(doc(db, 'appointments', target.id), { status: 'cancelled' });
        showToast('Consulta cancelada.', 'success');
        withoutAction('Consulta cancelada');
      } else if (action.kind === 'reschedule') {
        if (!action.novaData || !action.novoHorario) { showToast('Informe a nova data e horário para remarcar.', 'error'); return; }
        const iso = toIso(action.novaData, action.novoHorario);
        const conflict = findAppointmentConflict(appointments, iso, target.duration || 45, { dentistId: uid, excludeAppointmentId: target.id });
        if (conflict) { showToast('Conflito no novo horário. Dispense e tente outro.', 'error'); return; }
        await updateDoc(doc(db, 'appointments', target.id), { date: iso, confirmationStatus: 'pending', reminderSentAt: '' });
        showToast(`Consulta remarcada para ${action.novaData} às ${action.novoHorario}.`, 'success');
        withoutAction(`Consulta remarcada para ${action.novaData} às ${action.novoHorario}`);
      }
    } catch (err) {
      console.error('Erro ao executar ação de agenda da IA:', err);
      showToast('Não foi possível executar a ação de agenda.', 'error');
    }
  };

  const activeModelObj = MODELS.find((m) => m.id === selectedModel) || MODELS[0];
  const firstName = (user?.displayName || '').trim().split(/\s+/)[0];
  const activeQuotaProvider: UniversalProviderId =
    keyMode === 'custom'
      ? customBaseUrl.trim()
        ? 'custom'
        : detectedProvider
      : 'gemini';

  // Shared Gemini Capsule Composer (rendered centered on empty screen or anchored at bottom)
  const renderCapsuleComposer = (centered = false) => (
    <div className={centered ? 'w-full max-w-2xl mx-auto' : 'w-full max-w-3xl mx-auto'}>
      <form
        onSubmit={handleSubmitMessage}
        className="relative bg-surface-raised/60 border border-border-subtle rounded-2xl px-3 sm:px-4 pt-2.5 pb-2.5 shadow-xs focus-within:border-accent focus-within:bg-surface transition-colors"
      >
        {/* Inline Linked Patient / Attachment Pills inside Capsule */}
        {(selectedPatient || chatFilePreview) && (
          <div className="flex flex-wrap items-center gap-2 pb-2 mb-1.5 border-b border-zinc-200/70 dark:border-zinc-800">
            {selectedPatient && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-800 text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                <User className="w-3 h-3 text-indigo-500" />
                <span className="truncate max-w-[160px]">{selectedPatient.name}</span>
                {selectedPatient.allergies && (
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold">
                    Alergia
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPatientId(null);
                    setSearchParams((prev) => {
                      const n = new URLSearchParams(prev);
                      n.delete('patientId');
                      return n;
                    });
                  }}
                  className="hover:text-rose-500 cursor-pointer"
                  title="Desvincular paciente"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {chatFilePreview && (
              <div className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-xs">
                {fileType === 'stl' ? (
                  <Cuboid className="w-4 h-4 text-indigo-500 shrink-0" />
                ) : fileType === 'pdf' ? (
                  <FileText className="w-4 h-4 text-amber-500 shrink-0" />
                ) : fileType === 'audio' ? (
                  <Mic className="w-4 h-4 text-indigo-500 shrink-0" />
                ) : (
                  <img
                    src={chatFilePreview}
                    alt=""
                    className="w-5 h-5 rounded-full object-cover bg-black shrink-0"
                  />
                )}
                <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 truncate max-w-[170px]">
                  {fileName || 'Anexo'}
                </span>
                <button
                  type="button"
                  onClick={removeAttachedFile}
                  className="text-zinc-400 hover:text-rose-500 cursor-pointer"
                  title="Remover anexo"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          value={chatInput}
          onChange={(e) => {
            setChatInput(e.target.value);
            e.target.style.height = 'auto';
            const height = Math.min(e.target.scrollHeight, 150);
            e.target.style.height = `${Math.max(40, height)}px`;
          }}
          onPaste={handlePaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmitMessage();
            }
          }}
          placeholder={
            isDeepResearchMode
              ? 'O que deseja investigar em profundidade (CFO, literatura, protocolos)?'
              : 'Pergunte ao Odonto IA, envie um exame, PDF ou cole uma imagem...'
          }
          className="w-full bg-transparent border-none resize-none min-h-[40px] max-h-[150px] py-1.5 px-1 text-sm text-zinc-800 dark:text-zinc-100 focus:outline-none placeholder:text-zinc-400 leading-relaxed hide-scrollbar"
          rows={1}
          disabled={isChatLoading || isStreamingActive}
        />

        {/* Bottom Action Row inside Capsule (Gemini style) */}
        <div className="flex items-center justify-between gap-2 pt-1.5">
          <div className="flex items-center gap-1.5 relative">
            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept="image/*,audio/*,application/pdf,.dcm,.stl"
              onChange={handleFileUpload}
            />

            {/* + Popover Menu Button */}
            <button
              type="button"
              onClick={() => {
                setIsPlusMenuOpen((v) => !v);
                setShowPatientPickerInPlus(false);
              }}
              disabled={isProcessingFile || isChatLoading || isStreamingActive}
              className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
              title="Adicionar arquivo ou vincular paciente"
              aria-label="Mais opções de entrada"
            >
              {isProcessingFile ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
            </button>

            {/* + Popover Dropdown */}
            <AnimatePresence>
              {isPlusMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsPlusMenuOpen(false)}
                  />
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.97 }}
                    className={`absolute left-0 ${
                      centered ? 'top-10' : 'bottom-10'
                    } w-72 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl z-50 p-2 space-y-1`}
                  >
                    {!showPatientPickerInPlus ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setIsPlusMenuOpen(false);
                            fileInputRef.current?.click();
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                        >
                          <Paperclip className="w-4 h-4 text-indigo-500 shrink-0" />
                          <div>
                            <p>Enviar arquivo ou exame</p>
                            <p className="text-[10px] font-normal text-zinc-400">
                              Fotos, Raios-X, DICOM, STL, PDF ou áudio
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setShowPatientPickerInPlus(true)}
                          className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5">
                            <User className="w-4 h-4 text-emerald-500 shrink-0" />
                            <div>
                              <p>Vincular paciente</p>
                              <p className="text-[10px] font-normal text-zinc-400">
                                {selectedPatient
                                  ? `Atual: ${selectedPatient.name}`
                                  : 'Cruzar anamnese, alergias e planos'}
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                        </button>
                      </>
                    ) : (
                      <div className="p-1.5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-zinc-800 dark:text-zinc-100">
                            Selecionar Paciente
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowPatientPickerInPlus(false)}
                            className="text-[11px] text-indigo-600 font-semibold hover:underline cursor-pointer"
                          >
                            Voltar
                          </button>
                        </div>
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={patientSearchQuery}
                            onChange={(e) => setPatientSearchQuery(e.target.value)}
                            placeholder="Buscar por nome..."
                            autoFocus
                            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:border-indigo-500 text-zinc-800 dark:text-zinc-100"
                          />
                        </div>
                        <div className="max-h-44 overflow-y-auto space-y-0.5 hide-scrollbar">
                          {filteredPatients.length === 0 ? (
                            <p className="text-center py-3 text-xs text-zinc-400">
                              Nenhum paciente encontrado.
                            </p>
                          ) : (
                            filteredPatients.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  setSelectedPatientId(p.id);
                                  setSearchParams((prev) => {
                                    const n = new URLSearchParams(prev);
                                    n.set('patientId', p.id);
                                    return n;
                                  });
                                  setIsPlusMenuOpen(false);
                                  setShowPatientPickerInPlus(false);
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                                  p.id === selectedPatientId
                                    ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-bold'
                                    : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200'
                                }`}
                              >
                                <span className="truncate">{p.name}</span>
                                {p.allergies && (
                                  <span className="text-[10px] px-1.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-300 shrink-0 ml-1">
                                    Alergia
                                  </span>
                                )}
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </motion.div>
                </>
              )}
            </AnimatePresence>

            {/* Deep Research Toggle Pill */}
            <button
              type="button"
              onClick={() => setIsDeepResearchMode((v) => !v)}
              disabled={isChatLoading || isStreamingActive}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border ${
                isDeepResearchMode
                  ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700 shadow-xs'
                  : 'bg-transparent border-transparent text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800'
              }`}
              title="Ativar investigação aprofundada na web e literatura"
            >
              <Telescope className="w-3.5 h-3.5" />
              <span>Pesquisa Profunda</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={isListening ? stopListening : startListening}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isListening
                  ? 'bg-rose-600 text-white animate-pulse'
                  : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
              }`}
              title={isListening ? 'Parar ditado por voz' : 'Ditado por voz'}
            >
              <Mic className="w-4 h-4" />
            </button>

            {isChatLoading || isStreamingActive ? (
              <button
                type="button"
                onClick={handleStopGeneration}
                className="w-8 h-8 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center hover:bg-rose-600 dark:hover:bg-rose-500 dark:hover:text-white transition-colors cursor-pointer"
                title="Parar geração"
                aria-label="Parar geração"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={isProcessingFile || (!chatInput.trim() && !chatFileBase64)}
                className="w-8 h-8 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-30 text-white flex items-center justify-center transition-colors cursor-pointer"
                title="Enviar"
                aria-label="Enviar"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );

  return (
    <div
      className="flex h-full w-full overflow-hidden relative bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200"
      onDragOver={(e) => {
        if (assistantViewMode === 'chat') {
          e.preventDefault();
          setIsDraggingFile(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        if (assistantViewMode !== 'chat') return;
        e.preventDefault();
        setIsDraggingFile(false);
        const droppedFile = e.dataTransfer?.files?.[0];
        if (droppedFile) processAttachedFile(droppedFile);
      }}
    >
      {/* Drag & Drop Overlay */}
      <AnimatePresence>
        {isDraggingFile && assistantViewMode === 'chat' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-50 bg-indigo-600/15 backdrop-blur-xs border-2 border-dashed border-indigo-500 flex flex-col items-center justify-center pointer-events-none"
          >
            <div className="bg-white dark:bg-zinc-900 px-6 py-5 rounded-2xl shadow-2xl border border-indigo-200 dark:border-indigo-800 text-center space-y-2">
              <Upload className="w-8 h-8 text-indigo-600 mx-auto" />
              <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Solte o arquivo aqui
              </p>
              <p className="text-xs text-zinc-500">
                Imagens, Radiografias, DICOM, STL, PDFs ou áudios
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Non-blocking Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className={`fixed bottom-[calc(10.5rem+env(safe-area-inset-bottom,0px))] md:bottom-24 right-4 sm:right-6 z-50 px-4 py-2.5 rounded-xl shadow-lg border text-xs font-semibold flex items-center gap-2 backdrop-blur-md ${
              toast.type === 'error'
                ? 'bg-rose-50/95 dark:bg-rose-950/90 text-rose-700 dark:text-rose-200 border-rose-200 dark:border-rose-800'
                : toast.type === 'success'
                  ? 'bg-emerald-50/95 dark:bg-emerald-950/90 text-emerald-700 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                  : 'bg-zinc-900/90 text-zinc-100 border-zinc-700'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 1. Chat History Sidebar */}
      <AIAssistantSidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
        onNewChat={handleNewChat}
        isOpen={isSidebarOpen && assistantViewMode === 'chat'}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* 2. Main Portal */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative">
        {/* Ultra-Clean Gemini-Inspired Header */}
        <header className="h-14 px-3 sm:px-5 flex items-center justify-between border-b border-zinc-100 dark:border-zinc-900 shrink-0 select-none gap-2">
          {/* Left: Sidebar Toggle + Odonto IA Model Dropdown */}
          <div className="flex items-center min-w-0 relative">
            <AnimatePresence initial={false}>
              {assistantViewMode === 'chat' && (
                <motion.div
                  key="sidebar-toggle"
                  initial={{ opacity: 0, width: 0, scale: 0.92 }}
                  animate={{ opacity: 1, width: 'auto', scale: 1 }}
                  exit={{ opacity: 0, width: 0, scale: 0.92 }}
                  transition={headerActionTransition}
                  className="overflow-hidden shrink-0 flex items-center"
                >
                  <button
                    type="button"
                    onClick={() => setIsSidebarOpen((prev) => !prev)}
                    className="mr-1.5 sm:mr-2 p-2 rounded-full text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                    title="Histórico de conversas"
                    aria-label="Alternar histórico"
                  >
                    <PanelLeft className="w-4 h-4" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <button
              type="button"
              onClick={() => setIsModelMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors cursor-pointer min-w-0"
            >
              <span className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-100 tracking-tight truncate">
                Odonto IA
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    !isOnline || (serverGeminiConfigured === false && !hasAnyProviderConfigured)
                      ? 'bg-rose-500'
                      : 'bg-emerald-500'
                  }`}
                />
                {activeModelObj.shortName}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>

            {/* Odonto IA Model & Settings Popover */}
            <AnimatePresence>
              {isModelMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsModelMenuOpen(false)}
                  />
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.97 }}
                    className="absolute left-0 top-12 w-72 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl z-50 p-2 space-y-1"
                  >
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      Modo de Consumo de Tokens
                    </div>
                    {MODELS.map((m) => {
                      const isSel = m.id === selectedModel;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setSelectedModel(m.id);
                            setIsModelMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl transition-colors flex items-start justify-between gap-2 cursor-pointer ${
                            isSel
                              ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                              : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs font-bold">{m.name}</p>
                              {m.id === AUTO_MODEL_ID && (
                                <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300">
                                  {m.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-snug">
                              {m.description}
                            </p>
                          </div>
                          {isSel && <Check className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />}
                        </button>
                      );
                    })}

                    <div className="pt-1 mt-1 border-t border-zinc-100 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() => {
                          setIsModelMenuOpen(false);
                          setIsSettingsOpen(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-700 dark:text-zinc-200 cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5 text-zinc-500" />
                        <span>Ajustes, Provedores & Chaves de API</span>
                      </button>
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>

          {/* Right: AI Quota Indicator + 2-Space Segmented Switch (Assistente | Diagnóstico Visual) + New Chat */}
          <div className="flex items-center shrink-0">
            <div className="flex items-center mr-1.5 sm:mr-2">
              <AIQuotaIndicator
                keyMode={keyMode}
                providerId={activeQuotaProvider}
                apiKey={keyMode === 'custom' ? universalApiKey : undefined}
                customBaseUrl={keyMode === 'custom' ? customBaseUrl : undefined}
                selectedModel={selectedModel}
                isSynced={Boolean(user?.uid)}
                onOpenSettings={() => setIsSettingsOpen(true)}
              />
            </div>

            <LayoutGroup id="ai-assistant-mode-switch">
              <div
                role="tablist"
                aria-label="Modo do Assistente IA"
                className="inline-flex items-center p-0.5 sm:p-1 bg-zinc-100 dark:bg-zinc-900 rounded-full border border-zinc-200/80 dark:border-zinc-800 text-xs font-semibold"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={assistantViewMode === 'chat'}
                  onClick={() => {
                    setAssistantViewMode('chat');
                    setSearchParams((prev) => {
                      const n = new URLSearchParams(prev);
                      n.delete('mode');
                      return n;
                    });
                  }}
                  className={`relative px-3 py-1 rounded-full flex items-center gap-1.5 transition-colors duration-200 text-xs font-semibold cursor-pointer select-none ${
                    assistantViewMode === 'chat'
                      ? 'text-text-primary dark:text-white'
                      : 'text-text-secondary hover:text-text-primary dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {assistantViewMode === 'chat' && (
                    <motion.span
                      layoutId="ai-assistant-mode-pill"
                      transition={modePillTransition}
                      className="absolute inset-0 rounded-full bg-surface dark:bg-zinc-800 shadow-xs ring-1 ring-black/[0.04] dark:ring-white/[0.06]"
                    />
                  )}
                  <BrainCircuit className="w-3.5 h-3.5 text-accent relative z-10" strokeWidth={1.5} />
                  <span className="relative z-10">Assistente</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={assistantViewMode === 'visual'}
                  onClick={() => {
                    setAssistantViewMode('visual');
                    setSearchParams((prev) => {
                      const n = new URLSearchParams(prev);
                      n.set('mode', 'visual');
                      return n;
                    });
                  }}
                  className={`relative px-3 py-1 rounded-full flex items-center gap-1.5 transition-colors duration-200 text-xs font-semibold cursor-pointer select-none ${
                    assistantViewMode === 'visual'
                      ? 'text-text-primary dark:text-white'
                      : 'text-text-secondary hover:text-text-primary dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {assistantViewMode === 'visual' && (
                    <motion.span
                      layoutId="ai-assistant-mode-pill"
                      transition={modePillTransition}
                      className="absolute inset-0 rounded-full bg-surface dark:bg-zinc-800 shadow-xs ring-1 ring-black/[0.04] dark:ring-white/[0.06]"
                    />
                  )}
                  <Scan className="w-3.5 h-3.5 text-indigo-500 relative z-10" />
                  <span className="hidden xs:inline sm:inline relative z-10">Diagnóstico Visual</span>
                  <span className="xs:hidden sm:hidden relative z-10">Visual</span>
                  {visualExams.length > 0 && (
                    <span className="relative z-10 px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[10px] font-mono tabular-nums">
                      {visualExams.length}
                    </span>
                  )}
                </button>
              </div>
            </LayoutGroup>

            <AnimatePresence initial={false}>
              {assistantViewMode === 'chat' && chatMessages.length > 0 && (
                <motion.div
                  key="new-chat-btn"
                  initial={{ opacity: 0, width: 0, scale: 0.92 }}
                  animate={{ opacity: 1, width: 'auto', scale: 1 }}
                  exit={{ opacity: 0, width: 0, scale: 0.92 }}
                  transition={headerActionTransition}
                  className="overflow-hidden shrink-0 flex items-center"
                >
                  <button
                    type="button"
                    onClick={handleNewChat}
                    className="ml-2 p-2 sm:px-3 sm:py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                    title="Nova conversa"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span className="hidden md:inline">Nova</span>
                  </button>
                </motion.div>
              )}

              {assistantViewMode === 'visual' && isDesktop && (
                <motion.div
                  key="visual-inspector-toggle"
                  initial={{ opacity: 0, width: 0, scale: 0.92 }}
                  animate={{ opacity: 1, width: 'auto', scale: 1 }}
                  exit={{ opacity: 0, width: 0, scale: 0.92 }}
                  transition={headerActionTransition}
                  className="overflow-hidden shrink-0 flex items-center"
                >
                  <button
                    type="button"
                    onClick={() => setIsVisualInspectorOpen((prev) => !prev)}
                    aria-expanded={isVisualInspectorOpen}
                    className={`ml-2 p-2 rounded-full flex items-center justify-center transition-colors cursor-pointer border ${
                      isVisualInspectorOpen
                        ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30 hover:bg-indigo-100/80 dark:hover:bg-indigo-500/25'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-800'
                    }`}
                    title={
                      isVisualInspectorOpen
                        ? 'Minimizar Diagnóstico IA'
                        : 'Maximizar Diagnóstico IA'
                    }
                    aria-label={
                      isVisualInspectorOpen
                        ? 'Minimizar Diagnóstico IA'
                        : 'Maximizar Diagnóstico IA'
                    }
                  >
                    {isVisualInspectorOpen ? (
                      <PanelRightClose className="w-4 h-4 shrink-0" />
                    ) : (
                      <PanelRight className="w-4 h-4 shrink-0" />
                    )}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        <div className="flex-1 min-h-0 min-w-0 relative overflow-hidden">
          <AnimatePresence initial={false} mode="sync">
            {assistantViewMode === 'visual' ? (
              <motion.div
                key="visual"
                className="absolute inset-0 flex flex-col min-h-0 min-w-0 overflow-hidden bg-zinc-100 dark:bg-zinc-950"
                initial={{ opacity: 0, x: panelSlideOffset, scale: panelScale, zIndex: 1 }}
                animate={{ opacity: 1, x: 0, scale: 1, zIndex: 1 }}
                exit={{
                  opacity: 0,
                  x: panelSlideOffset,
                  scale: panelScale,
                  zIndex: 0,
                  pointerEvents: 'none',
                }}
                transition={modePanelTransition}
              >
                <RadiologyAIViewer
                  exams={visualExams}
                  onExamsChange={setVisualExams}
                  selectedExamId={activeVisualExamId}
                  onSelectExamId={setActiveVisualExamId}
                  initialPatientId={selectedPatientId}
                  selectedModel={selectedModel}
                  mobileTab={visualMobileTab}
                  onMobileTabChange={setVisualMobileTab}
                  isInspectorOpen={isVisualInspectorOpen}
                  onToggleInspector={() => setIsVisualInspectorOpen((prev) => !prev)}
                  onOpenReportModal={(content, modeLabel) => {
                    setSelectedReportContent(content);
                    setReportModeLabel(modeLabel);
                    setIsReportModalOpen(true);
                  }}
                />
              </motion.div>
            ) : (
              <motion.div
                key="chat"
                className="absolute inset-0 flex flex-col min-h-0 min-w-0 overflow-hidden bg-white dark:bg-zinc-950"
                initial={{ opacity: 0, x: -panelSlideOffset, scale: panelScale, zIndex: 1 }}
                animate={{ opacity: 1, x: 0, scale: 1, zIndex: 1 }}
                exit={{
                  opacity: 0,
                  x: -panelSlideOffset,
                  scale: panelScale,
                  zIndex: 0,
                  pointerEvents: 'none',
                }}
                transition={modePanelTransition}
              >
            {/* Status Banners */}
            {!isOnline && (
              <div className="px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200 shrink-0">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>Você está offline. Conecte-se para enviar novas consultas à IA.</span>
              </div>
            )}

            {isOnline && serverGeminiConfigured === false && !hasAnyProviderConfigured && (
              <div className="px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 shrink-0">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Configure <code className="font-mono tabular-nums">GEMINI_API_KEY</code> no servidor ou adicione uma chave nos ajustes.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="px-3 py-1 rounded-full bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer"
                >
                  Configurar Chave
                </button>
              </div>
            )}

            {/* Empty State vs Active Conversation */}
            {chatMessages.length === 0 ? (
              <div className="flex-1 overflow-y-auto px-4 py-8 flex flex-col items-center justify-center">
                <div className="w-full max-w-2xl mx-auto space-y-6">
                  <div className="text-center space-y-1.5">
                    <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
                      <span className="brand-gradient-text">
                        {`${getGreetingByHour()}, ${formatDentistGreetingName(clinicProfile.dentistName || user?.displayName || '', clinicProfile.gender)}`}
                      </span>
                    </h1>
                    <p className="text-sm text-text-secondary">
                      Como posso ajudar no atendimento hoje?
                    </p>
                  </div>

                  {renderCapsuleComposer(true)}

                  {/* Quick Suggestion Chips */}
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {GEMINI_QUICK_CHIPS.map((chip, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleQuickChip(chip.prompt, chip.deepResearch)}
                        className="px-3 py-1.5 rounded-lg border border-border-subtle bg-surface hover:bg-accent/[0.05] hover:border-accent/40 text-xs font-medium text-text-secondary hover:text-text-primary flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {chip.deepResearch && (
                          <Telescope className="w-3.5 h-3.5 text-accent shrink-0" strokeWidth={1.5} />
                        )}
                        <span>{chip.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Scrollable Message Thread (Fluid borderless Gemini aesthetic) */}
                <div
                  ref={feedContainerRef}
                  onScroll={handleFeedScroll}
                  className="flex-1 overflow-y-auto px-3 sm:px-6 py-6 space-y-7"
                >
                  <div className="max-w-3xl mx-auto space-y-7">
                    {chatMessages.map((msg, idx) => {
                      const isUser = msg.role === 'user';
                      const isLastMessage = idx === chatMessages.length - 1;
                      const isPendingModel =
                        !isUser && msg.text === '' && !msg.isError && !msg.visualExamCard;
                      const isResearchOpen =
                        expandedResearchIdx[idx] ??
                        Boolean(msg.researchSteps?.some((s) => s.status === 'running'));

                      if (isUser) {
                        return (
                          <motion.div
                            key={idx}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="flex justify-end"
                          >
                            <div className="max-w-[85%] sm:max-w-[78%] rounded-2xl rounded-tr-md px-4 py-3 bg-surface-raised text-text-primary text-sm leading-relaxed space-y-2.5">
                              {msg.filePreview && (
                                <div className="rounded-2xl overflow-hidden max-w-xs border border-zinc-200 dark:border-zinc-700">
                                  {msg.fileType === 'stl' && msg.fileBase64 ? (
                                    <div className="h-44">
                                      <STLStageViewer base64={msg.fileBase64} label="Modelo STL" />
                                    </div>
                                  ) : msg.fileType === 'pdf' ? (
                                    <div className="flex items-center gap-2.5 p-2.5 bg-white dark:bg-zinc-900">
                                      <FileText className="w-5 h-5 text-amber-500 shrink-0" />
                                      <span className="text-xs font-bold truncate">
                                        {msg.fileName || 'documento.pdf'}
                                      </span>
                                    </div>
                                  ) : msg.fileType === 'audio' ? (
                                    <div className="p-2.5 bg-white dark:bg-zinc-900">
                                      <audio controls src={msg.filePreview} className="w-full h-9" />
                                    </div>
                                  ) : (
                                    <img
                                      src={msg.filePreview}
                                      alt={msg.fileName || 'Exame'}
                                      className="w-full max-h-56 object-contain bg-black"
                                    />
                                  )}
                                </div>
                              )}

                              {!msg.filePreview && msg.fileName && (
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/80 dark:bg-zinc-900 text-xs font-medium">
                                  <Paperclip className="w-3.5 h-3.5 text-indigo-500" />
                                  <span className="truncate max-w-[220px]">{msg.fileName}</span>
                                </div>
                              )}

                              <p className="whitespace-pre-wrap">{msg.text}</p>
                            </div>
                          </motion.div>
                        );
                      }

                      // Model Message (Fluid borderless Gemini style)
                      return (
                        <motion.div
                          key={idx}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="flex items-start gap-3 sm:gap-4"
                        >
                          <div
                            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                              msg.isError
                                ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                                : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400'
                            }`}
                          >
                            {msg.isError ? (
                              <AlertCircle className="w-4 h-4" strokeWidth={1.5} />
                            ) : (
                              <BrainCircuit className="w-4 h-4" strokeWidth={1.5} />
                            )}
                          </div>

                          <div className="flex-1 min-w-0 space-y-3">
                            {/* Deep Research Progress Accordion */}
                            {msg.isDeepResearch && msg.researchSteps && msg.researchSteps.length > 0 && (
                              <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedResearchIdx((prev) => ({
                                      ...prev,
                                      [idx]: !isResearchOpen,
                                    }))
                                  }
                                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-indigo-900 dark:text-indigo-200 cursor-pointer hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 transition-colors"
                                >
                                  <span className="flex items-center gap-2">
                                    {msg.researchSteps.some((s) => s.status === 'running') ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                                    ) : (
                                      <Telescope className="w-3.5 h-3.5 text-indigo-500" />
                                    )}
                                    <span>
                                      {msg.researchSteps.some((s) => s.status === 'running')
                                        ? 'Pesquisa Profunda em andamento...'
                                        : 'Pesquisa Profunda concluída'}
                                    </span>
                                  </span>
                                  <ChevronDown
                                    className={`w-4 h-4 transition-transform ${
                                      isResearchOpen ? 'rotate-180' : ''
                                    }`}
                                  />
                                </button>

                                {isResearchOpen && (
                                  <div className="px-3.5 pb-3 pt-1 space-y-1.5 border-t border-indigo-200/50 dark:border-indigo-900/40">
                                    {msg.researchSteps.map((step, sIdx) => (
                                      <div
                                        key={sIdx}
                                        className="flex items-center justify-between gap-2 text-xs text-zinc-700 dark:text-zinc-300"
                                      >
                                        <span className="flex items-center gap-2 min-w-0">
                                          {step.status === 'done' ? (
                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                          ) : (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500 shrink-0" />
                                          )}
                                          <span className="truncate">{step.label}</span>
                                        </span>
                                        {step.detail && (
                                          <span className="text-[10px] font-mono tabular-nums text-zinc-500 shrink-0">
                                            {step.detail}
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Loading state before first token */}
                            {isPendingModel ? (
                              <div className="flex items-center gap-2 py-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                                <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                                <span>
                                  {visualProgress
                                    ? visualProgress.label
                                    : msg.isDeepResearch
                                      ? 'Investigando e consolidando fontes...'
                                      : 'Analisando...'}
                                </span>
                                {visualProgress && visualProgress.totalSteps > 1 && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-mono tabular-nums text-[10px]">
                                    {visualProgress.stepIndex}/{visualProgress.totalSteps}
                                  </span>
                                )}
                                <span className="font-mono tabular-nums text-[11px] opacity-70">
                                  {elapsedSeconds}s
                                </span>
                              </div>
                            ) : msg.isError ? (
                              <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 space-y-3">
                                <div className="markdown-body text-rose-900 dark:text-rose-100">
                                  <Markdown remarkPlugins={[remarkGfm]}>{msg.text}</Markdown>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleRetryAt(idx)}
                                    className="px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    Tentar novamente
                                  </button>
                                  {(msg.errorCode === 'MISSING_API_KEY' ||
                                    msg.errorCode === 'INVALID_API_KEY' ||
                                    msg.errorCode === 'RATE_LIMIT') && (
                                    <button
                                      type="button"
                                      onClick={() => setIsSettingsOpen(true)}
                                      className="px-3 py-1.5 rounded-full bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-bold cursor-pointer"
                                    >
                                      Abrir Configurações
                                    </button>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="markdown-body text-zinc-800 dark:text-zinc-100">
                                <Markdown remarkPlugins={[remarkGfm]}>{msg.text}</Markdown>
                                {isLastMessage && isStreamingActive && (
                                  <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-indigo-500 animate-pulse rounded-xs" />
                                )}
                              </div>
                            )}

                            {/* Gemini Canvas-style Visual Exam Redirect Bubble */}
                            {!msg.isError && msg.visualExamCard && (
                              <button
                                type="button"
                                onClick={() => handleOpenVisualExamBubble(msg.visualExamCard!)}
                                className="w-full max-w-md text-left p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-900 hover:border-indigo-400 dark:hover:border-indigo-600 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/25 transition-colors flex items-center gap-3.5 group shadow-xs cursor-pointer"
                              >
                                <div className="w-14 h-14 rounded-xl bg-zinc-950 border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                                  {msg.visualExamCard.isStl || !msg.visualExamCard.thumbnailUrl ? (
                                    <Cuboid className="w-6 h-6 text-indigo-400" />
                                  ) : (
                                    <img
                                      src={msg.visualExamCard.thumbnailUrl}
                                      alt={msg.visualExamCard.title}
                                      className="w-full h-full object-cover"
                                    />
                                  )}
                                </div>

                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 mb-0.5">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                      {msg.visualExamCard.modalityLabel}
                                    </span>
                                    <span className="text-[10px] text-zinc-400">•</span>
                                    <span className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                                      {msg.visualExamCard.findingsCount} achado(s)
                                    </span>
                                  </div>
                                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                    {msg.visualExamCard.title}
                                  </p>
                                  <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 mt-1 flex items-center gap-1 group-hover:underline">
                                    <span>Abrir no Diagnóstico Visual</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  </p>
                                </div>
                              </button>
                            )}

                            {/* Grounding Web Search Links */}
                            {!msg.isError &&
                              msg.links &&
                              msg.links.filter((l) => l.url && l.url.startsWith('http')).length >
                                0 && (
                                <div className="pt-2 space-y-2">
                                  <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
                                    Fontes consultadas
                                  </span>
                                  <div className="flex flex-wrap gap-2">
                                    {msg.links
                                      .filter((l) => l.url && l.url.startsWith('http'))
                                      .map((link, lIdx) => (
                                        <a
                                          key={lIdx}
                                          href={link.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-indigo-400 text-xs font-medium text-zinc-700 dark:text-zinc-300 max-w-[260px] transition-colors"
                                        >
                                          <Globe className="w-3 h-3 text-emerald-500 shrink-0" />
                                          <span className="truncate">{link.title}</span>
                                          <ChevronRight className="w-3 h-3 text-zinc-400 shrink-0" />
                                        </a>
                                      ))}
                                  </div>
                                </div>
                              )}

                            {/* Proposed Clinical Treatments Card */}
                            {!msg.isError &&
                              msg.proposedTreatments &&
                              msg.proposedTreatments.length > 0 && (
                                <div className="p-3.5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200/70 dark:border-indigo-800/50 space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <Stethoscope className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                      <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                                        Plano de Tratamento Sugerido
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedTreatmentItems(msg.proposedTreatments || []);
                                        setIsTreatmentModalOpen(true);
                                      }}
                                      className="px-3 py-1 text-xs font-semibold rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1 cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>Adicionar ao Prontuário</span>
                                    </button>
                                  </div>
                                  <div className="space-y-1.5">
                                    {msg.proposedTreatments.map((t, tIdx) => (
                                      <div
                                        key={tIdx}
                                        className="flex items-center justify-between text-xs py-1.5 px-3 rounded-xl bg-white/90 dark:bg-zinc-900/80 border border-indigo-100 dark:border-indigo-900/40"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                            {t.procedure}
                                          </span>
                                          {t.tooth && (
                                            <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 shrink-0">
                                              Dente {t.tooth}
                                            </span>
                                          )}
                                        </div>
                                        {t.estimatedCost && t.estimatedCost > 0 ? (
                                          <span className="font-mono tabular-nums text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0 ml-2">
                                            R${' '}
                                            {t.estimatedCost.toLocaleString('pt-BR', {
                                              minimumFractionDigits: 2,
                                            })}
                                          </span>
                                        ) : null}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                            {/* Ações de agenda propostas pela IA: dentista confirma antes de valer */}
                            {!msg.isError && msg.proposedAppointmentActions && msg.proposedAppointmentActions.length > 0 && (
                              <div className="p-3.5 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/50 space-y-2">
                                <span className="text-xs font-bold text-emerald-950 dark:text-emerald-200">Ação de agenda sugerida pela IA</span>
                                {msg.proposedAppointmentActions.map((act, aIdx) => (
                                  <div key={aIdx} className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 px-3 rounded-xl bg-white/90 dark:bg-zinc-900/80 border border-emerald-100 dark:border-emerald-900/40">
                                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                      {act.kind === 'schedule' && `Agendar ${act.patientName} em ${act.date} às ${act.time}`}
                                      {act.kind === 'confirm' && `Confirmar presença de ${act.patientName}`}
                                      {act.kind === 'cancel' && `Cancelar próxima consulta de ${act.patientName}`}
                                      {act.kind === 'reschedule' && `Remarcar ${act.patientName} para ${act.novaData} às ${act.novoHorario}`}
                                    </span>
                                    <span className="flex gap-1.5">
                                      <button type="button" onClick={() => void handleProposedAppointmentAction(idx, aIdx, true)} className="px-2.5 py-1 text-[11px] font-semibold rounded-full bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer">Confirmar</button>
                                      <button type="button" onClick={() => void handleProposedAppointmentAction(idx, aIdx, false)} className="px-2.5 py-1 text-[11px] font-semibold rounded-full bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer">Dispensar</button>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Minimalist Gemini Action Footer */}
                            {!msg.isError &&
                              msg.text.trim() !== '' &&
                              !(isLastMessage && isStreamingActive) && (
                                <div className="flex flex-wrap items-center gap-1 pt-1 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyMessage(msg.text, idx)}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-1 transition-colors cursor-pointer"
                                  >
                                    {copiedMsgIdx === idx ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                                        <span className="text-emerald-600 dark:text-emerald-400">
                                          Copiado
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>Copiar</span>
                                      </>
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      const cleanText = msg.text
                                        .replace(/\[ADD_PATIENT:\s*({[\s\S]*?})\]/g, '')
                                        .replace(/\[PROPOSE_TREATMENT:\s*(\[[\s\S]*?\])\]/g, '').replace(/\[SCHEDULE_APPT:\s*{[\s\S]*?}\]/g, '').replace(/\[CONFIRM_APPT:\s*{[\s\S]*?}\]/g, '').replace(/\[CANCEL_OR_RESCHEDULE_APPT:\s*{[\s\S]*?}\]/g, '')
                                        .trim();
                                      setSelectedReportContent(cleanText);
                                      setReportModeLabel(
                                        msg.isDeepResearch ? 'Pesquisa Profunda' : 'Odonto IA'
                                      );
                                      setIsReportModalOpen(true);
                                    }}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-1 transition-colors cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5" />
                                    <span>Laudo PDF</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      const items =
                                        msg.proposedTreatments ||
                                        extractProceduresFromText(msg.text);
                                      setSelectedTreatmentItems(items);
                                      setIsTreatmentModalOpen(true);
                                    }}
                                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-1 transition-colors cursor-pointer"
                                  >
                                    <Stethoscope className="w-3.5 h-3.5" />
                                    <span>Prontuário</span>
                                  </button>

                                  {isLastMessage && !isChatLoading && (
                                    <button
                                      type="button"
                                      onClick={() => handleRetryAt(idx)}
                                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-1 transition-colors cursor-pointer"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      <span>Regenerar</span>
                                    </button>
                                  )}
                                </div>
                              )}
                          </div>
                        </motion.div>
                      );
                    })}
                    <div ref={chatEndRef} />
                  </div>
                </div>

                {/* Bottom Anchored Capsule Composer */}
                <div className="px-3 sm:px-6 pt-2 pb-2.5 md:pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white dark:bg-zinc-950 shrink-0">
                  {renderCapsuleComposer(false)}
                  <p className="text-center text-[10px] text-zinc-400 dark:text-zinc-500 mt-1.5 leading-none">
                    O Odonto IA pode cometer imprecisões. Valide diagnósticos e prescrições clinicamente.
                  </p>
                </div>
              </>
            )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* 3. Settings Modal */}
      <AIAssistantSettings
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        selectedModel={selectedModel}
        setSelectedModel={setSelectedModel}
        keyMode={keyMode}
        setKeyMode={setKeyMode}
        universalApiKey={universalApiKey}
        setUniversalApiKey={setUniversalApiKey}
        detectedProvider={detectedProvider}
        setDetectedProvider={setDetectedProvider}
        customBaseUrl={customBaseUrl}
        setCustomBaseUrl={setCustomBaseUrl}
        serverGeminiConfigured={serverGeminiConfigured}
        responseLength={responseLength}
        setResponseLength={setResponseLength}
        actionPermission={actionPermission}
        setActionPermission={setActionPermission}
        models={MODELS}
      />

      {/* 4. Clinical Report PDF Modal */}
      <ClinicalReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        reportContent={selectedReportContent}
        defaultPatientName={selectedPatient?.name || ''}
        defaultMode={reportModeLabel}
      />

      {/* 5. Treatment to Patient Record Integration Modal */}
      <TreatmentToRecordModal
        isOpen={isTreatmentModalOpen}
        onClose={() => setIsTreatmentModalOpen(false)}
        proposedItems={selectedTreatmentItems}
        defaultPatientId={selectedPatientId}
      />

      {/* 6. Floating Visual Diagnosis Sub-Dock (Apple Music Mini-Player Style) */}
      <AnimatePresence>
        {assistantViewMode === 'visual' && !isDesktop && (
          <motion.div
            key="visual-floating-subdock"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96, pointerEvents: 'none' }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="mobile-floating-dock absolute inset-x-0 px-6 sm:px-10 bottom-1.5 md:bottom-4 z-[55] lg:hidden no-print pointer-events-none transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            <LayoutGroup id="visual-subdock">
              <div
                role="tablist"
                aria-label="Alternar visualização do diagnóstico"
                className="pointer-events-auto max-w-md w-full mx-auto h-[48px] p-[4px] rounded-full bg-white/78 dark:bg-[#1c1a18]/80 backdrop-blur-2xl backdrop-saturate-150 border border-white/80 dark:border-white/[0.14] ring-1 ring-black/[0.06] dark:ring-white/[0.04] shadow-[0_8px_24px_rgba(28,25,23,0.10),0_1px_4px_rgba(28,25,23,0.05),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.12)] flex items-center gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={visualMobileTab === 'canvas'}
                  onClick={() => setVisualMobileTab('canvas')}
                  className={`flex-1 min-w-0 h-full rounded-full flex items-center justify-center gap-2 relative select-none touch-manipulation transition-[color,transform] active:scale-[0.97] cursor-pointer ${
                    visualMobileTab === 'canvas'
                      ? 'text-accent font-medium'
                      : 'text-text-primary/75 hover:text-text-primary dark:text-[#f2ede6]/80 dark:hover:text-[#f2ede6] font-medium'
                  }`}
                >
                  {visualMobileTab === 'canvas' && (
                    <motion.span
                      layoutId="visual-subdock-active-pill"
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 rounded-full bg-white/95 dark:bg-white/[0.14] shadow-[0_1px_4px_rgba(28,25,23,0.08)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.3)] ring-1 ring-black/[0.04] dark:ring-white/[0.08]"
                    />
                  )}
                  <Scan
                    className="w-4 h-4 shrink-0 relative z-10"
                    strokeWidth={visualMobileTab === 'canvas' ? 2 : 1.75}
                  />
                  <span className="text-xs leading-none relative z-10 truncate">
                    Exame Visual
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={visualMobileTab === 'inspector'}
                  onClick={() => setVisualMobileTab('inspector')}
                  className={`flex-1 min-w-0 h-full rounded-full flex items-center justify-center gap-2 relative select-none touch-manipulation transition-[color,transform] active:scale-[0.97] cursor-pointer ${
                    visualMobileTab === 'inspector'
                      ? 'text-accent font-medium'
                      : 'text-text-primary/75 hover:text-text-primary dark:text-[#f2ede6]/80 dark:hover:text-[#f2ede6] font-medium'
                  }`}
                >
                  {visualMobileTab === 'inspector' && (
                    <motion.span
                      layoutId="visual-subdock-active-pill"
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 rounded-full bg-white/95 dark:bg-white/[0.14] shadow-[0_1px_4px_rgba(28,25,23,0.08)] dark:shadow-[0_1px_4px_rgba(0,0,0,0.3)] ring-1 ring-black/[0.04] dark:ring-white/[0.08]"
                    />
                  )}
                  <FileText
                    className="w-4 h-4 shrink-0 relative z-10"
                    strokeWidth={visualMobileTab === 'inspector' ? 2 : 1.75}
                  />
                  <span className="text-xs leading-none relative z-10 truncate">
                    Diagnóstico IA
                  </span>
                  {visualFindingsCount > 0 && (
                    <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-full bg-accent text-white leading-none relative z-10">
                      {visualFindingsCount}
                    </span>
                  )}
                </button>
              </div>
            </LayoutGroup>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AIAssistant;
