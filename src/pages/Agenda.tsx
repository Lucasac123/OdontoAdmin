import React, { useState, useEffect, useMemo } from 'react';
import { collection, query, where, onSnapshot, addDoc, deleteDoc, doc, updateDoc, setDoc } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { db, auth, handleFirestoreError, OperationType, moveToTrash } from '../firebase';
import { Appointment, Patient, Dentist, NotificationSettings, WhatsAppBotConfig } from '../types';
import { StudioProject } from '../types/marketingStudio';
import { Calendar as CalendarIcon, Clock, Plus, Trash2, CheckCircle, XCircle, ExternalLink, Settings, Bell, Send, Loader2, MessageCircle, Edit } from 'lucide-react';
import { format, startOfWeek, addDays, isSameDay, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale/pt-BR';
import { motion, AnimatePresence } from 'motion/react';
import { ConfirmModal } from '../components/ConfirmModal';
import { useSync } from '../context/SyncContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { confirmDialog, showToast } from '../context/ToastContext';
import {
  googleCalendarService,
  getCalendarAccessToken,
  GOOGLE_REMINDER_EXTRA_SCOPES,
} from '../services/googleCalendarService';
import { parseLocalDateAndTime } from '../utils/googleCalendarSync';
import { GoogleDualCalendarBar } from '../components/GoogleDualCalendarBar';
import { getApiUrl } from '../services/gemini';
import { buildPwaIconUrl } from '../utils/logoUtils';
import {
  hydrateStoredStudioProjects,
  serializeStudioProjectsForStorage,
} from '../utils/marketingStudioUtils';
import {
  computeAgendaPostMonitorSummary,
  togglePostPublishedStatus,
} from '../utils/agendaPostMonitorUtils';
import { parseDateKey } from '../utils/studioCalendarUtils';
import {
  DEFAULT_WHATSAPP_REMINDERS_CONFIG,
  mergeWhatsAppBotConfig,
} from '../utils/whatsappScheduling';
import {
  getAutoReminderStatusSummary,
  getManualDispatchButtonLabel,
  mergeReminderTemplateUpdate,
  renderAgendaReminderMessage,
  resolveUnifiedReminderTemplate,
} from '../utils/agendaRemindersUtils';
import { findAppointmentConflict } from '../utils/appointmentEngine';
import {
  AgendaDayPostsSection,
  AgendaPostMonitorCard,
} from '../components/agenda/AgendaPostMonitorCard';
import { AgendaRemindersModal } from '../components/agenda/AgendaRemindersModal';

const getStudioProjectsStorageKey = (uid: string) =>
  `odontoadmin_marketing_studio_${uid}`;
const getBotConfigStorageKey = (uid: string) =>
  `odontoadmin_whatsapp_bot_${uid}`;

export interface AgendaProps {
  previewData?: {
    appointments: Appointment[];
    studioProjects: StudioProject[];
    patients?: Patient[];
    dentists?: Dentist[];
    botConfig?: Partial<WhatsAppBotConfig>;
  };
}

export const Agenda: React.FC<AgendaProps> = ({ previewData }) => {
  const { accentColor, brandAppName, pwaBrandId, pwaBrandVersion } = useTheme();
  const [appointments, setAppointments] = useState<Appointment[]>(
    () => previewData?.appointments || []
  );
  const [studioProjects, setStudioProjects] = useState<StudioProject[]>(
    () => previewData?.studioProjects || []
  );
  const [isUpdatingPostId, setIsUpdatingPostId] = useState<string | null>(null);
  const [dayViewFilter, setDayViewFilter] = useState<'all' | 'appointments' | 'posts'>('all');
  const [patients, setPatients] = useState<Patient[]>(() => previewData?.patients || []);
  const [dentists, setDentists] = useState<Dentist[]>(() => previewData?.dentists || []);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [isAdding, setIsAdding] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [botConfig, setBotConfig] = useState<WhatsAppBotConfig>(() =>
    mergeWhatsAppBotConfig(previewData?.botConfig || null)
  );
  const [notifSettings, setNotifSettings] = useState<NotificationSettings>(() => {
    const initialBot = mergeWhatsAppBotConfig(previewData?.botConfig || null);
    return {
      dentistId: auth.currentUser?.uid || '',
      enabled: true,
      type: 'whatsapp',
      hoursBefore: initialBot.reminders?.hoursBefore || 24,
      messageTemplate:
        initialBot.reminders?.messageTemplate ||
        DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate,
      senderEmail: '',
      senderName: '',
      updatedAt: new Date().toISOString(),
    };
  });
  const [appointmentToDelete, setAppointmentToDelete] = useState<Appointment | null>(null);
  const [appointmentToEdit, setAppointmentToEdit] = useState<Appointment | null>(null);
  const [editApptState, setEditApptState] = useState({
    date: '',
    time: '09:00',
    duration: 30 as number | '',
    notes: '',
    responsibleDentistId: ''
  });
  const [syncWithGoogle, setSyncWithGoogle] = useState(false);
  const [isSyncingCalendar, setIsSyncingCalendar] = useState(false);
  const [syncingApptId, setSyncingApptId] = useState<string | null>(null);
  const { addSyncTask } = useSync();
  const { user } = useAuth();
  const navigate = useNavigate();
  
  const [newAppt, setNewAppt] = useState({
    patientId: '',
    responsibleDentistId: '',
    time: '09:00',
    duration: 30 as number | '',
    notes: ''
  });

  useEffect(() => {
    if (previewData) {
      setAppointments(previewData.appointments);
      setStudioProjects(previewData.studioProjects);
      if (previewData.patients) setPatients(previewData.patients);
      if (previewData.dentists) setDentists(previewData.dentists);
      if (previewData.botConfig) {
        const merged = mergeWhatsAppBotConfig(previewData.botConfig);
        setBotConfig(merged);
      }
      return;
    }

    const uid = user?.uid;
    if (!uid) return;

    // Hydrate Marketing Studio posts & IA Atendente config from local cache immediately
    try {
      const cachedStudio = localStorage.getItem(getStudioProjectsStorageKey(uid));
      if (cachedStudio) {
        setStudioProjects(hydrateStoredStudioProjects(JSON.parse(cachedStudio)));
      }
      const cachedBot = localStorage.getItem(getBotConfigStorageKey(uid));
      if (cachedBot) {
        setBotConfig(mergeWhatsAppBotConfig(JSON.parse(cachedBot)));
      }
    } catch {
      // Ignore malformed cache
    }

    // Fetch patients for dropdown
    const qPatients = query(collection(db, 'patients'), where('dentistId', '==', uid));
    const unsubPatients = onSnapshot(qPatients, (snapshot) => {
      setPatients(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Patient)));
    });

    // Fetch dentists
    const qDentists = query(collection(db, 'dentists'), where('dentistId', '==', uid));
    const unsubDentists = onSnapshot(qDentists, (snapshot) => {
      setDentists(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Dentist)));
    });

    // Fetch appointments
    const qAppts = query(collection(db, 'appointments'), where('dentistId', '==', uid));
    const unsubAppts = onSnapshot(qAppts, (snapshot) => {
      setAppointments(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Appointment)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'appointments'));

    // Fetch Marketing Studio post calendar + IA Atendente reminder config in real time
    const unsubStudioPosts = onSnapshot(
      doc(db, 'users', uid),
      (snapshot) => {
        if (!snapshot.exists()) return;
        const data = snapshot.data();
        if (Array.isArray(data?.marketingStudioProjects)) {
          const hydrated = hydrateStoredStudioProjects(data.marketingStudioProjects);
          setStudioProjects(hydrated);
          try {
            localStorage.setItem(
              getStudioProjectsStorageKey(uid),
              JSON.stringify(serializeStudioProjectsForStorage(hydrated))
            );
          } catch {
            // Ignore localStorage quota issues
          }
        }
        if (data?.whatsappBotConfig) {
          const mergedBot = mergeWhatsAppBotConfig(
            data.whatsappBotConfig as Partial<WhatsAppBotConfig>
          );
          setBotConfig(mergedBot);
          try {
            localStorage.setItem(
              getBotConfigStorageKey(uid),
              JSON.stringify(mergedBot)
            );
          } catch {
            // Ignore localStorage quota issues
          }
        }
      },
      (error) => {
        console.error('Erro ao monitorar dados do usuário na agenda:', error);
      }
    );

    // Fetch manual/email reminder settings
    const qSettings = query(collection(db, 'notificationSettings'), where('dentistId', '==', uid));
    const unsubSettings = onSnapshot(qSettings, (snapshot) => {
      if (!snapshot.empty) {
        const rawData = snapshot.docs[0].data() as any;
        const normalizedType: NotificationSettings['type'] =
          rawData.type === 'email' || rawData.type === 'whatsapp' || rawData.type === 'all'
            ? rawData.type
            : rawData.type === 'both'
              ? 'all'
              : 'whatsapp';
        setNotifSettings({ id: snapshot.docs[0].id, ...rawData, type: normalizedType } as any);
      } else {
        setNotifSettings({
          dentistId: uid,
          enabled: true,
          type: 'whatsapp',
          hoursBefore: 24,
          messageTemplate: DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate,
          senderEmail: '',
          senderName: '',
          updatedAt: new Date().toISOString()
        });
      }
    });

    return () => {
      unsubPatients();
      unsubDentists();
      unsubAppts();
      unsubStudioPosts();
      unsubSettings();
    };
  }, [user?.uid, previewData]);

  // Keep shared reminder template synchronized with IA Atendente when modal is closed
  const unifiedTemplate = useMemo(
    () => resolveUnifiedReminderTemplate(botConfig, notifSettings),
    [botConfig, notifSettings]
  );

  const autoReminderStatus = useMemo(
    () => getAutoReminderStatusSummary(botConfig),
    [botConfig]
  );

  const handleOpenRemindersModal = () => {
    setNotifSettings((prev) => ({
      ...prev,
      messageTemplate: unifiedTemplate,
    }));
    setIsSettingsOpen(true);
  };

  const handleTogglePostPublished = async (projectId: string) => {
    const { updatedProjects, target, nextStatus } = togglePostPublishedStatus(
      studioProjects,
      projectId
    );
    if (!target || !nextStatus) return;

    setStudioProjects(updatedProjects);
    showToast(
      nextStatus === 'published'
        ? `"${target.title}" marcado como publicado.`
        : `"${target.title}" retornado para agendado.`
    );

    if (previewData || !user?.uid) return;

    const uid = user.uid;
    const serialized = serializeStudioProjectsForStorage(updatedProjects);
    try {
      localStorage.setItem(
        getStudioProjectsStorageKey(uid),
        JSON.stringify(serialized)
      );
    } catch {
      // Ignore quota errors
    }

    setIsUpdatingPostId(projectId);
    try {
      const savePromise = setDoc(
        doc(db, 'users', uid),
        { marketingStudioProjects: serialized },
        { merge: true }
      ).catch((error) => {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
      });
      addSyncTask(savePromise);
      await savePromise;
    } finally {
      setIsUpdatingPostId(null);
    }
  };

  const handleSelectPostDateKey = (dateKey: string) => {
    const parsed = parseDateKey(dateKey);
    if (!parsed) return;
    setSelectedDate(new Date(parsed.year, parsed.monthIndex, parsed.day));
  };

  const handleOpenStudioCalendar = () => {
    navigate('/marketing?tab=studio&studioView=calendar');
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const nowIso = new Date().toISOString();
    const updatedBot = mergeReminderTemplateUpdate(
      botConfig,
      notifSettings.messageTemplate,
      nowIso
    );
    const syncedTemplate =
      updatedBot.reminders?.messageTemplate ||
      DEFAULT_WHATSAPP_REMINDERS_CONFIG.messageTemplate;

    const nextSettings: NotificationSettings = {
      ...notifSettings,
      hoursBefore: updatedBot.reminders?.hoursBefore || 24,
      messageTemplate: syncedTemplate,
      updatedAt: nowIso,
    };

    setBotConfig(updatedBot);
    setNotifSettings(nextSettings);

    if (previewData) {
      setIsSettingsOpen(false);
      showToast('Configurações de lembretes salvas e sincronizadas com a IA Atendente.');
      return;
    }

    const uid = auth.currentUser?.uid || user?.uid;
    if (!uid) return;

    const { id, ...data } = nextSettings as any;
    let saveNotifPromise;
    if (id) {
      saveNotifPromise = updateDoc(doc(db, 'notificationSettings', id), {
        ...data,
        dentistId: uid,
        updatedAt: nowIso,
      });
    } else {
      saveNotifPromise = addDoc(collection(db, 'notificationSettings'), {
        ...data,
        dentistId: uid,
        updatedAt: nowIso,
      });
    }

    saveNotifPromise.catch((error) => {
      handleFirestoreError(error, OperationType.UPDATE, 'notificationSettings');
    });

    try {
      localStorage.setItem(getBotConfigStorageKey(uid), JSON.stringify(updatedBot));
    } catch {
      // Ignore storage quota errors
    }

    const saveBotTemplatePromise = setDoc(
      doc(db, 'users', uid),
      { whatsappBotConfig: updatedBot },
      { merge: true }
    ).catch((error) => {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    });

    addSyncTask(Promise.all([saveNotifPromise, saveBotTemplatePromise]));
    setIsSettingsOpen(false);
    showToast('Configurações de lembretes salvas e sincronizadas com a IA Atendente.');
  };

  const handleOpenAiAttendantReminders = () => {
    setIsSettingsOpen(false);
    navigate('/marketing?tab=whatsapp_bot&focus=reminders');
  };

  const handleSendReminders = async () => {
    if (!notifSettings || !notifSettings.enabled) return;
    if (!previewData && !auth.currentUser) return;
    setIsSending(true);

    try {
      const upcoming = dayAppointments.filter(app => app.status === 'scheduled');
      let successCount = 0;
      const clinicName =
        notifSettings.senderName?.trim() || brandAppName.trim() || 'nossa clínica';
      
      for (const app of upcoming) {
        const patient = patients.find(p => p.id === app.patientId);
        if (!patient) continue;

        const date = parseISO(app.date);
        const dentist = dentists.find(d => d.id === app.responsibleDentistId);
        const dentistName = dentist ? dentist.name : (auth.currentUser?.displayName || 'seu dentista');
        const message = renderAgendaReminderMessage(unifiedTemplate, {
          patientName: patient.name,
          dateBR: format(date, 'dd/MM/yyyy'),
          timeHHMM: format(date, 'HH:mm'),
          dentistName,
          clinicName,
        });

        // Se for WhatsApp, abre a aba diretamente (mais rápido e gratuito)
        if (notifSettings.type === 'whatsapp' || notifSettings.type === 'all') {
          if (patient.phone) {
            window.open(`https://api.whatsapp.com/send?phone=55${patient.phone.replace(/\D/g, '')}&text=${encodeURIComponent(message)}`, '_blank');
          }
        }

        // Se for Email ou ambos, envia via Gmail (Google Workspace)
        if (notifSettings.type === 'email' || notifSettings.type === 'all') {
          try {
            const idToken = await auth.currentUser?.getIdToken();
            const gToken = await getCalendarAccessToken(true, GOOGLE_REMINDER_EXTRA_SCOPES);
            if (!gToken) {
              const proceed = await confirmDialog({
                title: 'Autorizar Google Workspace',
                message: 'Você precisa autorizar sua conta Google para enviar lembretes via Gmail. Deseja fazer login agora?',
                confirmLabel: 'Autorizar',
                variant: 'info',
              });
              if (proceed) {
                await getCalendarAccessToken(true, GOOGLE_REMINDER_EXTRA_SCOPES);
              }
              setIsSending(false);
              return;
            }

            const brandLogoUrl =
              pwaBrandId && typeof window !== 'undefined' && window.location.protocol === 'https:'
                ? `${window.location.origin}${buildPwaIconUrl(pwaBrandId, '192', pwaBrandVersion)}`
                : undefined;

            const response = await fetch(getApiUrl('/api/send-reminder'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}`,
                'X-Google-Access-Token': gToken || '',
              },
              body: JSON.stringify({
                type: 'email',
                patient: {
                  name: patient.name,
                  email: patient.email,
                  phone: patient.phone
                },
                message,
                date: format(date, 'dd/MM/yyyy'),
                time: format(date, 'HH:mm'),
                senderEmail: notifSettings.senderEmail,
                senderName: notifSettings.senderName,
                brandName: brandAppName.trim() || notifSettings.senderName || 'OdontoAdmin',
                brandAccentColor: accentColor,
                brandLogoUrl,
              })
            });

            if (response.ok) {
              successCount++;
            } else {
              console.error(`Falha ao enviar para ${patient.name}`);
            }
          } catch (e) {
            console.error("Erro no envio do lembrete via Gmail/Google:", e);
          }
        } else {
          // Se for só WhatsApp, conta como sucesso ao abrir a aba
          successCount++;
        }
        
        // Pequeno delay para não travar o navegador ao abrir muitas abas
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      
      showToast(`${successCount} de ${upcoming.length} lembretes processados!\n\nNota: As abas do WhatsApp Web foram abertas. E-mails e lembretes foram enviados diretamente através do seu Gmail e sincronizados no Google Contatos.`);
    } catch (error) {
      console.error(error);
      showToast('Erro ao processar lembretes.');
    } finally {
      setIsSending(false);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || !newAppt.patientId || !newAppt.responsibleDentistId) return;

    const patient = patients.find(p => p.id === newAppt.patientId);
    
    // Combine selectedDate and time
    const [hours, minutes] = newAppt.time.split(':');
    const apptDate = new Date(selectedDate);
    apptDate.setHours(parseInt(hours), parseInt(minutes), 0, 0);

    // Conflict check (motor único de agenda: sobreposição de horário)
    const hasConflict = Boolean(
      findAppointmentConflict(appointments, apptDate.toISOString(), newAppt.duration || 30, {
        dentistId: newAppt.responsibleDentistId || auth.currentUser?.uid,
      })
    );

    if (hasConflict) {
      showToast('Já existe um agendamento para este dentista neste horário.');
      return;
    }

    let googleCalendarLink = '';
    let googleCalendarEventId = '';
    let googleCalendarId = '';
    setIsSyncingCalendar(true);

    try {
      if (syncWithGoogle) {
        const title = `Consulta Odontológica: ${patient?.name || 'Paciente'}`;
        const duration = typeof newAppt.duration === 'number' ? newAppt.duration : 30;
        const result = await googleCalendarService.createEvent(
          title,
          apptDate.toISOString(),
          duration,
          newAppt.notes,
          'clinical'
        );
        if (result) {
          googleCalendarLink = result.htmlLink;
          googleCalendarEventId = result.id;
          googleCalendarId = result.calendarId;
        } else {
          const detail = googleCalendarService.getLastError();
          const proceed = await confirmDialog({
            title: 'Google Agenda indisponível',
            message: `${detail || 'Não foi possível conectar ao Google Agenda ou criar o evento.'}\n\nDeseja salvar o agendamento apenas no OdontoAdmin?`,
            confirmLabel: 'Salvar no app',
            variant: 'warning',
          });
          if (!proceed) {
            setIsSyncingCalendar(false);
            return;
          }
        }
      }

      const savePromise = addDoc(collection(db, 'appointments'), {
        dentistId: auth.currentUser.uid,
        responsibleDentistId: newAppt.responsibleDentistId,
        patientId: newAppt.patientId,
        patientName: patient?.name || 'Desconhecido',
        date: apptDate.toISOString(),
        duration: newAppt.duration,
        notes: newAppt.notes,
        status: 'scheduled',
        ...(googleCalendarLink ? { googleCalendarLink } : {}),
        ...(googleCalendarEventId ? { googleCalendarEventId } : {}),
        ...(googleCalendarId ? { googleCalendarId } : {}),
        createdAt: new Date().toISOString()
      }).catch(error => {
        handleFirestoreError(error, OperationType.CREATE, 'appointments');
      });

      addSyncTask(savePromise);
      setIsAdding(false);
      setNewAppt({ patientId: '', responsibleDentistId: '', time: '09:00', duration: 30, notes: '' });
    } catch (err) {
      console.error(err);
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  const handleStatusChange = (id: string, status: 'scheduled' | 'completed' | 'cancelled') => {
    const savePromise = updateDoc(doc(db, 'appointments', id), { status }).catch(error => {
      handleFirestoreError(error, OperationType.UPDATE, `appointments/${id}`);
    });
    addSyncTask(savePromise);
  };

  const handleDelete = async (appointment: Appointment) => {
    setAppointmentToDelete(appointment);
  };

  const confirmDelete = () => {
    if (!appointmentToDelete) return;
    
    // Remove from Google Calendar if synced (user already confirmed deletion in ConfirmModal)
    if (appointmentToDelete.googleCalendarEventId) {
      googleCalendarService
        .deleteEvent(
          appointmentToDelete.googleCalendarEventId,
          'clinical',
          (appointmentToDelete as any).googleCalendarId
        )
        .catch(err => {
          console.error("Erro deletando evento no Google Agenda:", err);
        });
    }

    const deletePromise = moveToTrash('appointments', appointmentToDelete.id, appointmentToDelete).catch(error => {
      console.error("Erro ao excluir agendamento:", error);
      handleFirestoreError(error, OperationType.DELETE, `appointments/${appointmentToDelete.id}`);
    });
    
    addSyncTask(deletePromise);
    setAppointmentToDelete(null);
  };

  const handleOpenEdit = (app: Appointment) => {
    const appDate = parseISO(app.date);
    setAppointmentToEdit(app);
    setEditApptState({
      date: format(appDate, 'yyyy-MM-dd'),
      time: format(appDate, 'HH:mm'),
      duration: app.duration || 30,
      notes: app.notes || '',
      responsibleDentistId: app.responsibleDentistId
    });
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appointmentToEdit || !auth.currentUser) return;

    const apptDate = parseLocalDateAndTime(editApptState.date, editApptState.time);

    // Conflict check (motor único, excluindo a própria consulta)
    const hasConflict = Boolean(
      findAppointmentConflict(appointments, apptDate.toISOString(), editApptState.duration || 30, {
        dentistId: editApptState.responsibleDentistId || auth.currentUser?.uid,
        excludeAppointmentId: appointmentToEdit.id,
      })
    );

    if (hasConflict) {
      showToast('Já existe um agendamento para este dentista neste horário.');
      return;
    }

    setIsSyncingCalendar(true);

    try {
      // Sync update with Google Calendar if it exists
      if (appointmentToEdit.googleCalendarEventId) {
        const title = `Consulta Odontológica: ${appointmentToEdit.patientName || 'Paciente'}`;
        const durationValue = typeof editApptState.duration === 'number' ? editApptState.duration : 30;
        const ok = await googleCalendarService.updateEvent(
          appointmentToEdit.googleCalendarEventId,
          title,
          apptDate.toISOString(),
          durationValue,
          editApptState.notes,
          'clinical',
          (appointmentToEdit as any).googleCalendarId
        );
        if (!ok) {
          showToast(
            googleCalendarService.getLastError() ||
              'Consulta atualizada no app, mas não foi possível atualizar o evento no Google Agenda.'
          );
        }
      }

      const savePromise = updateDoc(doc(db, 'appointments', appointmentToEdit.id), {
        responsibleDentistId: editApptState.responsibleDentistId,
        date: apptDate.toISOString(),
        duration: editApptState.duration,
        notes: editApptState.notes,
        updatedAt: new Date().toISOString()
      }).catch(error => {
        handleFirestoreError(error, OperationType.UPDATE, `appointments/${appointmentToEdit.id}`);
      });

      addSyncTask(savePromise);
      setAppointmentToEdit(null);
    } catch (err) {
      console.error(err);
      showToast('Erro ao atualizar agendamento.');
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  const handleSyncExistingToGoogle = async (app: Appointment) => {
    if (syncingApptId) return;
    setSyncingApptId(app.id);
    try {
      const title = `Consulta Odontológica: ${app.patientName || 'Paciente'}`;
      const duration = typeof app.duration === 'number' && app.duration > 0 ? app.duration : 30;
      const result = await googleCalendarService.createEvent(
        title,
        app.date,
        duration,
        app.notes || '',
        'clinical'
      );
      if (!result) {
        showToast(
          googleCalendarService.getLastError() ||
            'Não foi possível enviar a consulta para o Google Agenda.'
        );
        return;
      }
      await updateDoc(doc(db, 'appointments', app.id), {
        googleCalendarEventId: result.id,
        googleCalendarLink: result.htmlLink,
        googleCalendarId: result.calendarId,
        updatedAt: new Date().toISOString(),
      });
      showToast('Consulta sincronizada na Agenda Clínica do Google Agenda!');
    } catch (error) {
      console.error('Erro ao sincronizar consulta com Google Agenda:', error);
      showToast('Erro ao sincronizar consulta com o Google Agenda.');
    } finally {
      setSyncingApptId(null);
    }
  };

  const generateGoogleCalendarLink = (app: Appointment) => {
    const startDate = parseISO(app.date);
    const endDate = new Date(startDate.getTime() + app.duration * 60000);
    
    const formatGoogleDate = (date: Date) => {
      return date.toISOString().replace(/-|:|\.\d\d\d/g, '');
    };

    const text = encodeURIComponent(`Consulta Odontológica: ${app.patientName}`);
    const dates = `${formatGoogleDate(startDate)}/${formatGoogleDate(endDate)}`;
    const details = encodeURIComponent(`Paciente: ${app.patientName}\nObservações: ${app.notes || 'Nenhuma'}`);
    
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${dates}&details=${details}`;
  };

  const getWhatsAppLink = (app: Appointment) => {
    const patient = patients.find(p => p.id === app.patientId);
    if (!patient || !patient.phone) return null;
    
    const date = parseISO(app.date);
    const dentist = dentists.find(d => d.id === app.responsibleDentistId);
    const dentistName = dentist ? dentist.name : (auth.currentUser?.displayName || 'seu dentista');
    const clinicName =
      notifSettings.senderName?.trim() || brandAppName.trim() || 'nossa clínica';
    const message = renderAgendaReminderMessage(unifiedTemplate, {
      patientName: patient.name,
      dateBR: format(date, 'dd/MM/yyyy'),
      timeHHMM: format(date, 'HH:mm'),
      dentistName,
      clinicName,
    });
      
    return `https://api.whatsapp.com/send?phone=55${patient.phone.replace(/\D/g, '')}&text=${encodeURIComponent(message)}`;
  };

  // Generate week days
  const startDate = startOfWeek(selectedDate, { weekStartsOn: 0 });
  const weekDays = useMemo(() => Array.from({ length: 7 }).map((_, i) => addDays(startDate, i)), [startDate]);

  const selectedDateKey = format(selectedDate, 'yyyy-MM-dd');
  const postMonitor = useMemo(
    () => computeAgendaPostMonitorSummary(studioProjects, selectedDateKey),
    [studioProjects, selectedDateKey]
  );

  const dayAppointments = useMemo(() => appointments
    .filter(a => isSameDay(parseISO(a.date), selectedDate))
    .sort((a, b) => parseISO(a.date).getTime() - parseISO(b.date).getTime()), [appointments, selectedDate]);

  return (
    <div className="space-y-6 h-full flex flex-col">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 shrink-0">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-text-primary tracking-tight">Agenda</h1>
          <p className="text-sm text-text-secondary mt-1">Gerencie seus atendimentos, sincronize com o Google Agenda e monitore o calendário de posts.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <button
            onClick={handleOpenRemindersModal}
            className="flex items-center justify-center gap-2 bg-surface text-text-primary border border-zinc-200 dark:border-zinc-800 px-4 py-2 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors text-sm whitespace-nowrap cursor-pointer"
            title={
              autoReminderStatus.remindersEnabled
                ? `Lembretes automáticos (${autoReminderStatus.badgeText})`
                : 'Configurar lembretes manuais, Gmail e atalho para IA Atendente'
            }
          >
            <Settings className="w-4 h-4 sm:w-5 sm:h-5" />
            <span>Lembretes</span>
            {autoReminderStatus.remindersEnabled && (
              <span
                className={`w-2 h-2 rounded-full ${
                  autoReminderStatus.botEnabled ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
            )}
          </button>
          <button
            onClick={() => setIsAdding(true)}
            className="flex items-center justify-center gap-2 bg-indigo-600 text-white px-4 py-2 rounded-xl hover:bg-indigo-700 transition-colors text-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
            Novo Agendamento
          </button>
        </div>
      </div>

      <GoogleDualCalendarBar activeKind="clinical" />

      <div className="flex-1 flex flex-col lg:flex-row gap-6 min-h-0">
        <div className="w-full lg:w-1/3 flex flex-col gap-6 shrink-0">
          <div className="bg-surface rounded-2xl shadow-sm border border-zinc-200 dark:border-zinc-800 p-4 sm:p-6">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-medium text-text-primary capitalize">
                {format(selectedDate, 'MMMM yyyy', { locale: ptBR })}
              </h3>
              <div className="flex gap-2">
                <button onClick={() => setSelectedDate(addDays(selectedDate, -7))} className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg text-text-primary">&lt;</button>
                <button onClick={() => setSelectedDate(addDays(selectedDate, 7))} className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg text-text-primary">&gt;</button>
              </div>
            </div>
            
            <div className="grid grid-cols-7 gap-2 text-center mb-2">
              {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => (
                <div key={d} className="text-xs font-medium text-text-secondary">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-2">
              {weekDays.map((day, i) => {
                const isSelected = isSameDay(day, selectedDate);
                const dayKey = format(day, 'yyyy-MM-dd');
                const hasAppts = appointments.some(a => isSameDay(parseISO(a.date), day));
                const hasPosts = postMonitor.postDatesSet.has(dayKey);
                const hasOverduePost = postMonitor.overdueDatesSet.has(dayKey);
                return (
                  <button
                    key={i}
                    onClick={() => setSelectedDate(day)}
                    className={`aspect-square flex flex-col items-center justify-center rounded-xl text-sm relative transition-colors ${
                      isSelected 
                        ? 'bg-indigo-600 text-white font-bold shadow-md' 
                        : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-text-primary'
                    }`}
                  >
                    {format(day, 'd')}
                    {!isSelected && (hasAppts || hasPosts) && (
                      <div className="absolute bottom-1 flex items-center gap-1">
                        {hasAppts && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-indigo-500"
                            title="Consultas agendadas"
                          />
                        )}
                        {hasPosts && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              hasOverduePost ? 'bg-amber-500' : 'bg-teal-600'
                            }`}
                            title={hasOverduePost ? 'Post pendente' : 'Post programado'}
                          />
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 pt-3 border-t border-zinc-200/70 dark:border-zinc-800 flex items-center gap-4 text-[11px] text-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-indigo-500" />
                Consultas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-teal-600" />
                Posts
              </span>
              {postMonitor.overduePosts.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  Atrasado
                </span>
              )}
            </div>
          </div>

          <AnimatePresence>
            {isAdding && (
              <motion.form 
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: 'auto', marginBottom: 24 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                transition={{ duration: 0.2 }}
                onSubmit={handleAdd} 
                className="bg-surface rounded-2xl shadow-sm border border-zinc-200 dark:border-zinc-800 p-6 space-y-4 overflow-hidden"
              >
                <h3 className="text-lg font-medium text-text-primary">Agendar para {format(selectedDate, 'dd/MM/yyyy')}</h3>
                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">Paciente</label>
                  <select required value={newAppt.patientId} onChange={e => setNewAppt({...newAppt, patientId: e.target.value})} className="w-full bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500">
                    <option value="">Selecione um paciente...</option>
                    {patients.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">Dentista Responsável</label>
                  <select required value={newAppt.responsibleDentistId} onChange={e => setNewAppt({...newAppt, responsibleDentistId: e.target.value})} className="w-full bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500">
                    <option value="">Selecione um dentista...</option>
                    {dentists.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-text-secondary mb-1">Horário</label>
                    <input type="time" required value={newAppt.time} onChange={e => setNewAppt({...newAppt, time: e.target.value})} className="w-full bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-text-secondary mb-1">Duração (min)</label>
                    <input type="number" step="15" required value={newAppt.duration} onChange={e => setNewAppt({...newAppt, duration: e.target.value === '' ? '' : parseInt(e.target.value)})} className="w-full bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">Observações</label>
                  <textarea value={newAppt.notes} onChange={e => setNewAppt({...newAppt, notes: e.target.value})} className="w-full bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 resize-none h-20" />
                </div>
                <div className="flex items-center gap-2 py-1">
                  <input
                    type="checkbox"
                    id="syncWithGoogle"
                    checked={syncWithGoogle}
                    onChange={(e) => setSyncWithGoogle(e.target.checked)}
                    className="w-4 h-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500 bg-transparent"
                  />
                  <label htmlFor="syncWithGoogle" className="text-sm font-medium text-text-secondary cursor-pointer select-none">
                    Adicionar ao Google Agenda automaticamente
                  </label>
                </div>
                <div className="flex justify-end gap-3 pt-2">
                  <button type="button" onClick={() => setIsAdding(false)} className="px-4 py-2 rounded-xl text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800" disabled={isSyncingCalendar}>Cancelar</button>
                  <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 flex items-center gap-2 disabled:opacity-50" disabled={isSyncingCalendar}>
                    {isSyncingCalendar ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Sincronizando...
                      </>
                    ) : (
                      'Salvar'
                    )}
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          <AgendaPostMonitorCard
            summary={postMonitor}
            isUpdatingPostId={isUpdatingPostId}
            onSelectDateKey={handleSelectPostDateKey}
            onTogglePublished={handleTogglePostPublished}
            onOpenStudioCalendar={handleOpenStudioCalendar}
          />
        </div>

        <div className="flex-1 bg-surface rounded-2xl shadow-sm border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col">
          <div className="p-5 sm:p-6 border-b border-zinc-200 dark:border-zinc-800 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-lg sm:text-xl font-bold text-text-primary flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-600 dark:text-indigo-400 shrink-0" />
              Agenda do dia {format(selectedDate, 'dd/MM/yyyy')}
            </h2>
            <div className="flex items-center gap-2 flex-wrap">
              <div
                role="tablist"
                aria-label="Filtrar itens do dia"
                className="inline-flex items-center rounded-xl bg-bg border border-border-subtle p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={dayViewFilter === 'all'}
                  onClick={() => setDayViewFilter('all')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    dayViewFilter === 'all'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Todos
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={dayViewFilter === 'appointments'}
                  onClick={() => setDayViewFilter('appointments')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    dayViewFilter === 'appointments'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Consultas ({dayAppointments.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={dayViewFilter === 'posts'}
                  onClick={() => setDayViewFilter('posts')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    dayViewFilter === 'posts'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Posts ({postMonitor.dayPosts.length})
                </button>
              </div>

              {dayAppointments.length > 0 && notifSettings?.enabled && dayViewFilter !== 'posts' && (
                <button
                  onClick={handleSendReminders}
                  disabled={isSending}
                  className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {getManualDispatchButtonLabel(notifSettings.type)}
                </button>
              )}
            </div>
          </div>
          
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
            {dayViewFilter !== 'appointments' && (
              <AgendaDayPostsSection
                selectedDateKey={selectedDateKey}
                todayKey={postMonitor.todayKey}
                dayPosts={postMonitor.dayPosts}
                isUpdatingPostId={isUpdatingPostId}
                onTogglePublished={handleTogglePostPublished}
                onOpenStudioCalendar={handleOpenStudioCalendar}
                emptyStateVisible={dayViewFilter === 'posts'}
              />
            )}

            {dayViewFilter !== 'posts' && (
              <div className="space-y-3">
                {dayViewFilter === 'all' && postMonitor.dayPosts.length > 0 && (
                  <div className="flex items-center gap-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                    <CalendarIcon className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wide text-text-secondary">
                      Consultas Clínicas
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-text-muted">
                      ({dayAppointments.length})
                    </span>
                  </div>
                )}

                {dayAppointments.length === 0 ? (
                  <div className="py-12 flex flex-col items-center justify-center text-text-secondary">
                    <CalendarIcon className="w-12 h-12 opacity-50 mb-4" />
                    <p>Nenhuma consulta agendada para este dia.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <AnimatePresence initial={false}>
                      {dayAppointments.map(app => (
                    <motion.div 
                      key={app.id} 
                      initial={{ opacity: 0, height: 0, scale: 0.95 }}
                      animate={{ opacity: 1, height: 'auto', scale: 1 }}
                      exit={{ opacity: 0, height: 0, scale: 0.95 }}
                      transition={{ duration: 0.2 }}
                      className={`p-4 rounded-2xl border ${
                        app.status === 'completed' ? 'bg-emerald-50 dark:bg-emerald-900/10 border-emerald-200 dark:border-emerald-800/30' :
                        app.status === 'cancelled' ? 'bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-800/30' :
                        'bg-surface border-zinc-200 dark:border-zinc-700'
                      } flex flex-col sm:flex-row gap-4 sm:items-center justify-between transition-colors overflow-hidden`}
                    >
                      
                      <div className="flex items-start gap-4">
                        <div className={`w-14 h-14 rounded-xl flex flex-col items-center justify-center shrink-0 ${
                          app.status === 'completed' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400' :
                          app.status === 'cancelled' ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-400' :
                          'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-400'
                        }`}>
                          <span className="text-sm font-bold">{format(parseISO(app.date), 'HH:mm')}</span>
                        </div>
                        
                        <div>
                          <h4 className="font-bold text-lg text-text-primary">{app.patientName}</h4>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-text-secondary mt-1">
                            <span className="flex items-center gap-1 tabular-nums"><Clock className="w-4 h-4" /> {app.duration} min</span>
                            {app.status === 'scheduled' && app.confirmationStatus === 'confirmed' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle className="w-3.5 h-3.5" />
                                  Confirmado pelo paciente
                                </span>
                              </>
                            )}
                            {app.status === 'scheduled' && app.confirmationStatus === 'reminded' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                                  <Bell className="w-3.5 h-3.5" />
                                  Lembrete 24h enviado
                                </span>
                              </>
                            )}
                            {app.notes && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-[220px]">{app.notes}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-auto">
                        {app.status === 'scheduled' && (
                          <>
                            {getWhatsAppLink(app) && (
                              <a 
                                href={getWhatsAppLink(app)!} 
                                target="_blank" 
                                rel="noopener noreferrer"
                                className="p-2 text-green-600 hover:bg-green-100 dark:hover:bg-green-900/30 rounded-lg flex items-center gap-2 text-sm font-medium"
                                title="Enviar lembrete pelo WhatsApp"
                              >
                                <MessageCircle className="w-4 h-4" />
                                WhatsApp
                              </a>
                            )}
                            {app.googleCalendarLink ? (
                              <a 
                                href={app.googleCalendarLink} 
                                target="_blank" 
                                rel="noopener noreferrer"
                                className="p-2 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded-lg flex items-center gap-1.5 text-sm font-medium whitespace-nowrap"
                                title="Ver evento sincronizado no Google Agenda"
                              >
                                <ExternalLink className="w-4 h-4" />
                                Ver no Google Agenda
                              </a>
                            ) : (
                              <button
                                type="button"
                                disabled={syncingApptId === app.id}
                                onClick={() => void handleSyncExistingToGoogle(app)}
                                className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/30 rounded-lg flex items-center gap-1.5 text-sm font-medium whitespace-nowrap cursor-pointer disabled:opacity-50"
                                title="Enviar esta consulta para a Agenda Clínica no Google Agenda"
                              >
                                {syncingApptId === app.id ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <CalendarIcon className="w-4 h-4" />
                                )}
                                Google Agenda
                              </button>
                            )}
                            <button 
                              onClick={() => handleOpenEdit(app)} 
                              className="p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-805/10 rounded-lg flex items-center gap-2 text-sm font-medium" 
                              title="Reagendar/Mover Consulta"
                            >
                              <Edit className="w-4 h-4" />
                              Mover
                            </button>
                            <button onClick={() => handleStatusChange(app.id, 'completed')} className="p-2 text-emerald-600 hover:bg-emerald-100 dark:hover:bg-emerald-900/30 rounded-lg" title="Marcar como concluída">
                              <CheckCircle className="w-5 h-5" />
                            </button>
                            <button onClick={() => handleStatusChange(app.id, 'cancelled')} className="p-2 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30 rounded-lg" title="Cancelar consulta">
                              <XCircle className="w-5 h-5" />
                            </button>
                          </>
                        )}
                        <button onClick={() => handleDelete(app)} className="p-2 text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg">
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>
                    </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <AgendaRemindersModal
        isOpen={isSettingsOpen}
        notifSettings={notifSettings}
        botConfig={botConfig}
        clinicName={brandAppName.trim() || 'OdontoAdmin'}
        sampleDentistName={dentists[0]?.name || auth.currentUser?.displayName || undefined}
        onChangeSettings={setNotifSettings}
        onSave={handleSaveSettings}
        onClose={() => setIsSettingsOpen(false)}
        onOpenAiAttendantReminders={handleOpenAiAttendantReminders}
      />

      <ConfirmModal
        isOpen={!!appointmentToDelete}
        title="Excluir Agendamento"
        message={`Tem certeza que deseja excluir o agendamento de ${appointmentToDelete?.patientName}? Ele será movido para a lixeira.`}
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        onConfirm={confirmDelete}
        onCancel={() => setAppointmentToDelete(null)}
        variant="danger"
      />

      <AnimatePresence>
        {appointmentToEdit && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-surface rounded-3xl shadow-2xl border border-zinc-200 dark:border-zinc-800 w-full max-w-lg overflow-hidden"
            >
              <div className="p-6 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CalendarIcon className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="text-xl font-bold text-text-primary">Mover / Reagendar</h3>
                </div>
                <button onClick={() => setAppointmentToEdit(null)} className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl transition-colors">
                  <XCircle className="w-6 h-6 text-text-secondary" />
                </button>
              </div>

              <form onSubmit={handleEdit} className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">Dentista Responsável</label>
                  <select required value={editApptState.responsibleDentistId} onChange={e => setEditApptState({...editApptState, responsibleDentistId: e.target.value})} className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500">
                    <option value="">Selecione um dentista...</option>
                    {dentists.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-text-secondary mb-1">Data</label>
                    <input type="date" required value={editApptState.date} onChange={e => setEditApptState({...editApptState, date: e.target.value})} className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-805 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-text-secondary mb-1">Horário</label>
                    <input type="time" required value={editApptState.time} onChange={e => setEditApptState({...editApptState, time: e.target.value})} className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-805 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-text-secondary mb-1">Duração (min)</label>
                    <input type="number" step="15" required value={editApptState.duration} onChange={e => setEditApptState({...editApptState, duration: e.target.value === '' ? '' : parseInt(e.target.value)})} className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-805 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-text-secondary mb-1">Observações</label>
                  <textarea value={editApptState.notes} onChange={e => setEditApptState({...editApptState, notes: e.target.value})} className="w-full bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-805 rounded-xl px-4 py-2 text-text-primary focus:ring-2 focus:ring-indigo-500 resize-none h-20" />
                </div>
                
                <div className="flex justify-end gap-3 pt-2">
                  <button type="button" onClick={() => setAppointmentToEdit(null)} className="px-5 py-2 rounded-xl text-text-secondary hover:bg-zinc-100 dark:hover:bg-zinc-800" disabled={isSyncingCalendar}>Cancelar</button>
                  <button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 font-medium flex items-center gap-2" disabled={isSyncingCalendar}>
                    {isSyncingCalendar ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Sincronizando...
                      </>
                    ) : (
                      'Salvar'
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Agenda;
