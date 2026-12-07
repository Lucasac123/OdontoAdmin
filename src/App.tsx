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
