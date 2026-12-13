import React from 'react';
import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { StorageProvider } from './context/StorageContext';
import { SyncProvider } from './context/SyncContext';
import { PrintProvider } from './context/PrintContext';
import { Layout } from './components/Layout';
import { LoadingScreen } from './components/LoadingScreen';
import {
  auth,
  db,
  ensureFirestoreConnected,
  pauseFirestoreNetwork,
  isTransientFirebaseNetworkError,
} from './firebase';
import { doc, getDocFromServer } from 'firebase/firestore';

// Lazy loading pages for better performance
const Dashboard = lazy(() => import('./pages/Dashboard').then(module => ({ default: module.Dashboard })));
const Patients = lazy(() => import('./pages/Patients').then(module => ({ default: module.Patients })));
const PatientDetail = lazy(() => import('./pages/PatientDetail').then(module => ({ default: module.PatientDetail })));
const Dentists = lazy(() => import('./pages/Dentists').then(module => ({ default: module.default || module.Dentists })));
const Agenda = lazy(() => import('./pages/Agenda').then(module => ({ default: module.Agenda })));
const Financial = lazy(() => import('./pages/Financial').then(module => ({ default: module.Financial })));
const AIAssistant = lazy(() => import('./pages/AIAssistant').then(module => ({ default: module.AIAssistant })));
const Trash = lazy(() => import('./pages/Trash').then(module => ({ default: module.Trash })));
const Login = lazy(() => import('./pages/Login').then(module => ({ default: module.Login })));
const Inventory = lazy(() => import('./pages/Inventory'));
const Laboratory = lazy(() => import('./pages/Laboratory'));
const Marketing = lazy(() => import('./pages/Marketing'));
const Pricing = lazy(() => import('./pages/Pricing').then(module => ({ default: module.Pricing })));
const Profile = lazy(() => import('./pages/Profile').then(module => ({ default: module.Profile })));

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return <LoadingScreen />;
  }
  
  if (!user) {
    return <Navigate to="/login" />;
  }
  
  return <>{children}</>;
};

const PublicRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return <LoadingScreen />;
  }
  
  if (user) {
    return <Navigate to="/" />;
  }
  
  return <>{children}</>;
};

const DevStudioPreview = import.meta.env.DEV
  ? lazy(() =>
      Promise.all([
        import('./components/marketing/studio/MarketingStudioTab'),
        import('./utils/marketingStudioUtils'),
        import('./utils/studioMediaUtils'),
      ]).then(([module, utils, mediaUtils]) => ({
        default: function DevStudioHarness() {
          const [saved, setSaved] = React.useState<any[]>([]);
          const [brandKit, setBrandKit] = React.useState(utils.DEFAULT_STUDIO_BRAND_KIT);
          const [clinicMedia, setClinicMedia] = React.useState(() =>
            mediaUtils.buildSampleDevClinicMedia()
          );
          return (
            <div className="min-h-screen bg-bg p-6 max-w-[1400px] mx-auto">
              <module.MarketingStudioTab
                clinicProfile={{
                  clinicName: 'Clínica OdontoVida',
                  clinicType: 'clinica',
                  dentistName: 'Dra. Camila Nogueira',
                  cro: 'CRO-SP 112450',
                  cpfCnpj: '',
                  specialty: 'Odontologia Estética e Preventiva',
                  address: 'Av. Paulista, 1200',
                  city: 'São Paulo - SP',
                  phone: '(11) 99812-3456',
                  email: 'contato@odontovida.com.br',
                  epao: '',
                  responsibleTechnician: 'Dra. Camila Nogueira',
                  logoUrl: null,
                }}
                savedProjects={saved}
                brandKit={brandKit}
                clinicMedia={clinicMedia}
                onSaveProjects={async (next) => setSaved(next)}
                onSaveBrandKit={async (next) => setBrandKit(next)}
                onAddClinicMedia={async (item) =>
                  setClinicMedia((prev) => [item, ...prev.filter((m) => m.id !== item.id)])
                }
                onUpdateClinicMedia={async (id, patch) =>
                  setClinicMedia((prev) =>
                    prev.map((m) =>
                      m.id === id
                        ? { ...m, ...patch, updatedAt: new Date().toISOString() }
                        : m
                    )
                  )
                }
                onDeleteClinicMedia={async (id) =>
                  setClinicMedia((prev) => prev.filter((m) => m.id !== id))
                }
              />
            </div>
          );
        },
      }))
    )
  : null;

const DevAgendaPreview = import.meta.env.DEV
  ? lazy(() =>
      Promise.all([
        import('./pages/Agenda'),
        import('./utils/marketingStudioUtils'),
        import('./utils/studioCalendarUtils'),
      ]).then(([agendaModule, studioUtils, calUtils]) => ({
        default: function DevAgendaHarness() {
          const previewData = React.useMemo(() => {
            const today = new Date();
            const todayKey = calUtils.getTodayDateKey(today);
            const twoDaysAgoKey = calUtils.shiftDateKeyByDays(todayKey, -2);
            const twoDaysAheadKey = calUtils.shiftDateKeyByDays(todayKey, 2);

            const mkApptDate = (hours: number, mins: number) => {
              const d = new Date(today);
              d.setHours(hours, mins, 0, 0);
              return d.toISOString();
            };

            const base1 = studioUtils.createProjectFromPreset(
              studioUtils.STUDIO_PRESET_TEMPLATES[0]
            );
            const base2 = studioUtils.createProjectFromPreset(
              studioUtils.STUDIO_PRESET_TEMPLATES[1]
            );
            const base3 = studioUtils.createProjectFromPreset(
              studioUtils.STUDIO_PRESET_TEMPLATES[0]
            );
            const base4 = studioUtils.createProjectFromPreset(
              studioUtils.STUDIO_PRESET_TEMPLATES[1]
            );
            const base5 = studioUtils.createProjectFromPreset(
              studioUtils.STUDIO_PRESET_TEMPLATES[0]
            );

            return {
              appointments: [
                {
                  id: 'dev-appt-1',
                  dentistId: 'dev-uid',
                  responsibleDentistId: 'dev-dent-1',
                  patientId: 'dev-pat-1',
                  patientName: 'Mariana Oliveira',
                  date: mkApptDate(9, 30),
                  duration: 45,
                  status: 'scheduled' as const,
                  confirmationStatus: 'confirmed' as const,
                  notes: 'Avaliação estética e profilaxia',
                  createdAt: today.toISOString(),
                },
                {
                  id: 'dev-appt-2',
                  dentistId: 'dev-uid',
                  responsibleDentistId: 'dev-dent-1',
                  patientId: 'dev-pat-2',
                  patientName: 'Rafael Mendes',
                  date: mkApptDate(14, 0),
                  duration: 60,
                  status: 'scheduled' as const,
                  confirmationStatus: 'reminded' as const,
                  notes: 'Retorno clareamento supervisionado',
                  createdAt: today.toISOString(),
                },
              ],
              studioProjects: [
                {
                  ...base1,
                  id: 'dev-post-overdue',
                  title: 'Dicas de Higiene Interdental',
                  format: 'post' as const,
                  scheduledDate: twoDaysAgoKey,
                  scheduledTime: '18:00',
                  publishStatus: 'scheduled' as const,
                  instagramCaption:
                    'Você usa fio dental antes ou depois da escovação? Descubra a ordem recomendada pelos dentistas.',
                  hashtags: ['#odontologia', '#higienebucal'],
                },
                {
                  ...base2,
                  id: 'dev-post-today-reels',
                  title: 'Bastidores do Clareamento Seguro',
                  format: 'reels' as const,
                  scheduledDate: todayKey,
                  scheduledTime: '18:30',
                  publishStatus: 'scheduled' as const,
                  instagramCaption:
                    'Clareamento supervisionado protege o esmalte e devolve luminosidade com conforto.',
                  hashtags: ['#clareamentodental', '#odontologiaestetica'],
                },
                {
                  ...base3,
                  id: 'dev-post-today-story',
                  title: 'Agenda Aberta da Semana',
                  format: 'story' as const,
                  scheduledDate: todayKey,
                  scheduledTime: '09:00',
                  publishStatus: 'published' as const,
                  instagramCaption:
                    'Horários disponíveis esta semana para prevenção e avaliação odontológica.',
                },
                {
                  ...base4,
                  id: 'dev-post-upcoming',
                  title: 'Quando trocar a escova dental?',
                  format: 'carousel' as const,
                  scheduledDate: twoDaysAheadKey,
                  scheduledTime: '11:00',
                  publishStatus: 'scheduled' as const,
                  instagramCaption:
                    'Arraste para o lado e confira os 3 sinais de que está na hora de renovar sua escova.',
                },
                {
                  ...base5,
                  id: 'dev-post-draft',
                  title: 'Rascunho — Saúde Gengival',
                  format: 'post' as const,
                  scheduledDate: undefined,
                  publishStatus: 'draft' as const,
                },
              ],
              patients: [
                {
                  id: 'dev-pat-1',
                  dentistId: 'dev-uid',
                  name: 'Mariana Oliveira',
                  phone: '11998123456',
                  email: 'mariana@example.com',
                  createdAt: today.toISOString(),
                },
                {
                  id: 'dev-pat-2',
                  dentistId: 'dev-uid',
                  name: 'Rafael Mendes',
                  phone: '11987654321',
                  email: 'rafael@example.com',
                  createdAt: today.toISOString(),
                },
              ],
              dentists: [
                {
                  id: 'dev-dent-1',
                  dentistId: 'dev-uid',
                  name: 'Dra. Camila Nogueira',
                  cro: 'CRO-SP 112450',
                  specialty: 'Odontologia Estética',
                  createdAt: today.toISOString(),
                },
              ],
              botConfig: {
                enabled: true,
                provider: 'evolution' as const,
                reminders: {
                  enabled: true,
                  hoursBefore: 24,
                  messageTemplate:
                    'Olá {paciente}! Passando para lembrar da sua consulta na {clinica} em {data} às {hora}, com {dentista}. Podemos confirmar sua presença? Responda SIM para confirmar ou me avise se precisar remarcar.',
                  metaTemplateName: '',
                  metaTemplateLanguage: 'pt_BR',
                },
                updatedAt: today.toISOString(),
              },
            };
          }, []);

          return (
            <div className="min-h-screen bg-bg p-6 max-w-[1400px] mx-auto">
              <agendaModule.Agenda previewData={previewData} />
            </div>
          );
        },
      }))
    )
  : null;

const DevNotesPreview = import.meta.env.DEV
  ? lazy(() =>
      Promise.all([
        import('./components/dashboard/QuickNotesCard'),
        import('./components/ConfirmModal'),
        import('./utils/quickNotesUtils'),
      ]).then(([cardModule, modalModule, notesUtils]) => ({
        default: function DevNotesHarness() {
          const [notes, setNotes] = React.useState(() => {
            const now = Date.now();
            return [
              {
                id: 'dev-note-1',
                dentistId: 'dev-uid',
                content: 'Confirmar entrega da coroa de zircônia do paciente Carlos com o laboratório até 15h.',
                pinned: true,
                completed: false,
                createdAt: new Date(now - 25 * 60000).toISOString(),
              },
              {
                id: 'dev-note-2',
                dentistId: 'dev-uid',
                content: 'Repor resina composta A2 e luvas P no consultório 2.',
                pinned: false,
                completed: false,
                createdAt: new Date(now - 2 * 3600000).toISOString(),
              },
              {
                id: 'dev-note-3',
                dentistId: 'dev-uid',
                content: 'Enviar orientações pós-operatórias para Mariana Oliveira.',
                pinned: false,
                completed: true,
                createdAt: new Date(now - 24 * 3600000).toISOString(),
                updatedAt: new Date(now - 45 * 60000).toISOString(),
              },
            ];
          });
          const [newNote, setNewNote] = React.useState('');
          const [noteToDelete, setNoteToDelete] = React.useState<any>(null);

          return (
            <div className="min-h-screen bg-bg p-6">
              <div className="max-w-xl mx-auto">
                <cardModule.QuickNotesCard
                  quickNotes={notes}
                  newNote={newNote}
                  isAddingNote={false}
                  onChangeNewNote={setNewNote}
                  onAddNote={(e) => {
                    e.preventDefault();
                    const content = notesUtils.sanitizeQuickNoteContent(newNote);
                    if (!content) return;
                    setNotes((prev) => [
                      {
                        id: `dev-note-${Date.now()}`,
                        dentistId: 'dev-uid',
                        content,
                        pinned: false,
                        completed: false,
                        createdAt: new Date().toISOString(),
                      },
                      ...prev,
                    ]);
                    setNewNote('');
                  }}
                  onUpdateNoteContent={(target, nextContent) => {
                    const sanitized = notesUtils.sanitizeQuickNoteContent(nextContent);
                    if (!sanitized) return;
                    setNotes((prev) =>
                      prev.map((n) =>
                        n.id === target.id
                          ? { ...n, content: sanitized, updatedAt: new Date().toISOString() }
                          : n
                      )
                    );
                  }}
                  onTogglePinNote={(target) => {
                    setNotes((prev) =>
                      prev.map((n) =>
                        n.id === target.id
                          ? { ...n, pinned: !n.pinned, updatedAt: new Date().toISOString() }
                          : n
                      )
                    );
                  }}
                  onToggleCompleteNote={(target) => {
                    setNotes((prev) =>
                      prev.map((n) =>
                        n.id === target.id
                          ? { ...n, completed: !n.completed, updatedAt: new Date().toISOString() }
                          : n
                      )
                    );
                  }}
                  onRequestDeleteNote={(target) => setNoteToDelete(target)}
                />
              </div>
              <modalModule.ConfirmModal
                isOpen={!!noteToDelete}
                title="Excluir Nota"
                message="Tem certeza que deseja apagar esta nota? Ela será movida para a lixeira."
                confirmLabel="Excluir"
                cancelLabel="Cancelar"
                onConfirm={() => {
                  if (noteToDelete) {
                    setNotes((prev) => prev.filter((n) => n.id !== noteToDelete.id));
                  }
                  setNoteToDelete(null);
                }}
                onCancel={() => setNoteToDelete(null)}
                variant="danger"
              />
            </div>
          );
        },
      }))
    )
  : null;

const DevBrandPreview = import.meta.env.DEV
  ? lazy(() =>
      Promise.all([
        import('./components/BrandIdentityManager'),
        import('./components/PWAInstallCard'),
        import('./components/Logo'),
        import('./components/print/PrintSheet'),
        import('./components/print/PrintHeader'),
        import('./context/ToastContext'),
      ]).then(([brandMod, pwaMod, logoMod, sheetMod, headerMod, toastMod]) => ({
        default: function DevBrandHarness() {
          return (
            <div className="min-h-screen bg-bg text-text-primary p-4 sm:p-8">
              <div className="max-w-5xl mx-auto space-y-6">
                <header className="flex items-center justify-between gap-4 pb-4 border-b border-border-subtle">
                  <logoMod.Logo />
                  <span className="text-xs font-medium text-text-muted">
                    Identidade Visual & PWA
                  </span>
                </header>

                <section className="bg-surface rounded-2xl border border-border-subtle p-4 sm:p-6 shadow-xs">
                  <brandMod.BrandIdentityManager
                    clinicName="Clínica OdontoVida"
                    onNotify={(msg, type) => toastMod.showToast(msg, type)}
                  />
                </section>

                <section className="bg-surface rounded-2xl border border-border-subtle p-4 sm:p-6 shadow-xs">
                  <pwaMod.PWAInstallCard />
                </section>

                <section className="bg-white rounded-2xl border border-zinc-200 p-4 sm:p-6 text-slate-900 shadow-xs overflow-x-auto">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                    Prévia de Documento Impresso (Timbre + Marca d&apos;Água)
                  </p>
                  <sheetMod.PrintSheet className="!min-h-[340px] !w-full !max-w-full !p-5 sm:!p-6 border border-slate-200 rounded-xl bg-white">
                    <headerMod.PrintHeader
                      clinic={{
                        clinicName: 'Clínica OdontoVida',
                        dentistName: 'Dra. Camila Nogueira',
                        cro: 'CRO-SP 112450',
                        address: 'Av. Paulista, 1200 — São Paulo/SP',
                        phone: '(11) 99812-3456',
                        email: 'contato@odontovida.com.br',
                      }}
                      title="Receituário Odontológico"
                      patient={{ name: 'Mariana Oliveira', cpf: '123.456.789-00' }}
                    />
                    <div className="mt-6 text-sm text-slate-700 space-y-2">
                      <p className="font-semibold">Uso Oral</p>
                      <p>1. Amoxicilina 500mg — 1 cápsula de 8 em 8 horas por 7 dias.</p>
                    </div>
                  </sheetMod.PrintSheet>
                </section>
              </div>
            </div>
          );
        },
      }))
    )
  : null;

const DevRadiologyPreview = import.meta.env.DEV
  ? lazy(() =>
      import('./components/radiology/RadiologyAIViewer').then((mod) => ({
        default: function DevRadiologyHarness() {
          const sampleRadiographSvg = React.useMemo(() => {
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 580" width="1200" height="580">
              <defs>
                <radialGradient id="xrayBg" cx="50%" cy="48%" r="62%">
                  <stop offset="0%" stop-color="#3c434c"/>
                  <stop offset="55%" stop-color="#1b2026"/>
                  <stop offset="100%" stop-color="#090b0e"/>
                </radialGradient>
                <linearGradient id="jawBone" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stop-color="#8b95a3" stop-opacity="0.45"/>
                  <stop offset="50%" stop-color="#d5dde6" stop-opacity="0.72"/>
                  <stop offset="100%" stop-color="#5d6673" stop-opacity="0.4"/>
                </linearGradient>
              </defs>
              <rect width="1200" height="580" fill="url(#xrayBg)"/>
              <path d="M 110 250 Q 600 120 1090 250 L 1060 320 Q 600 215 140 320 Z" fill="url(#jawBone)"/>
              <path d="M 145 340 Q 600 455 1055 340 L 1085 450 Q 600 540 115 450 Z" fill="url(#jawBone)"/>
              <g fill="#e8eef5" fill-opacity="0.88" stroke="#64748b" stroke-width="2">
                ${Array.from({ length: 14 }, (_, i) => {
                  const x = 185 + i * 62;
                  const y = 215 + Math.abs(i - 6.5) * 6;
                  return `<rect x="${x}" y="${y}" width="40" height="72" rx="12"/><rect x="${x}" y="${y + 102}" width="40" height="74" rx="12"/>`;
                }).join('')}
              </g>
              <circle cx="888" cy="368" r="24" fill="#0f172a" fill-opacity="0.65" stroke="#94a3b8" stroke-width="2"/>
              <text x="36" y="42" fill="#cbd5e1" font-family="monospace" font-size="20">R  PANORAMICA DIGITAL  1:1.27</text>
              <text x="1130" y="42" fill="#cbd5e1" font-family="monospace" font-size="20">L</text>
            </svg>`;
            return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
          }, []);

          const [exams, setExams] = React.useState<any[]>(() => [
            {
              id: 'dev-rx-1',
              title: 'WhatsApp Image 2026-04-12 at 14.32.10.jpeg',
              modality: 'panoramic',
              date: new Date().toISOString(),
              imageUrl: sampleRadiographSvg,
              summary: 'Radiografia panorâmica digital com boa definição cortical e achado periapical em 36.',
              detectedTeeth: [
                { toothNumber: 16, present: true, box2d: [360, 220, 490, 270] },
                { toothNumber: 11, present: true, box2d: [370, 460, 490, 500] },
                { toothNumber: 21, present: true, box2d: [370, 505, 490, 545] },
                { toothNumber: 26, present: true, box2d: [360, 720, 490, 770] },
                { toothNumber: 36, present: true, box2d: [560, 715, 705, 770] },
                { toothNumber: 46, present: true, box2d: [560, 220, 705, 275] },
              ],
              findings: [
                {
                  id: 'dev-finding-1',
                  toothNumber: 36,
                  type: 'periapical',
                  label: 'Lesão Periapical Radiotransparente',
                  description: 'Área radiolúcida circunscrita associada ao ápice da raiz distal do dente 36.',
                  severity: 'high',
                  confidence: 92,
                  color: '#ef4444',
                  box2d: [580, 710, 695, 775],
                  overlay: { cx: 74.2, cy: 63.7, rx: 3.2, ry: 5.7 },
                  suggestedTreatments: [
                    {
                      id: 'dev-tx-1',
                      title: 'Tratamento Endodôntico Molar',
                      estimatedCost: 950,
                      urgency: 'urgent',
                    },
                  ],
                },
              ],
              measurements: [],
            },
          ]);
          const [selectedExamId, setSelectedExamId] = React.useState<string | null>('dev-rx-1');
          const [mobileTab, setMobileTab] = React.useState<'canvas' | 'inspector'>('canvas');

          return (
            <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-zinc-100 dark:bg-zinc-950">
              <div className="h-12 shrink-0 px-4 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between">
                <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">OdontoAdmin · Diagnóstico Visual</span>
                <span className="text-xs font-medium text-zinc-500">Visual (1)</span>
              </div>
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
                <mod.RadiologyAIViewer
                  exams={exams}
                  onExamsChange={setExams}
                  selectedExamId={selectedExamId}
                  onSelectExamId={setSelectedExamId}
                  mobileTab={mobileTab}
                  onMobileTabChange={setMobileTab}
                />
              </div>
            </div>
          );
        },
      }))
    )
  : null;

export default function App() {
  React.useEffect(() => {
    let cancelled = false;
    // Initial connection test as per guidelines (waits for auth persistence & network readiness)
    const testConnection = async () => {
      try {
        await auth.authStateReady();
        if (cancelled) return;
        const connected = await ensureFirestoreConnected(auth.currentUser);
        if (!connected || cancelled) return;
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if (isTransientFirebaseNetworkError(error)) {
          void pauseFirestoreNetwork(true);
        }
      }
    };
    void testConnection();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AuthProvider>
      <ThemeProvider>
        <ToastProvider>
          <PrintProvider>
            <StorageProvider>
              <SyncProvider>
                  <BrowserRouter>
                    <Suspense fallback={<LoadingScreen />}>
                      <Routes>
                        {DevStudioPreview && (
                          <Route path="/__studio-preview" element={<DevStudioPreview />} />
                        )}
                        {DevAgendaPreview && (
                          <Route path="/__agenda-preview" element={<DevAgendaPreview />} />
                        )}
                        {DevNotesPreview && (
                          <Route path="/__notes-preview" element={<DevNotesPreview />} />
                        )}
                        {DevBrandPreview && (
                          <Route path="/__brand-preview" element={<DevBrandPreview />} />
                        )}
                        {DevRadiologyPreview && (
                          <Route path="/__radiology-preview" element={<DevRadiologyPreview />} />
                        )}
                        <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
                        <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
                          <Route index element={<Dashboard />} />
                          <Route path="dentists" element={<Dentists />} />
                          <Route path="patients" element={<Patients />} />
                          <Route path="patients/:id" element={<PatientDetail />} />
                          <Route path="agenda" element={<Agenda />} />
                          <Route path="financial" element={<Financial />} />
                          <Route path="pricing" element={<Pricing />} />
                          <Route path="inventory" element={<Inventory />} />
                          <Route path="laboratory" element={<Laboratory />} />
                          <Route path="marketing" element={<Marketing />} />
                          <Route path="ai-assistant" element={<AIAssistant />} />
                          <Route path="trash" element={<Trash />} />
                          <Route path="profile" element={<Profile />} />
                        </Route>
                      </Routes>
                    </Suspense>
                  </BrowserRouter>
              </SyncProvider>
            </StorageProvider>
          </PrintProvider>
        </ToastProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}
