import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Send,
  Bot,
  Search,
  Sparkles,
  Loader2,
  MessageSquare,
  ChevronRight,
  Settings,
  Plus,
  History,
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
  Paperclip,
  Upload,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Stage } from '@react-three/drei';
import { STLLoader } from 'three-stdlib';
import * as THREE from 'three';
import { collection, addDoc, query, where, onSnapshot, doc, getDoc } from 'firebase/firestore';

import { useAuth } from '../context/AuthContext';
import { useStorage } from '../context/StorageContext';
import { getDataService } from '../services/storageService';
import { db, auth } from '../firebase';
import { checkServerAIHealth } from '../services/gemini';
import { generateContentRouterStream, estimateMessagesTokens, estimateTokens } from '../services/aiRouter';
import { Patient } from '../types';
import {
  MODELS,
  CLINICAL_PRESETS,
  CHAT_MODES,
  PRIMARY_CHAT_MODES,
  IMAGE_SUB_MODES,
  CLINICAL_SUGGESTIONS,
  ChatMessage,
  ChatSession,
} from '../data/aiPresets';
import {
  compressImageForAI,
  createThumbnailDataUrl,
  parseDicomToJpeg,
  analyzeStlBuffer,
  formatFileSize,
} from '../utils/aiFileUtils';

import {
  AIAssistantSettings,
  ResponseLength,
  PreferredProvider,
} from '../components/AIAssistantSettings';
import { AIAssistantSidebar } from '../components/AIAssistantSidebar';
import { ClinicalReportModal } from '../components/ClinicalReportModal';
import { TreatmentToRecordModal, ProposedProcedureItem } from '../components/TreatmentToRecordModal';
import { RadiologyAIViewer } from '../components/radiology/RadiologyAIViewer';

const MAX_BINARY_FILE_BYTES = 4 * 1024 * 1024; // 4 MB limit for PDF/audio
const MAX_PERSISTED_SESSIONS = 25;

// Inline 3D STL Viewer
const STLViewer: React.FC<{ base64: string }> = ({ base64 }) => {
  const [geometry, setGeometry] = useState<THREE.BufferGeometry | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!base64) return;
    try {
      const binaryString = window.atob(base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const loader = new STLLoader();
      const geom = loader.parse(bytes.buffer);
      geom.computeVertexNormals();
      geom.center();
      setGeometry(geom);
    } catch (e) {
      console.error('Failed to parse inline STL:', e);
      setError(true);
    }
  }, [base64]);

  if (error) {
    return (
      <div className="p-3 text-xs bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300 rounded-xl font-mono">
        Erro ao processar malha STL. Verifique o formato do arquivo 3D.
      </div>
    );
  }

  if (!geometry) {
    return (
      <div className="w-full h-44 flex items-center justify-center bg-zinc-100 dark:bg-zinc-950 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <Loader2 className="w-5 h-5 text-indigo-500 animate-spin" />
      </div>
    );
  }

  return (
    <div className="w-full h-48 sm:h-60 bg-zinc-950 rounded-xl overflow-hidden relative border border-zinc-800 shadow-inner">
      <Canvas camera={{ position: [0, 0, 80], fov: 45 }} gl={{ preserveDrawingBuffer: true }}>
        <ambientLight intensity={0.65} />
        <directionalLight position={[10, 10, 10]} intensity={1.1} />
        <Stage environment="city" intensity={0.4}>
          <mesh geometry={geometry}>
            <meshStandardMaterial color="#ededed" roughness={0.35} metalness={0.15} />
          </mesh>
        </Stage>
        <OrbitControls enableZoom />
      </Canvas>
      <div className="absolute bottom-2.5 left-2.5 bg-black/70 backdrop-blur-md rounded px-2 py-0.5 text-[10px] text-zinc-100 font-bold tracking-wider uppercase">
        Visualização 3D (STL)
      </div>
    </div>
  );
};

export const AIAssistant: React.FC = () => {
  const { user } = useAuth();
  const { storageLocation } = useStorage();
  const [searchParams, setSearchParams] = useSearchParams();

  const [assistantViewMode, setAssistantViewMode] = useState<'chat' | 'image_analysis'>(() => {
    const modeParam = searchParams.get('mode');
    if (modeParam === 'image_analysis' || modeParam === 'image' || modeParam === 'radiology') {
      return 'image_analysis';
    }
    return 'chat';
  });

  useEffect(() => {
    const modeParam = searchParams.get('mode');
    if (modeParam === 'image_analysis' || modeParam === 'image' || modeParam === 'radiology') {
      setAssistantViewMode('image_analysis');
    } else if (modeParam === 'chat') {
      setAssistantViewMode('chat');
    }
  }, [searchParams]);

  // UI Toggles
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isPatientPopoverOpen, setIsPatientPopoverOpen] = useState(false);
  const [patientSearchQuery, setPatientSearchQuery] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [copiedMsgIdx, setCopiedMsgIdx] = useState<number | null>(null);
  const [toast, setToast] = useState<{ text: string; type: 'info' | 'success' | 'error' } | null>(
    null
  );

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
        setServerGeminiConfigured(health.ok ? health.geminiConfigured : null);
      }
    });
    return () => {
      active = false;
    };
  }, [isOnline]);

  // Sessions & Thread State
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [activeMode, setActiveMode] = useState('clinic_general');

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

  // Patient Context
  const [patientsList, setPatientsList] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(
    searchParams.get('patientId') || null
  );
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  useEffect(() => {
    if (!auth.currentUser) return;
    const q = query(collection(db, 'patients'), where('dentistId', '==', auth.currentUser.uid));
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
  }, []);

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

  const filteredPatientsForPopover = useMemo(() => {
    const q = patientSearchQuery.trim().toLowerCase();
    if (!q) return patientsList;
    return patientsList.filter(
      (p) => p.name.toLowerCase().includes(q) || (p.phone && p.phone.includes(q))
    );
  }, [patientsList, patientSearchQuery]);

  // Settings State
  const [selectedModel, setSelectedModel] = useState(
    () => localStorage.getItem('odontoadmin_gemini_model') || 'gemini-2.5-flash'
  );
  const [preferredProvider, setPreferredProvider] = useState<PreferredProvider>(
    () =>
      (localStorage.getItem('odontoadmin_preferred_provider') as PreferredProvider) || 'gemini'
  );
  const [customApiKey, setCustomApiKey] = useState(
    () => localStorage.getItem('odontoadmin_custom_gemini_api_key') || ''
  );
  const [groqApiKey, setGroqApiKey] = useState(
    () => localStorage.getItem('odontoadmin_groq_api_key') || ''
  );
  const [openaiApiKey, setOpenaiApiKey] = useState(
    () => localStorage.getItem('odontoadmin_openai_api_key') || ''
  );
  const [anthropicApiKey, setAnthropicApiKey] = useState(
    () => localStorage.getItem('odontoadmin_anthropic_api_key') || ''
  );
  const [deepseekApiKey, setDeepseekApiKey] = useState(
    () => localStorage.getItem('odontoadmin_deepseek_api_key') || ''
  );
  const [actionPermission, setActionPermission] = useState<'ask' | 'direct'>('ask');
  const [responseLength, setResponseLength] = useState<ResponseLength>(() => {
    const saved = localStorage.getItem('odontoadmin_response_length');
    return saved === 'curta' || saved === 'media' || saved === 'longa' ? saved : 'media';
  });

  useEffect(() => {
    localStorage.setItem('odontoadmin_gemini_model', selectedModel);
  }, [selectedModel]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_preferred_provider', preferredProvider);
  }, [preferredProvider]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_response_length', responseLength);
  }, [responseLength]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_custom_gemini_api_key', customApiKey);
  }, [customApiKey]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_groq_api_key', groqApiKey);
  }, [groqApiKey]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_openai_api_key', openaiApiKey);
  }, [openaiApiKey]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_anthropic_api_key', anthropicApiKey);
  }, [anthropicApiKey]);
  useEffect(() => {
    localStorage.setItem('odontoadmin_deepseek_api_key', deepseekApiKey);
  }, [deepseekApiKey]);

  const hasAnyProviderConfigured =
    serverGeminiConfigured === true ||
    Boolean(customApiKey.trim()) ||
    Boolean(groqApiKey.trim()) ||
    Boolean(openaiApiKey.trim()) ||
    Boolean(deepseekApiKey.trim()) ||
    Boolean(anthropicApiKey.trim());

  const [connectionStatus, setConnectionStatus] = useState<{
    provider: string;
    model: string;
    isFallback: boolean;
  }>({
    provider: 'gemini',
    model: selectedModel,
    isFallback: false,
  });

  // Attached File State
  const [chatFilePreview, setChatFilePreview] = useState<string | null>(null);
  const [chatFileBase64, setChatFileBase64] = useState<string | null>(null);
  const [chatFileMimeType, setChatFileMimeType] = useState<string | null>(null);
  const [fileType, setFileType] = useState<'image' | 'dcm' | 'stl' | 'pdf' | 'audio' | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [stlSummary, setStlSummary] = useState<string | null>(null);
  const [imageType, setImageType] = useState<string>('none');
  const [isProcessingFile, setIsProcessingFile] = useState(false);

  // Modals
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [selectedReportContent, setSelectedReportContent] = useState('');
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

  // Elapsed timer while awaiting first token
  useEffect(() => {
    if (!isChatLoading) {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isChatLoading]);

  // Smart Auto-Scroll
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

  const estimatedTokens = useMemo(
    () => estimateMessagesTokens(chatMessages) + estimateTokens(chatInput),
    [chatMessages, chatInput]
  );

  // Extract proposed procedures from AI text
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

  // Load Session History (merging localStorage + remote Firestore/Drive safely)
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

      if (merged.length > 0 && !activeSessionIdRef.current) {
        const latest = merged[0];
        setActiveSessionId(latest.id);
        setChatMessages(latest.messages || []);
        if (latest.lastMode) setActiveMode(latest.lastMode);
      }
    };

    loadSessionHistory();
    return () => {
      cancelled = true;
    };
  }, [user, storageLocation]);

  // Persist Sessions Safely (called outside React state updaters, never storing giant base64 strings)
  const persistSessions = useCallback(
    async (updatedMessages: ChatMessage[], modeUsed: string) => {
      if (!user) return;

      const firstUserMsg = updatedMessages.find((m) => m.role === 'user');
      const threadTitle = firstUserMsg
        ? firstUserMsg.text.length > 42
          ? `${firstUserMsg.text.substring(0, 42)}...`
          : firstUserMsg.text
        : 'Consulta Clínica';

      const currentId = activeSessionIdRef.current;
      let nextSessions = [...sessionsRef.current];

      // Strip heavy raw base64 and convert image previews to tiny thumbnails
      const sanitizedMessages: ChatMessage[] = await Promise.all(
        updatedMessages.map(async (m) => {
          let smallPreview = m.filePreview || null;
          if (smallPreview && smallPreview.startsWith('data:image/') && smallPreview.length > 40_000) {
            smallPreview = (await createThumbnailDataUrl(smallPreview, 220, 0.65)) || null;
          } else if (smallPreview && smallPreview.startsWith('data:audio/')) {
            smallPreview = null;
          }

          const cleanMsg: ChatMessage = {
            role: m.role,
            text: m.text || '',
            ...(m.mode ? { mode: m.mode } : {}),
            ...(m.isError ? { isError: true } : {}),
            ...(m.errorCode ? { errorCode: m.errorCode } : {}),
            ...(smallPreview ? { filePreview: smallPreview } : {}),
            ...(m.fileType ? { fileType: m.fileType } : {}),
            ...(m.fileName ? { fileName: m.fileName } : {}),
            ...(m.links && m.links.length > 0 ? { links: m.links } : {}),
            ...(m.proposedTreatments && m.proposedTreatments.length > 0
              ? { proposedTreatments: m.proposedTreatments }
              : {}),
          };
          return cleanMsg;
        })
      );

      if (!currentId) {
        const generatedId = `session-${Date.now()}`;
        activeSessionIdRef.current = generatedId;
        setActiveSessionId(generatedId);
        const newSession: ChatSession = {
          id: generatedId,
          title: threadTitle,
          date: new Date().toISOString(),
          messages: sanitizedMessages,
          lastMode: modeUsed,
        };
        nextSessions = [newSession, ...nextSessions];
      } else {
        const exists = nextSessions.some((s) => s.id === currentId);
        if (exists) {
          nextSessions = nextSessions.map((s) =>
            s.id === currentId
              ? {
                  ...s,
                  title: s.title === 'Consulta Clínica' ? threadTitle : s.title,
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
    setImageType('none');
    setActiveMode('clinic_general');
  }, []);

  const handleSelectSession = useCallback((id: string) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsChatLoading(false);
    setIsStreamingActive(false);
    const matched = sessionsRef.current.find((s) => s.id === id);
    if (matched) {
      setActiveSessionId(id);
      activeSessionIdRef.current = id;
      setChatMessages(matched.messages || []);
      if (matched.lastMode) setActiveMode(matched.lastMode);
    }
  }, []);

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

  // Mode helpers
  const isImageMode = (mode: string) =>
    [
      'panoramica',
      'periapical',
      'intraoral',
      'extraoral_photo',
      'extraoral',
      'tomografia',
      'escaneamento',
    ].includes(mode);

  const getActiveParentModeId = (mode: string) =>
    isImageMode(mode) ? 'image_analysis' : mode;

  const handleParentModeChange = (parentModeId: string) => {
    if (parentModeId === 'image_analysis') {
      if (!isImageMode(activeMode)) setActiveMode('panoramica');
    } else {
      setActiveMode(parentModeId);
    }
  };

  // Universal file handler (Upload, Drag-Drop, Clipboard Paste)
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
          setActiveMode('tomografia');
          showToast(`Malha 3D carregada (${result.triangleCount.toLocaleString('pt-BR')} triângulos).`, 'success');
        } else if (lowerName.endsWith('.dcm')) {
          const buf = await file.arrayBuffer();
          const jpeg = await parseDicomToJpeg(buf);
          setFileType('dcm');
          setChatFileMimeType('image/jpeg');
          setChatFilePreview(jpeg.dataUrl);
          setChatFileBase64(jpeg.base64);
          setActiveMode('tomografia');
          showToast(`DICOM convertido para análise (${formatFileSize(jpeg.sizeBytes)}).`, 'success');
        } else if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
          if (file.size > MAX_BINARY_FILE_BYTES) {
            showToast(
              `O PDF (${formatFileSize(file.size)}) excede o limite de 4 MB do servidor.`,
              'error'
            );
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
          setActiveMode('doc_reader');
          showToast(`PDF "${file.name}" anexado.`, 'success');
        } else if (file.type.startsWith('audio/')) {
          if (file.size > MAX_BINARY_FILE_BYTES) {
            showToast(
              `O áudio (${formatFileSize(file.size)}) excede o limite de 4 MB do servidor.`,
              'error'
            );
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
          showToast('Áudio anexado para transcrição e análise.', 'success');
        } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(lowerName)) {
          const compressed = await compressImageForAI(file);
          setFileType('image');
          setChatFileMimeType(compressed.mimeType);
          setChatFilePreview(compressed.dataUrl);
          setChatFileBase64(compressed.base64);

          if (lowerName.includes('panoramica') || lowerName.includes('pan')) {
            setActiveMode('panoramica');
          } else if (lowerName.includes('peri')) {
            setActiveMode('periapical');
          } else if (lowerName.includes('extra') || lowerName.includes('hof')) {
            setActiveMode('extraoral');
          } else if (!isImageMode(activeMode)) {
            setActiveMode('intraoral');
          }
          showToast(
            `Imagem otimizada (${compressed.width}×${compressed.height}, ${formatFileSize(compressed.sizeBytes)}).`,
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
    [activeMode, showToast]
  );

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      processAttachedFile(file);
    }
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
    setImageType('none');
  };

  // Voice Dictation (non-blocking toast instead of window.alert)
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const startListening = async () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('Seu navegador não suporta ditado por voz (Web Speech API).', 'error');
      return;
    }

    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e: any) {
      showToast(
        e?.name === 'NotAllowedError'
          ? 'Permissão de microfone negada. Habilite nas configurações do navegador.'
          : 'Não foi possível acessar o microfone.',
        'error'
      );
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
            const trimmedPrev = prev ? prev.trim() : '';
            return trimmedPrev ? `${trimmedPrev} ${finalTranscript.trim()}` : finalTranscript.trim();
          });
        }
      };
      rec.onerror = (e: any) => {
        if (e.error === 'not-allowed') {
          showToast('Permissão de microfone negada.', 'error');
        }
        setIsListening(false);
      };
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
    }
    setIsListening(false);
  };

  // Accurate, honest error formatter
  const formatErrorInfo = (error: any): { text: string; code: string } => {
    const msg = error instanceof Error ? error.message : String(error);
    const status = (error as any)?.status;
    const code = (error as any)?.code || '';

    if (code === 'OFFLINE' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return {
        code: 'OFFLINE',
        text: '📡 **Você está offline:** Conecte-se à internet para enviar consultas à inteligência artificial.',
      };
    }

    if (code === 'MISSING_API_KEY' || status === 401 || code === 'INVALID_API_KEY') {
      return {
        code: code || 'MISSING_API_KEY',
        text: `🔑 **Chave de API inválida ou ausente:** ${msg}`,
      };
    }

    if (status === 413 || code === 'PAYLOAD_TOO_LARGE') {
      return {
        code: 'PAYLOAD_TOO_LARGE',
        text: '📦 **Arquivo muito grande (413):** O anexo excede o limite de 4,5 MB do servidor Vercel. Reduza o tamanho do arquivo e tente novamente.',
      };
    }

    if (status === 504 || code === 'TIMEOUT_ERROR' || msg.toLowerCase().includes('timeout')) {
      return {
        code: 'TIMEOUT_ERROR',
        text: '⏱️ **Tempo de resposta esgotado (504):** O servidor demorou para responder. Tente novamente ou use o modelo Gemini 2.5 Flash.',
      };
    }

    if (status === 429 || code === 'RATE_LIMIT' || msg.toLowerCase().includes('quota')) {
      return {
        code: 'RATE_LIMIT',
        text: '🚦 **Limite de requisições atingido (429):** Aguarde alguns instantes ou configure uma chave própria nas Configurações da IA.',
      };
    }

    if (status === 400 || code === 'INVALID_REQUEST') {
      return {
        code: 'INVALID_REQUEST',
        text: `⚠️ **Requisição inválida (400):** ${msg}`,
      };
    }

    if (status === 503 || msg.includes('503')) {
      return {
        code: 'SERVICE_UNAVAILABLE',
        text: '🔌 **Serviço temporariamente indisponível (503):** Tente novamente em alguns instantes.',
      };
    }

    if (
      msg.includes('Failed to fetch') ||
      msg.includes('NetworkError') ||
      code === 'NETWORK_ERROR'
    ) {
      return {
        code: 'NETWORK_ERROR',
        text: '📡 **Erro de rede:** Não foi possível alcançar `/api/gemini`. Verifique sua conexão ou o deploy no Vercel.',
      };
    }

    return {
      code: code || 'AI_ERROR',
      text: `❌ **Erro ao processar consulta:** ${msg}`,
    };
  };

  // Core send/retry pipeline
  const executeInference = useCallback(
    async (
      baseHistory: ChatMessage[],
      userMsgObj: ChatMessage,
      modeToUse: string
    ) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const signal = controller.signal;

      isUserNearBottomRef.current = true;
      const messagesWithPendingModel: ChatMessage[] = [
        ...baseHistory,
        userMsgObj,
        { role: 'model', text: '', mode: modeToUse },
      ];
      setChatMessages(messagesWithPendingModel);
      setIsChatLoading(true);
      setIsStreamingActive(false);

      // Build clinical system context
      const currentPresetPrompt =
        CLINICAL_PRESETS[modeToUse] || CLINICAL_PRESETS.clinic_general;
      let systemContext = `CONTEXTO CLÍNICO [${modeToUse}]:\n${currentPresetPrompt}\n`;

      if (userMsgObj.fileType === 'image' && imageType !== 'none') {
        systemContext += `\n[TIPO DE IMAGEM ANEXADA]: ${imageType}. Indique brevemente as normalidades, evidencie anormalidades e sugira condutas adequadas.\n`;
      }

      if (selectedPatient) {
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
        if (anamnesisObj.bleedingDisorders)
          conditions.push('Distúrbio de coagulação / Risco hemorrágico');
        if (anamnesisObj.pregnancy) conditions.push('Gestante');
        if (anamnesisObj.asthma) conditions.push('Asma');
        if (anamnesisObj.anesthesiaReaction)
          conditions.push('Histórico de reação a anestésicos locais');
        if (anamnesisObj.medications) conditions.push(`Medicamentos: ${anamnesisObj.medications}`);

        systemContext +=
          `\n[PACIENTE VINCULADO]:\n` +
          `• Nome: ${selectedPatient.name}\n` +
          `• Idade: ${age} anos | Sexo: ${selectedPatient.sex || 'Não informado'}\n` +
          `• Alergias: ${selectedPatient.allergies || anamnesisObj.allergies || 'Nenhuma alergia conhecida'}\n` +
          `• Condições Sistêmicas: ${conditions.length > 0 ? conditions.join(', ') : 'Nenhuma alteração relatada'}\n` +
          `• Risco ASA: ${selectedPatient.asaScore || 'ASA I'}\n`;

        if (selectedPatient.treatmentProposals) {
          try {
            const proposals = JSON.parse(selectedPatient.treatmentProposals);
            if (Array.isArray(proposals) && proposals.length > 0) {
              systemContext +=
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

        systemContext +=
          `Cruze as recomendações clínicas e farmacológicas com os dados acima e alerte explicitamente sobre qualquer contraindicação.\n`;
      }

      if (actionPermission === 'direct') {
        systemContext += `\n[PERMISSÃO]: Pode sugerir automações imediatas de cadastro de pacientes.`;
      }
      systemContext += `\n[AUTO-CADASTRO]: Se solicitado cadastrar paciente, inclua ao final: [ADD_PATIENT: {"name": "...", "phone": "...", "observations": "..."}]`;
      systemContext += `\n[PLANO-TRATAMENTO]: Se sugerir procedimentos específicos, inclua ao final: [PROPOSE_TREATMENT: [{"procedure": "Nome", "tooth": "16", "estimatedCost": 250, "description": "Motivo"}]]`;

      if (responseLength === 'curta') {
        systemContext += `\n[EXTENSÃO]: CURTA e OBJETIVA. Resposta enxuta, direta ao ponto clínico.`;
      } else if (responseLength === 'longa') {
        systemContext += `\n[EXTENSÃO]: LONGA e DETALHADA. Análise minuciosa com diagnósticos diferenciais, passo a passo e considerações anatômicas.`;
      } else {
        systemContext += `\n[EXTENSÃO]: MÉDIA (Equilibrada). Clara, prática e estruturada em tópicos.`;
      }

      const searchLinks: { title: string; url: string }[] = [];

      // Prepare current turn parts (STL sends metadata summary instead of invalid application/sla inlineData)
      const userPromptText =
        userMsgObj.stlSummary
          ? `${userMsgObj.text}\n\n[METADADOS DO MODELO 3D STL]: ${userMsgObj.stlSummary}`
          : userMsgObj.text || 'Analise o anexo conforme sua competência odontológica.';

      const currentTurnParts: any[] = [{ text: userPromptText }];
      if (
        userMsgObj.fileBase64 &&
        userMsgObj.fileMimeType &&
        userMsgObj.fileType !== 'stl'
      ) {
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

      const apiKeys: Record<string, string> = {
        groq: groqApiKey,
        openai: openaiApiKey,
        deepseek: deepseekApiKey,
        anthropic: anthropicApiKey,
        gemini: customApiKey || 'default',
        geminiModel: selectedModel || 'gemini-2.5-flash',
      };

      // Respect preferredProvider (except Web Search / PDF / Audio which require Gemini)
      const requiresGemini =
        modeToUse === 'web_search' ||
        userMsgObj.fileType === 'pdf' ||
        userMsgObj.fileType === 'audio';

      const providersPriority: string[] = [];
      if (!requiresGemini && preferredProvider !== 'gemini' && apiKeys[preferredProvider]?.trim()) {
        providersPriority.push(preferredProvider);
      }
      providersPriority.push('gemini');

      const extraConfig: any = {};
      if (modeToUse === 'web_search') {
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

        for await (const chunk of stream) {
          if (signal.aborted) break;

          if (chunk.meta) {
            setConnectionStatus({
              model: chunk.meta.modelUsed || selectedModel,
              isFallback: Boolean(chunk.meta.isFallback),
              provider: chunk.meta.provider || 'gemini',
            });
          }

          if (chunk.groundingMetadata?.groundingChunks) {
            for (const c of chunk.groundingMetadata.groundingChunks) {
              const uri = c?.web?.uri;
              if (uri && !searchLinks.some((sl) => sl.url === uri)) {
                searchLinks.push({
                  title: c.web.title || 'Fonte Web',
                  url: uri,
                });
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
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setIsChatLoading(false);
          setIsStreamingActive(false);
          abortControllerRef.current = null;

          const errInfo = formatErrorInfo(err);
          const errorMessages: ChatMessage[] = [
            ...baseHistory,
            userMsgObj,
            {
              role: 'model',
              text: errInfo.text,
              isError: true,
              errorCode: errInfo.code,
              mode: modeToUse,
            },
          ];
          setChatMessages(errorMessages);
          await persistSessions(errorMessages, modeToUse);
          return;
        }
      } finally {
        setIsChatLoading(false);
        setIsStreamingActive(false);
        abortControllerRef.current = null;
      }

      // Finalize response (whether completed or stopped early by user)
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
              patientData.observations || 'Cadastrado via IA Assistente OdontoAdmin.',
            status: 'Controlado',
            source: 'IA Copilot OdontoAdmin',
            createdAt: new Date().toISOString(),
          });
          actionExecutedText = `\n\n*(Paciente **${patientData.name}** cadastrado no sistema com sucesso.)*`;
          finalBotMessage = finalBotMessage.replace(patientRegex, '').trim();
        } catch (e) {
          console.error('Erro ao cadastrar paciente via tag da IA:', e);
        }
      }

      const proposedTreatments = extractProceduresFromText(finalBotMessage);
      const treatmentRegex = /\[PROPOSE_TREATMENT:\s*(\[[\s\S]*?\])\]/;
      if (treatmentRegex.test(finalBotMessage)) {
        finalBotMessage = finalBotMessage.replace(treatmentRegex, '').trim();
      }

      const completedModelMsg: ChatMessage = {
        role: 'model',
        text: finalBotMessage + actionExecutedText,
        mode: modeToUse,
        ...(searchLinks.length > 0 ? { links: searchLinks } : {}),
        ...(proposedTreatments.length > 0 ? { proposedTreatments } : {}),
      };

      const finalizedHistory = [...baseHistory, userMsgObj, completedModelMsg];
      setChatMessages(finalizedHistory);
      await persistSessions(finalizedHistory, modeToUse);
    },
    [
      actionPermission,
      anthropicApiKey,
      customApiKey,
      deepseekApiKey,
      extractProceduresFromText,
      groqApiKey,
      imageType,
      openaiApiKey,
      persistSessions,
      preferredProvider,
      responseLength,
      selectedModel,
      selectedPatient,
    ]
  );

  const handleStopGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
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
      mode: activeMode,
    };

    const historySnapshot = [...chatMessages];
    removeAttachedFile();

    await executeInference(historySnapshot, userMsgObj, activeMode);
  };

  const handleQuickSuggestion = async (text: string, mode: string) => {
    if (isChatLoading || isStreamingActive) return;
    setActiveMode(mode);
    const userMsgObj: ChatMessage = {
      role: 'user',
      text,
      mode,
    };
    await executeInference([...chatMessages], userMsgObj, mode);
  };

  const handleRetryAt = async (errorIndex: number) => {
    if (isChatLoading || isStreamingActive) return;
    // Find the preceding user message
    let userIdx = errorIndex - 1;
    while (userIdx >= 0 && chatMessages[userIdx].role !== 'user') {
      userIdx--;
    }
    if (userIdx < 0) return;
    const userMsg = chatMessages[userIdx];
    const baseHistory = chatMessages.slice(0, userIdx);
    const modeToUse = userMsg.mode || activeMode;
    await executeInference(baseHistory, userMsg, modeToUse);
  };

  const handleCopyMessage = (text: string, idx: number) => {
    const clean = text
      .replace(/\[ADD_PATIENT:\s*({[\s\S]*?})\]/g, '')
      .replace(/\[PROPOSE_TREATMENT:\s*(\[[\s\S]*?\])\]/g, '')
      .trim();
    navigator.clipboard.writeText(clean);
    setCopiedMsgIdx(idx);
    setTimeout(() => {
      setCopiedMsgIdx((prev) => (prev === idx ? null : prev));
    }, 2000);
  };

  const currentActiveSession = sessions.find((s) => s.id === activeSessionId);

  // Header status label
  const statusBadge = useMemo(() => {
    if (!isOnline) {
      return { dot: 'bg-rose-500', text: 'Offline' };
    }
    if (serverGeminiConfigured === false && !hasAnyProviderConfigured) {
      return { dot: 'bg-rose-500', text: 'Chave não configurada' };
    }
    if (connectionStatus.isFallback) {
      return { dot: 'bg-amber-500', text: `Contingência · ${connectionStatus.model}` };
    }
    if (preferredProvider !== 'gemini') {
      return { dot: 'bg-emerald-500', text: `${preferredProvider.toUpperCase()} · ${connectionStatus.model}` };
    }
    return {
      dot: 'bg-emerald-500',
      text: customApiKey.trim()
        ? `Chave Própria · ${selectedModel}`
        : selectedModel,
    };
  }, [
    isOnline,
    serverGeminiConfigured,
    hasAnyProviderConfigured,
    connectionStatus,
    preferredProvider,
    customApiKey,
    selectedModel,
  ]);

  return (
    <div
      className="flex h-full w-full overflow-hidden relative bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200"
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
                Solte o exame ou documento aqui
              </p>
              <p className="text-xs text-zinc-500">
                Imagens, Radiografias, PDFs, DICOM (.dcm) ou malhas 3D (.stl)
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
            className={`fixed bottom-24 right-4 sm:right-6 z-50 px-4 py-2.5 rounded-xl shadow-lg border text-xs font-semibold flex items-center gap-2 backdrop-blur-md ${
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
      {assistantViewMode === 'chat' && (
        <AIAssistantSidebar
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelectSession={handleSelectSession}
          onDeleteSession={handleDeleteSession}
          onNewChat={handleNewChat}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
        />
      )}

      {/* 2. Main Workstation Portal */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative">
        {/* Unified Clean Header */}
        <header className="h-14 border-b border-zinc-200 dark:border-zinc-800 px-3 sm:px-5 flex items-center justify-between bg-zinc-50/70 dark:bg-zinc-950/40 shrink-0 select-none gap-2">
          {/* Left: Sidebar Toggle + Title + Connection Status */}
          <div className="flex items-center gap-2 min-w-0">
            {assistantViewMode === 'chat' && (
              <button
                type="button"
                onClick={() => setIsSidebarOpen((prev) => !prev)}
                className="p-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                title="Histórico de conversas"
                aria-label="Alternar histórico de conversas"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}

            <div className="min-w-0 flex flex-col justify-center">
              <h2 className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-zinc-100 truncate max-w-[120px] sm:max-w-[220px] md:max-w-[280px] leading-tight">
                {assistantViewMode === 'image_analysis'
                  ? 'Negatoscópio RX IA'
                  : currentActiveSession
                    ? currentActiveSession.title
                    : 'Nova Consulta'}
              </h2>
              <div className="hidden sm:flex items-center gap-1.5 mt-0.5 text-[10px] text-zinc-500 dark:text-zinc-400 font-mono leading-none">
                {assistantViewMode === 'image_analysis' ? (
                  <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Análise Radiográfica Multimodal
                  </span>
                ) : (
                  <>
                    <span className="flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dot}`} />
                      <span className="truncate max-w-[180px]">{statusBadge.text}</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>~{estimatedTokens > 1000 ? `${(estimatedTokens / 1000).toFixed(1)}k` : estimatedTokens} tok</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Center Mode Switch */}
          <div className="inline-flex items-center p-0.5 sm:p-1 bg-zinc-200/70 dark:bg-zinc-800/90 rounded-xl border border-zinc-300/70 dark:border-zinc-700/80 text-xs font-semibold shrink-0">
            <button
              type="button"
              onClick={() => {
                setAssistantViewMode('chat');
                setSearchParams((prev) => {
                  const n = new URLSearchParams(prev);
                  n.delete('mode');
                  return n;
                });
              }}
              className={`px-2.5 sm:px-3 py-1 rounded-lg flex items-center gap-1.5 transition-all text-xs cursor-pointer ${
                assistantViewMode === 'chat'
                  ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs font-bold'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span className="hidden xs:inline sm:inline">Chat</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAssistantViewMode('image_analysis');
                setSearchParams((prev) => {
                  const n = new URLSearchParams(prev);
                  n.set('mode', 'image_analysis');
                  return n;
                });
              }}
              className={`px-2.5 sm:px-3 py-1 rounded-lg flex items-center gap-1.5 transition-all text-xs cursor-pointer ${
                assistantViewMode === 'image_analysis'
                  ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs font-bold'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Scan className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
              <span>RX IA</span>
            </button>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1.5 shrink-0 relative">
            {assistantViewMode === 'chat' && (
              <>
                <button
                  type="button"
                  onClick={() => setIsPatientPopoverOpen((prev) => !prev)}
                  className={`px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    selectedPatient
                      ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                      : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                  title="Vincular paciente ao contexto clínico"
                >
                  <User className="w-3.5 h-3.5" />
                  <span className="hidden md:inline max-w-[110px] truncate">
                    {selectedPatient ? selectedPatient.name.split(' ')[0] : 'Paciente'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleNewChat}
                  className="p-2 sm:px-2.5 sm:py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 rounded-xl font-bold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                  title="Nova consulta"
                >
                  <Plus className="w-4 h-4" />
                  <span className="hidden lg:inline">Nova</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="p-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
              title="Ajustes da IA"
              aria-label="Ajustes da IA"
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Patient Selector Popover */}
            <AnimatePresence>
              {isPatientPopoverOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsPatientPopoverOpen(false)}
                  />
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.97 }}
                    className="absolute right-0 top-12 w-72 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl z-50 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-zinc-800 dark:text-zinc-100">
                        Vincular Paciente ao Chat
                      </span>
                      {selectedPatient && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPatientId(null);
                            setSearchParams((prev) => {
                              const n = new URLSearchParams(prev);
                              n.delete('patientId');
                              return n;
                            });
                            setIsPatientPopoverOpen(false);
                          }}
                          className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          Desvincular
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={patientSearchQuery}
                        onChange={(e) => setPatientSearchQuery(e.target.value)}
                        placeholder="Buscar paciente..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 focus:outline-none focus:border-indigo-500 text-zinc-800 dark:text-zinc-100"
                        autoFocus
                      />
                    </div>

                    <div className="max-h-52 overflow-y-auto space-y-1 hide-scrollbar">
                      {filteredPatientsForPopover.length === 0 ? (
                        <p className="text-center py-4 text-xs text-zinc-400">
                          Nenhum paciente encontrado.
                        </p>
                      ) : (
                        filteredPatientsForPopover.map((p) => {
                          const isSel = p.id === selectedPatientId;
                          return (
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
                                setIsPatientPopoverOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-2 rounded-xl text-xs transition-colors flex items-center justify-between cursor-pointer ${
                                isSel
                                  ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-bold'
                                  : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200'
                              }`}
                            >
                              <span className="truncate">{p.name}</span>
                              {p.allergies && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 shrink-0 ml-2">
                                  Alergia
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </header>

        {assistantViewMode === 'image_analysis' ? (
          <RadiologyAIViewer initialPatientId={searchParams.get('patientId')} />
        ) : (
          <>
            {/* Conditional Patient Safety Banner (only shown when a patient is linked) */}
            {selectedPatient && (
              <div className="px-4 py-2 bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-200/70 dark:border-indigo-900/50 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <span className="flex items-center gap-1.5 font-bold text-indigo-900 dark:text-indigo-200">
                    <User className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span className="truncate">{selectedPatient.name}</span>
                  </span>
                  {selectedPatient.allergies && (
                    <span className="text-[11px] bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-bold px-2 py-0.5 rounded-md">
                      Alergia: {selectedPatient.allergies}
                    </span>
                  )}
                  {selectedPatient.asaScore && selectedPatient.asaScore !== 'ASA I' && (
                    <span className="text-[11px] bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold px-2 py-0.5 rounded-md">
                      {selectedPatient.asaScore}
                    </span>
                  )}
                </div>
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
                  className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" /> Desvincular
                </button>
              </div>
            )}

            {/* Offline or Unconfigured AI Actionable Banners */}
            {!isOnline && (
              <div className="px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200 shrink-0">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>
                  Você está sem conexão. Consultas à IA exigem internet, mas seu histórico local permanece disponível.
                </span>
              </div>
            )}

            {isOnline && serverGeminiConfigured === false && !hasAnyProviderConfigured && (
              <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 shrink-0">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    Nenhuma chave de API configurada no servidor Vercel (<code className="font-mono">GEMINI_API_KEY</code>). Adicione sua chave nos ajustes para ativar a IA.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer transition-colors"
                >
                  Configurar Chave
                </button>
              </div>
            )}

            {/* Message Feed */}
            <div
              ref={feedContainerRef}
              onScroll={handleFeedScroll}
              className="flex-1 overflow-y-auto px-3 sm:px-6 py-5 space-y-5 bg-zinc-50/40 dark:bg-zinc-950/20"
            >
              {chatMessages.length === 0 ? (
                <div className="max-w-2xl mx-auto py-6 sm:py-12 text-center space-y-6 flex flex-col justify-center items-center min-h-full">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shadow-xs border border-indigo-200/70 dark:border-indigo-500/20">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-base sm:text-lg font-extrabold text-zinc-900 dark:text-zinc-100 tracking-tight">
                      Como posso apoiar seu atendimento hoje?
                    </h3>
                    <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
                      Tire dúvidas clínicas, pesquise resoluções do CFO/CRO na web ou envie radiografias, PDFs, DICOM e malhas .STL (arraste ou cole com Ctrl+V).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full text-left">
                    {CLINICAL_SUGGESTIONS.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleQuickSuggestion(s.text, s.mode)}
                        className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-indigo-50/40 dark:hover:bg-zinc-800/80 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer group shadow-xs"
                      >
                        <span className="text-[10px] uppercase font-bold text-indigo-600 dark:text-indigo-400 tracking-wider block mb-1">
                          {s.tag}
                        </span>
                        <p className="text-xs sm:text-[13px] font-semibold text-zinc-700 dark:text-zinc-200 leading-snug group-hover:text-zinc-950 dark:group-hover:text-white">
                          {s.text}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="max-w-3xl mx-auto space-y-5">
                  {chatMessages.map((msg, idx) => {
                    const isUser = msg.role === 'user';
                    const isLastMessage = idx === chatMessages.length - 1;
                    const isPendingModel = !isUser && msg.text === '' && !msg.isError;

                    return (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        className={`flex gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
                      >
                        <div
                          className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs mt-0.5 ${
                            isUser
                              ? 'bg-zinc-200/80 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                              : msg.isError
                                ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400'
                                : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-500/20'
                          }`}
                        >
                          {isUser ? (
                            <User className="w-4 h-4 sm:w-5 sm:h-5" />
                          ) : msg.isError ? (
                            <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5" />
                          ) : (
                            <Bot className="w-4 h-4 sm:w-5 sm:h-5" />
                          )}
                        </div>

                        <div className={`flex-1 min-w-0 ${isUser ? 'flex flex-col items-end' : ''}`}>
                          {!isUser && msg.mode && !msg.isError && (
                            <div className="text-[10px] text-indigo-600 dark:text-indigo-400 uppercase font-bold tracking-wider mb-1 select-none">
                              {CHAT_MODES.find((m) => m.id === msg.mode)?.name || 'Assistente Clínico'}
                            </div>
                          )}

                          <div
                            className={`rounded-2xl text-sm leading-relaxed shadow-xs border ${
                              isUser
                                ? 'max-w-[88%] sm:max-w-[80%] px-4 py-3 bg-indigo-600 text-white rounded-tr-sm border-indigo-600 font-medium'
                                : msg.isError
                                  ? 'w-full px-4 py-3.5 bg-rose-50/80 dark:bg-rose-950/30 text-rose-900 dark:text-rose-100 rounded-tl-sm border-rose-200 dark:border-rose-800/70'
                                  : 'w-full px-4 py-3.5 sm:px-5 sm:py-4 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 rounded-tl-sm border-zinc-200/80 dark:border-zinc-800'
                            }`}
                          >
                            {/* Attached File Preview in User Bubble */}
                            {isUser && msg.filePreview && (
                              <div className="mb-3 rounded-xl overflow-hidden max-w-sm border border-white/20">
                                {msg.fileType === 'stl' && msg.fileBase64 ? (
                                  <STLViewer base64={msg.fileBase64} />
                                ) : msg.fileType === 'pdf' ? (
                                  <div className="flex items-center gap-2.5 p-2.5 bg-white/15 rounded-xl text-white">
                                    <FileText className="w-5 h-5 shrink-0" />
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-bold truncate">
                                        {msg.fileName || 'documento.pdf'}
                                      </p>
                                      <p className="text-[10px] opacity-80">Documento PDF anexo</p>
                                    </div>
                                  </div>
                                ) : msg.fileType === 'audio' ? (
                                  <div className="bg-white/15 p-2.5 rounded-xl space-y-1.5">
                                    <span className="text-[10px] font-bold uppercase flex items-center gap-1 opacity-90">
                                      <Mic className="w-3.5 h-3.5" /> Áudio Clínico
                                    </span>
                                    <audio controls src={msg.filePreview} className="w-full h-9" />
                                  </div>
                                ) : (
                                  <img
                                    src={msg.filePreview}
                                    alt={msg.fileName || 'Exame Clínico'}
                                    className="w-full h-auto max-h-64 object-contain bg-zinc-950"
                                  />
                                )}
                              </div>
                            )}

                            {/* User Bubble Attachment Metadata fallback (if history stripped raw audio/stl) */}
                            {isUser && !msg.filePreview && msg.fileName && (
                              <div className="mb-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 text-xs">
                                <Paperclip className="w-3.5 h-3.5" />
                                <span className="truncate max-w-[220px]">{msg.fileName}</span>
                              </div>
                            )}

                            {isUser ? (
                              <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.text}</p>
                            ) : isPendingModel ? (
                              <div className="flex items-center gap-2.5 py-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                                <Loader2 className="w-4 h-4 animate-spin text-indigo-500 shrink-0" />
                                <span>
                                  {msg.mode === 'web_search'
                                    ? 'Pesquisando fontes na web...'
                                    : isImageMode(msg.mode || '')
                                      ? 'Analisando exame odontológico...'
                                      : 'Gerando resposta clínica...'}
                                </span>
                                <span className="ml-auto font-mono text-[11px] text-zinc-400">
                                  {elapsedSeconds}s
                                </span>
                              </div>
                            ) : (
                              <div className="markdown-body text-zinc-800 dark:text-zinc-100">
                                <Markdown remarkPlugins={[remarkGfm]}>{msg.text}</Markdown>
                                {isLastMessage && isStreamingActive && (
                                  <span className="inline-block w-1.5 h-4 ml-1 align-middle bg-indigo-500 animate-pulse rounded-xs" />
                                )}
                              </div>
                            )}

                            {/* Error Recovery Actions */}
                            {!isUser && msg.isError && (
                              <div className="mt-3 pt-2.5 border-t border-rose-200/70 dark:border-rose-800/50 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleRetryAt(idx)}
                                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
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
                                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-bold hover:bg-rose-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                  >
                                    Abrir Configurações
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Grounding Web Search Links */}
                            {!isUser &&
                              !msg.isError &&
                              msg.links &&
                              msg.links.filter((l) => l.url && l.url.startsWith('http')).length >
                                0 && (
                                <div className="mt-4 pt-3.5 border-t border-zinc-200 dark:border-zinc-800">
                                  <h4 className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2">
                                    Fontes Encontradas
                                  </h4>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                    {msg.links
                                      .filter((l) => l.url && l.url.startsWith('http'))
                                      .map((link, lIdx) => (
                                        <a
                                          key={lIdx}
                                          href={link.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="p-2.5 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-indigo-400 rounded-xl flex items-center gap-2 min-w-0 transition-colors"
                                        >
                                          <Globe className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                          <div className="min-w-0 flex-1">
                                            <p className="font-bold text-zinc-800 dark:text-zinc-200 truncate leading-tight">
                                              {link.title}
                                            </p>
                                            <p className="text-[10px] text-zinc-400 truncate font-mono">
                                              {link.url}
                                            </p>
                                          </div>
                                          <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                        </a>
                                      ))}
                                  </div>
                                </div>
                              )}

                            {/* Proposed Clinical Treatments Card */}
                            {!isUser &&
                              !msg.isError &&
                              msg.proposedTreatments &&
                              msg.proposedTreatments.length > 0 && (
                                <div className="mt-4 p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60 space-y-2.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <Stethoscope className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                      <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                                        Tratamento Sugerido pela IA
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedTreatmentItems(msg.proposedTreatments || []);
                                        setIsTreatmentModalOpen(true);
                                      }}
                                      className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5 transition-colors cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>Adicionar ao Prontuário</span>
                                    </button>
                                  </div>
                                  <div className="space-y-1.5">
                                    {msg.proposedTreatments.map((t, tIdx) => (
                                      <div
                                        key={tIdx}
                                        className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-white/90 dark:bg-zinc-900/80 border border-indigo-100 dark:border-indigo-900/40"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                            {t.procedure}
                                          </span>
                                          {t.tooth && (
                                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 shrink-0">
                                              Dente {t.tooth}
                                            </span>
                                          )}
                                        </div>
                                        {t.estimatedCost && t.estimatedCost > 0 ? (
                                          <span className="font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0 ml-2">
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

                            {/* Model Action Footer */}
                            {!isUser &&
                              !msg.isError &&
                              msg.text.trim() !== '' &&
                              !(isLastMessage && isStreamingActive) && (
                                <div className="mt-3.5 pt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800 text-xs">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const cleanText = msg.text
                                          .replace(/\[ADD_PATIENT:\s*({[\s\S]*?})\]/g, '')
                                          .replace(/\[PROPOSE_TREATMENT:\s*(\[[\s\S]*?\])\]/g, '')
                                          .trim();
                                        setSelectedReportContent(cleanText);
                                        setIsReportModalOpen(true);
                                      }}
                                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 transition-colors cursor-pointer"
                                    >
                                      <FileText className="w-3.5 h-3.5 text-indigo-500" />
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
                                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 transition-colors cursor-pointer"
                                    >
                                      <Stethoscope className="w-3.5 h-3.5 text-emerald-500" />
                                      <span>Prontuário</span>
                                    </button>

                                    {isLastMessage && !isChatLoading && (
                                      <button
                                        type="button"
                                        onClick={() => handleRetryAt(idx)}
                                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 transition-colors cursor-pointer"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        <span>Regenerar</span>
                                      </button>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleCopyMessage(msg.text, idx)}
                                    className="px-2 py-1 rounded-lg text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1 transition-colors cursor-pointer"
                                    title="Copiar resposta"
                                  >
                                    {copiedMsgIdx === idx ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                                        <span className="text-emerald-600 dark:text-emerald-400">
                                          Copiado!
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        <span className="hidden sm:inline">Copiar</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              )}
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                  <div ref={chatEndRef} />
                </div>
              )}
            </div>

            {/* Bottom Composer */}
            <div className="px-3 sm:px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shrink-0 select-none">
              <div className="max-w-3xl mx-auto flex flex-col gap-2">
                {/* Mode Chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 hide-scrollbar">
                  {PRIMARY_CHAT_MODES.map((mode) => {
                    const IconComp = mode.icon;
                    const isSelected = getActiveParentModeId(activeMode) === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => handleParentModeChange(mode.id)}
                        className={`px-3 py-1.5 border rounded-xl text-[11px] sm:text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 ${
                          isSelected
                            ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700 shadow-xs'
                            : 'bg-zinc-50 border-zinc-200 text-zinc-600 dark:bg-zinc-950 dark:border-zinc-800 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700'
                        }`}
                      >
                        <IconComp className="w-3.5 h-3.5" />
                        <span>{mode.name}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Secondary Image Sub-modes */}
                {isImageMode(activeMode) && (
                  <div className="flex items-center gap-1 overflow-x-auto p-1 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl hide-scrollbar">
                    {IMAGE_SUB_MODES.map((sub) => {
                      const isSelected = activeMode === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setActiveMode(sub.id)}
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                            isSelected
                              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs'
                              : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/50 dark:hover:bg-zinc-800'
                          }`}
                        >
                          {sub.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Attached File Card */}
                {chatFilePreview && (
                  <div className="flex items-center justify-between p-2 px-3 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl self-start w-full max-w-sm gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {fileType === 'stl' ? (
                        <div className="w-9 h-9 rounded-lg bg-zinc-800 text-white flex items-center justify-center shrink-0">
                          <Cuboid className="w-5 h-5" />
                        </div>
                      ) : fileType === 'pdf' ? (
                        <div className="w-9 h-9 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                      ) : fileType === 'audio' ? (
                        <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                          <Mic className="w-5 h-5" />
                        </div>
                      ) : (
                        <div className="w-9 h-9 rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden shrink-0 bg-black">
                          <img
                            src={chatFilePreview}
                            alt="Pré-visualização"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}

                      <div className="min-w-0">
                        <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate">
                          {fileName || 'Anexo'}
                        </p>
                        {fileType === 'image' ? (
                          <select
                            value={imageType}
                            onChange={(e) => setImageType(e.target.value)}
                            className="mt-0.5 text-[10px] font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded px-1.5 py-0.5 text-zinc-700 dark:text-zinc-200 focus:outline-none"
                          >
                            <option value="none">Especificar exame (opcional)</option>
                            <option value="Panorâmica">Panorâmica</option>
                            <option value="Periapical">Periapical</option>
                            <option value="Tomografia (Cone Beam)">Tomografia CBCT</option>
                            <option value="Escaneamento 3D">Escaneamento 3D</option>
                            <option value="Foto Extraoral">Foto Extraoral</option>
                            <option value="Foto Intraoral">Foto Intraoral</option>
                          </select>
                        ) : (
                          <p className="text-[10px] text-zinc-400 font-semibold uppercase">
                            {fileType?.toUpperCase()} pronto para envio
                          </p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={removeAttachedFile}
                      className="p-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded-lg text-zinc-500 hover:text-rose-500 transition-colors cursor-pointer shrink-0"
                      title="Remover anexo"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Composer Form */}
                <form
                  onSubmit={handleSubmitMessage}
                  className="relative flex items-end gap-1.5 sm:gap-2 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-1.5 sm:p-2 focus-within:ring-2 focus-within:ring-indigo-500/20 focus-within:border-indigo-500 focus-within:bg-white dark:focus-within:bg-zinc-900 transition-all shadow-xs"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    id="clinical-raw-upload-btn"
                    className="hidden"
                    accept="image/*,audio/*,application/pdf,.dcm,.stl"
                    onChange={handleFileUpload}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isProcessingFile || isChatLoading || isStreamingActive}
                    className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center text-zinc-500 hover:text-indigo-600 bg-white dark:bg-zinc-800 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 rounded-xl transition-colors cursor-pointer border border-zinc-200/80 dark:border-zinc-700 disabled:opacity-50"
                    title="Anexar imagem, PDF, DICOM (.dcm), 3D (.stl) ou áudio"
                  >
                    {isProcessingFile ? (
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                    ) : (
                      <Paperclip className="w-4 h-4" />
                    )}
                  </button>

                  <textarea
                    ref={textareaRef}
                    value={chatInput}
                    onChange={(e) => {
                      setChatInput(e.target.value);
                      e.target.style.height = 'auto';
                      const height = Math.min(e.target.scrollHeight, 140);
                      e.target.style.height = `${Math.max(36, height)}px`;
                    }}
                    onPaste={handlePaste}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSubmitMessage();
                      }
                    }}
                    placeholder={
                      activeMode === 'web_search'
                        ? 'Pesquisar na internet com Google Search...'
                        : 'Pergunte algo clínico, cole uma imagem ou anexe um exame...'
                    }
                    className="flex-1 bg-transparent border-none resize-none min-h-[36px] max-h-[140px] py-2 px-1.5 text-sm text-zinc-800 dark:text-zinc-100 focus:outline-none placeholder:text-zinc-400 leading-normal hide-scrollbar"
                    rows={1}
                    disabled={isChatLoading || isStreamingActive}
                  />

                  <button
                    type="button"
                    onClick={isListening ? stopListening : startListening}
                    className={`w-9 h-9 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center rounded-xl transition-all cursor-pointer border ${
                      isListening
                        ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                        : 'bg-white dark:bg-zinc-800 text-zinc-500 dark:text-zinc-300 border-zinc-200/80 dark:border-zinc-700 hover:text-zinc-800 dark:hover:text-white'
                    }`}
                    title={isListening ? 'Parar ditado por voz' : 'Ditado por voz'}
                  >
                    <Mic className="w-4 h-4" />
                  </button>

                  {isChatLoading || isStreamingActive ? (
                    <button
                      type="button"
                      onClick={handleStopGeneration}
                      className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 rounded-xl hover:bg-rose-600 dark:hover:bg-rose-500 dark:hover:text-white transition-colors shadow-xs cursor-pointer"
                      title="Parar geração"
                      aria-label="Parar geração"
                    >
                      <Square className="w-4 h-4 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={isProcessingFile || (!chatInput.trim() && !chatFileBase64)}
                      className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center bg-indigo-600 text-white rounded-xl disabled:opacity-35 hover:bg-indigo-700 transition-all shadow-xs active:scale-95 cursor-pointer"
                      title="Enviar mensagem"
                      aria-label="Enviar mensagem"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  )}
                </form>

                <p className="text-center text-[10px] text-zinc-400 dark:text-zinc-500 font-medium leading-none">
                  A IA é um apoio à decisão clínica. Sempre valide diagnósticos e prescrições profissionalmente.
                </p>
              </div>
            </div>
          </>
        )}
      </div>

      {/* 3. Settings Modal */}
      <AIAssistantSettings
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        selectedModel={selectedModel}
        setSelectedModel={setSelectedModel}
        preferredProvider={preferredProvider}
        setPreferredProvider={setPreferredProvider}
        serverGeminiConfigured={serverGeminiConfigured}
        responseLength={responseLength}
        setResponseLength={setResponseLength}
        customApiKey={customApiKey}
        setCustomApiKey={setCustomApiKey}
        groqApiKey={groqApiKey}
        setGroqApiKey={setGroqApiKey}
        openaiApiKey={openaiApiKey}
        setOpenaiApiKey={setOpenaiApiKey}
        anthropicApiKey={anthropicApiKey}
        setAnthropicApiKey={setAnthropicApiKey}
        deepseekApiKey={deepseekApiKey}
        setDeepseekApiKey={setDeepseekApiKey}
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
        defaultMode={
          CHAT_MODES.find((m) => m.id === activeMode)?.name || 'Clínica Geral'
        }
      />

      {/* 5. Treatment to Patient Record Integration Modal */}
      <TreatmentToRecordModal
        isOpen={isTreatmentModalOpen}
        onClose={() => setIsTreatmentModalOpen(false)}
        proposedItems={selectedTreatmentItems}
        defaultPatientId={selectedPatientId}
      />
    </div>
  );
};

export default AIAssistant;
